import dayjs from "dayjs";
import axios from "axios";
import xmlParser from "xml2json-light";
import { uniq, uniqBy } from "lodash";
import { mapSeries } from "p-iteration";
import { Injectable, Inject } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";

import { ParameterKey } from "src/app.dto";
import { formatNumber } from "src/utils/format-number";
import { sanitize } from "src/utils/sanitize";
import {
  formatSearchResult,
  isDownloadable,
  isForeignAudioOnly,
  isH265Release,
  matchesBlockedKeyword,
  normalizeReleaseTitle,
  pickBest,
  pickMostSeeded,
  RankedResult,
  sortByBest,
} from "src/utils/torrent-ranking";

import { ParamsService } from "src/modules/params/params.service";
import { LibraryQueryService } from "src/modules/library/library-query.service";
import { RedisService } from "src/modules/redis/redis.service";

import { TVSeasonDAO } from "src/entities/dao/tvseason.dao";
import { TVEpisodeDAO } from "src/entities/dao/tvepisode.dao";

import { JackettResult, JackettIndexer } from "./jackett.dto";
import { Entertainment } from "../tmdb/tmdb.dto";
import {
  JACKETT_RESPONSE_TIMEOUT,
  JACKETT_SEARCH_CONCURRENCY,
} from "src/config";
import { env } from "src/env";
import { mapConcurrent } from "src/utils/map-concurrent";

const INDEXERS_CACHE_TTL_MS = 60_000;

@Injectable()
export class JackettService {
  private indexersCache: {
    key: string;
    expiresAt: number;
    indexers: JackettIndexer[];
  } | null = null;

  public constructor(
    @Inject(WINSTON_MODULE_PROVIDER) private logger: Logger,
    private readonly paramsService: ParamsService,
    private readonly libraryService: LibraryQueryService,
    private readonly tvSeasonDAO: TVSeasonDAO,
    private readonly tvEpisodeDAO: TVEpisodeDAO,
    private readonly redisService: RedisService,
  ) {
    this.logger = logger.child({ context: "JackettService" });
  }

  private async request<TData>(
    path: string,
    params: Record<string, any>,
    timeoutMs = JACKETT_RESPONSE_TIMEOUT.manual,
    signal?: AbortSignal,
  ) {
    const jackettApiKey = await this.paramsService.get(
      ParameterKey.JACKETT_API_KEY,
    );

    const client = axios.create({
      baseURL: env.JACKETT_BASE_URL,
      params: { apikey: jackettApiKey },
      timeout: timeoutMs,
      signal,
    });

    return client.get<TData>(path, { params });
  }

  private async xmlRequest<TData>(
    path: string,
    params: Record<string, any>,
    timeoutMs = JACKETT_RESPONSE_TIMEOUT.manual,
    signal?: AbortSignal,
  ) {
    const { data: xml } = await this.request(
      path,
      params,
      timeoutMs,
      signal,
    );
    return xmlParser.xml2json(xml) as TData;
  }

  public async getConfiguredIndexers(
    timeoutMs = JACKETT_RESPONSE_TIMEOUT.manual,
  ) {
    const jackettApiKey = await this.paramsService.get(
      ParameterKey.JACKETT_API_KEY,
    );
    const cacheKey = `${env.JACKETT_BASE_URL}|${jackettApiKey}`;
    const now = Date.now();
    if (
      this.indexersCache &&
      this.indexersCache.key === cacheKey &&
      this.indexersCache.expiresAt > now
    ) {
      return this.indexersCache.indexers;
    }

    try {
      const { indexers } = await this.xmlRequest<{
        indexers: {
          indexer: JackettIndexer[] | JackettIndexer;
        };
      }>(
        "/results/torznab",
        { t: "indexers", configured: true },
        timeoutMs,
      );
      if (!indexers?.indexer) return [];
      const configuredIndexers = Array.isArray(indexers.indexer)
        ? indexers.indexer
        : [indexers.indexer];
      this.indexersCache = {
        key: cacheKey,
        expiresAt: Date.now() + INDEXERS_CACHE_TTL_MS,
        indexers: configuredIndexers,
      };
      return configuredIndexers;
    } catch (error) {
      this.logger.warn("jackett unreachable, returning no indexers", {
        error: error instanceof Error ? error.message : error,
      });
      return [];
    }
  }

  public async searchMovie(
    movieId: number,
    quality?: string,
    upgrade = false,
  ) {
    this.logger.info("search movie", { movieId, quality, upgrade });

    const maxSize = await this.paramsService.getNumber(
      ParameterKey.MAX_MOVIE_DOWNLOAD_SIZE,
    );

    const movie = await this.libraryService.getMovie(movieId);
    const queries = [
      `${movie.title} ${dayjs(movie.releaseDate).format("YYYY")}`,
      `${movie.originalTitle} ${dayjs(movie.releaseDate).format("YYYY")}`,
    ];

    return this.search(queries, {
      maxSize,
      type: Entertainment.Movie,
      quality,
      withoutFilter: upgrade,
    });
  }

  public async searchSeason(seasonId: number, quality?: string) {
    this.logger.info("search tv season", { seasonId, quality });

    const maxSize = await this.paramsService.getNumber(
      ParameterKey.MAX_TVSHOW_EPISODE_DOWNLOAD_SIZE,
    );

    const tvSeason = await this.tvSeasonDAO.findOneOrFail({
      where: { id: seasonId },
      relations: ["tvShow", "episodes"],
    });

    const tvShow = await this.libraryService.getTVShow(tvSeason.tvShow.id);
    const enTVShow = await this.libraryService.getTVShow(tvSeason.tvShow.id, {
      language: "en",
    });

    const titles = [tvShow.title, enTVShow.title];
    if (this.canSearchOriginalTitle(tvShow.originCountry)) {
      titles.push(tvShow.originalTitle);
    }

    const queries = uniq(titles)
      // support "American Dad!" like
      .map((title) => title.replace("!", ""))
      .map((title) => [
        `${title} S${formatNumber(tvSeason.seasonNumber)}`,
        `${title} Season ${formatNumber(tvSeason.seasonNumber)}`,
        `${title} Saison ${formatNumber(tvSeason.seasonNumber)}`,
      ])
      .flat();

    return this.search(queries, {
      maxSize,
      episodeCount: tvSeason.episodes.length,
      isSeason: true,
      type: Entertainment.TvShow,
      quality,
    });
  }

  public async searchEpisode(
    episodeId: number,
    quality?: string,
    upgrade = false,
  ) {
    this.logger.info("search tv episode", { episodeId, quality, upgrade });

    const maxSize = await this.paramsService.getNumber(
      ParameterKey.MAX_TVSHOW_EPISODE_DOWNLOAD_SIZE,
    );

    const tvEpisode = await this.tvEpisodeDAO.findOneOrFail({
      where: { id: episodeId },
      relations: ["tvShow"],
    });

    const tvShow = await this.libraryService.getTVShow(tvEpisode.tvShow.id);
    const enTVShow = await this.libraryService.getTVShow(tvEpisode.tvShow.id, {
      language: "en",
    });

    const s = formatNumber(tvEpisode.seasonNumber);
    const e = formatNumber(tvEpisode.episodeNumber);

    const titles = [tvShow.title, enTVShow.title];
    if (this.canSearchOriginalTitle(tvShow.originCountry)) {
      titles.push(tvShow.originalTitle);
    }

    const queries = uniq(titles)
      .map((title) => [
        `${title} S${s}E${e}`,
        `${title} Season ${s} Episode ${e}`,
        `${title} Saison ${s} Episode ${e}`,
      ])
      .flat();

    return this.search(queries, {
      maxSize,
      type: Entertainment.TvShow,
      quality,
      withoutFilter: upgrade,
    });
  }

  public async search(
    queries: string[],
    opts: {
      maxSize?: number;
      episodeCount?: number;
      isSeason?: boolean;
      withoutFilter?: boolean;
      manual?: boolean;
      quality?: string;
      type?: Entertainment;
    },
  ) {
    const manual = Boolean(opts.manual);
    const unfiltered = Boolean(opts.withoutFilter || opts.manual);
    const timeout = manual
      ? JACKETT_RESPONSE_TIMEOUT.manual
      : JACKETT_RESPONSE_TIMEOUT.automatic;
    const startedAt = Date.now();
    const deadline = startedAt + timeout;
    const remainingMs = () => Math.max(1, deadline - Date.now());
    const manualIndexerTimeoutMs = Math.ceil(timeout / 3);
    const indexers = await this.getConfiguredIndexers(
      manual
        ? Math.max(1, Math.min(remainingMs(), manualIndexerTimeoutMs))
        : JACKETT_RESPONSE_TIMEOUT.manual,
    );
    const concurrency = manual
      ? Math.max(1, indexers.length)
      : JACKETT_SEARCH_CONCURRENCY;
    const noResultsError = "NO_RESULTS";
    let timedOutIndexers = 0;

    try {
      const allIndexers = await mapConcurrent<
        JackettIndexer,
        RankedResult[] | undefined
      >(indexers, concurrency, async (indexer) => {
        // Manual searches share one deadline across all indexers and stop
        // waiting for slow indexers after a short soft budget, so a hanging
        // indexer (e.g. a challenge page) cannot stall the dialog for the full
        // timeout. Automatic searches get a per-indexer timeout and abort
        // their remaining queries when it fires so a slow indexer cannot keep
        // hammering Jackett.
        const indexerTimeout = manual
          ? Math.min(remainingMs(), manualIndexerTimeoutMs)
          : timeout;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeoutResult = new Promise<undefined>((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve(undefined);
          }, indexerTimeout);
        });

        try {
          const result = await Promise.race([
            this.searchIndexer({
              ...opts,
              queries,
              indexer,
              timeoutMs: indexerTimeout,
              signal: controller.signal,
            }),
            timeoutResult,
          ]);
          if (result === undefined) timedOutIndexers += 1;
          return result;
        } finally {
          if (timer) clearTimeout(timer);
        }
      });

      const flattenIndexers = allIndexers
        .filter((item): item is RankedResult[] => Boolean(item))
        ?.flat();

      const sortedByBest = sortByBest(flattenIndexers);

      const best = pickBest(flattenIndexers);
      let results = unfiltered ? sortedByBest : best ? [best] : [];

      if (opts.quality) {
        const byQuality = sortedByBest.filter(
          (result) => result.quality.label === opts.quality,
        );
        const bestByQuality = pickMostSeeded(byQuality);
        results = unfiltered
          ? byQuality
          : bestByQuality
            ? [bestByQuality]
            : [];
      }

      if (manual) {
        this.logger.info("manual search completed", {
          durationMs: Date.now() - startedAt,
          indexerCount: indexers.length,
          timedOutIndexers,
          resultCount: results.length,
        });
      }

      return results;
    } catch (error) {
      // return empty results array, let application continue it's lifecycle
      if (Array.isArray(error) && error[0].message === noResultsError) {
        return [];
      }

      // its a non handled error, throw
      // throw first non handled error from promises
      if (Array.isArray(error)) {
        throw error[0];
      }

      throw error;
    }
  }

  public async searchIndexer({
    queries,
    indexer,
    maxSize = Infinity,
    episodeCount = 1,
    isSeason = false,
    withoutFilter = false,
    manual = false,
    type,
    timeoutMs = JACKETT_RESPONSE_TIMEOUT.automatic,
    signal,
  }: {
    queries: string[];
    indexer?: JackettIndexer;
    maxSize?: number;
    episodeCount?: number;
    isSeason?: boolean;
    withoutFilter?: boolean;
    manual?: boolean;
    type?: Entertainment;
    timeoutMs?: number;
    signal?: AbortSignal;
  }) {
    const qualityParams = await this.paramsService.getQualities(type);
    const preferredTags = await this.paramsService.getTags();
    const blockedKeywords = await this.paramsService.getList(
      ParameterKey.BLOCKED_TORRENT_KEYWORDS,
    );
    const ignoreH264Releases =
      (await this.paramsService.get(
        ParameterKey.IGNORE_H264_RELEASES,
      )) === "true";
    const requireEnglishAudio =
      (await this.paramsService.get(
        ParameterKey.REQUIRE_ENGLISH_AUDIO,
      )) === "true";
    const rejectedAudioTitles = new Set(
      await this.redisService.getRejectedTitles(),
    );
    const rejectedInfoHashes = new Set(
      await this.redisService.getRejectedHashes(),
    );

    const rawResults = await mapSeries(uniq(queries), async (query) => {
      if (signal?.aborted) return [];

      const normalizedQuery = sanitize(query);
      this.logger.info("search torrents with query", {
        indexer: indexer?.title || "all",
        query: normalizedQuery,
      });

      try {
        const { data } = await this.request<{ Results: JackettResult[] }>(
          "/results",
          {
            Query: normalizedQuery,
            Category: [2000, 5000, 5070],
            Tracker: indexer ? [indexer.id] : undefined,
            _: Number(new Date()),
          },
          timeoutMs,
          signal,
        );

        return data.Results;
      } catch (error) {
        if (signal?.aborted) return [];
        this.logger.warn("indexer search failed, continuing", {
          indexer: indexer?.title || "all",
          error: error instanceof Error ? error.message : error,
        });
        return [];
      }
    });

    this.logger.info(`found ${rawResults.flat().length} potential results`);
    const results = uniqBy(rawResults.flat(), "Guid")
      .filter((result) => result.Link || result.MagnetUri)
      .map((result) =>
        formatSearchResult({ result, qualityParams, preferredTags }),
      )
      // Blocked keywords are a hard exclusion: they apply even to manual
      // searches that bypass the size/seeder/tag filters below.
      .filter(
        (result) =>
          !matchesBlockedKeyword(result.normalizedTitleParts, blockedKeywords),
      )
      // Automatic searches treat codec/audio preferences as an allowlist:
      // only releases that positively identify as HEVC/x265 (when enabled)
      // are eligible. Manual searches bypass these so the UI can show all
      // releases and let the user filter H.264 client-side.
      // Manual searches deliberately expose the full Jackett result set. The
      // UI offers an x264 toggle, so manual picks must not be hidden by the
      // automatic codec/audio allowlists or previous auto-rejections.
      .filter(
        (result) =>
          manual ||
          !ignoreH264Releases ||
          isH265Release(result.normalizedTitleParts),
      )
      .filter(
        (result) =>
          manual ||
          !requireEnglishAudio ||
          (!isForeignAudioOnly(result.normalizedTitleParts) &&
            !rejectedAudioTitles.has(normalizeReleaseTitle(result.title))),
      )
      .filter(
        (result) =>
          manual ||
          !result.infoHash ||
          !rejectedInfoHashes.has(result.infoHash),
      )
      .filter((result) =>
        isDownloadable({
          result,
          maxSize,
          episodeCount,
          isSeason,
          withoutFilter: withoutFilter || manual,
        }),
      );

    this.logger.info(`found ${results.length} downloadable results`);

    return results;
  }

  private canSearchOriginalTitle(originalCountries: string[]) {
    // original titles may be hard to search on occidental trackers
    // they may return incorrect torrent to download
    return !originalCountries.some((country) =>
      ["CN", "CH", "JP"].includes(country),
    );
  }
}
