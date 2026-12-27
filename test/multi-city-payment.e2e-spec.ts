import {
  bearer,
  createTestApp,
  type TestContext,
  type TestUser,
} from './helpers/test-app.js';

const CREATE = '/api/v1/payments/multi-city/create-invoice';
const ACCESS = '/api/v1/payments/multi-city/access';

describe('Paying for a several-city calculation', () => {
  let ctx: TestContext;
  let buyer: TestUser;
  let other: TestUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    buyer = await ctx.makeUser('buyer@example.test');
    other = await ctx.makeUser('other@example.test');
  });
  afterAll(async () => ctx.close());

  const access = async (cities: string, token?: string) => {
    const req = ctx.http.get(ACCESS).query({ cities });
    const res = await (token ? req.set(bearer(token)) : req).expect(200);
    return res.body.data as { amount: number };
  };

  // What the frontend keeps of a priced trip; the names are not part of what makes it the same trip.
  const trip = (over: Record<string, unknown> = {}) => ({
    trip: {
      unfinished: false,
      travelers: 2,
      grandTotal: 3_000_000,
      stops: ['seoul', 'beijing', 'shanghai'].map((key) => ({
        key,
        name: key,
        nights: 3,
        hotelLevel: 'cheap',
        hotel: 100_000,
        food: 50_000,
        attractions: 20_000,
      })),
      sights: [{ city: 'seoul', id: 'a1', name: 'A', price: 20_000 }],
      legs: [
        {
          from: 'ulaanbaatar',
          to: 'seoul',
          price: 500_000,
          segments: [
            {
              from: 'ulaanbaatar',
              to: 'seoul',
              mode: 'flight',
              price: 500_000,
            },
          ],
        },
      ],
      ...over,
    },
  });

  const held = async (
    cities: string[],
    plan: Record<string, unknown>,
    token: string,
  ) => {
    const res = await ctx.http
      .post('/api/v1/payments/multi-city/paid-plan')
      .set(bearer(token))
      .send({ cities, plan })
      .expect(200);
    return (res.body.data as { paymentId: string | null }).paymentId;
  };

  it('tells a visitor the price', async () => {
    expect(await access('beijing,shanghai,beijing')).toMatchObject({
      amount: 13000,
    });
  });

  it('adds 2,000 for each city with attractions', async () => {
    const res = await ctx.http
      .get(
        '/api/v1/payments/multi-city/access?cities=beijing,shanghai&sights=shanghai',
      )
      .expect(200);
    expect(res.body.data).toMatchObject({
      amount: 15000,
      prices: [8000, 7000],
    });
  });

  it('refuses a guest, and a single city however often it is named', async () => {
    await ctx.http
      .post(CREATE)
      .send({ cities: ['beijing', 'shanghai'] })
      .expect(401);
    await ctx.http
      .post(CREATE)
      .set(bearer(buyer.token))
      .send({ cities: ['beijing', 'beijing'] })
      .expect(400);
    await ctx.http
      .post(CREATE)
      .set(bearer(buyer.token))
      .send({ cities: ['beijing'] })
      .expect(400);
  });

  it('opens exactly the trip paid for, and charges again once anything differs', async () => {
    const cities = ['seoul', 'beijing', 'shanghai'];
    const res = await ctx.http
      .post(CREATE)
      .set(bearer(buyer.token))
      .send({ cities, plan: trip() })
      .expect(201);
    const invoice = res.body.data as {
      transactionId: string;
      amount: number;
      qpayInvoice: { invoiceId: string };
    };
    expect(invoice.amount).toBe(15000);
    expect(await held(cities, trip(), buyer.token)).toBeNull();

    ctx.qpay.paid.add(invoice.qpayInvoice.invoiceId);
    await ctx.http
      .post(`/api/v1/payments/verify/${invoice.transactionId}`)
      .send({})
      .expect(200);

    expect(await held(cities, trip(), buyer.token)).toBe(invoice.transactionId);
    expect(await held(cities, trip(), other.token)).toBeNull();
    // Another number of travellers, another hotel, other attractions, or a price that has since changed.
    const { stops } = trip().trip;
    for (const changed of [
      { travelers: 3 },
      { stops: stops.map((s) => ({ ...s, hotelLevel: 'mid' })) },
      { sights: [{ city: 'seoul', id: 'a2' }] },
      { grandTotal: 3_100_000 },
    ]) {
      expect(await held(cities, trip(changed), buyer.token)).toBeNull();
    }
    expect(await held(['seoul', 'beijing'], trip(), buyer.token)).toBeNull();

    await ctx.http
      .post(CREATE)
      .set(bearer(buyer.token))
      .send({ cities, plan: trip() })
      .expect(409);
    await ctx.http
      .post(CREATE)
      .set(bearer(buyer.token))
      .send({ cities, plan: trip({ grandTotal: 3_100_000 }) })
      .expect(201);
  });

  it('keeps the trip as it was last asked for when a waiting invoice is reused', async () => {
    const ask = async (grandTotalCost: number) => {
      const res = await ctx.http
        .post(CREATE)
        .set(bearer(other.token))
        .send({ cities: ['beijing', 'tokyo'], plan: { grandTotalCost } })
        .expect(201);
      return res.body.data as {
        transactionId: string;
        qpayInvoice: { invoiceId: string };
      };
    };
    const first = await ask(1_000_000);
    const second = await ask(2_000_000);
    expect(second.transactionId).toBe(first.transactionId);

    // The history lists paid invoices only.
    ctx.qpay.paid.add(first.qpayInvoice.invoiceId);
    await ctx.http
      .post(`/api/v1/payments/verify/${first.transactionId}`)
      .send({})
      .expect(200);

    const res = await ctx.http
      .get('/api/v1/payments/my')
      .set(bearer(other.token))
      .expect(200);
    expect(JSON.stringify(res.body.data)).toContain('2000000');
  });
});
