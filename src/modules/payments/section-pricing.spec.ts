import { normalizeSections, scaleToSections, splitAmount } from './section-pricing.js';

describe('section pricing', () => {
  it('defaults to the three core sections and drops unknown ones', () => {
    expect(normalizeSections(undefined)).toEqual(['hotel', 'route', 'attractions']);
    expect(normalizeSections(['x', 'clubs', 'clubs', 'route'])).toEqual(['route', 'clubs']);
    expect(normalizeSections(['nope'])).toEqual(['hotel', 'route', 'attractions']);
  });

  it('charges the plan price for the core sections and a share for fewer or more', () => {
    expect(scaleToSections(100_000, ['hotel', 'route', 'attractions'])).toBe(100_000);
    expect(scaleToSections(100_000, ['hotel'])).toBe(40_000);
    expect(scaleToSections(100_000, ['hotel', 'route', 'attractions', 'clubs'])).toBe(110_000);
  });

  it('never goes below the minimum payable amount', () => {
    expect(scaleToSections(100, ['clubs'])).toBe(100);
  });

  it('splits a total so the parts add up exactly', () => {
    const parts = splitAmount(33_333, ['hotel', 'route', 'attractions']);
    expect(parts.reduce((s, p) => s + p.amount, 0)).toBe(33_333);
  });
});
