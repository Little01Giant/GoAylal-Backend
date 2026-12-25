import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiQuery } from '@nestjs/swagger';
import { DestinationsService, type SuggestedTripItem } from './destinations.service.js';
import type { Destination } from './schemas/destination.schema.js';
import type { CitySeasons, PublicDestinationCity, SeedDestinationCity } from './destination-city.types.js';

/**
 * City data changes only when an admin edits it, so browsers keep it for a minute and a CDN for five.
 * A price edit therefore reaches every visitor within five minutes.
 */
const CITY_DATA_CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=300';

@ApiTags('Destinations')
@Controller('destinations')
export class DestinationsController {
  constructor(private readonly destinationsService: DestinationsService) {}

  @Get()
  @Header('Cache-Control', CITY_DATA_CACHE)
  @ApiOperation({ summary: 'Бүх аяллын чиглэлүүдийн жагсаалт авах' })
  @ApiQuery({ name: 'countryKey', required: false, description: 'Улсын түлхүүр үг (жишээ: china)' })
  @ApiQuery({ name: 'popular', required: false, description: 'Онцлох чиглэлээр шүүх' })
  @ApiResponse({ status: 200, description: 'Аяллын чиглэлүүдийн жагсаалт амжилттай буцлаа.' })
  async getDestinations(
    @Query('countryKey') countryKey?: string,
    @Query('popular') popular?: string,
  ): Promise<Destination[] | SeedDestinationCity[]> {
    const isPopular = popular !== undefined ? popular === 'true' : undefined;
    return this.destinationsService.findAll({ countryKey, popular: isPopular });
  }

  @Get('suggested-trips')
  @Header('Cache-Control', CITY_DATA_CACHE)
  @ApiOperation({ summary: 'Бэлэн аяллын хөтөлбөрүүдийн жагсаалт авах' })
  @ApiResponse({ status: 200, description: 'Бэлэн аяллуудын жагсаалт амжилттай буцлаа.' })
  async getSuggestedTrips(): Promise<SuggestedTripItem[]> {
    return this.destinationsService.getSuggestedTrips();
  }

  @Get('seasons')
  @Header('Cache-Control', CITY_DATA_CACHE)
  @ApiOperation({ summary: 'Бүх хотын улирлын цаг агаар, бэлтгэлийн мэдээлэл' })
  async getSeasons(): Promise<CitySeasons[]> {
    return this.destinationsService.findSeasons();
  }

  @Get(':key')
  @Header('Cache-Control', CITY_DATA_CACHE)
  @ApiOperation({ summary: 'Нэг хотын бүрэн өгөгдөл (үзвэр, буудал, тээвэр) авах' })
  @ApiParam({ name: 'key', description: 'Хотын түлхүүр код (жишээ: beijing)' })
  @ApiResponse({ status: 200, description: 'Хотын дэлгэрэнгүй өгөгдөл амжилттай буцлаа.' })
  @ApiResponse({ status: 404, description: 'Аяллын чиглэл олдсонгүй.' })
  async getDestinationByKey(@Param('key') key: string): Promise<PublicDestinationCity> {
    return this.destinationsService.findByKey(key);
  }
}
