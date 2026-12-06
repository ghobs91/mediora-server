import { Response } from 'express';

import os from 'os';
import path from 'path';
import axios from 'axios';
import https from 'https';
import { constants } from 'fs';
import { promises as fs } from 'fs';

import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Inject,
  Query,
  Res,
} from '@nestjs/common';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import { Logger } from 'winston';

import { Public } from 'src/auth/public.decorator';

const CACHE_ROOT =
  process.env.IMAGE_CACHE_DIR ||
  path.join(os.tmpdir(), 'mediora-server-image-cache');
const SAFE_IMAGE_PATH = /^[\w-]+(\/[\w-]+)*\.(jpg|jpeg|png|webp|svg)$/;
const TMDB_IMAGE_ORIGIN = 'https://image.tmdb.org/t/p/';
const FETCH_TIMEOUT_MS = 15000;
const FETCH_ATTEMPTS = 3;
const RETRY_DELAY_MS = 300;

// IPv4 only, no Happy Eyeballs: Node aborts each address family after ~250ms,
// which is shorter than a first SYN retransmission on this network, so the
// upstream connect kept failing on cold sockets even though the host is fine.
// Keep-alive then reuses the TLS connection for every following poster.
const imageAgent = new https.Agent({
  family: 4,
  keepAlive: true,
  autoSelectFamily: false,
});

// 1x1 transparent png: served when the image host is unreachable so a flaky
// upstream turns into an empty poster instead of a broken image / 500.
const PLACEHOLDER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64'
);

// Poster traffic is chatty and the first connection to a cold host regularly
// fails (see the API's own retry loop), so images get their own retry.
async function fetchImage(imageUrl: string): Promise<Buffer> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    try {
      const { data } = await axios.get(`${TMDB_IMAGE_ORIGIN}${imageUrl}`, {
        responseType: 'arraybuffer',
        timeout: FETCH_TIMEOUT_MS,
        httpsAgent: imageAgent,
      });

      return Buffer.from(data as ArrayBuffer);
    } catch (error) {
      lastError = error;
      if (attempt < FETCH_ATTEMPTS) {
        await new Promise((resolve) =>
          setTimeout(resolve, RETRY_DELAY_MS * attempt)
        );
      }
    }
  }

  throw lastError;
}

// images are loaded through <img> tags, they can not carry
// an authorization header
@Public()
@Controller('image-cache')
export class ImageCacheController {
  private readonly logger: Logger;

  public constructor(
    @Inject(WINSTON_MODULE_PROVIDER) logger: Logger
  ) {
    this.logger = logger.child({ context: 'ImageCacheController' });
  }

  @Get()
  public async getFromCache(
    @Query('i') imageUrl: string,
    @Res() res: Response
  ) {
    if (!imageUrl || !SAFE_IMAGE_PATH.test(imageUrl)) {
      throw new HttpException(
        'INVALID_IMAGE_URL',
        HttpStatus.UNPROCESSABLE_ENTITY
      );
    }

    const filePath = path.resolve(CACHE_ROOT, imageUrl);

    if (!filePath.startsWith(CACHE_ROOT + path.sep)) {
      throw new HttpException(
        'INVALID_IMAGE_URL',
        HttpStatus.UNPROCESSABLE_ENTITY
      );
    }

    try {
      await fs.access(filePath, constants.R_OK);
      return res.sendFile(filePath);
    } catch {
      // cache miss, fetch below
    }

    try {
      const buffer = await fetchImage(imageUrl);

      await fs.mkdir(path.dirname(filePath), { recursive: true });
      // Write then rename so a cancelled request cannot leave a truncated
      // file behind that would be served forever afterwards.
      const temporaryPath = `${filePath}.${process.pid}.tmp`;
      await fs.writeFile(temporaryPath, buffer);
      await fs.rename(temporaryPath, filePath);

      return res.sendFile(filePath);
    } catch (error) {
      this.logger.warn('image fetch failed, serving placeholder', {
        imageUrl,
        attempts: FETCH_ATTEMPTS,
        error: error instanceof Error ? error.message : String(error),
      });

      return this.sendPlaceholder(res);
    }
  }

  private sendPlaceholder(res: Response) {
    res.setHeader('Content-Type', 'image/png');
    // Short TTL: the browser retries soon after the upstream recovers, but a
    // downed image host cannot turn every page load into a fetch storm.
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.status(HttpStatus.OK).send(PLACEHOLDER_PNG);
  }
}
