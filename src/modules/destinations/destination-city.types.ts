export interface SeedAttraction {
  rank?: number;
  id: string;
  name: string;
  nameEn?: string;
  category: string;
  region?: string;
  estimatedCost: number;
  estimatedHours: number;
  imageUrl: string;
  images?: string[];
  rating: number;
  highlights: string[];
  description: string;
  /** Trip.com page the price was read from; kept internal so prices can be refreshed later. */
  sourceUrl?: string;
  /** YYYY-MM-DD the price was last checked on sourceUrl. */
  priceCheckedAt?: string;
}

export interface SeedHotel {
  id: string;
  name: string;
  starRating: number;
  pricePerNight: number;
  imageUrl: string;
  locationDesc: string;
  amenities: string[];
  badge?: string;
  sourceUrl?: string;
  priceCheckedAt?: string;
}

export interface SeedTransport {
  id: string;
  type: 'flight' | 'combined' | 'overland';
  title: string;
  durationText: string;
  pricePerPerson: number;
  description?: string;
  badge?: string;
  provider?: string;
  departureFrom?: string;
  arrivalAt?: string;
  features?: string[];
  sourceUrl?: string;
  priceCheckedAt?: string;
}

export interface SeedClub {
  name: string;
  kind: string;
  area: string;
  description: string;
  imageUrl?: string;
  sourceUrl?: string;
}

export interface SeedShopImage {
  url: string;
  page: string;
  license?: string;
  credit: string;
}

export interface SeedShop {
  name: string;
  localName?: string;
  kind: 'mall' | 'outlet' | 'local';
  area: string;
  description: string;
  images?: SeedShopImage[];
}

export interface SeedDestinationCity {
  key: string;
  name: string;
  country: string;
  countryKey: string;
  flag: string;
  tag: string;
  description?: string;
  /** Average food, snacks and drinks spend per person per day (MNT). */
  dailyFoodCost?: number;
  /** Generous (Хангалттай) level of the same spend (MNT). */
  dailyFoodCostPlentiful?: number;
  /** Top nightlife venues (information only). */
  clubs?: SeedClub[];
  /** Malls, outlets and local clothing places (information only). */
  shops?: SeedShop[];
  attractions: SeedAttraction[];
  hotels: SeedHotel[];
  transports: SeedTransport[];
}
