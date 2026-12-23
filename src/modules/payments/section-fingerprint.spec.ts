import { sectionFingerprint } from './section-fingerprint.js';

const base = {
  destinationKey: 'beijing',
  daysCount: 5,
  travelersCount: 2,
  nightsCount: 4,
  hotelTitle: 'Энгийн',
  hotelPricePerNight: 172071,
  transportTitle: 'Дан нислэг',
  transportPricePerPerson: 998300,
  attractions: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
};

describe('section fingerprint', () => {
  it('is stable for the same choices, whatever the attraction order', () => {
    const reordered = { ...base, attractions: [...base.attractions].reverse() };
    expect(sectionFingerprint(reordered, 'attractions')).toBe(sectionFingerprint(base, 'attractions'));
  });

  it('changes only the part whose choice changed', () => {
    const changed = { ...base, attractions: [{ id: 'a', name: 'A' }] };
    expect(sectionFingerprint(changed, 'attractions')).not.toBe(sectionFingerprint(base, 'attractions'));
    expect(sectionFingerprint(changed, 'hotel')).toBe(sectionFingerprint(base, 'hotel'));
    expect(sectionFingerprint(changed, 'route')).toBe(sectionFingerprint(base, 'route'));
  });

  it('ignores a city data reload that gives attractions new ids', () => {
    const reloaded = { ...base, attractions: base.attractions.map((a, i) => ({ ...a, id: `new-${i}` })) };
    expect(sectionFingerprint(reloaded, 'attractions')).toBe(sectionFingerprint(base, 'attractions'));
  });

  it('ignores price refreshes', () => {
    const repriced = { ...base, hotelPricePerNight: 1, transportPricePerPerson: 2 };
    for (const section of ['hotel', 'route'] as const) {
      expect(sectionFingerprint(repriced, section)).toBe(sectionFingerprint(base, section));
    }
  });

  it('changes every part when the trip itself changes', () => {
    const longer = { ...base, daysCount: 7 };
    for (const section of ['hotel', 'route', 'attractions', 'clubs', 'shopping'] as const) {
      expect(sectionFingerprint(longer, section)).not.toBe(sectionFingerprint(base, section));
    }
  });
});
