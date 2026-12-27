import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { LINK_MODES, type LinkMode } from '../multi-city.constants.js';

export type CityLinkDocument = CityLink & Document;

/** One way of travelling from one place to another, one direction, one person. */
@Schema({ timestamps: true, collection: 'city_links' })
export class CityLink {
  @Prop({ required: true, index: true })
  from: string; // destination key, or ORIGIN_KEY

  @Prop({ required: true })
  to: string;

  @Prop({ required: true, type: String, enum: LINK_MODES })
  mode: LinkMode;

  /** One-way price per person in MNT. */
  @Prop({ required: true, min: 1 })
  price: number;

  /** This pair can be travelled without a change. The price is the cheapest fare, which may still connect. */
  @Prop({ default: true })
  direct: boolean;

  /** The price was not read for this direction (the opposite one was), so it is approximate. */
  @Prop({ default: false })
  estimated: boolean;

  /** YYYY-MM-DD the price was last checked. */
  @Prop({ required: true })
  checkedAt: string;

  /** Page the price came from; internal, never sent to the client. */
  @Prop({ required: false })
  sourceUrl?: string;
}

export const CityLinkSchema = SchemaFactory.createForClass(CityLink);

CityLinkSchema.index({ from: 1, to: 1, mode: 1 }, { unique: true });
