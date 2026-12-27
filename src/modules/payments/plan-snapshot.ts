const STRING_KEYS = [
  'destinationName',
  'destinationKey',
  'hotelTitle',
  'transportTitle',
  'foodLevel',
] as const;
const NUMBER_KEYS = [
  'daysCount',
  'nightsCount',
  'travelersCount',
  'roomsCount',
  'hotelPricePerNight',
  'hotelTotalCost',
  'transportPricePerPerson',
  'transportTotalCost',
  'attractionsCount',
  'attractionsTotalCost',
  'dailyFoodCost',
  'foodTotalCost',
  'grandTotalCost',
  'perPersonCost',
] as const;

const MAX_STRING_LENGTH = 200;
const MAX_ATTRACTIONS = 50;
const MAX_CLUBS = 10;
const MAX_STOPS = 12;
const MAX_SEGMENTS = 8;
// Every attraction of every city of a long trip can be picked.
const MAX_TRIP_SIGHTS = 120;
const MAX_AMOUNT = 10_000_000_000;

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim().slice(0, MAX_STRING_LENGTH)
    : undefined;
}

function cleanNumber(value: unknown): number | undefined {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_AMOUNT
    ? value
    : undefined;
}

/** A list of at most `max` objects, each reduced to the named text and number fields. */
function cleanList(
  value: unknown,
  max: number,
  strings: readonly string[],
  numbers: readonly string[],
): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, max).flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    return [pickFields(entry, strings, numbers)];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickFields(
  source: Record<string, unknown>,
  strings: readonly string[],
  numbers: readonly string[],
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const key of strings) {
    const value = cleanString(source[key]);
    if (value !== undefined) clean[key] = value;
  }
  for (const key of numbers) {
    const value = cleanNumber(source[key]);
    if (value !== undefined) clean[key] = value;
  }
  return clean;
}

/** A several-city trip as it was priced: its tickets, its cities and the attractions picked. */
function sanitizeTrip(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.stops) || !Array.isArray(raw.legs))
    return undefined;
  return {
    ...pickFields(
      raw,
      [],
      [
        'travelers',
        'rooms',
        'transportTotal',
        'hotelTotal',
        'foodTotal',
        'attractionsTotal',
        'grandTotal',
        'perPerson',
      ],
    ),
    unfinished: raw.unfinished === true,
    stops: cleanList(
      raw.stops,
      MAX_STOPS,
      ['key', 'name', 'hotelLevel'],
      ['nights', 'hotel', 'food', 'attractions'],
    ),
    sights: cleanList(
      raw.sights,
      MAX_TRIP_SIGHTS,
      ['city', 'id', 'name'],
      ['price'],
    ),
    legs: raw.legs.slice(0, MAX_STOPS + 1).flatMap((leg: unknown) => {
      if (!isRecord(leg) || !Array.isArray(leg.segments)) return [];
      return [
        {
          ...pickFields(leg, ['from', 'to'], ['price']),
          segments: leg.segments
            .slice(0, MAX_SEGMENTS)
            .flatMap((segment: unknown) => {
              if (!isRecord(segment)) return [];
              return [
                {
                  ...pickFields(
                    segment,
                    ['from', 'to', 'fromName', 'toName', 'mode'],
                    ['price'],
                  ),
                  estimated: segment.estimated === true,
                  roundTrip: segment.roundTrip === true,
                },
              ];
            }),
        },
      ];
    }),
  };
}

/**
 * Reduces the client-supplied plan snapshot to the known display fields with bounded types.
 * The result is informational only: the charged amount never depends on it.
 */
export function sanitizePlanSnapshot(
  raw: unknown,
): Record<string, unknown> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const source = raw as Record<string, unknown>;
  const clean: Record<string, unknown> = {};

  for (const key of STRING_KEYS) {
    const value = cleanString(source[key]);
    if (value !== undefined) clean[key] = value;
  }
  for (const key of NUMBER_KEYS) {
    const value = cleanNumber(source[key]);
    if (value !== undefined) clean[key] = value;
  }

  const trip = sanitizeTrip(source.trip);
  if (trip) clean.trip = trip;

  if (Array.isArray(source.attractions)) {
    clean.attractions = source.attractions
      .slice(0, MAX_ATTRACTIONS)
      .flatMap((entry: unknown) => {
        if (typeof entry !== 'object' || entry === null) return [];
        const item = entry as Record<string, unknown>;
        const name = cleanString(item.name);
        if (!name) return [];
        return [
          {
            id: cleanString(item.id) ?? name,
            name,
            price: cleanNumber(item.price) ?? 0,
            category: cleanString(item.category) ?? '',
          },
        ];
      });
  }

  if (Array.isArray(source.clubs)) {
    clean.clubs = source.clubs.slice(0, MAX_CLUBS).flatMap((entry: unknown) => {
      if (typeof entry !== 'object' || entry === null) return [];
      const item = entry as Record<string, unknown>;
      const name = cleanString(item.name);
      if (!name) return [];
      return [
        {
          name,
          kind: cleanString(item.kind) ?? '',
          area: cleanString(item.area) ?? '',
          description:
            typeof item.description === 'string'
              ? item.description.trim().slice(0, 600)
              : '',
          ...(cleanString(item.imageUrl)
            ? { imageUrl: cleanString(item.imageUrl) }
            : {}),
        },
      ];
    });
  }

  return Object.keys(clean).length > 0 ? clean : undefined;
}
