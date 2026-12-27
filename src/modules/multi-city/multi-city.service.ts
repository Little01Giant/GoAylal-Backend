import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  Attraction,
  type AttractionDocument,
} from '../destinations/schemas/attraction.schema.js';
import {
  CITY_TAGS,
  Destination,
  type CityTag,
  type DestinationDocument,
} from '../destinations/schemas/destination.schema.js';
import {
  Hotel,
  type HotelDocument,
} from '../destinations/schemas/hotel.schema.js';
import {
  Transport,
  TransportType,
  type TransportDocument,
} from '../destinations/schemas/transport.schema.js';
import type { TripQuoteDto, UpsertNetworkDto } from './dto/multi-city.dto.js';
import {
  ATTRACTIONS_PER_NIGHT,
  MAX_STOPS,
  HOME_HUBS,
  HUB_WAY_COUNT,
  ORIGIN_KEY,
  type LinkMode,
  type HotelLevel,
} from './multi-city.constants.js';
import type {
  CityOption,
  TripCity,
  TripLeg,
  TripQuote,
  TripHopOption,
  TripExit,
  TripHop,
  TripRoute,
  TripStopCost,
  TripSuggestions,
  TripWay,
} from './multi-city.types.js';
import {
  buildNetwork,
  directLink,
  legFinder,
  planRoute,
  throughWay,
  type Leg,
  type Link,
  type Network,
} from './network.js';
import { CityLink, type CityLinkDocument } from './schemas/city-link.schema.js';
import {
  CityRoute,
  type CityRouteDocument,
} from './schemas/city-route.schema.js';

const ORIGIN_NAME = 'Улаанбаатар';
const NEARBY_COUNT = 6;
const EXIT_COUNT = 3;
const THEME_COUNT = 4;
const ON_THE_WAY_COUNT = 3;
// Every request reads the whole network and catalog; prices change rarely, so one read serves a minute.
const CATALOG_TTL_MS = 60_000;

interface CityCosts extends TripCity {
  readonly dailyFoodCost: number;
  readonly dailyFoodCostPlentiful: number;
  /** Nightly prices, cheapest first. */
  readonly hotelPrices: readonly number[];
  /** Ticket prices, the most popular attraction first. */
  readonly attractionPrices: readonly number[];
  /** Their ids, in the same order. */
  readonly attractionIds: readonly string[];
  /** A photo of its most popular attraction. */
  readonly imageUrl?: string | undefined;
}

interface Catalog {
  readonly links: readonly Link[];
  readonly network: Network;
  readonly cities: ReadonlyMap<string, CityCosts>;
  /** Flight there and back from Ulaanbaatar, per person, by city. */
  readonly returnFares: ReadonlyMap<string, number>;
}

function hotelPrice(city: CityCosts, level: HotelLevel): number {
  const last = city.hotelPrices.length - 1;
  const index =
    level === 'cheap' ? 0 : level === 'top' ? last : Math.floor(last / 2);
  return city.hotelPrices[index] ?? 0;
}

function attractionCost(city: CityCosts, nights: number): number {
  return city.attractionPrices
    .slice(0, nights * ATTRACTIONS_PER_NIGHT)
    .reduce((sum, price) => sum + price, 0);
}

/** What the chosen attractions of a city cost; one that the city does not have counts for nothing. */
function chosenCost(city: CityCosts, ids: ReadonlySet<string>): number {
  return city.attractionPrices.reduce(
    (sum, price, i) =>
      ids.has(city.attractionIds[i] ?? '') ? sum + price : sum,
    0,
  );
}

function publicCity({
  key,
  name,
  country,
  countryKey,
  flag,
  tags,
  directFlight,
}: CityCosts): TripCity {
  return { key, name, country, countryKey, flag, tags, directFlight };
}

/** The rows of each city, in the order given. */
function byCity<T extends { readonly destinationKey: string }>(
  rows: readonly T[],
): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(row.destinationKey);
    if (list) list.push(row);
    else out.set(row.destinationKey, [row]);
  }
  return out;
}

/** The city abroad of a `mode:city` ticket; empty for none. */
const cityOf = (ticket: string): string => ticket.split(':')[1] ?? '';

/** The same cities, beginning at the one the ticket out lands in when that is one of them. */
const startingAt = (order: readonly string[], city: string): string[] => {
  const at = order.indexOf(city);
  return at > 0 ? [city, ...order.filter((_, i) => i !== at)] : [...order];
};

/** The items in the order of the keys, each used once, so that a city visited twice keeps both visits. */
function inSequence<T>(
  items: readonly T[],
  keys: readonly string[],
  keyOf: (item: T) => string,
): T[] {
  const left = [...items];
  return keys.flatMap((key) => {
    const at = left.findIndex((item) => keyOf(item) === key);
    return at < 0 ? [] : left.splice(at, 1);
  });
}

/** The trip with its stops put in an order that is then kept. */
const inOrder = (
  dto: TripQuoteDto,
  order: readonly string[],
): TripQuoteDto => ({
  ...dto,
  keepOrder: true,
  stops: inSequence(dto.stops, order, (stop) => stop.key),
});

@Injectable()
export class MultiCityService {
  private cached:
    { readonly at: number; readonly catalog: Promise<Catalog> } | undefined;

  constructor(
    @InjectModel(CityRoute.name)
    private readonly routeModel: Model<CityRouteDocument>,
    @InjectModel(CityLink.name)
    private readonly linkModel: Model<CityLinkDocument>,
    @InjectModel(Destination.name)
    private readonly destinationModel: Model<DestinationDocument>,
    @InjectModel(Hotel.name) private readonly hotelModel: Model<HotelDocument>,
    @InjectModel(Transport.name)
    private readonly transportModel: Model<TransportDocument>,
    @InjectModel(Attraction.name)
    private readonly attractionModel: Model<AttractionDocument>,
  ) {}

  /** The cities a multi-city trip can include: those the network knows a way to. */
  async cities(): Promise<TripCity[]> {
    const { cities } = await this.load();
    return [...cities.values()].map(publicCity);
  }

  async suggestions(
    stopKeys: readonly string[],
    way = '',
    back = '',
  ): Promise<TripSuggestions> {
    const base = await this.load();
    const stops = stopKeys.slice(0, MAX_STOPS);
    // Tickets that cannot reach these cities are ignored, as in a quote.
    const narrowed = this.restrict(base, way, back);
    const catalog = planRoute(legFinder(narrowed.network), stops, true)
      ? narrowed
      : base;
    const first = this.city(catalog, stops[0] ?? '');
    for (const key of stops) this.city(catalog, key);

    const findLeg = legFinder(catalog.network);
    const route = planRoute(findLeg, stops, true);
    if (!route) {
      throw new UnprocessableEntityException(
        'Сонгосон хотуудыг холбох зам олдсонгүй.',
      );
    }

    const option = (city: CityCosts): CityOption | null => {
      const extended = planRoute(findLeg, [...stops, city.key], true);
      if (!extended) return null;
      // How it is reached from where the trip is now, which is where it would be added after.
      const [only, ...more] =
        findLeg(stops.at(-1) ?? '', city.key)?.segments ?? [];
      return {
        ...publicCity(city),
        ...(only && more.length === 0 ? { hopMode: only.mode } : {}),
        addedTransport: extended.transport - route.transport,
        nightCost: Math.round(
          hotelPrice(city, 'cheap') / 2 +
            city.dailyFoodCost +
            attractionCost(city, 1),
        ),
      };
    };
    const byCost = (a: CityOption, b: CityOption): number =>
      a.addedTransport - b.addedTransport;

    const full = stops.length >= MAX_STOPS;
    const connected: CityOption[] = [];
    const onTheWay: CityOption[] = [];
    for (const city of full ? [] : catalog.cities.values()) {
      if (stops.includes(city.key)) continue;
      const links = stops.flatMap((stop) => {
        const link =
          directLink(catalog.network, stop, city.key) ??
          directLink(catalog.network, city.key, stop);
        return link ? [{ stop, link }] : [];
      });
      const [closest] = links.sort((a, b) => a.link.price - b.link.price);
      const fromOrigin = directLink(catalog.network, ORIGIN_KEY, city.key);
      const isHub =
        !first.directFlight &&
        fromOrigin?.direct === true &&
        directLink(catalog.network, city.key, first.key);
      if (!closest && !isHub) continue;
      const entry = option(city);
      if (!entry) continue;
      if (isHub) onTheWay.push(entry);
      if (closest) {
        const stop = this.city(catalog, closest.stop);
        connected.push({
          ...entry,
          via: { key: stop.key, name: stop.name, mode: closest.link.mode },
        });
      }
    }
    connected.sort(byCost);

    const themes = Object.fromEntries(
      CITY_TAGS.map((tag) => [
        tag,
        connected.filter((c) => c.tags.includes(tag)).slice(0, THEME_COUNT),
      ]),
    ) as Record<CityTag, CityOption[]>;

    return {
      // The way home is not narrowed by a ticket picked earlier: these are offers to end the trip elsewhere.
      exits: full ? [] : this.exits(base, stops),
      onTheWay: onTheWay.sort(byCost).slice(0, ON_THE_WAY_COUNT),
      nearby: connected.slice(0, NEARBY_COUNT),
      themes,
    };
  }

  private exits(catalog: Catalog, stops: readonly string[]): TripExit[] {
    const last = stops.at(-1);
    if (!last || stops.length < 2) return [];
    const findLeg = legFinder(catalog.network);
    return [...catalog.cities.values()]
      .flatMap((city) => {
        const home = directLink(catalog.network, city.key, ORIGIN_KEY);
        const hop = city.key === last ? null : findLeg(last, city.key);
        if (!home?.direct || !hop) return [];
        const [only, ...more] = hop.segments;
        return [
          {
            key: city.key,
            name: city.name,
            countryKey: city.countryKey,
            ...(only && more.length === 0 ? { mode: only.mode } : {}),
            homeMode: home.mode,
            price: hop.price + home.price,
          },
        ];
      })
      .sort((a, b) => a.price - b.price || a.key.localeCompare(b.key))
      .slice(0, EXIT_COUNT);
  }

  /** The ready-made routes that the network can still travel, in their rank order. */
  async routes(): Promise<TripRoute[]> {
    const [routes, catalog] = await Promise.all([
      this.routeModel
        .find()
        .select('-_id key stops highlights')
        .sort({ rank: 1, key: 1 })
        .lean()
        .exec(),
      this.load(),
    ]);
    return routes.flatMap((route) => {
      // A route with a city that has left the network is not offered, rather than failing the list.
      if (!route.stops.every((stop) => catalog.cities.has(stop.key))) return [];
      const quote = this.price(catalog, { stops: route.stops, travelers: 2 });
      if (!quote) return [];
      const stops = quote.stops.map(({ key, name, nights }) => {
        const { country, countryKey, imageUrl } = this.city(catalog, key);
        return { key, name, country, countryKey, nights, imageUrl };
      });
      const tags = CITY_TAGS.filter((tag) =>
        stops.some((stop) => this.city(catalog, stop.key).tags.includes(tag)),
      );
      const days = stops.reduce((sum, stop) => sum + stop.nights, 0) + 1;
      return [
        {
          key: route.key,
          stops,
          highlights: route.highlights ?? [],
          tags,
          days,
          perPerson: quote.perPerson,
        },
      ];
    });
  }

  async quote(dto: TripQuoteDto): Promise<TripQuote> {
    if (dto.stops.some((stop, i) => stop.key === dto.stops[i - 1]?.key)) {
      throw new BadRequestException('Нэг хотыг дараалуулан сонгох боломжгүй.');
    }
    const catalog = await this.load();
    let way = dto.way ?? '';
    let back = dto.back ?? '';
    // The cities keep one order whatever tickets are picked, so that the choices can be compared.
    const order = this.order(catalog, dto);
    // Cities the traveller put in order stay so; otherwise the one the ticket out lands in comes first.
    const from = (city: string): string[] =>
      dto.keepOrder === true ? order : startingAt(order, city);
    let quote =
      way || back
        ? this.price(
            this.restrict(catalog, way, back),
            inOrder(dto, from(cityOf(way))),
          )
        : null;
    // Tickets that cannot make this trip are dropped, and it goes the cheapest way.
    if (!quote) {
      way = back = '';
      quote = this.price(catalog, inOrder(dto, order));
    }
    if (!quote) {
      throw new UnprocessableEntityException(
        'Сонгосон хотуудыг холбох зам олдсонгүй.',
      );
    }
    const first = quote.legs[0]?.segments[0];
    const last = quote.legs.at(-1)?.segments.at(-1);
    const taken = {
      way: first ? `${first.mode}:${first.to}` : '',
      back: last ? `${last.mode}:${last.from}` : '',
    };
    return {
      ...quote,
      ...taken,
      ways: this.ways(
        catalog,
        order,
        dto.keepOrder === true,
        'way',
        back,
        taken.way,
      ),
      backs: this.asReturns(
        catalog,
        taken.way,
        quote.legs[0]?.price ?? 0,
        this.ways(
          catalog,
          order,
          dto.keepOrder === true,
          'back',
          way,
          taken.back,
        ),
      ),
      hops: this.hops(catalog, quote),
    };
  }

  private restrict(catalog: Catalog, way: string, back: string): Catalog {
    return way || back
      ? {
          ...catalog,
          network: buildNetwork(throughWay(catalog.links, way, back)),
        }
      : catalog;
  }

  /**
   * Flying out to a city and home from the same one is bought as a return ticket where that costs less than two
   * singles: the flight out keeps its price and the flight home is the rest of the fare.
   */
  private withReturnFare(catalog: Catalog, legs: TripLeg[]): TripLeg[] {
    const out = legs[0]?.segments[0];
    const home = legs.at(-1)?.segments.at(-1);
    if (!out || !home || out.mode !== 'flight' || home.mode !== 'flight') {
      return legs;
    }
    const fare = catalog.returnFares.get(out.to);
    const rest = (fare ?? 0) - out.price;
    if (home.from !== out.to || rest <= 0 || rest >= home.price) return legs;
    const saved = home.price - rest;
    return legs.map((leg, index) =>
      index === legs.length - 1
        ? {
            ...leg,
            price: leg.price - saved,
            segments: leg.segments.map((segment, i) =>
              i === leg.segments.length - 1
                ? { ...segment, price: rest, roundTrip: true }
                : segment,
            ),
          }
        : leg,
    );
  }

  /** The way home priced as the rest of a return fare, for the city flown out to; cheapest first again. */
  private asReturns(
    catalog: Catalog,
    way: string,
    outPrice: number,
    backs: TripWay[],
  ): TripWay[] {
    const city = cityOf(way);
    const rest = (catalog.returnFares.get(city) ?? 0) - outPrice;
    if (way !== `flight:${city}` || rest <= 0) return backs;
    return backs
      .map((back) =>
        back.key === way && back.path.length === 2 && rest < back.price
          ? { ...back, price: rest, roundTrip: true }
          : back,
      )
      .sort((a, b) => a.price - b.price || a.key.localeCompare(b.key));
  }

  /** For every city after the first, the direct tickets from the one before, and the path taken. */
  private hops(
    catalog: Catalog,
    quote: Pick<TripQuote, 'order' | 'legs'>,
  ): TripHop[] {
    const findLeg = legFinder(catalog.network);
    return quote.order.slice(1).flatMap((to, index) => {
      const from = quote.order[index];
      if (from === undefined) return [];
      const taken = quote.legs[index + 1]?.segments ?? [];
      const options = new Map<LinkMode | '', TripHopOption>();
      for (const link of catalog.links) {
        if (link.from !== from || link.to !== to) continue;
        const known = options.get(link.mode);
        if (known && known.price <= link.price) continue;
        options.set(link.mode, {
          mode: link.mode,
          price: link.price,
          path: [this.name(catalog, from), this.name(catalog, to)],
        });
      }
      const cheapest = findLeg(from, to);
      if (cheapest && cheapest.segments.length > 1) {
        options.set('', {
          mode: '',
          price: cheapest.price,
          path: [from, ...cheapest.segments.map((segment) => segment.to)].map(
            (key) => this.name(catalog, key),
          ),
        });
      }
      return [
        {
          from,
          to,
          mode: taken.length === 1 ? (taken[0]?.mode ?? '') : '',
          options: [...options.values()].sort((a, b) => a.price - b.price),
        },
      ];
    });
  }

  private name(catalog: Catalog, key: string): string {
    return key === ORIGIN_KEY
      ? ORIGIN_NAME
      : (catalog.cities.get(key)?.name ?? key);
  }

  /** The order the cities are visited in when the tickets do not say: as asked, or the cheapest. */
  private order(catalog: Catalog, dto: TripQuoteDto): string[] {
    const stops = dto.stops.map((stop) => stop.key);
    if (dto.keepOrder === true) return stops;
    const route = planRoute(legFinder(catalog.network), stops, false);
    return route ? [...route.order] : stops;
  }

  /**
   * The tickets over the border on one side that can make this trip, the other side as asked: any to or from a
   * chosen city, and a few detours through other cities where those save money or there is nothing straight.
   * Cheapest side first.
   */
  private ways(
    catalog: Catalog,
    order: readonly string[],
    kept: boolean,
    side: 'way' | 'back',
    other: string,
    taken: string,
  ): TripWay[] {
    const tickets = new Map<string, { link: Link; abroad: string }>();
    for (const link of catalog.links) {
      const [here, abroad] =
        side === 'way' ? [link.from, link.to] : [link.to, link.from];
      if (here === ORIGIN_KEY) {
        tickets.set(`${link.mode}:${abroad}`, { link, abroad });
      }
    }
    const all = [...tickets]
      .flatMap(([key, { link, abroad }]) => {
        const narrowed =
          side === 'way'
            ? this.restrict(catalog, key, other)
            : this.restrict(catalog, other, key);
        const route = planRoute(
          legFinder(narrowed.network),
          kept
            ? order
            : startingAt(order, side === 'way' ? abroad : cityOf(other)),
          true,
        );
        const city = catalog.cities.get(abroad);
        const leg = side === 'way' ? route?.legs[0] : route?.legs.at(-1);
        if (!city || !route || !leg) return [];
        const { segments } = this.describe(catalog, leg);
        const way: TripWay = {
          key,
          mode: link.mode,
          to: abroad,
          toName: city.name,
          direct: link.direct,
          price: leg.price,
          path: [
            ...segments.slice(0, 1).map((segment) => segment.fromName),
            ...segments.map((segment) => segment.toName),
          ],
          modes: segments.map((segment) => segment.mode),
        };
        return [{ way, total: route.transport }];
      })
      .sort(
        (a, b) =>
          a.way.price - b.way.price || a.way.key.localeCompare(b.way.key),
      );
    // Going home from any city visited is straight: the trip passes back through it. In a kept order the way out
    // is straight only to the city the trip starts in.
    const ends = kept && side === 'way' ? order.slice(0, 1) : order;
    type Offer = (typeof all)[number];
    const own = (offer: Offer): boolean => ends.includes(offer.way.to);
    const byAir = (offer: Offer): boolean => offer.way.mode === 'flight';
    // A detour through a city nobody chose is only worth naming when the whole trip costs less than going
    // straight there, and by land only the cheapest town to cross at is one.
    const worthIt = (offer: Offer): boolean =>
      offer.way.direct &&
      !all.some(
        (rival) =>
          rival !== offer &&
          rival.total <= offer.total &&
          (own(rival)
            ? byAir(rival) === byAir(offer)
            : !byAir(offer) && rival.way.mode === offer.way.mode),
      );
    const detours = all
      .filter((offer) => !own(offer) && worthIt(offer))
      .slice(0, HUB_WAY_COUNT);
    // With no direct flight from where the trip ends, going home through a big hub is a choice of its own.
    const last = order.at(-1);
    const stranded =
      side === 'back' &&
      kept &&
      !catalog.links.some(
        (link) =>
          link.from === last &&
          link.to === ORIGIN_KEY &&
          link.mode === 'flight' &&
          link.direct,
      );
    const hub = ({ way }: Offer): boolean =>
      stranded &&
      way.mode === 'flight' &&
      way.direct &&
      HOME_HUBS.includes(way.to);
    return all
      .filter(
        (offer) =>
          own(offer) ||
          offer.way.key === taken ||
          detours.includes(offer) ||
          hub(offer),
      )
      .map((offer) => offer.way);
  }

  private price(
    catalog: Catalog,
    dto: TripQuoteDto,
  ): Omit<TripQuote, 'way' | 'back' | 'ways' | 'backs' | 'hops'> | null {
    const chosen = dto.stops.map((stop) => ({
      nights: stop.nights,
      level: stop.hotelLevel ?? dto.hotelLevel ?? 'cheap',
      mode: stop.mode,
      sights: stop.sights,
      city: this.city(catalog, stop.key),
    }));
    const cheapest = legFinder(catalog.network);
    const findLeg = (from: string, to: string): Leg | null => {
      const mode = chosen.find(
        (stop, i) => stop.city.key === to && chosen[i - 1]?.city.key === from,
      )?.mode;
      const [ticket] =
        mode && from !== ORIGIN_KEY
          ? catalog.links
              .filter((l) => l.from === from && l.to === to && l.mode === mode)
              .sort((a, b) => a.price - b.price)
          : [];
      return ticket
        ? { from, to, price: ticket.price, segments: [ticket] }
        : cheapest(from, to);
    };
    const route = planRoute(
      findLeg,
      chosen.map((stop) => stop.city.key),
      dto.keepOrder === true,
    );
    if (!route) return null;

    const travelers = dto.travelers;
    const rooms = Math.max(1, Math.ceil(travelers / 2));
    const ordered = inSequence(chosen, route.order, (stop) => stop.city.key);
    const nightsIn = (key: string): number =>
      ordered
        .filter((stop) => stop.city.key === key)
        .reduce((sum, stop) => sum + stop.nights, 0);
    // The traveller's own picks, when there are any for the city; the most popular ones otherwise.
    const sightsCost = (city: CityCosts): number => {
      const picked = ordered.filter(
        (stop) => stop.city.key === city.key && stop.sights,
      );
      return picked.length > 0
        ? chosenCost(city, new Set(picked.flatMap((stop) => stop.sights ?? [])))
        : attractionCost(city, nightsIn(city.key));
    };
    const stops: TripStopCost[] = ordered.map(
      ({ city, nights, level }, index) => {
        // A trip has one more day than it has nights; that day is eaten in the last city.
        const days = index === ordered.length - 1 ? nights + 1 : nights;
        const daily =
          dto.foodLevel === 'plentiful'
            ? city.dailyFoodCostPlentiful
            : city.dailyFoodCost;
        return {
          key: city.key,
          name: city.name,
          nights,
          hotel: hotelPrice(city, level) * nights * rooms,
          food: daily * days * travelers,
          attractions:
            ordered.findIndex((stop) => stop.city.key === city.key) === index
              ? sightsCost(city) * travelers
              : 0,
        };
      },
    );

    const legs = this.withReturnFare(
      catalog,
      route.legs.map((leg) => this.describe(catalog, leg)),
    );
    const transportTotal =
      legs.reduce((sum, leg) => sum + leg.price, 0) * travelers;
    const hotelTotal = stops.reduce((sum, stop) => sum + stop.hotel, 0);
    const foodTotal = stops.reduce((sum, stop) => sum + stop.food, 0);
    const attractionsTotal = stops.reduce(
      (sum, stop) => sum + stop.attractions,
      0,
    );
    const grandTotal =
      transportTotal + hotelTotal + foodTotal + attractionsTotal;

    return {
      order: route.order,
      legs,
      stops,
      travelers,
      rooms,
      transportTotal,
      hotelTotal,
      foodTotal,
      attractionsTotal,
      grandTotal,
      perPerson: Math.round(grandTotal / travelers),
    };
  }

  /** Adds or updates links and city tags. Links that are not listed are left as they are. */
  async upsertNetwork(
    dto: UpsertNetworkDto,
  ): Promise<{ links: number; tagged: number; routes: number }> {
    if (dto.links.length > 0) {
      await this.linkModel.bulkWrite(
        dto.links.map(
          ({
            from,
            to,
            mode,
            price,
            direct,
            estimated,
            checkedAt,
            sourceUrl,
          }) => ({
            updateOne: {
              filter: { from, to, mode },
              update: {
                $set: {
                  price,
                  direct,
                  estimated: estimated ?? false,
                  checkedAt,
                  ...(sourceUrl ? { sourceUrl } : {}),
                },
              },
              upsert: true,
            },
          }),
        ),
      );
    }
    let tagged = 0;
    for (const { key, tags } of dto.tags ?? []) {
      const result = await this.destinationModel
        .updateOne({ key }, { $set: { tags } })
        .exec();
      tagged += result.matchedCount;
    }
    for (const { key, rank, stops, highlights } of dto.routes ?? []) {
      const plain = stops.map((stop) => ({
        key: stop.key,
        nights: stop.nights,
      }));
      await this.routeModel
        .updateOne(
          { key },
          { $set: { rank, stops: plain, highlights: highlights ?? [] } },
          { upsert: true },
        )
        .exec();
    }
    this.cached = undefined;
    return { links: dto.links.length, tagged, routes: dto.routes?.length ?? 0 };
  }

  private city(catalog: Catalog, key: string): CityCosts {
    const city = catalog.cities.get(key);
    if (!city) {
      throw new NotFoundException(
        `'${key}' хот олон хотын аяллын сүлжээнд алга.`,
      );
    }
    return city;
  }

  private describe(catalog: Catalog, leg: Leg): TripLeg {
    const name = (key: string): string =>
      key === ORIGIN_KEY ? ORIGIN_NAME : (catalog.cities.get(key)?.name ?? key);
    return {
      from: leg.from,
      to: leg.to,
      price: leg.price,
      segments: leg.segments.map(({ from, to, mode, price, estimated }) => ({
        from,
        to,
        fromName: name(from),
        toName: name(to),
        mode,
        price,
        estimated,
      })),
    };
  }

  /** The catalog of the last minute. Callers only read it: a narrowed trip gets a copy (see restrict). */
  private load(): Promise<Catalog> {
    const now = Date.now();
    if (this.cached && now - this.cached.at < CATALOG_TTL_MS) {
      return this.cached.catalog;
    }
    const catalog = this.read();
    this.cached = { at: now, catalog };
    // A failed read is not kept: the next request tries again.
    catalog.catch(() => {
      if (this.cached?.catalog === catalog) this.cached = undefined;
    });
    return catalog;
  }

  private async read(): Promise<Catalog> {
    const [links, destinations, hotels, attractions, flights] =
      await Promise.all([
        this.linkModel
          .find()
          .select('-_id from to mode price direct estimated')
          .lean<Link[]>()
          .exec(),
        this.destinationModel
          .find()
          .select(
            'key name country countryKey flag tags dailyFoodCost dailyFoodCostPlentiful',
          )
          .sort({ createdAt: 1 })
          .lean()
          .exec(),
        this.hotelModel
          .find()
          .select('-_id destinationKey pricePerNight')
          .lean()
          .exec(),
        this.attractionModel
          .find()
          .select('destinationKey estimatedCost rank imageUrl')
          .sort({ rank: 1, _id: 1 })
          .lean()
          .exec(),
        this.transportModel
          .find({ type: TransportType.FLIGHT })
          .select('-_id destinationKey pricePerPerson')
          .lean()
          .exec(),
      ]);

    const network = buildNetwork(links);
    const reachable = new Set(links.map((link) => link.to));
    const flownTo = new Set(
      links
        .filter((l) => l.from === ORIGIN_KEY && l.mode === 'flight' && l.direct)
        .map((l) => l.to),
    );
    const hotelsIn = byCity(hotels);
    const attractionsIn = byCity(attractions);
    const cities = new Map<string, CityCosts>();
    for (const d of destinations) {
      if (!reachable.has(d.key)) continue;
      const sights = attractionsIn.get(d.key) ?? [];
      cities.set(d.key, {
        key: d.key,
        name: d.name,
        country: d.country,
        countryKey: d.countryKey,
        flag: d.flag,
        tags: d.tags ?? [],
        directFlight: flownTo.has(d.key),
        dailyFoodCost: d.dailyFoodCost ?? 0,
        dailyFoodCostPlentiful:
          d.dailyFoodCostPlentiful ?? d.dailyFoodCost ?? 0,
        hotelPrices: (hotelsIn.get(d.key) ?? [])
          .map((h) => h.pricePerNight)
          .sort((a, b) => a - b),
        attractionPrices: sights.map((a) => a.estimatedCost),
        attractionIds: sights.map((a) => String(a._id)),
        imageUrl: sights.find((a) => a.imageUrl)?.imageUrl,
      });
    }
    // The single-city planner's flight fare is there and back.
    const returnFares = new Map(
      flights.map((f) => [f.destinationKey, f.pricePerPerson]),
    );
    return { links, network, cities, returnFares };
  }
}
