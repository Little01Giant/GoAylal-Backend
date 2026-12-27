import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { AdminGuard } from '../admin/guards/admin.guard.js';
import {
  SuggestionsQueryDto,
  TripQuoteDto,
  UpsertNetworkDto,
} from './dto/multi-city.dto.js';
import { MultiCityService } from './multi-city.service.js';
import type {
  TripCity,
  TripQuote,
  TripRoute,
  TripSuggestions,
} from './multi-city.types.js';

const CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=300';

@ApiTags('Multi-city')
@Controller('multi-city')
export class MultiCityController {
  constructor(private readonly multiCityService: MultiCityService) {}

  @Get('cities')
  @Header('Cache-Control', CACHE)
  @ApiOperation({ summary: 'Олон хотын аялалд оруулж болох хотууд' })
  async cities(): Promise<TripCity[]> {
    return this.multiCityService.cities();
  }

  @Get('routes')
  @Header('Cache-Control', CACHE)
  @ApiOperation({ summary: 'Бэлэн маршрутууд ба тэдгээрийн зардал' })
  async routes(): Promise<TripRoute[]> {
    return this.multiCityService.routes();
  }

  @Get('suggestions')
  @Header('Cache-Control', CACHE)
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @ApiOperation({ summary: 'Сонгосон хотуудад нэмж болох хотуудын санал' })
  async suggestions(
    @Query() query: SuggestionsQueryDto,
  ): Promise<TripSuggestions> {
    return this.multiCityService.suggestions(
      query.stops.split(','),
      query.way,
      query.back,
    );
  }

  @Post('quote')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @ApiOperation({
    summary: 'Олон хотын аяллын замын дараалал ба зардлын тооцоо',
  })
  @ApiResponse({ status: 422, description: 'Хотуудыг холбох зам алга.' })
  async quote(@Body() dto: TripQuoteDto): Promise<TripQuote> {
    return this.multiCityService.quote(dto);
  }
}

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(AdminGuard)
@Controller('admin/multi-city')
export class MultiCityAdminController {
  constructor(private readonly multiCityService: MultiCityService) {}

  @Put('network')
  @ApiOperation({
    summary:
      'Хот хоорондын холбоос, хотын шошго, бэлэн маршрутыг нэмэх эсвэл шинэчлэх',
  })
  async upsertNetwork(
    @Body() dto: UpsertNetworkDto,
  ): Promise<{ links: number; tagged: number; routes: number }> {
    return this.multiCityService.upsertNetwork(dto);
  }
}
