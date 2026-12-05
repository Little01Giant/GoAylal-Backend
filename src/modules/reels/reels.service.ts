import { BadRequestException, ConflictException, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { isDuplicateKeyError } from '../../common/utils/is-duplicate-key-error.js';
import type { ScheduleReelDto } from './dto/schedule-reel.dto.js';
import { driveErrorStatus, GoogleDriveService, type DriveVideo } from './google-drive.service.js';
import { parseScheduledAt } from './schedule-date.js';
import { ReelStatus, ScheduledReel, type ScheduledReelDocument } from './schemas/scheduled-reel.schema.js';

export type ReelRecordSummary = Pick<ScheduledReel, 'status' | 'scheduledAt' | 'caption' | 'igMediaId' | 'errorMessage'>;

export interface DriveFileWithSchedule extends DriveVideo {
  readonly reel: ReelRecordSummary | null;
}

export interface BulkScheduleResult {
  readonly scheduled: ScheduledReelDocument[];
  readonly rejected: { driveFileId: string; reason: string }[];
}

const NOT_IN_FOLDER = 'Файл Reels хавтсанд алга, эсвэл MP4 биш байна.';
const NOT_EDITABLE = 'Нийтлэгдсэн эсвэл нийтлэгдэж буй Reel-ийг дахин товлох боломжгүй.';
const BAD_DATE = 'scheduledAt буруу байна. Жишээ: 2026-12-06T19:00';

@Injectable()
export class ReelsService implements OnModuleInit {
  constructor(
    @InjectModel(ScheduledReel.name) private readonly reels: Model<ScheduledReelDocument>,
    private readonly drive: GoogleDriveService,
  ) {}

  /** Production runs with autoIndex off, and the unique driveFileId index is what prevents double posting. */
  async onModuleInit(): Promise<void> {
    await this.reels.createIndexes();
  }

  async listDriveFiles(): Promise<DriveFileWithSchedule[]> {
    const files = await this.drive.listDriveVideos();
    const records = await this.reels.find({ driveFileId: { $in: files.map((file) => file.id) } }).lean();
    const byFile = new Map(records.map((record) => [record.driveFileId, record]));
    return files.map((file) => {
      const record = byFile.get(file.id);
      if (!record) {
        return { ...file, reel: null };
      }
      const { status, scheduledAt, caption, igMediaId, errorMessage } = record;
      return {
        ...file,
        reel: {
          status,
          scheduledAt,
          caption,
          ...(igMediaId ? { igMediaId } : {}),
          ...(errorMessage ? { errorMessage } : {}),
        },
      };
    });
  }

  async schedule(dto: ScheduleReelDto): Promise<ScheduledReelDocument> {
    const scheduledAt = parseScheduledAt(dto.scheduledAt);
    if (!scheduledAt) {
      throw new BadRequestException(BAD_DATE);
    }
    const file = await this.drive.getFileMetadata(dto.driveFileId).catch((error: unknown) => {
      if (driveErrorStatus(error) === 404) {
        throw new NotFoundException(NOT_IN_FOLDER);
      }
      throw error;
    });
    if (!this.drive.isReelInFolder(file)) {
      throw new BadRequestException(NOT_IN_FOLDER);
    }
    return this.upsert(dto, scheduledAt);
  }

  /** Schedules every valid item and reports the others, so one bad row does not block the batch. */
  async bulkSchedule(items: ScheduleReelDto[]): Promise<BulkScheduleResult> {
    if (new Set(items.map((item) => item.driveFileId)).size !== items.length) {
      throw new BadRequestException('Нэг driveFileId хоёр удаа орсон байна.');
    }
    const inFolder = new Set((await this.drive.listDriveVideos()).map((file) => file.id));
    const result: BulkScheduleResult = { scheduled: [], rejected: [] };
    for (const item of items) {
      const scheduledAt = parseScheduledAt(item.scheduledAt);
      if (!scheduledAt || !inFolder.has(item.driveFileId)) {
        result.rejected.push({ driveFileId: item.driveFileId, reason: scheduledAt ? NOT_IN_FOLDER : BAD_DATE });
        continue;
      }
      try {
        result.scheduled.push(await this.upsert(item, scheduledAt));
      } catch (error) {
        if (!(error instanceof ConflictException)) {
          throw error;
        }
        result.rejected.push({ driveFileId: item.driveFileId, reason: error.message });
      }
    }
    return result;
  }

  async isProcessing(driveFileId: string): Promise<boolean> {
    return (await this.reels.exists({ driveFileId, status: ReelStatus.PROCESSING })) !== null;
  }

  private async upsert(dto: ScheduleReelDto, scheduledAt: Date): Promise<ScheduledReelDocument> {
    try {
      // The status filter protects published and in-flight jobs: for those the upsert tries to insert a
      // second document and the unique index rejects it.
      return await this.reels.findOneAndUpdate(
        { driveFileId: dto.driveFileId, status: { $in: [ReelStatus.PENDING, ReelStatus.FAILED] } },
        {
          $set: {
            fileName: dto.fileName,
            caption: dto.caption,
            scheduledAt,
            status: ReelStatus.PENDING,
            retryCount: 0,
            lockedAt: null,
          },
          // An old container carries the old caption, so the next attempt must build a new one.
          $unset: { igContainerId: 1, errorMessage: 1 },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(NOT_EDITABLE);
      }
      throw error;
    }
  }
}
