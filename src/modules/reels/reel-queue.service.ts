import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { InstagramPublisherService } from './instagram-publisher.service.js';
import { MAX_RETRIES, STALE_LOCK_MS } from './reels.constants.js';
import { ReelStatus, ScheduledReel, type ScheduledReelDocument } from './schemas/scheduled-reel.schema.js';

interface PublishResult {
  /** Absent when Meta reports the container as already published and the media id was lost. */
  readonly igMediaId?: string;
}

/** The worker lost its lock (another run took the job over), so it must not touch the job again. */
class LockLostError extends Error {}

@Injectable()
export class ReelQueueService {
  private readonly logger = new Logger(ReelQueueService.name);
  private running = false;

  constructor(
    @InjectModel(ScheduledReel.name) private readonly reels: Model<ScheduledReelDocument>,
    private readonly publisher: InstagramPublisherService,
  ) {}

  /** Publishes due Reels one at a time. A trigger that arrives while a run is active does nothing. */
  async processQueue(): Promise<void> {
    if (this.running) {
      this.logger.log('Queue is already running; trigger ignored');
      return;
    }
    this.running = true;
    try {
      // Each job gets one attempt per run, so a failure is retried by a later trigger, not immediately.
      const attempted: Types.ObjectId[] = [];
      for (let job = await this.claimNext(attempted); job; job = await this.claimNext(attempted)) {
        attempted.push(job._id as Types.ObjectId);
        await this.processJob(job);
      }
    } finally {
      this.running = false;
    }
  }

  /** Atomically locks the oldest due job, or one orphaned in `processing` by a restart. */
  private async claimNext(exclude: Types.ObjectId[]): Promise<ScheduledReelDocument | null> {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_LOCK_MS);
    // A recovered job counts as a failed attempt, so one that keeps killing the server cannot loop forever.
    const recovered = await this.reels.findOneAndUpdate(
      { _id: { $nin: exclude }, status: ReelStatus.PROCESSING, lockedAt: { $lt: staleBefore } },
      { $set: { lockedAt: now }, $inc: { retryCount: 1 } },
      { returnDocument: 'after', sort: { scheduledAt: 1 } },
    );
    if (recovered) {
      this.logger.warn(`Recovering stale job ${recovered.fileName}`);
      return recovered;
    }
    return this.reels.findOneAndUpdate(
      { _id: { $nin: exclude }, status: ReelStatus.PENDING, scheduledAt: { $lte: now }, retryCount: { $lt: MAX_RETRIES } },
      { $set: { status: ReelStatus.PROCESSING, lockedAt: now } },
      { returnDocument: 'after', sort: { scheduledAt: 1 } },
    );
  }

  private async processJob(job: ScheduledReelDocument): Promise<void> {
    try {
      const result = await this.publish(job);
      await this.markPublished(job, result);
    } catch (error) {
      if (error instanceof LockLostError) {
        this.logger.warn(error.message);
        return;
      }
      await this.handleFailure(job, error instanceof Error ? error.message : String(error));
    }
  }

  private async publish(job: ScheduledReelDocument): Promise<PublishResult> {
    // An earlier attempt may have got further than the database knows; ask Meta before creating anything,
    // otherwise a restart right after publishing would post the same Reel twice.
    let containerId = job.igContainerId;
    if (containerId) {
      const { statusCode } = await this.publisher.getContainerStatus(containerId);
      if (statusCode === 'PUBLISHED') {
        return {};
      }
      if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
        containerId = undefined;
      }
    }
    if (job.retryCount >= MAX_RETRIES) {
      throw new Error(job.errorMessage ?? 'Publishing was interrupted too many times');
    }
    if (!containerId) {
      containerId = await this.publisher.createContainer(job.driveFileId, job.caption);
      job.igContainerId = containerId;
      await this.holdLock(job, { igContainerId: containerId });
    }
    await this.publisher.waitUntilFinished(containerId);
    await this.holdLock(job);
    return { igMediaId: await this.publisher.publishContainer(containerId) };
  }

  /** Renews the lock (saving `changes` with it), proving this worker still owns the job. */
  private async holdLock(job: ScheduledReelDocument, changes: { igContainerId?: string } = {}): Promise<void> {
    const lockedAt = new Date();
    const result = await this.reels.updateOne(
      { _id: job._id, status: ReelStatus.PROCESSING, lockedAt: job.lockedAt },
      { $set: { ...changes, lockedAt } },
    );
    if (result.matchedCount === 0) {
      throw new LockLostError(`Lock on ${job.fileName} was taken over; leaving it alone`);
    }
    job.lockedAt = lockedAt;
  }

  private async markPublished(job: ScheduledReelDocument, result: PublishResult): Promise<void> {
    await this.reels.updateOne(
      { _id: job._id, lockedAt: job.lockedAt },
      {
        $set: { status: ReelStatus.PUBLISHED, publishedAt: new Date(), lockedAt: null, ...result },
        $unset: { errorMessage: 1 },
      },
    );
    this.logger.log(`Published ${job.fileName}${result.igMediaId ? ` as ${result.igMediaId}` : ''}`);
  }

  private async handleFailure(job: ScheduledReelDocument, message: string): Promise<void> {
    // The publish call can succeed on Meta's side while its response is lost.
    if (job.igContainerId) {
      const status = await this.publisher.getContainerStatus(job.igContainerId).catch(() => null);
      if (status?.statusCode === 'PUBLISHED') {
        await this.markPublished(job, {});
        return;
      }
    }
    // A recovered job was already counted when it was claimed, hence the cap.
    const retryCount = Math.min(job.retryCount + 1, MAX_RETRIES);
    await this.reels.updateOne(
      { _id: job._id, lockedAt: job.lockedAt },
      {
        $set: {
          retryCount,
          errorMessage: message,
          status: retryCount < MAX_RETRIES ? ReelStatus.PENDING : ReelStatus.FAILED,
          lockedAt: null,
        },
      },
    );
    this.logger.error(`Publishing ${job.fileName} failed (attempt ${retryCount}/${MAX_RETRIES}): ${message}`);
  }
}
