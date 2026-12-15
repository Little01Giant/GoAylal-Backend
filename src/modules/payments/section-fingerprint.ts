import { createHash } from 'node:crypto';
import { CORE_SECTIONS, PAID_SECTIONS, type PaidSection } from './section-pricing.js';

type Snapshot = Record<string, unknown>;

function pick(snapshot: Snapshot, keys: readonly string[]): unknown[] {
  return keys.map((key) => snapshot[key] ?? null);
}

/**
 * Attractions are told apart by name: their database ids change when a city's data is reloaded (for example when
 * prices are refreshed), the names do not.
 */
function attractionNames(snapshot: Snapshot): string[] {
  const list = Array.isArray(snapshot.attractions) ? snapshot.attractions : [];
  return list
    .map((entry) => (typeof entry === 'object' && entry !== null ? String((entry as Snapshot).name ?? '').trim() : ''))
    .filter(Boolean)
    .sort();
}

/** What makes the plan a different trip: changing any of these changes the price of every part. */
const TRIP_KEYS = ['destinationKey', 'daysCount', 'travelersCount'] as const;

/**
 * The part of the plan a payment covers, as a short fingerprint of exactly what was chosen for it.
 * Prices are left out on purpose: when prices are refreshed, what travellers already paid for must stay paid.
 * The same choices always give the same fingerprint; changing the hotel, the route or the attractions changes
 * only that part's fingerprint, so only that part has to be paid for again.
 */
export function sectionFingerprint(snapshot: Snapshot, section: PaidSection): string {
  const trip = pick(snapshot, TRIP_KEYS);
  const own: unknown[] =
    section === 'hotel'
      ? pick(snapshot, ['nightsCount', 'roomsCount', 'hotelTitle', 'foodLevel'])
      : section === 'route'
        ? pick(snapshot, ['transportTitle'])
        : section === 'attractions'
          ? [attractionNames(snapshot)]
          : [];
  return createHash('sha256').update(JSON.stringify([section, trip, own])).digest('hex').slice(0, 16);
}

/** `section:fingerprint` keys for the given parts, as stored on a payment and looked up later. */
export function sectionKeys(snapshot: Snapshot | undefined, sections: readonly PaidSection[]): string[] {
  const source = snapshot ?? {};
  return sections.map((section) => `${section}:${sectionFingerprint(source, section)}`);
}

export function allSectionKeys(snapshot: Snapshot | undefined): Record<PaidSection, string> {
  const source = snapshot ?? {};
  return Object.fromEntries(
    PAID_SECTIONS.map((section) => [section, `${section}:${sectionFingerprint(source, section)}`]),
  ) as Record<PaidSection, string>;
}

export { CORE_SECTIONS };
