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

/** What to wear, carry and watch for in one season of a city. */
export interface SeedTravelSeason {
  name: string;
  /** Calendar months of the season, 1-12. */
  months: number[];
  /** Average daytime and night temperature, °C. */
  high: number;
  low: number;
  /** Average rainy days a month. */
  wetDays?: number;
  summary: string;
  wear: string[];
  pack: string[];
  cautions: string[];
}

export interface SeedTravelTips {
  seasons: SeedTravelSeason[];
  /** Local laws, customs and health notes that hold all year. */
  rules: string[];
  sources: { label: string; url: string }[];
  /** YYYY-MM-DD the content was last checked against its sources. */
  checkedAt: string;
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
  /** Seasonal packing and local rules (information only). */
  travelTips?: SeedTravelTips;
  attractions: SeedAttraction[];
  hotels: SeedHotel[];
  transports: SeedTransport[];
}

/** The paid information of a city: handed out only to those who unlocked it. */
export interface CityExtras {
  clubs?: SeedClub[];
  shops?: SeedShop[];
}

/** What anyone may read about a city: how much paid information there is, never what it is. */
export type PublicDestinationCity = Omit<SeedDestinationCity, 'clubs' | 'shops'> & {
  clubCount?: number;
  shopCounts?: Record<SeedShop['kind'], number>;
};

/** One city on the "when to go where" page: who it is and its seasons. */
export type CitySeasons = Pick<SeedDestinationCity, 'key' | 'name' | 'country' | 'countryKey' | 'flag'> & {
  travelTips: SeedTravelTips;
};
