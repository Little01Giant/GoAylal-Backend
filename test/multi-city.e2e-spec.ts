import { DestinationsService } from '../src/modules/destinations/destinations.service.js';
import { UserRole } from '../src/modules/auth/schemas/user.schema.js';
import { makeCity } from './helpers/catalog-fixture.js';
import {
  ADMIN_EMAIL,
  bearer,
  createTestApp,
  type TestContext,
} from './helpers/test-app.js';

const link = (
  from: string,
  to: string,
  price: number,
  mode = 'flight',
  direct = true,
) => ({
  from,
  to,
  mode,
  price,
  direct,
  checkedAt: '2026-12-26',
  sourceUrl: 'https://www.trip.com/flights/test',
});

const NETWORK = {
  links: [
    link('ulaanbaatar', 'beijing', 200_000, 'overland'),
    link('beijing', 'ulaanbaatar', 200_000, 'overland'),
    link('ulaanbaatar', 'bangkok', 1_500_000),
    link('bangkok', 'ulaanbaatar', 1_100_000),
    link('beijing', 'bangkok', 450_000),
    link('bangkok', 'beijing', 450_000),
    link('bangkok', 'phuket', 145_000),
    link('phuket', 'bangkok', 145_000),
  ],
  tags: [
    { key: 'phuket', tags: ['beach', 'island'] },
    { key: 'bangkok', tags: ['shopping', 'nightlife'] },
  ],
  routes: [
    {
      key: 'bangkok-phuket',
      rank: 1,
      stops: [
        { key: 'bangkok', nights: 3 },
        { key: 'phuket', nights: 4 },
      ],
    },
    {
      key: 'gone',
      rank: 2,
      stops: [
        { key: 'bangkok', nights: 2 },
        { key: 'nowhere', nights: 2 },
      ],
    },
  ],
};

describe('Multi-city trips', () => {
  let ctx: TestContext;
  let adminToken: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    const destinations = ctx.app.get(DestinationsService);
    for (const [key, name] of [
      ['beijing', 'Бээжин'],
      ['bangkok', 'Бангкок'],
      ['phuket', 'Пукет'],
      ['atlantis', 'Атлантис'],
    ] as const) {
      await destinations.upsertCity({
        ...makeCity(key, name, 12),
        dailyFoodCost: 50_000,
      });
    }
    adminToken = (await ctx.makeUser(ADMIN_EMAIL, { role: UserRole.ADMIN }))
      .token;
    await ctx.http
      .put('/api/v1/admin/multi-city/network')
      .set(bearer(adminToken))
      .send(NETWORK)
      .expect(200);
  });
  afterAll(async () => ctx.close());

  it('lets only an admin change the network, and importing twice adds nothing', async () => {
    await ctx.http
      .put('/api/v1/admin/multi-city/network')
      .send(NETWORK)
      .expect(401);
    const visitor = await ctx.makeUser('visitor@example.test');
    await ctx.http
      .put('/api/v1/admin/multi-city/network')
      .set(bearer(visitor.token))
      .send(NETWORK)
      .expect(403);
    const again = await ctx.http
      .put('/api/v1/admin/multi-city/network')
      .set(bearer(adminToken))
      .send(NETWORK)
      .expect(200);
    expect(again.body.data).toEqual({
      links: NETWORK.links.length,
      tagged: 2,
      routes: 2,
    });
  });

  it('lists the cities the network reaches, with their tags and whether they have a direct flight', async () => {
    const { body } = await ctx.http
      .get('/api/v1/multi-city/cities')
      .expect(200);
    const byKey = Object.fromEntries(
      (body.data as { key: string }[]).map((c) => [c.key, c]),
    );
    expect(Object.keys(byKey).sort()).toEqual(['bangkok', 'beijing', 'phuket']);
    expect(byKey['bangkok']).toMatchObject({
      directFlight: true,
      tags: ['shopping', 'nightlife'],
    });
    expect(byKey['phuket']).toMatchObject({ directFlight: false });
  });

  it('suggests what to add, what to stop at on the way and how to get there', async () => {
    const { body } = await ctx.http
      .get('/api/v1/multi-city/suggestions?stops=phuket')
      .expect(200);
    const { onTheWay, nearby, themes } = body.data;
    expect(onTheWay.map((c: { key: string }) => c.key)).toEqual(['bangkok']);
    expect(nearby.map((c: { key: string }) => c.key)).toEqual(['bangkok']);
    expect(nearby[0].via).toMatchObject({ key: 'phuket', mode: 'flight' });
    expect(themes.nightlife.map((c: { key: string }) => c.key)).toEqual([
      'bangkok',
    ]);
    expect(themes.beach).toEqual([]);
    expect(JSON.stringify(body)).not.toContain('trip.com/flights');
  });

  it('quotes a trip: cheapest order, the legs and the costs of each city', async () => {
    const { body } = await ctx.http
      .post('/api/v1/multi-city/quote')
      .send({
        stops: [
          { key: 'phuket', nights: 3 },
          { key: 'bangkok', nights: 2 },
        ],
        travelers: 2,
      })
      .expect(200);
    const quote = body.data;
    expect([...quote.order].sort()).toEqual(['bangkok', 'phuket']);
    expect(quote.legs).toHaveLength(3);
    // Fixture hotels: 2 stars = 80,000 a night; two travellers share one room.
    expect(quote.rooms).toBe(1);
    expect(quote.hotelTotal).toBe(80_000 * 5);
    // Five nights are six days of food.
    expect(quote.foodTotal).toBe(50_000 * 6 * 2);
    expect(quote.grandTotal).toBe(
      quote.transportTotal +
        quote.hotelTotal +
        quote.foodTotal +
        quote.attractionsTotal,
    );
    expect(quote.perPerson).toBe(Math.round(quote.grandTotal / 2));
  });

  it('takes the cheapest tickets over the border, or the ones asked for out and back', async () => {
    const trip = { stops: [{ key: 'phuket', nights: 2 }], travelers: 2 };
    const quote = async (body: object) =>
      (
        await ctx.http
          .post('/api/v1/multi-city/quote')
          .send({ ...trip, ...body })
          .expect(200)
      ).body.data;
    const keys = (ways: { key: string }[]) => ways.map((w) => w.key);

    const cheapest = await quote({});
    expect(cheapest.way).toBe('overland:beijing');
    expect(cheapest.back).toBe('overland:beijing');
    expect(keys(cheapest.ways)).toEqual(['overland:beijing', 'flight:bangkok']);
    expect(keys(cheapest.backs)).toEqual([
      'overland:beijing',
      'flight:bangkok',
    ]);
    expect(cheapest.ways[0].path[0]).toBe('Улаанбаатар');
    expect(cheapest.backs[0].path.at(-1)).toBe('Улаанбаатар');
    // Each side is priced on its own, and together they are the trip's transport.
    expect((cheapest.ways[0].price + cheapest.backs[0].price) * 2).toBe(
      cheapest.transportTotal,
    );

    const mixed = await quote({ back: 'flight:bangkok' });
    expect(mixed.way).toBe('overland:beijing');
    expect(mixed.back).toBe('flight:bangkok');

    // A ticket the network does not have is dropped.
    const unknown = await quote({ way: 'flight:nowhere' });
    expect(unknown.way).toBe('overland:beijing');
    await ctx.http
      .post('/api/v1/multi-city/quote')
      .send({ ...trip, back: 'boat:bangkok' })
      .expect(400);
    await ctx.http
      .get('/api/v1/multi-city/suggestions?stops=phuket&back=flight:bangkok')
      .expect(200);
  });

  it('keeps the cities in order and takes the hotel and the hop chosen for each', async () => {
    const stops = [
      { key: 'bangkok', nights: 2 },
      { key: 'phuket', nights: 2 },
    ];
    const quote = async (list: object[]) =>
      (
        await ctx.http
          .post('/api/v1/multi-city/quote')
          .send({ stops: list, travelers: 2, keepOrder: true })
          .expect(200)
      ).body.data;

    const plain = await quote(stops);
    expect(plain.order).toEqual(['bangkok', 'phuket']);
    expect(plain.hops).toHaveLength(1);
    expect(plain.hops[0].options.length).toBeGreaterThan(0);

    const dearer = await quote([
      stops[0]!,
      {
        ...stops[1]!,
        hotelLevel: 'top',
        mode: plain.hops[0].options[0].mode || undefined,
      },
    ]);
    expect(dearer.hotelTotal).toBeGreaterThan(plain.hotelTotal);

    await ctx.http
      .post('/api/v1/multi-city/quote')
      .send({ stops: [{ ...stops[0]!, mode: 'boat' }], travelers: 2 })
      .expect(400);
  });

  it('lets a city be visited again, though not twice running', async () => {
    const send = (stops: object[]) =>
      ctx.http
        .post('/api/v1/multi-city/quote')
        .send({ stops, travelers: 2, keepOrder: true });
    const res = await send([
      { key: 'bangkok', nights: 2 },
      { key: 'phuket', nights: 2 },
      { key: 'bangkok', nights: 1 },
    ]).expect(200);
    expect(res.body.data.order).toEqual(['bangkok', 'phuket', 'bangkok']);
    expect(res.body.data.stops).toHaveLength(3);
    expect(res.body.data.stops[2].attractions).toBe(0);

    await send([
      { key: 'bangkok', nights: 2 },
      { key: 'bangkok', nights: 1 },
    ]).expect(400);
  });

  it('offers places to end the trip from the second city on', async () => {
    const get = (stops: string) =>
      ctx.http.get(`/api/v1/multi-city/suggestions?stops=${stops}`).expect(200);
    expect((await get('bangkok')).body.data.exits).toEqual([]);

    const { exits } = (await get('bangkok,phuket')).body.data;
    expect(exits.length).toBeGreaterThan(0);
    expect(exits.map((exit: { key: string }) => exit.key)).not.toContain(
      'phuket',
    );
    const prices = exits.map((exit: { price: number }) => exit.price);
    expect(prices).toEqual([...prices].sort((a: number, b: number) => a - b));
  });

  it('counts the attractions the traveller picked', async () => {
    const total = async (sights?: string[]) => {
      const res = await ctx.http
        .post('/api/v1/multi-city/quote')
        .send({
          stops: [{ key: 'bangkok', nights: 2, ...(sights && { sights }) }],
          travelers: 2,
        })
        .expect(200);
      return res.body.data.attractionsTotal as number;
    };
    const city = await ctx.http.get('/api/v1/destinations/bangkok').expect(200);
    const [first] = city.body.data.attractions as {
      id: string;
      estimatedCost: number;
    }[];
    expect(await total([])).toBe(0);
    expect(await total([first!.id, 'unknown'])).toBe(first!.estimatedCost * 2);
    expect(await total()).toBeGreaterThanOrEqual(first!.estimatedCost * 2);
  });

  it('offers the ready routes it can still travel, priced like a quote for two', async () => {
    const { body } = await ctx.http
      .get('/api/v1/multi-city/routes')
      .expect(200);
    expect(body.data.map((r: { key: string }) => r.key)).toEqual([
      'bangkok-phuket',
    ]);
    const [route] = body.data;
    expect(route.days).toBe(8);
    expect(route.tags).toEqual(['beach', 'island', 'shopping', 'nightlife']);
    const quote = await ctx.http
      .post('/api/v1/multi-city/quote')
      .send({
        stops: [
          { key: 'bangkok', nights: 3 },
          { key: 'phuket', nights: 4 },
        ],
        travelers: 2,
      })
      .expect(200);
    expect(route.perPerson).toBe(quote.body.data.perPerson);
    expect(route.stops.map((s: { key: string }) => s.key)).toEqual(
      quote.body.data.order,
    );
  });

  it('offers the big hubs home from a city with no direct flight, however dear', async () => {
    const destinations = ctx.app.get(DestinationsService);
    await destinations.upsertCity({
      ...makeCity('shanghai', 'Шанхай', 12),
      dailyFoodCost: 50_000,
    });
    await ctx.http
      .put('/api/v1/admin/multi-city/network')
      .set(bearer(adminToken))
      .send({
        links: [
          link('phuket', 'shanghai', 900_000),
          link('shanghai', 'ulaanbaatar', 900_000),
        ],
        tags: [],
        routes: [],
      })
      .expect(200);
    const backs = async (keys: string[]) =>
      (
        await ctx.http
          .post('/api/v1/multi-city/quote')
          .send({
            stops: keys.map((key) => ({ key, nights: 2 })),
            travelers: 2,
            keepOrder: true,
          })
          .expect(200)
      ).body.data.backs.map((w: { key: string }) => w.key);

    expect(await backs(['phuket'])).toContain('flight:shanghai');
    // Bangkok flies home itself, so no dearer detour is put beside it.
    expect(await backs(['bangkok'])).not.toContain('flight:shanghai');
  });

  it('refuses a city it does not know, a repeated city and an impossible body', async () => {
    await ctx.http
      .get('/api/v1/multi-city/suggestions?stops=atlantis')
      .expect(404);
    await ctx.http.get('/api/v1/multi-city/suggestions?stops=../x').expect(400);
    const stop = { key: 'bangkok', nights: 2 };
    await ctx.http
      .post('/api/v1/multi-city/quote')
      .send({ stops: [stop, stop], travelers: 1 })
      .expect(400);
    await ctx.http
      .post('/api/v1/multi-city/quote')
      .send({ stops: [], travelers: 1 })
      .expect(400);
    await ctx.http
      .post('/api/v1/multi-city/quote')
      .send({ stops: [stop], travelers: 0 })
      .expect(400);
  });
});
