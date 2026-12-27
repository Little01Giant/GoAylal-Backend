import {
  MAX_STOPS,
  ORIGIN_KEY,
  type LinkMode,
} from './multi-city.constants.js';

/**
 * Pure route search over the city links. No database, no prices of its own.
 */

export interface Link {
  readonly from: string;
  readonly to: string;
  readonly mode: LinkMode;
  readonly price: number;
  readonly direct: boolean;
  readonly estimated: boolean;
}

export interface Leg {
  readonly from: string;
  readonly to: string;
  readonly price: number;
  readonly segments: readonly Link[];
}

export interface Route {
  readonly order: readonly string[];
  readonly legs: readonly Leg[];
  /** One-way legs added up, per person. */
  readonly transport: number;
}

/** A leg is at most this many tickets, e.g. overland to Beijing, a flight to Bangkok, a bus to Pattaya. */
const MAX_SEGMENTS = 3;
/** Each change of ticket has to save at least this much (MNT) to be worth it. */
const TRANSFER_PENALTY = 150_000;

/** Cheapest link for every directed pair, grouped by where it starts. */
export type Network = ReadonlyMap<string, ReadonlyMap<string, Link>>;

export function buildNetwork(
  links: readonly Link[],
  allow: (link: Link) => boolean = () => true,
): Network {
  const network = new Map<string, Map<string, Link>>();
  for (const link of links) {
    if (!allow(link)) continue;
    const from = network.get(link.from) ?? new Map<string, Link>();
    const known = from.get(link.to);
    if (!known || link.price < known.price) from.set(link.to, link);
    network.set(link.from, from);
  }
  return network;
}

/**
 * The links with only the asked ticket out of Mongolia (`way`) and into it (`back`), each `mode:city`; an empty one
 * leaves that side open. Everything abroad stays.
 */
export function throughWay(
  links: readonly Link[],
  way: string,
  back: string,
): Link[] {
  return links.filter((link) => {
    if (link.from === ORIGIN_KEY)
      return !way || `${link.mode}:${link.to}` === way;
    if (link.to === ORIGIN_KEY)
      return !back || `${link.mode}:${link.from}` === back;
    return true;
  });
}

export function directLink(
  network: Network,
  from: string,
  to: string,
): Link | undefined {
  return network.get(from)?.get(to);
}

interface Path {
  readonly node: string;
  readonly score: number;
  readonly segments: readonly Link[];
}

/** The best way between two places with up to MAX_SEGMENTS tickets. Ulaanbaatar is never a place to change at. */
export function cheapestLeg(
  network: Network,
  from: string,
  to: string,
): Leg | null {
  let frontier: Path[] = [{ node: from, score: 0, segments: [] }];
  const reached = new Map<string, number>([[from, 0]]);
  let best: Path | null = null;

  for (let step = 0; step < MAX_SEGMENTS; step += 1) {
    const next = new Map<string, Path>();
    for (const path of frontier) {
      for (const link of network.get(path.node)?.values() ?? []) {
        const score =
          path.score +
          link.price +
          (path.segments.length > 0 ? TRANSFER_PENALTY : 0);
        if (best && score >= best.score) continue;
        const candidate: Path = {
          node: link.to,
          score,
          segments: [...path.segments, link],
        };
        if (link.to === to) {
          best = candidate;
        } else if (
          link.to !== ORIGIN_KEY &&
          score < (reached.get(link.to) ?? Number.POSITIVE_INFINITY)
        ) {
          reached.set(link.to, score);
          next.set(link.to, candidate);
        }
      }
    }
    frontier = [...next.values()];
  }

  if (!best) return null;
  return {
    from,
    to,
    segments: best.segments,
    price: best.segments.reduce((sum, link) => sum + link.price, 0),
  };
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
      (rest) => [item, ...rest],
    ),
  );
}

/** Remembers legs, because ordering and suggestions ask for the same pairs many times. */
export function legFinder(
  network: Network,
): (from: string, to: string) => Leg | null {
  const known = new Map<string, Leg | null>();
  return (from, to) => {
    const key = `${from}>${to}`;
    let leg = known.get(key);
    if (leg === undefined) {
      leg = cheapestLeg(network, from, to);
      known.set(key, leg);
    }
    return leg;
  };
}

/**
 * The trip Ulaanbaatar → stops → Ulaanbaatar. With `keepOrder` false every order of the stops is tried and the
 * cheapest wins. Null when some leg cannot be travelled.
 */
export function planRoute(
  findLeg: (from: string, to: string) => Leg | null,
  stops: readonly string[],
  keepOrder = false,
): Route | null {
  if (stops.length === 0 || stops.length > MAX_STOPS + 1) return null;
  let best: Route | null = null;
  for (const order of keepOrder ? [[...stops]] : permutations(stops)) {
    // A city can be visited twice, but not twice running: there is nothing to travel.
    if (order.some((stop, index) => stop === order[index - 1])) continue;
    const path = [ORIGIN_KEY, ...order, ORIGIN_KEY];
    const legs: Leg[] = [];
    let previous = ORIGIN_KEY;
    for (const next of path.slice(1)) {
      const leg = findLeg(previous, next);
      if (!leg) break;
      legs.push(leg);
      previous = next;
    }
    if (legs.length !== path.length - 1) continue;
    const transport = legs.reduce((sum, leg) => sum + leg.price, 0);
    if (!best || transport < best.transport) best = { order, legs, transport };
  }
  return best;
}
