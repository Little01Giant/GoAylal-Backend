import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { AttractionCategory } from '../../destinations/schemas/attraction.schema.js';
import { SHOP_KINDS, type ShopKind } from '../../destinations/schemas/destination.schema.js';
import { TransportType } from '../../destinations/schemas/transport.schema.js';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_MESSAGE = 'зөвхөн жижиг латин үсэг, тоо, зураас агуулна';
const HTTP_URL = /^https?:\/\/\S+$/;
const URL_MESSAGE = 'http(s) холбоос байх ёстой';
const CATEGORIES = Object.values(AttractionCategory);
const TRANSPORT_TYPES = Object.values(TransportType);

export class UpsertAttractionDto {
  @ApiProperty({ required: false, description: 'Үнийг авсан Trip.com хуудас (дотоод, үнэ шинэчлэхэд)' })
  @IsOptional()
  @IsString()
  @Matches(HTTP_URL, { message: `sourceUrl ${URL_MESSAGE}` })
  @MaxLength(600)
  sourceUrl?: string;

  @ApiProperty({ required: false, example: '2026-10-23', description: 'Үнийг сүүлд шалгасан огноо (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'priceCheckedAt нь YYYY-MM-DD хэлбэртэй байх ёстой' })
  priceCheckedAt?: string;

  @ApiProperty({ example: 'sh-att-01', description: 'Үзвэрийн тогтмол код (өөрчлөхгүй)' })
  @IsString()
  @MaxLength(64)
  @Matches(SLUG, { message: `id ${SLUG_MESSAGE}` })
  id: string;

  @ApiProperty({ example: 1, description: 'Алдартай байдлын дараалал (1 = эхний). Эхний 10 нь анхдагчаар сонгогдоно.' })
  @IsInt()
  @Min(1)
  rank: number;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  nameEn?: string;

  @ApiProperty({ enum: CATEGORIES })
  @IsIn(CATEGORIES)
  category: string;

  @ApiProperty({ example: 'Pudong, Shanghai' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  region: string;

  @ApiProperty({ example: 0, description: '1 өдрийн насанд хүрэгчийн тасалбар (MNT). Үнэгүй бол 0.' })
  @IsNumber()
  @Min(0)
  estimatedCost: number;

  @ApiProperty({ example: 2 })
  @IsNumber()
  @Min(0.25)
  @Max(48)
  estimatedHours: number;

  @ApiProperty()
  @IsString()
  @Matches(HTTP_URL, { message: `imageUrl ${URL_MESSAGE}` })
  @MaxLength(500)
  imageUrl: string;

  @ApiProperty({ type: [String], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(HTTP_URL, { each: true, message: `images ${URL_MESSAGE}` })
  images?: string[];

  @ApiProperty({ example: 4.7 })
  @IsNumber()
  @Min(0)
  @Max(5)
  rating: number;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  highlights: string[];

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  description: string;
}

export class UpsertHotelDto {
  @ApiProperty({ required: false, description: 'Үнийг авсан Trip.com хуудас (дотоод, үнэ шинэчлэхэд)' })
  @IsOptional()
  @IsString()
  @Matches(HTTP_URL, { message: `sourceUrl ${URL_MESSAGE}` })
  @MaxLength(600)
  sourceUrl?: string;

  @ApiProperty({ required: false, example: '2026-10-23', description: 'Үнийг сүүлд шалгасан огноо (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'priceCheckedAt нь YYYY-MM-DD хэлбэртэй байх ёстой' })
  priceCheckedAt?: string;

  @ApiProperty({ example: 'hotel-sh-level-1' })
  @IsString()
  @MaxLength(64)
  @Matches(SLUG, { message: `id ${SLUG_MESSAGE}` })
  id: string;

  @ApiProperty({ example: 'Хямд буудал (Төсөвт 2 од)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  @Max(5)
  starRating: number;

  @ApiProperty({ example: 100000, description: '1 өрөө, 1 шөнө (MNT)' })
  @IsNumber()
  @Min(0)
  pricePerNight: number;

  @ApiProperty()
  @IsString()
  @Matches(HTTP_URL, { message: `imageUrl ${URL_MESSAGE}` })
  @MaxLength(500)
  imageUrl: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  locationDesc: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  amenities: string[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  badge?: string;
}

export class UpsertTransportDto {
  @ApiProperty({ required: false, description: 'Үнийг авсан Trip.com хуудас (дотоод, үнэ шинэчлэхэд)' })
  @IsOptional()
  @IsString()
  @Matches(HTTP_URL, { message: `sourceUrl ${URL_MESSAGE}` })
  @MaxLength(600)
  sourceUrl?: string;

  @ApiProperty({ required: false, example: '2026-10-23', description: 'Үнийг сүүлд шалгасан огноо (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'priceCheckedAt нь YYYY-MM-DD хэлбэртэй байх ёстой' })
  priceCheckedAt?: string;

  @ApiProperty({ example: 'tr-sh-flight' })
  @IsString()
  @MaxLength(64)
  @Matches(SLUG, { message: `id ${SLUG_MESSAGE}` })
  id: string;

  @ApiProperty({ enum: TRANSPORT_TYPES })
  @IsIn(TRANSPORT_TYPES)
  type: 'flight' | 'combined' | 'overland';

  @ApiProperty({ example: 'Дан нислэг' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiProperty({ example: '3 цаг 45 минут' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  durationText: string;

  @ApiProperty({ example: 1024200, description: '1 хүний 2 талын зардал (MNT)' })
  @IsNumber()
  @Min(0)
  pricePerPerson: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  badge?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  provider?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  departureFrom?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  arrivalAt?: string;

  @ApiProperty({ type: [String], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  features?: string[];
}

/**
 * Body of `PUT /admin/destinations/:key`: one whole city. The city key comes from the URL.
 * Rows are matched by their `id`; rows not listed are left as they are.
 */
export class UpsertClubDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @ApiProperty({ example: 'Хип-хоп клуб' }) @IsString() @IsNotEmpty() @MaxLength(80) kind: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) area: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(600) description: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @Matches(HTTP_URL, { message: `imageUrl ${URL_MESSAGE}` }) @MaxLength(800) imageUrl?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @Matches(HTTP_URL, { message: `sourceUrl ${URL_MESSAGE}` }) @MaxLength(800) sourceUrl?: string;
}

export class UpsertTravelSeasonDto {
  @ApiProperty({ example: 'Өвөл' }) @IsString() @IsNotEmpty() @MaxLength(40) name: string;
  @ApiProperty({ example: [12, 1, 2] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @IsInt({ each: true }) @Min(1, { each: true }) @Max(12, { each: true }) months: number[];
  @ApiProperty() @IsNumber() @Min(-60) @Max(60) high: number;
  @ApiProperty() @IsNumber() @Min(-60) @Max(60) low: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(31) wetDays?: number;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) summary: string;
  @ApiProperty() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(200, { each: true }) wear: string[];
  @ApiProperty() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(200, { each: true }) pack: string[];
  @ApiProperty() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(200, { each: true }) cautions: string[];
}

export class UpsertTravelSourceDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) label: string;
  @ApiProperty() @IsString() @Matches(HTTP_URL, { message: `url ${URL_MESSAGE}` }) @MaxLength(800) url: string;
}

export class UpsertTravelTipsDto {
  @ApiProperty({ type: [UpsertTravelSeasonDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => UpsertTravelSeasonDto) seasons: UpsertTravelSeasonDto[];
  @ApiProperty() @IsArray() @ArrayMaxSize(15) @IsString({ each: true }) @MaxLength(200, { each: true }) rules: string[];
  @ApiProperty({ type: [UpsertTravelSourceDto] }) @IsArray() @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => UpsertTravelSourceDto) sources: UpsertTravelSourceDto[];
  @ApiProperty({ example: '2026-12-25' }) @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) checkedAt: string;
}

export class UpsertShopImageDto {
  @ApiProperty() @IsString() @Matches(HTTP_URL, { message: `url ${URL_MESSAGE}` }) @MaxLength(800) url: string;
  @ApiProperty() @IsString() @Matches(HTTP_URL, { message: `page ${URL_MESSAGE}` }) @MaxLength(800) page: string;
  @ApiProperty({ example: 'CC BY-SA 4.0', required: false }) @IsOptional() @IsString() @MaxLength(80) license?: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) credit: string;
}

export class UpsertShopDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(120) localName?: string;
  @ApiProperty({ enum: SHOP_KINDS }) @IsIn([...SHOP_KINDS]) kind: ShopKind;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(160) area: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(600) description: string;
  @ApiProperty({ type: [UpsertShopImageDto], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => UpsertShopImageDto)
  images?: UpsertShopImageDto[];
}

export class UpsertDestinationDto {
  @ApiProperty({ example: 'Шанхай' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiProperty({ example: 'Хятад' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  country: string;

  @ApiProperty({ example: 'china' })
  @IsString()
  @MaxLength(64)
  @Matches(SLUG, { message: `countryKey ${SLUG_MESSAGE}` })
  countryKey: string;

  @ApiProperty({ example: '🇨🇳' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  flag: string;

  @ApiProperty({ example: 'Орчин үе, Диснейлэнд & Хуанпу гол' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  tag: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiProperty({ required: false, example: 120000, description: 'Дундаж түвшний хоол унд, ойр зуурын зүйл, ундааны 1 хүний өдрийн зардал (MNT)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(5_000_000)
  dailyFoodCost?: number;

  @ApiProperty({ required: false, example: 200000, description: 'Хангалттай түвшний 1 хүний өдрийн хоол унд, ойр зуурын зардал (MNT)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(5_000_000)
  dailyFoodCostPlentiful?: number;

  @ApiProperty({ type: [UpsertClubDto], required: false, description: 'Хотын шилдэг клубууд (мэдээллийн зорилготой)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => UpsertClubDto)
  clubs?: UpsertClubDto[];

  @ApiProperty({ type: [UpsertShopDto], required: false, description: 'Mall, outlet, local хувцасны газар (мэдээллийн зорилготой)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => UpsertShopDto)
  shops?: UpsertShopDto[];

  @ApiProperty({ type: UpsertTravelTipsDto, required: false, description: 'Улирлын бэлтгэл, орон нутгийн дүрэм (мэдээллийн зорилготой)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => UpsertTravelTipsDto)
  travelTips?: UpsertTravelTipsDto;

  @ApiProperty({ required: false, description: 'Онцлох чиглэл эсэх. Өгөхгүй бол шинэ хотыг онцлох болгоно.' })
  @IsOptional()
  @IsBoolean()
  popular?: boolean;

  @ApiProperty({ type: [UpsertAttractionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => UpsertAttractionDto)
  attractions: UpsertAttractionDto[];

  @ApiProperty({ type: [UpsertHotelDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => UpsertHotelDto)
  hotels: UpsertHotelDto[];

  @ApiProperty({ type: [UpsertTransportDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => UpsertTransportDto)
  transports: UpsertTransportDto[];
}
