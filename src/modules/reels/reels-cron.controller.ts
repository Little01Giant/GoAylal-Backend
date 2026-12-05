import { Controller, Logger, Post, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CronSecretGuard } from './guards/cron-secret.guard.js';
import { ReelQueueService } from './reel-queue.service.js';

@ApiTags('Reels')
@ApiBearerAuth()
@UseGuards(CronSecretGuard)
@Controller('api/cron')
export class ReelsCronController {
  private readonly logger = new Logger(ReelsCronController.name);

  constructor(private readonly queue: ReelQueueService) {}

  /** Answers before any work starts: the cron service gives up after 30 s and Meta can take longer. */
  @Post('publish-reels')
  @ApiOperation({ summary: 'Хугацаа болсон Reel-үүдийг ар талд нийтэлж эхлэх' })
  @ApiResponse({ status: 202, description: 'Дараалал эхэллээ' })
  publishReels(@Res() res: Response): void {
    res.status(202).json({ ok: true, message: 'Queue triggered' });
    void this.queue.processQueue().catch((error: unknown) => {
      this.logger.error(`Reel queue crashed: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
}
