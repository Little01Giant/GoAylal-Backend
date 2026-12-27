import {
  buildNetwork,
  cheapestLeg,
  legFinder,
  planRoute,
  type Link,
} from './network.js';
import { ORIGIN_KEY, type LinkMode } from './multi-city.constants.js';

const link = (
  from: string,
  to: string,
  price: number,
  mode: LinkMode = 'flight',
): Link => ({
  from,
  to,
  mode,
  price,
  direct: true,
  estimated: false,
});

const both = (
  a: string,
  b: string,
  price: number,
  mode: LinkMode = 'flight',
): Link[] => [link(a, b, price, mode), link(b, a, price, mode)];

const LINKS: Link[] = [
  ...both(ORIGIN_KEY, 'beijing', 200_000, 'overland'),
  ...both(ORIGIN_KEY, 'beijing', 600_000),
  ...both(ORIGIN_KEY, 'bangkok', 1_500_000),
  ...both('beijing', 'bangkok', 450_000),
  ...both('bangkok', 'pattaya', 15_000, 'bus'),
];

describe('multi-city route search', () => {
  const network = buildNetwork(LINKS);

  it('keeps the cheapest link of a directed pair', () => {
    expect(cheapestLeg(network, ORIGIN_KEY, 'beijing')?.price).toBe(200_000);
  });

  it('chains tickets through a gateway city when that is cheaper than the direct one', () => {
    const leg = cheapestLeg(network, ORIGIN_KEY, 'pattaya');
    expect(leg?.segments.map((s) => s.to)).toEqual([
      'beijing',
      'bangkok',
      'pattaya',
    ]);
    expect(leg?.price).toBe(665_000);
  });

  it('does not add a change of ticket for a small saving', () => {
    const close = buildNetwork([
      link('a', 'c', 100_000),
      link('a', 'b', 40_000),
      link('b', 'c', 40_000),
    ]);
    expect(cheapestLeg(close, 'a', 'c')?.segments).toHaveLength(1);
  });

  it('can be limited to flights', () => {
    const flights = buildNetwork(LINKS, (l) => l.mode === 'flight');
    expect(cheapestLeg(flights, ORIGIN_KEY, 'beijing')?.price).toBe(600_000);
  });

  it('tries every order of the stops unless the order is kept', () => {
    const oneWay = buildNetwork([
      link(ORIGIN_KEY, 'a', 900_000),
      link(ORIGIN_KEY, 'b', 100_000),
      link('a', 'b', 100_000),
      link('b', 'a', 100_000),
      link('a', ORIGIN_KEY, 100_000),
      link('b', ORIGIN_KEY, 900_000),
    ]);
    expect(planRoute(legFinder(oneWay), ['a', 'b'])).toMatchObject({
      order: ['b', 'a'],
      transport: 300_000,
    });
    expect(planRoute(legFinder(oneWay), ['a', 'b'], true)?.order).toEqual([
      'a',
      'b',
    ]);
  });

  it('returns null when a stop cannot be reached', () => {
    expect(planRoute(legFinder(network), ['atlantis'])).toBeNull();
  });
});
