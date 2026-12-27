import { describe, expect, it } from 'vitest';
import {
  coversCities,
  multiCityKey,
  multiCityPrice,
  multiCityPrices,
} from './multi-city-access.js';

describe('multi-city price', () => {
  const cities = ['beijing', 'shanghai', 'seoul', 'tokyo', 'osaka', 'jeju'];

  it('takes 3,000 off each next city down to 2,000', () => {
    expect(
      [1, 2, 3, 4, 5, 6].map((count) => multiCityPrice(cities.slice(0, count))),
    ).toEqual([8_000, 13_000, 15_000, 17_000, 19_000, 21_000]);
  });

  it('adds 2,000 to each city with attractions, and only to those', () => {
    const trip = cities.slice(0, 3);
    expect(multiCityPrices(trip, ['shanghai'])).toEqual([8_000, 7_000, 2_000]);
    expect(multiCityPrices(trip, trip)).toEqual([10_000, 7_000, 4_000]);
    expect(multiCityPrice(trip, ['tokyo'])).toBe(15_000);
  });

  it('does not cover attractions added to a city paid for without them', () => {
    const key = multiCityKey(['seoul', 'beijing'], ['seoul']);
    expect(key).toBe('multicity:beijing+seoul*');
    expect(coversCities(key, ['seoul', 'beijing'], ['seoul'])).toBe(true);
    expect(coversCities(key, ['beijing'], ['beijing'])).toBe(false);
    expect(coversCities(key, ['beijing'])).toBe(true);
  });

  it('counts a city once and covers any part of what was paid', () => {
    const key = multiCityKey(['seoul', 'beijing', 'seoul']);
    expect(key).toBe('multicity:beijing+seoul');
    expect(coversCities(key, ['beijing'])).toBe(true);
    expect(coversCities(key, ['beijing', 'tokyo'])).toBe(false);
    expect(coversCities('apps:japan', ['japan'])).toBe(false);
  });
});
