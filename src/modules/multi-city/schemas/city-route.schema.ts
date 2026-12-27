import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type CityRouteDocument = CityRoute & Document;

export class CityRouteStop {
  @Prop({ required: true }) key: string;
  @Prop({ required: true, min: 1 }) nights: number;
}

/** A ready-made combination of cities offered before the visitor picks any. Its cost is worked out on request. */
@Schema({ timestamps: true, collection: 'city_routes' })
export class CityRoute {
  @Prop({ required: true, unique: true })
  key: string;

  /** Position on the page, 1 first. */
  @Prop({ required: true })
  rank: number;

  @Prop({ type: [Object], required: true })
  stops: CityRouteStop[];

  /** Up to three sights of the route, in words a traveller knows them by. */
  @Prop({ type: [String], default: [] })
  highlights: string[];
}

export const CityRouteSchema = SchemaFactory.createForClass(CityRoute);
