import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { DestinationsService } from '../src/modules/destinations/destinations.service.js';
import { SuggestedTrip, type SuggestedTripDocument } from '../src/modules/destinations/schemas/suggested-trip.schema.js';
import { UserRole } from '../src/modules/auth/schemas/user.schema.js';
import { makeCity } from './helpers/catalog-fixture.js';
import { ADMIN_EMAIL, bearer, createTestApp, type TestContext, type TestUser } from './helpers/test-app.js';

const INVOICE = '/api/v1/payments/qpay/create-invoice';
const extras = (city: string) => `/api/v1/payments/city-extras/${city}`;

const PAID = {
  clubs: [{ name: 'Secret Club', kind: 'Techno', area: 'Secret Street', description: 'd', sourceUrl: 'https://source.invalid/x' }],
  shops: [{ name: 'Secret Mall', kind: 'mall' as const, area: 'Secret Road', description: 'd' }],
};

describe('Club and shop information is only for those who unlocked it', () => {
  let ctx: TestContext;
  let buyer: TestUser;
  let other: TestUser;
  let admin: TestUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    const destinations = ctx.app.get(DestinationsService);
    await destinations.upsertCity({ ...makeCity('beijing', 'Бээжин'), ...PAID });
    await destinations.upsertCity({ ...makeCity('manila', 'Манила'), ...PAID });
    const trips = ctx.app.get<Model<SuggestedTripDocument>>(getModelToken(SuggestedTrip.name));
    const trip = { title: 'Бэлэн аялал', country: 'Филиппин', imageUrl: 'https://img.example.test/1.webp' };
    await trips.create([
      { ...trip, slug: 'trip-manila', destination: 'Манила, Филиппин', isFree: true },
      { ...trip, slug: 'trip-beijing', destination: 'Бээжин, Хятад', isFree: false },
    ]);
    buyer = await ctx.makeUser('buyer@example.test');
    other = await ctx.makeUser('other@example.test');
    admin = await ctx.makeUser(ADMIN_EMAIL, { role: UserRole.ADMIN });
  });
  afterAll(async () => ctx.close());

  const invoiceFor = async (sections: string[], city = 'beijing', daysCount = 3) => {
    const res = await ctx.http
      .post(INVOICE)
      .set(bearer(buyer.token))
      .send({ sections, planSnapshot: { destinationKey: city, destinationName: city, daysCount } })
      .expect(201);
    return res.body.data as { transactionId: string; qpayInvoice: { invoiceId: string } };
  };

  const pay = async (invoice: Awaited<ReturnType<typeof invoiceFor>>) => {
    ctx.qpay.paid.add(invoice.qpayInvoice.invoiceId);
    await ctx.http.post(`/api/v1/payments/verify/${invoice.transactionId}`).send({}).expect(200);
  };

  const read = async (city: string, token?: string, trip?: string) => {
    const req = ctx.http.get(extras(city)).query(trip ? { trip } : {});
    const res = await (token ? req.set(bearer(token)) : req).expect(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    return res.body.data as { clubs?: { name: string }[]; shops?: { name: string }[] };
  };

  it('keeps every name and address out of the public city', async () => {
    const res = await ctx.http.get('/api/v1/destinations/beijing').expect(200);
    expect(JSON.stringify(res.body)).not.toContain('Secret');
    expect(res.body.data).toMatchObject({ clubCount: 1, shopCounts: { mall: 1, outlet: 0, local: 0 } });
  });

  it('gives nothing to a visitor, to a signed-in user who has not paid, or for an invoice still unpaid', async () => {
    expect(await read('beijing')).toEqual({});
    expect(await read('beijing', other.token)).toEqual({});
    await invoiceFor(['clubs', 'shopping'], 'beijing', 9);
    expect(await read('beijing', buyer.token)).toEqual({});
    await ctx.http.get(extras('beijing')).set('Authorization', 'Bearer forged.token.value').expect(401);
  });

  it('gives a buyer exactly the parts they paid for, in that city only', async () => {
    await pay(await invoiceFor(['clubs']));
    const first = await read('beijing', buyer.token);
    expect(first.clubs?.map((c) => c.name)).toEqual(['Secret Club']);
    expect(first.clubs?.[0]).not.toHaveProperty('sourceUrl');
    expect(first).not.toHaveProperty('shops');

    await pay(await invoiceFor(['shopping']));
    const both = await read('beijing', buyer.token);
    expect(both.clubs).toHaveLength(1);
    expect(both.shops?.map((s) => s.name)).toEqual(['Secret Mall']);

    expect(await read('manila', buyer.token)).toEqual({});
    expect(await read('beijing', other.token)).toEqual({});
  });

  it('gives an admin both parts', async () => {
    const data = await read('beijing', admin.token);
    expect(data.clubs).toHaveLength(1);
    expect(data.shops).toHaveLength(1);
  });

  it('opens a free ready plan to everyone, for its own city only', async () => {
    const data = await read('manila', undefined, 'trip-manila');
    expect(data.clubs).toHaveLength(1);
    expect(data.shops).toHaveLength(1);
    expect(await read('beijing', undefined, 'trip-manila')).toEqual({});
    expect(await read('beijing', undefined, 'trip-beijing')).toEqual({});
  });

  it('does not let a free plan checkout that names another city open that city', async () => {
    await ctx.http
      .post(INVOICE)
      .set(bearer(other.token))
      .send({
        tripSlug: 'trip-manila',
        sections: ['clubs', 'shopping'],
        planSnapshot: { destinationKey: 'beijing', destinationName: 'Бээжин' },
      })
      .expect(201);
    expect(await read('beijing', other.token)).toEqual({});
  });

  it('refuses a guest who tries to pay for information only an account can be shown', async () => {
    for (const sections of [['clubs'], ['hotel', 'shopping']]) {
      await ctx.http
        .post(INVOICE)
        .send({ email: 'guest@example.test', sections, planSnapshot: { destinationKey: 'beijing' } })
        .expect(401);
    }
    await ctx.http
      .post(INVOICE)
      .send({ email: 'guest@example.test', sections: ['hotel'], planSnapshot: { destinationKey: 'beijing' } })
      .expect(201);
  });

  it('tells anyone what the app guides cost, and charges that', async () => {
    const price = await ctx.http.get('/api/v1/payments/apps/price').expect(200);
    expect(price.body.data).toEqual({ amount: 2500, currency: 'MNT' });
    const invoice = await ctx.http
      .post('/api/v1/payments/apps/create-invoice')
      .set(bearer(other.token))
      .send({ country: 'japan' })
      .expect(201);
    expect(invoice.body.data.amount).toBe(price.body.data.amount);
  });

  it('adds the app guides to a plan invoice, keeps that plan in the history and never charges them twice', async () => {
    const shopper = await ctx.makeUser('shopper@example.test');
    const plan = { sections: ['hotel'], planSnapshot: { destinationKey: 'beijing', daysCount: 4 } };
    const order = async (body: object) =>
      (await ctx.http.post(INVOICE).set(bearer(shopper.token)).send(body).expect(201)).body.data;

    const without = await order(plan);
    const both = await order({ ...plan, appsCountry: 'china' });
    expect(both.amount).toBe(without.amount + 2500);
    expect(both.transactionId).not.toBe(without.transactionId);
    await pay(both);

    const countries = await ctx.http.get('/api/v1/payments/apps/access').set(bearer(shopper.token)).expect(200);
    expect(countries.body.data.countries).toEqual(['china']);
    const history = await ctx.http.get('/api/v1/payments/my').set(bearer(shopper.token)).expect(200);
    expect(history.body.data.map((item: { amount: number }) => item.amount)).toEqual([both.amount]);

    const again = await order({ ...plan, planSnapshot: { destinationKey: 'beijing', daysCount: 5 }, appsCountry: 'china' });
    expect(again.amount).toBe(without.amount);

    await ctx.http.post(INVOICE).send({ ...plan, email: 'guest@example.test', appsCountry: 'china' }).expect(401);
    await ctx.http.post(INVOICE).set(bearer(shopper.token)).send({ ...plan, appsCountry: 'mars' }).expect(400);
  });

  it('answers 404 for a city that does not exist', async () => {
    await ctx.http.get(extras('atlantis')).expect(404);
  });
});
