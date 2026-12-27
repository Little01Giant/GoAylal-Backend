import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AdminGuard } from '../admin/guards/admin.guard.js';
import { AuthModule } from '../auth/auth.module.js';
import {
  Attraction,
  AttractionSchema,
} from '../destinations/schemas/attraction.schema.js';
import {
  Destination,
  DestinationSchema,
} from '../destinations/schemas/destination.schema.js';
import { Hotel, HotelSchema } from '../destinations/schemas/hotel.schema.js';
import {
  MultiCityAdminController,
  MultiCityController,
} from './multi-city.controller.js';
import { MultiCityService } from './multi-city.service.js';
import { CityLink, CityLinkSchema } from './schemas/city-link.schema.js';
import { CityRoute, CityRouteSchema } from './schemas/city-route.schema.js';

import {
  Transport,
  TransportSchema,
} from '../destinations/schemas/transport.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CityLink.name, schema: CityLinkSchema },
      { name: CityRoute.name, schema: CityRouteSchema },
      { name: Destination.name, schema: DestinationSchema },
      { name: Hotel.name, schema: HotelSchema },
      { name: Attraction.name, schema: AttractionSchema },
      { name: Transport.name, schema: TransportSchema },
    ]),
    AuthModule,
  ],
  controllers: [MultiCityController, MultiCityAdminController],
  providers: [MultiCityService, AdminGuard],
})
export class MultiCityModule {}
