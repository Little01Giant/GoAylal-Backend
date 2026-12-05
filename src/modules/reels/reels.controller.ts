import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../admin/guards/admin.guard.js';
import { BulkScheduleReelsDto, ScheduleReelDto } from './dto/schedule-reel.dto.js';
import { ReelsService, type BulkScheduleResult, type DriveFileWithSchedule } from './reels.service.js';
import type { ScheduledReelDocument } from './schemas/scheduled-reel.schema.js';

@ApiTags('Reels')
@ApiBearerAuth()
@UseGuards(AdminGuard)
@Controller('api/reels')
export class ReelsController {
  constructor(private readonly reelsService: ReelsService) {}

  @Get('drive-files')
  @ApiOperation({ summary: 'Drive хавтсан дахь Reel-үүд ба тэдгээрийн хуваарь' })
  @ApiResponse({ status: 200, description: 'Файлын жагсаалт' })
  async driveFiles(): Promise<DriveFileWithSchedule[]> {
    return this.reelsService.listDriveFiles();
  }

  @Post('schedule')
  @HttpCode(200)
  @ApiOperation({ summary: 'Нэг Reel товлох эсвэл хуваарийг шинэчлэх' })
  @ApiResponse({ status: 200, description: 'Товлогдлоо' })
  async schedule(@Body() dto: ScheduleReelDto): Promise<ScheduledReelDocument> {
    return this.reelsService.schedule(dto);
  }

  @Post('bulk-schedule')
  @HttpCode(200)
  @ApiOperation({ summary: 'Олон Reel нэг дор товлох ({ items: [...] } эсвэл шууд массив)' })
  @ApiResponse({ status: 200, description: 'Товлогдсон ба татгалзсан мөрүүд' })
  async bulkSchedule(@Body() dto: BulkScheduleReelsDto): Promise<BulkScheduleResult> {
    return this.reelsService.bulkSchedule(dto.items);
  }
}
