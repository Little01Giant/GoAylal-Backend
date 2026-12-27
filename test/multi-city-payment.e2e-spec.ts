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
    return res.body.data as { paid: boolean; amount: number };
  };

  it('tells a visitor the price without saying anything is paid', async () => {
    expect(await access('beijing,shanghai,beijing')).toMatchObject({
      paid: false,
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
      paid: false,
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

  it('charges the server price and opens those cities for the payer only', async () => {
    const res = await ctx.http
      .post(CREATE)
      .set(bearer(buyer.token))
      .send({ cities: ['seoul', 'beijing', 'shanghai'] })
      .expect(201);
    const invoice = res.body.data as {
      transactionId: string;
      amount: number;
      qpayInvoice: { invoiceId: string };
    };
    expect(invoice.amount).toBe(15000);
    expect((await access('beijing,shanghai,seoul', buyer.token)).paid).toBe(
      false,
    );

    ctx.qpay.paid.add(invoice.qpayInvoice.invoiceId);
    await ctx.http
      .post(`/api/v1/payments/verify/${invoice.transactionId}`)
      .send({})
      .expect(200);

    expect((await access('beijing,shanghai,seoul', buyer.token)).paid).toBe(
      true,
    );
    expect((await access('seoul,beijing', buyer.token)).paid).toBe(true);
    expect((await access('beijing,tokyo', buyer.token)).paid).toBe(false);
    expect((await access('beijing,shanghai,seoul', other.token)).paid).toBe(
      false,
    );
    await ctx.http
      .post(CREATE)
      .set(bearer(buyer.token))
      .send({ cities: ['beijing', 'seoul'] })
      .expect(409);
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
