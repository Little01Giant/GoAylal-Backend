import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsNotEmpty, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { DRIVE_FILE_ID_PATTERN, MAX_BULK_ITEMS, MAX_CAPTION_LENGTH } from '../reels.constants.js';

export class ScheduleReelDto {
  @ApiProperty({ example: '1AbCdEfGhIjKlMnOpQrStUvWxYz' })
  @Matches(DRIVE_FILE_ID_PATTERN, { message: 'driveFileId буруу байна.' })
  driveFileId: string;

  @ApiProperty({ example: 'tokyo.mp4' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName: string;

  @ApiProperty({ maxLength: MAX_CAPTION_LENGTH })
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_CAPTION_LENGTH)
  caption: string;

  @ApiProperty({ example: '2026-12-06T19:00', description: 'Улаанбаатарын цаг (UTC+8), эсвэл offset-той ISO 8601' })
  @IsString()
  @IsNotEmpty()
  scheduledAt: string;
}

export class BulkScheduleReelsDto {
  @ApiProperty({ type: [ScheduleReelDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ScheduleReelDto)
  items: ScheduleReelDto[];
}
