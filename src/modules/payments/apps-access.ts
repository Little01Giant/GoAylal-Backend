/**
 * The paid travel-app guides (the site's /apps page): one payment opens every app guide of one country.
 * A purchase is an ordinary payment transaction with the section key `apps:<country>`, either on its own or
 * beside the parts of a plan when the guides were bought together with it.
 */
export const APP_COUNTRIES = {
  china: 'Хятад',
  thailand: 'Тайланд',
  singapore: 'Сингапур',
  vietnam: 'Вьетнам',
  japan: 'Япон',
  korea: 'Өмнөд Солонгос',
  hongkong: 'Хонг Конг',
  indonesia: 'Индонез',
  taiwan: 'Тайвань',
  usa: 'АНУ',
  philippines: 'Филиппин',
} as const;

export type AppCountry = keyof typeof APP_COUNTRIES;

export const APPS_KEY_PREFIX = 'apps:';

export function appsKey(country: AppCountry): string {
  return `${APPS_KEY_PREFIX}${country}`;
}

export function appsTitle(country: AppCountry): string {
  return `Аяллын аппын заавар — ${APP_COUNTRIES[country]}`;
}

/** A payment for guides alone, with no plan in it: it stays out of the plan history and sends no itinerary. */
export function isAppsOnlyPurchase(sectionKeys: readonly string[] | undefined): boolean {
  return !!sectionKeys?.length && sectionKeys.every((key) => key.startsWith(APPS_KEY_PREFIX));
}
