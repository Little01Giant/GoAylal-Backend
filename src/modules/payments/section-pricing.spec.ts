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

  it('charges 2,000₮ for shopping on the 18,000₮ plan, alone or with everything else', () => {
    expect(scaleToSections(18_000, ['shopping'])).toBe(2_000);
    expect(scaleToSections(18_000, ['clubs', 'shopping'])).toBe(3_800);
    expect(scaleToSections(18_000, ['hotel', 'route', 'attractions', 'clubs', 'shopping'])).toBe(21_800);
    const parts = splitAmount(21_800, ['hotel', 'route', 'attractions', 'clubs', 'shopping']);
    expect(parts.map((p) => p.amount)).toEqual([7_200, 5_400, 5_400, 1_800, 2_000]);
  });

  it('never goes below the minimum payable amount', () => {
    expect(scaleToSections(100, ['clubs'])).toBe(100);
  });

  it('splits a total so the parts add up exactly', () => {
    const parts = splitAmount(33_333, ['hotel', 'route', 'attractions']);
    expect(parts.reduce((s, p) => s + p.amount, 0)).toBe(33_333);
  });
});
