import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { auth, drive, type drive_v3 } from '@googleapis/drive';
import type { Readable } from 'node:stream';
import { DRIVE_SCOPE, VIDEO_MIME_TYPE } from './reels.constants.js';

export interface DriveVideo {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly createdTime: string;
}

export interface DriveFileMetadata {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mimeType: string;
  readonly parents: readonly string[];
  readonly trashed: boolean;
}

export interface DriveStream {
  readonly status: number;
  readonly contentLength: string | null;
  readonly contentRange: string | null;
  readonly body: Readable;
}

/** The HTTP status carried by a Google API error, if any. */
export function driveErrorStatus(error: unknown): number | undefined {
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof status === 'number' ? status : undefined;
}

@Injectable()
export class GoogleDriveService {
  private client?: drive_v3.Drive;

  constructor(private readonly configService: ConfigService) {}

  async listDriveVideos(): Promise<DriveVideo[]> {
    const videos: DriveVideo[] = [];
    let pageToken: string | undefined;
    do {
      const { data }: { data: drive_v3.Schema$FileList } = await this.drive().files.list({
        q: `'${this.folderId()}' in parents and mimeType = '${VIDEO_MIME_TYPE}' and trashed = false`,
        fields: 'nextPageToken, files(id, name, size, createdTime)',
        orderBy: 'name',
        pageSize: 1000,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        ...(pageToken ? { pageToken } : {}),
      });
      for (const file of data.files ?? []) {
        if (file.id && file.name) {
          videos.push({ id: file.id, name: file.name, size: Number(file.size ?? 0), createdTime: file.createdTime ?? '' });
        }
      }
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
    return videos;
  }

  async getFileMetadata(fileId: string): Promise<DriveFileMetadata> {
    const { data } = await this.drive().files.get({
      fileId,
      fields: 'id, name, size, mimeType, parents, trashed',
      supportsAllDrives: true,
    });
    return {
      id: fileId,
      name: data.name ?? '',
      size: Number(data.size ?? 0),
      mimeType: data.mimeType ?? '',
      parents: data.parents ?? [],
      trashed: data.trashed === true,
    };
  }

  /** True when the file is a live MP4 directly inside the configured Reels folder. */
  isReelInFolder(file: DriveFileMetadata): boolean {
    return !file.trashed && file.mimeType === VIDEO_MIME_TYPE && file.parents.includes(this.folderId());
  }

  /** Opens the file's bytes as a stream; nothing is buffered. `signal` cancels the download. */
  async createDriveStream(fileId: string, rangeHeader?: string, signal?: AbortSignal): Promise<DriveStream> {
    const response = await this.drive().files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      {
        responseType: 'stream',
        headers: { 'Accept-Encoding': 'identity', ...(rangeHeader ? { Range: rangeHeader } : {}) },
        ...(signal ? { signal } : {}),
      },
    );
    // The runtime value is a fetch `Headers`, which the generated typings do not reflect.
    const headers = new Headers(response.headers as unknown as Headers);
    return {
      status: response.status,
      contentLength: headers.get('content-length'),
      contentRange: headers.get('content-range'),
      body: response.data as Readable,
    };
  }

  private folderId(): string {
    return this.configService.get<string>('reels.driveFolderId') ?? '';
  }

  private drive(): drive_v3.Drive {
    if (this.configService.get<boolean>('reels.enabled') !== true) {
      throw new ServiceUnavailableException('Reels нийтлэх тохиргоо хийгдээгүй байна.');
    }
    this.client ??= drive({
      version: 'v3',
      auth: new auth.JWT({
        email: this.configService.getOrThrow<string>('reels.serviceAccountEmail'),
        key: this.configService.getOrThrow<string>('reels.privateKey'),
        scopes: [DRIVE_SCOPE],
      }),
    });
    return this.client;
  }
}
