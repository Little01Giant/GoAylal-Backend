import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { APP_COUNTRIES, type AppCountry } from '../apps-access.js';

/** The price is the server's; the client only says which country's guides it wants. */
export class CreateAppsInvoiceDto {
  @ApiProperty({ enum: Object.keys(APP_COUNTRIES), example: 'japan' })
  @IsIn(Object.keys(APP_COUNTRIES))
  country: AppCountry;
}
