import { Controller, ForbiddenException, Get, HttpException, Logger, Param, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { driveErrorStatus, GoogleDriveService, type DriveFileMetadata } from './google-drive.service.js';
import { DRIVE_FILE_ID_PATTERN, VIDEO_MIME_TYPE } from './reels.constants.js';
import { ReelsService } from './reels.service.js';

/** One byte range; anything else (including multi-range) is answered with the whole file, as HTTP allows. */
const SINGLE_RANGE = /^bytes=(\d+-\d*|-\d+)$/;
const FORBIDDEN_FILE = 'Энэ файлд хандах эрхгүй.';

/** Public on purpose: Meta's servers download the video from here without credentials. */
@ApiTags('Reels')
@Controller('api/media')
export class MediaController {
  private readonly logger = new Logger(MediaController.name);

  constructor(
    private readonly drive: GoogleDriveService,
    private readonly reelsService: ReelsService,
  ) {}

  @Get('drive/:fileId')
  @ApiOperation({ summary: 'Google Drive дээрх Reel видеог дамжуулах (HTTP Range дэмжинэ)' })
  @ApiParam({ name: 'fileId' })
  @ApiResponse({ status: 200, description: 'Бүтэн видео' })
  @ApiResponse({ status: 206, description: 'Видеоны хэсэг' })
  @ApiResponse({ status: 403, description: 'Зөвшөөрөгдөөгүй файл' })
  async stream(@Param('fileId') fileId: string, @Req() req: Request, @Res() res: Response): Promise<void> {
    const file = await this.authorize(fileId);
    const requested = req.headers.range;
    const range = requested && SINGLE_RANGE.test(requested) ? requested : undefined;

    if (req.method === 'HEAD') {
      res.writeHead(200, this.headers(String(file.size)));
      res.end();
      return;
    }

    const abort = new AbortController();
    res.once('close', () => abort.abort());

    try {
      const upstream = await this.drive.createDriveStream(fileId, range, abort.signal);
      const partial = upstream.status === 206 && upstream.contentRange !== null;
      res.writeHead(partial ? 206 : 200, {
        ...this.headers(upstream.contentLength ?? (partial ? null : String(file.size))),
        ...(partial ? { 'Content-Range': upstream.contentRange ?? '' } : {}),
      });
      await pipeline(upstream.body, res);
    } catch (error) {
      // The client hanging up is normal (players and crawlers do it all the time).
      if (abort.signal.aborted || res.destroyed) {
        return;
      }
      if (res.headersSent) {
        this.logger.warn(`Stream of ${fileId} broke off: ${error instanceof Error ? error.message : String(error)}`);
        res.destroy();
        return;
      }
      if (driveErrorStatus(error) === 416) {
        res.writeHead(416, { 'Content-Range': `bytes */${file.size}` });
        res.end();
        return;
      }
      this.logger.error(`Streaming ${fileId} failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new HttpException('Видеог Google Drive-аас авч чадсангүй.', 502);
    }
  }

  /** Allows files of jobs being published, and MP4s that live in the Reels folder. */
  private async authorize(fileId: string): Promise<DriveFileMetadata> {
    if (!DRIVE_FILE_ID_PATTERN.test(fileId)) {
      throw new ForbiddenException(FORBIDDEN_FILE);
    }
    const processing = await this.reelsService.isProcessing(fileId);
    const file = await this.drive.getFileMetadata(fileId).catch((error: unknown) => {
      const status = driveErrorStatus(error);
      if (status === 403 || status === 404) {
        throw new ForbiddenException(FORBIDDEN_FILE);
      }
      throw error;
    });
    if (!processing && !this.drive.isReelInFolder(file)) {
      throw new ForbiddenException(FORBIDDEN_FILE);
    }
    return file;
  }

  private headers(contentLength: string | null): Record<string, string> {
    return {
      'Content-Type': VIDEO_MIME_TYPE,
      'Accept-Ranges': 'bytes',
      ...(contentLength ? { 'Content-Length': contentLength } : {}),
    };
  }
}
