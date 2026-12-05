import { MiddlewareConsumer, Module, RequestMethod, type NestModule } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import type { NextFunction, Request, Response } from 'express';
import { AdminModule } from '../admin/admin.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { GoogleDriveService } from './google-drive.service.js';
import { CronSecretGuard } from './guards/cron-secret.guard.js';
import { InstagramPublisherService } from './instagram-publisher.service.js';
import { MediaController } from './media.controller.js';
import { ReelQueueService } from './reel-queue.service.js';
import { ReelsCronController } from './reels-cron.controller.js';
import { ReelsController } from './reels.controller.js';
import { ReelsService } from './reels.service.js';
import { ScheduledReel, ScheduledReelSchema } from './schemas/scheduled-reel.schema.js';

/** Accepts a bare JSON array for bulk scheduling by wrapping it as `{ items }` before validation. */
function wrapBulkArray(req: Request, _res: Response, next: NextFunction): void {
  if (Array.isArray(req.body)) {
    req.body = { items: req.body };
  }
  next();
}

@Module({
  imports: [
    MongooseModule.forFeature([{ name: ScheduledReel.name, schema: ScheduledReelSchema }]),
    AdminModule,
    AuthModule,
  ],
  controllers: [ReelsController, ReelsCronController, MediaController],
  providers: [ReelsService, ReelQueueService, GoogleDriveService, InstagramPublisherService, CronSecretGuard],
})
export class ReelsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(wrapBulkArray).forRoutes({ path: 'api/reels/bulk-schedule', method: RequestMethod.POST });
  }
}
