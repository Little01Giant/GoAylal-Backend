import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import type { SeedTravelTips } from '../destination-city.types.js';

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

/** What a city is good for, used to suggest pairs in a multi-city trip. */
export const CITY_TAGS = ['beach', 'island', 'mega', 'shopping', 'nightlife'] as const;
export type CityTag = (typeof CITY_TAGS)[number];

export const SHOP_KINDS = ['mall', 'outlet', 'local'] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];

/** A shop photo and where it came from. */
export class DestinationShopImage {
  @Prop({ required: true }) url: string;
  /** The page the photo came from; linked from the photo. */
  @Prop({ required: true }) page: string;
  /** Only for freely licensed photos. */
  @Prop() license?: string;
  /** Author, or the source site's name. */
  @Prop({ required: true }) credit: string;
}

export class DestinationShop {
  @Prop({ required: true }) name: string;
  /** Name in the local script, to show a driver or search a local map. */
  @Prop({ required: false }) localName?: string;
  @Prop({ required: true, type: String, enum: SHOP_KINDS }) kind: ShopKind;
  @Prop({ required: true }) area: string;
  @Prop({ required: true }) description: string;
  @Prop({ type: [Object], default: undefined }) images?: DestinationShopImage[];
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

  /** The same spend for the generous (Хангалттай) level: sit-down meals, desserts, more drinks. */
  @Prop({ required: false, min: 0 })
  dailyFoodCostPlentiful?: number;

  /** Top nightlife venues of the city (information only, never part of the trip cost). */
  @Prop({ type: [Object], default: undefined })
  clubs?: DestinationClub[];

  /** Malls, outlets and local clothing places (information only, never part of the trip cost). */
  @Prop({ type: [Object], default: undefined })
  shops?: DestinationShop[];

  /** Set by the multi-city network import. */
  @Prop({ type: [String], enum: CITY_TAGS, default: undefined })
  tags?: CityTag[];

  /** Seasonal packing advice and local rules (information only). */
  @Prop({ type: Object })
  travelTips?: SeedTravelTips;
}

export const DestinationSchema = SchemaFactory.createForClass(Destination);
