import { MIN_PAYABLE_MNT } from '../pricing/pricing.constants.js';

/** The parts of a plan that are unlocked (and paid for) separately. Food and snacks belong to the hotel part. */
export const PAID_SECTIONS = ['hotel', 'route', 'attractions', 'clubs', 'shopping'] as const;
export type PaidSection = (typeof PAID_SECTIONS)[number];

/** The three core parts together cost exactly the pricing plan's price (percent of it). */
export const CORE_SECTIONS: readonly PaidSection[] = ['hotel', 'route', 'attractions'];

/** Share of the pricing plan's price per section. Clubs and shopping are optional extras on top of the plan price. */
export const SECTION_PERCENT: Readonly<Record<PaidSection, number>> = {
  hotel: 40,
  route: 30,
  attractions: 30,
  clubs: 10,
  // 2,000₮ on the 18,000₮ plan.
  shopping: 100 / 9,
};

export const SECTION_LABELS: Readonly<Record<PaidSection, string>> = {
  hotel: 'Буудал, хоол унд',
  route: 'Зам (маршрут)',
  attractions: 'Үзвэр',
  clubs: 'Club-ийн мэдээлэл',
  shopping: 'Shopping мэдээлэл',
};

/** Valid, de-duplicated sections in a fixed order; nothing valid means the three core sections. */
export function normalizeSections(input: readonly unknown[] | undefined): PaidSection[] {
  const wanted = new Set(input ?? []);
  const chosen = PAID_SECTIONS.filter((section) => wanted.has(section));
  return chosen.length > 0 ? chosen : [...CORE_SECTIONS];
}

export function sectionsPercent(sections: readonly PaidSection[]): number {
  return sections.reduce((sum, section) => sum + SECTION_PERCENT[section], 0);
}

/** `amount` scaled to the chosen sections, never below the minimum payable amount. */
export function scaleToSections(amount: number, sections: readonly PaidSection[]): number {
  const scaled = Math.round((amount * sectionsPercent(sections)) / 100);
  return Math.max(MIN_PAYABLE_MNT, scaled);
}

/** Splits `total` over the sections by their weights; the parts always add up to `total`. */
export function splitAmount(total: number, sections: readonly PaidSection[]): { section: PaidSection; amount: number }[] {
  const percent = sectionsPercent(sections);
  let assigned = 0;
  return sections.map((section, index) => {
    const isLast = index === sections.length - 1;
    const amount = isLast ? total - assigned : Math.round((total * SECTION_PERCENT[section]) / percent);
    assigned += amount;
    return { section, amount };
  });
}
