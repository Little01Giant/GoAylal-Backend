/**
 * The price of a several-city calculation: 8,000₮ for the first city, 3,000₮ less for each one after it, never
 * under 2,000₮, and 2,000₮ more for each city whose attractions are added to the trip. A city gone back to is
 * counted once. Paying opens the prices of those cities for the account, whatever days, hotel or order are
 * chosen afterwards; attractions added later in a city that had none are not covered.
 */
export const MULTI_CITY_KEY_PREFIX = 'multicity:';
export const MIN_PAID_CITIES = 2;

const FIRST_CITY_MNT = 8_000;
const STEP_MNT = 3_000;
const LOWEST_CITY_MNT = 2_000;
const SIGHTS_MNT = 2_000;
// Marks a city paid for with its attractions; no city key holds it.
const SIGHTS_MARK = '*';

/** The cities in the order given, each once. */
export function orderedCities(cities: readonly string[]): string[] {
  return [...new Set(cities)];
}

/** What each city in turn adds to the price; `sights` names the cities with attractions added. */
export function multiCityPrices(
  cities: readonly string[],
  sights: readonly string[] = [],
): number[] {
  return orderedCities(cities).map(
    (city, index) =>
      Math.max(LOWEST_CITY_MNT, FIRST_CITY_MNT - index * STEP_MNT) +
      (sights.includes(city) ? SIGHTS_MNT : 0),
  );
}

export function multiCityPrice(
  cities: readonly string[],
  sights: readonly string[] = [],
): number {
  return multiCityPrices(cities, sights).reduce((sum, price) => sum + price, 0);
}

export function distinctCities(cities: readonly string[]): string[] {
  return orderedCities(cities).sort();
}

export function multiCityKey(
  cities: readonly string[],
  sights: readonly string[] = [],
): string {
  const marked = distinctCities(cities).map((city) =>
    sights.includes(city) ? `${city}${SIGHTS_MARK}` : city,
  );
  return `${MULTI_CITY_KEY_PREFIX}${marked.join('+')}`;
}

/**
 * Whether a paid key covers every one of these cities: taking a city out does not charge again. A city with
 * attractions needs to have been paid for with them.
 */
export function coversCities(
  key: string,
  cities: readonly string[],
  sights: readonly string[] = [],
): boolean {
  if (!key.startsWith(MULTI_CITY_KEY_PREFIX)) return false;
  const paid = new Map(
    key
      .slice(MULTI_CITY_KEY_PREFIX.length)
      .split('+')
      .map((entry) => [
        entry.replace(SIGHTS_MARK, ''),
        entry.endsWith(SIGHTS_MARK),
      ]),
  );
  return (
    cities.length > 0 &&
    cities.every(
      (city) => paid.has(city) && (!sights.includes(city) || paid.get(city)),
    )
  );
}
