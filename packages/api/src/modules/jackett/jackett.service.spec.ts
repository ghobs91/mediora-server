import { ParameterKey } from 'src/app.dto';
import { Entertainment } from 'src/modules/tmdb/tmdb.dto';
import { JackettService } from './jackett.service';
import { JackettResult } from './jackett.dto';

function makeJackettResult(overrides: Partial<JackettResult>): JackettResult {
  return {
    FirstSeen: '2021-01-01',
    Tracker: 'tracker',
    TrackerId: 'tracker',
    CategoryDesc: 'Movies',
    Title: 'Movie',
    Guid: 'guid-1',
    Link: 'http://example.com/file.torrent',
    Comments: '',
    PublishDate: '2021-01-01',
    Category: [2000],
    Size: 1_000,
    Grabs: 0,
    Seeders: 10,
    Peers: 1,
    MinimumRatio: 1,
    MinimumSeedTime: 0,
    DownloadVolumeFactor: 0,
    UploadVolumeFactor: 1,
    ...overrides,
  };
}

function makeService({
  results,
  params = {},
  rejectedTitles = [],
  rejectedHashes = [],
}: {
  results: JackettResult[];
  params?: Record<string, string>;
  rejectedTitles?: string[];
  rejectedHashes?: string[];
}) {
  const logger: any = {
    child: () => logger,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  const paramsService: any = {
    getQualities: jest.fn().mockResolvedValue([]),
    getTags: jest.fn().mockResolvedValue([]),
    getList: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockImplementation((key: string) =>
      Promise.resolve(
        params[key] ??
          (key === ParameterKey.JACKETT_API_KEY ? 'test-key' : 'false')
      )
    ),
  };
  const redisService: any = {
    getRejectedTitles: jest.fn().mockResolvedValue(rejectedTitles),
    getRejectedHashes: jest.fn().mockResolvedValue(rejectedHashes),
  };

  const service = new JackettService(
    logger,
    paramsService,
    {} as any,
    {} as any,
    {} as any,
    redisService
  );
  (service as any).request = jest.fn().mockResolvedValue({
    data: { Results: results },
  });
  return service;
}

describe('JackettService.searchIndexer filtering', () => {
  const h264 = makeJackettResult({
    Guid: 'h264',
    Title: 'Avengers.Doomsday.2026.1080p.WEB-DL.H.264-GRP',
    Seeders: 80,
    Peers: 5,
  });
  const h265 = makeJackettResult({
    Guid: 'h265',
    Title: 'Avengers.Doomsday.2026.1080p.WEB-DL.x265-GRP',
    Seeders: 60,
    Peers: 5,
  });

  it('keeps automatic search limited to x265 when ignore_h264_releases is on', async () => {
    const service = makeService({
      results: [h264, h265],
      params: { [ParameterKey.IGNORE_H264_RELEASES]: 'true' },
    });

    const results = await service.searchIndexer({
      queries: ['avengers'],
      withoutFilter: false,
      manual: false,
      type: Entertainment.Movie,
    });

    expect(results.map((result) => result.id)).toEqual(['h265']);
    expect(results[0].codec).toBe('x265');
  });

  it('shows all codecs on manual search, including previously rejected releases', async () => {
    const service = makeService({
      results: [h264, h265],
      params: { [ParameterKey.IGNORE_H264_RELEASES]: 'true' },
      rejectedHashes: ['hash-h264'],
    });
    h264.MagnetUri = 'magnet:?xt=urn:btih:hash-h264&dn=Avengers.Doomsday.H.264';

    const results = await service.searchIndexer({
      queries: ['avengers'],
      withoutFilter: true,
      manual: true,
      type: Entertainment.Movie,
    });

    expect(results.map((result) => result.id)).toEqual(['h264', 'h265']);
    expect(results.map((result) => result.codec)).toEqual(['x264', 'x265']);
  });
});
