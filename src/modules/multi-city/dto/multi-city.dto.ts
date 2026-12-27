import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  CITY_TAGS,
  type CityTag,
} from '../../destinations/schemas/destination.schema.js';
import {
  HOTEL_LEVELS,
  LINK_MODES,
  WAY,
  MAX_LINKS_PER_IMPORT,
  MAX_NIGHTS_PER_STOP,
  MAX_STOPS,
  MAX_TRAVELERS,
  type HotelLevel,
  type LinkMode,
} from '../multi-city.constants.js';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_LIST = /^[a-z0-9-]+(?:,[a-z0-9-]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HTTP_URL = /^https?:\/\/\S+$/;
const FOOD_LEVELS = ['average', 'plentiful'] as const;

export class TripStopDto {
  @ApiProperty({ example: 'bangkok' })
  @IsString()
  @MaxLength(64)
  @Matches(SLUG)
  key: string;

  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(1)
  @Max(MAX_NIGHTS_PER_STOP)
  nights: number;

  @ApiProperty({ enum: HOTEL_LEVELS, required: false })
  @IsOptional()
  @IsIn(HOTEL_LEVELS)
  hotelLevel?: HotelLevel;

  @ApiProperty({
    enum: LINK_MODES,
    required: false,
    description: 'Өмнөх хотоос шууд ирэх арга. Байхгүй бол хамгийн хямд зам',
  })
  @IsOptional()
  @IsIn(LINK_MODES)
  mode?: LinkMode;

  @ApiProperty({
    type: [String],
    required: false,
    description:
      'Сонгосон үзвэрүүдийн id. Байхгүй бол алдартайгаас нь автоматаар',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  sights?: string[];
}

export class TripQuoteDto {
  @ApiProperty({ type: [TripStopDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_STOPS)
  @ValidateNested({ each: true })
  @Type(() => TripStopDto)
  stops: TripStopDto[];

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  @Max(MAX_TRAVELERS)
  travelers: number;

  @ApiProperty({ enum: HOTEL_LEVELS, required: false })
  @IsOptional()
  @IsIn(HOTEL_LEVELS)
  hotelLevel?: HotelLevel;

  @ApiProperty({ enum: FOOD_LEVELS, required: false })
  @IsOptional()
  @IsIn(FOOD_LEVELS)
  foodLevel?: (typeof FOOD_LEVELS)[number];

  @ApiProperty({
    required: false,
    description: 'true: хотуудыг сонгосон дарааллаар нь аялна',
  })
  @IsOptional()
  @IsBoolean()
  keepOrder?: boolean;

  @ApiProperty({
    required: false,
    example: 'overland:beijing',
    description:
      'Монголоос очих тасалбар (төрөл:хот). Байхгүй бол хамгийн хямд нь',
  })
  @IsOptional()
  @MaxLength(80)
  @Matches(WAY)
  way?: string;

  @ApiProperty({ required: false, example: 'flight:shanghai' })
  @IsOptional()
  @MaxLength(80)
  @Matches(WAY)
  back?: string;
}

export class SuggestionsQueryDto {
  @ApiProperty({
    example: 'bangkok,pattaya',
    description: 'Сонгосон хотууд, сонгосон дарааллаар',
  })
  @IsString()
  @MaxLength(300)
  @Matches(SLUG_LIST)
  stops: string;

  @ApiProperty({ required: false, example: 'overland:beijing' })
  @IsOptional()
  @MaxLength(80)
  @Matches(WAY)
  way?: string;

  @ApiProperty({ required: false, example: 'flight:shanghai' })
  @IsOptional()
  @MaxLength(80)
  @Matches(WAY)
  back?: string;
}

export class CityLinkDto {
  @IsString()
  @MaxLength(64)
  @Matches(SLUG)
  from: string;

  @IsString()
  @MaxLength(64)
  @Matches(SLUG)
  to: string;

  @IsIn(LINK_MODES)
  mode: LinkMode;

  @IsInt()
  @Min(1)
  @Max(100_000_000)
  price: number;

  @IsBoolean()
  direct: boolean;

  @IsOptional()
  @IsBoolean()
  estimated?: boolean;

  @Matches(DATE, { message: 'checkedAt нь YYYY-MM-DD хэлбэртэй байх ёстой' })
  checkedAt: string;

  @IsOptional()
  @Matches(HTTP_URL)
  @MaxLength(600)
  sourceUrl?: string;
}

export class CityTagsDto {
  @IsString()
  @MaxLength(64)
  @Matches(SLUG)
  key: string;

  @IsArray()
  @ArrayMaxSize(CITY_TAGS.length)
  @IsIn(CITY_TAGS, { each: true })
  tags: CityTag[];
}

export class CityRouteDto {
  @IsString()
  @MaxLength(64)
  @Matches(SLUG)
  key: string;

  @IsInt()
  @Min(1)
  @Max(1000)
  rank: number;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(MAX_STOPS)
  @ArrayUnique((stop: TripStopDto) => stop.key)
  @ValidateNested({ each: true })
  @Type(() => TripStopDto)
  stops: TripStopDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  highlights?: string[];
}

export class UpsertNetworkDto {
  @ApiProperty({ type: [CityLinkDto] })
  @IsArray()
  @ArrayMaxSize(MAX_LINKS_PER_IMPORT)
  @ValidateNested({ each: true })
  @Type(() => CityLinkDto)
  links: CityLinkDto[];

  @ApiProperty({ type: [CityTagsDto], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CityTagsDto)
  tags?: CityTagsDto[];

  @ApiProperty({ type: [CityRouteDto], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CityRouteDto)
  routes?: CityRouteDto[];
}
