import type { CityTag } from '../destinations/schemas/destination.schema.js';
import type { LinkMode } from './multi-city.constants.js';

export interface TripCity {
  readonly key: string;
  readonly name: string;
  readonly country: string;
  readonly countryKey: string;
  readonly flag: string;
  readonly tags: readonly CityTag[];
  /** A flight without a change from Ulaanbaatar exists. */
  readonly directFlight: boolean;
}

export interface TripSegment {
  readonly from: string;
  readonly to: string;
  readonly fromName: string;
  readonly toName: string;
  readonly mode: LinkMode;
  /** One way, one person. */
  readonly price: number;
  readonly estimated: boolean;
  /** The flight home on the return ticket the flight out belongs to. */
  readonly roundTrip?: boolean;
}

export interface TripLeg {
  readonly from: string;
  readonly to: string;
  readonly price: number;
  readonly segments: readonly TripSegment[];
}

export interface CityOption extends TripCity {
  /** The one ticket from the trip's last city; absent when it takes a change. */
  readonly hopMode?: LinkMode;
  /** What the round trip's transport grows by with this city added, per person. Can be negative. */
  readonly addedTransport: number;
  /** Cheapest hotel (two sharing), food and two attractions for one night, per person. */
  readonly nightCost: number;
  /** The chosen city it connects to most cheaply, and how; absent for a city on the way. */
  readonly via?: {
    readonly key: string;
    readonly name: string;
    readonly mode: LinkMode;
  };
}

/** A city to end the trip in: the hop there and the direct way home from it. */
export interface TripExit {
  readonly key: string;
  readonly name: string;
  readonly countryKey: string;
  /** How it is reached from the trip's last city; absent when that takes more than one ticket. */
  readonly mode?: LinkMode;
  readonly homeMode: LinkMode;
  /** Both together, one person. */
  readonly price: number;
}

export interface TripSuggestions {
  /** From the second city on: the cheapest places to go on to and fly or ride straight home from. */
  readonly exits: readonly TripExit[];
  /** Places to stop over at when the first city has no direct flight. */
  readonly onTheWay: readonly CityOption[];
  readonly nearby: readonly CityOption[];
  readonly themes: Readonly<Record<CityTag, readonly CityOption[]>>;
}

export interface TripStopCost {
  readonly key: string;
  readonly name: string;
  readonly nights: number;
  readonly hotel: number;
  readonly food: number;
  readonly attractions: number;
}

/** One way of leaving Mongolia, or of coming back, that can make this trip. */
export interface TripWay {
  readonly key: string;
  readonly mode: LinkMode;
  /** The city abroad that the ticket over the border reaches, or leaves from. */
  readonly to: string;
  readonly toName: string;
  readonly direct: boolean;
  /** This side of the trip only, per person: Ulaanbaatar to the first city, or the last city home. */
  readonly price: number;
  /** The places that side passes, in order. */
  readonly path: readonly string[];
  /** How each step of the path is travelled. */
  readonly modes: readonly LinkMode[];
  /** Priced as the other half of a return ticket on the flight out. */
  readonly roundTrip?: boolean;
}

/** A way of getting from one chosen city to the next. */
export interface TripHopOption {
  /** Empty for the cheapest path when it changes tickets on the way. */
  readonly mode: LinkMode | '';
  /** One way, one person. */
  readonly price: number;
  readonly path: readonly string[];
}

export interface TripHop {
  readonly from: string;
  readonly to: string;
  /** The mode taken; empty when the path changes tickets. */
  readonly mode: LinkMode | '';
  readonly options: readonly TripHopOption[];
}

export interface TripQuote {
  /** One for every city after the first, in route order. */
  readonly hops: readonly TripHop[];
  /** The tickets this route takes over the border, `mode:city`, out and back. */
  readonly way: string;
  readonly back: string;
  readonly ways: readonly TripWay[];
  readonly backs: readonly TripWay[];
  readonly order: readonly string[];
  readonly legs: readonly TripLeg[];
  readonly stops: readonly TripStopCost[];
  readonly travelers: number;
  readonly rooms: number;
  readonly transportTotal: number;
  readonly hotelTotal: number;
  readonly foodTotal: number;
  readonly attractionsTotal: number;
  readonly grandTotal: number;
  readonly perPerson: number;
}

/** A ready-made route with its cost for two travellers in the cheapest hotel, eating moderately. */
export interface TripRoute {
  readonly key: string;
  /** In the cheapest order. */
  readonly stops: readonly {
    readonly key: string;
    readonly name: string;
    readonly country: string;
    readonly countryKey: string;
    readonly nights: number;
    /** A photo of one of its sights; missing when the city has none. */
    readonly imageUrl?: string | undefined;
  }[];
  /** Sights worth naming, at most three. */
  readonly highlights: readonly string[];
  /** What any of its cities is good for. */
  readonly tags: readonly CityTag[];
  readonly days: number;
  readonly perPerson: number;
}
