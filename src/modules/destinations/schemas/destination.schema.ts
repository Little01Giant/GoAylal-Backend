import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type DestinationDocument = Destination & Document;

export class DestinationClub {
  @Prop({ required: true }) name: string;
  /** Short kind, e.g. 'Хип-хоп клуб', 'Руфтоп бар'. */
  @Prop({ required: true }) kind: string;
  /** Neighbourhood or street the club is in. */
  @Prop({ required: true }) area: string;
  @Prop({ required: true }) description: string;
  @Prop({ required: false }) imageUrl?: string;
  /** Page the facts and the photo were taken from; internal, never sent to the client. */
  @Prop({ required: false }) sourceUrl?: string;
}

@Schema({ timestamps: true, collection: 'destinations' })
export class Destination {
  @Prop({ required: true, unique: true })
  key: string; // e.g. 'beijing', 'tokyo', 'khuvsgul'

  @Prop({ required: true })
  name: string; // 'Бээжин хот'

  @Prop({ required: true })
  country: string; // 'Хятад'

  @Prop({ required: true, index: true })
  countryKey: string; // 'china'

  @Prop({ required: true })
  flag: string; // '🇨🇳'

  @Prop({ required: true })
  tag: string; // 'Түүх соёл, дэлгүүр'

  @Prop({ required: false })
  description?: string;

  @Prop({ required: false })
  imageUrl?: string;

  @Prop({ default: false, index: true })
  popular: boolean;

  /** Average (Дундаж) food, snacks and drinks spend per person per day, in MNT. Absent until researched. */
  @Prop({ required: false, min: 0 })
  dailyFoodCost?: number;

  /** The same spend for the generous (Элбэг их) level: sit-down meals, desserts, more drinks. */
  @Prop({ required: false, min: 0 })
  dailyFoodCostPlentiful?: number;

  /** Top nightlife venues of the city (information only, never part of the trip cost). */
  @Prop({ type: [Object], default: undefined })
  clubs?: DestinationClub[];
}

export const DestinationSchema = SchemaFactory.createForClass(Destination);
