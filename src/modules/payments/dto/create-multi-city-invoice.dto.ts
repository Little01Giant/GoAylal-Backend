import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsObject,
  IsOptional,
  Matches,
} from 'class-validator';
import { MIN_PAID_CITIES } from '../multi-city-access.js';

/** The price is the server's; the client only says which cities the trip goes to. */
export class CreateMultiCityInvoiceDto {
  @ApiProperty({ type: [String], example: ['beijing', 'shanghai'] })
  @IsArray()
  @ArrayMinSize(MIN_PAID_CITIES)
  @ArrayMaxSize(12)
  @Matches(/^[a-z0-9-]{1,64}$/, { each: true })
  cities: string[];

  /** The cities whose attractions are added to the trip; each costs more. */
  @ApiPropertyOptional({ type: [String], example: ['beijing'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(/^[a-z0-9-]{1,64}$/, { each: true })
  sights?: string[];

  /** What the profile shows of the trip; informational only, the price never depends on it. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  plan?: Record<string, unknown>;
}
