import { APP_COUNTRIES, appsKey, appsTitle, isAppsOnlyPurchase } from './apps-access.js';

describe('paid travel-app guides', () => {
  it('keys a purchase by country', () => {
    expect(appsKey('japan')).toBe('apps:japan');
    expect(appsTitle('japan')).toBe('Аяллын аппын заавар — Япон');
    expect(Object.keys(APP_COUNTRIES)).toHaveLength(11);
  });

  it('tells an app purchase from a travel plan', () => {
    expect(isAppsOnlyPurchase(['apps:korea'])).toBe(true);
    expect(isAppsOnlyPurchase(['hotel:abc', 'route:def'])).toBe(false);
    expect(isAppsOnlyPurchase(undefined)).toBe(false);
  });
});
