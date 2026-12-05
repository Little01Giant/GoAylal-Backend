import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type ScheduledReelDocument = ScheduledReel & Document;

export enum ReelStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  PUBLISHED = 'published',
  FAILED = 'failed',
}

@Schema({ timestamps: true, collection: 'scheduled_reels' })
export class ScheduledReel {
  @Prop({ type: String, required: true, unique: true, index: true })
  driveFileId: string;

  @Prop({ type: String, required: true })
  fileName: string;

  @Prop({ type: String, required: true })
  caption: string;

  /** UTC; input without an offset is read as Asia/Ulaanbaatar time. */
  @Prop({ type: Date, required: true, index: true })
  scheduledAt: Date;

  @Prop({ type: String, required: true, enum: ReelStatus, default: ReelStatus.PENDING, index: true })
  status: ReelStatus;

  @Prop({ type: String })
  igContainerId?: string;

  @Prop({ type: String })
  igMediaId?: string;

  @Prop({ type: String })
  errorMessage?: string;

  @Prop({ type: Number, default: 0 })
  retryCount: number;

  /** Set while a worker owns the job; an old value marks a job orphaned by a restart. */
  @Prop({ type: Date })
  lockedAt?: Date | null;

  @Prop({ type: Date })
  publishedAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export const ScheduledReelSchema = SchemaFactory.createForClass(ScheduledReel);
