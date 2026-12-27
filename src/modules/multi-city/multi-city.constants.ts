/** Every trip starts and ends here. It is a node of the network but not a destination. */
export const ORIGIN_KEY = 'ulaanbaatar';

export const LINK_MODES = [
  'flight',
  'train',
  'bus',
  'overland',
  /** Over the border by land, then a flight from the Chinese side. */
  'combined',
] as const;
export type LinkMode = (typeof LINK_MODES)[number];

export const HOTEL_LEVELS = ['cheap', 'mid', 'top'] as const;
export type HotelLevel = (typeof HOTEL_LEVELS)[number];

export const MAX_STOPS = 6;
export const MAX_NIGHTS_PER_STOP = 14;
export const MAX_TRAVELERS = 20;
export const MAX_LINKS_PER_IMPORT = 2000;

/** Attractions counted per night, the same pace as the single-city plan (5 days, 10 attractions). */
export const ATTRACTIONS_PER_NIGHT = 2;

/** How the traveller leaves Mongolia and comes back: the kind of ticket and the city it reaches, `overland:beijing`. */
export const WAY = /^(flight|overland|combined):[a-z0-9-]+$/;
/** The most detours through cities the traveller did not choose. */
export const HUB_WAY_COUNT = 3;
/** Offered on the way home from a city with no direct flight of its own, whatever they cost. */
export const HOME_HUBS: readonly string[] = [
  'beijing',
  'shanghai',
  'seoul',
  'hongkong',
  'tokyo',
];
