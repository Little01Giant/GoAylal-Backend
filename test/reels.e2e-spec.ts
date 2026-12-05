import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer, get, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import nodeFetch from 'node-fetch';
import { parseScheduledAt } from '../src/modules/reels/schedule-date.js';
import { ReelQueueService } from '../src/modules/reels/reel-queue.service.js';
import { ScheduledReel, type ScheduledReelDocument } from '../src/modules/reels/schemas/scheduled-reel.schema.js';
import { ADMIN_EMAIL, bearer, createTestApp, type TestContext } from './helpers/test-app.js';

vi.mock('../src/modules/reels/reels.constants.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  POLL_INTERVAL_MS: 5,
}));

const FOLDER = 'folder-1234567890';
const VIDEO = Buffer.from('0123456789abcdefghij');
const FILES: Record<string, string> = {
  'reel-aaaaaaaaaa': FOLDER,
  'reel-bbbbbbbbbb': FOLDER,
  'outside-cccccccc': 'another-folder',
  'endless-eeeeeeee': FOLDER,
};
const CRON_SECRET = randomBytes(24).toString('hex');

/** Stands in for Google (token, metadata, media) and the Graph API. */
const meta = { containerStatus: 'FINISHED', failPublish: false, loseResponse: false, created: 0, published: 0 };
const upstream = { endlessClosed: false };

function fileJson(id: string): Record<string, unknown> {
  return { id, name: `${id}.mp4`, size: String(id === 'endless-eeeeeeee' ? 2 ** 30 : VIDEO.length), mimeType: 'video/mp4', parents: [FILES[id]], trashed: false };
}

async function answer(url: URL, requestRange: string | undefined): Promise<Response> {
  if (url.pathname.endsWith('/token')) {
    return Response.json({ access_token: 'drive-token', expires_in: 3600, token_type: 'Bearer' });
  }
  if (url.hostname === 'graph.facebook.com') {
    if (url.pathname.endsWith('/media')) {
      meta.created += 1;
      return Response.json({ id: `container-${meta.created}` });
    }
    if (url.pathname.endsWith('/media_publish')) {
      if (meta.failPublish) {
        return Response.json({ error: { message: 'boom', code: 9007 } }, { status: 400 });
      }
      meta.published += 1;
      if (meta.loseResponse) {
        meta.containerStatus = 'PUBLISHED';
        throw new Error('socket hang up');
      }
      return Response.json({ id: `media-${meta.published}` });
    }
    return Response.json({ status_code: meta.containerStatus, status: meta.containerStatus });
  }
  const id = url.pathname.split('/files/')[1];
  if (!id) {
    return Response.json({ files: Object.keys(FILES).filter((key) => FILES[key] === FOLDER).map(fileJson) });
  }
  if (!(id in FILES)) {
    return Response.json({ error: { code: 404, message: 'File not found' } }, { status: 404 });
  }
  if (url.searchParams.get('alt') !== 'media') {
    return Response.json(fileJson(id));
  }
  if (id === 'endless-eeeeeeee') {
    const chunk = new Uint8Array(65_536);
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => controller.enqueue(chunk),
      cancel: () => {
        upstream.endlessClosed = true;
      },
    });
    return new Response(body, { status: 200 });
  }
  if (!requestRange) {
    return new Response(VIDEO, { status: 200, headers: { 'content-length': String(VIDEO.length) } });
  }
  const [, from, to] = /bytes=(\d*)-(\d*)/.exec(requestRange) ?? [];
  const start = Number(from);
  if (start >= VIDEO.length) {
    return new Response('range', { status: 416 });
  }
  const end = to ? Number(to) : VIDEO.length - 1;
  const part = VIDEO.subarray(start, end + 1);
  return new Response(part, {
    status: 206,
    headers: { 'content-length': String(part.length), 'content-range': `bytes ${start}-${end}/${VIDEO.length}` },
  });
}

function startUpstream(): Server {
  return createServer((req, res) => {
    const url = new URL(`https://${(req.url ?? '/').slice(1)}`);
    void answer(url, req.headers.range).then((response) => {
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (!response.body) {
        res.end();
        return;
      }
      const body = Readable.fromWeb(response.body as never);
      res.once('close', () => body.destroy());
      body.pipe(res);
    }, () => req.socket.destroy());
  }).listen(0, '127.0.0.1');
}

describe('Reels publishing (e2e)', () => {
  let ctx: TestContext;
  let reels: Model<ScheduledReelDocument>;
  let queue: ReelQueueService;
  let admin: string;
  let server: Server;

  beforeAll(async () => {
    server = startUpstream();
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    const redirected = (input: string | URL, init?: object): unknown => {
      const url = new URL(String(input));
      return nodeFetch(`http://127.0.0.1:${port}/${url.host}${url.pathname}${url.search}`, init);
    };
    // gaxios (Drive) takes `window.fetch` when there is a window; the publisher uses the global fetch.
    vi.stubGlobal('window', { fetch: redirected });
    vi.stubGlobal('fetch', async (input: string | URL, init?: object) => {
      const response = (await redirected(input, init)) as Awaited<ReturnType<typeof nodeFetch>>;
      return new Response(await response.text(), { status: response.status });
    });
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    Object.assign(process.env, {
      IG_BUSINESS_ID: '178414000',
      META_PAGE_ACCESS_TOKEN: 'page-token',
      GOOGLE_SERVICE_ACCOUNT_EMAIL: 'reader@example.test',
      GOOGLE_PRIVATE_KEY: privateKey.replace(/\n/g, '\\n'),
      GOOGLE_DRIVE_FOLDER_ID: FOLDER,
      PUBLIC_BASE_URL: 'https://api.example.test/',
      CRON_SECRET,
    });
    ctx = await createTestApp();
    reels = ctx.app.get<Model<ScheduledReelDocument>>(getModelToken(ScheduledReel.name));
    queue = ctx.app.get(ReelQueueService);
    admin = (await ctx.makeUser(ADMIN_EMAIL, { role: 'admin' as never })).token;
  });

  afterAll(async () => {
    await ctx.close();
    vi.unstubAllGlobals();
    server.closeAllConnections();
    server.close();
  });

  beforeEach(async () => {
    await reels.deleteMany({});
    Object.assign(meta, { containerStatus: 'FINISHED', failPublish: false, loseResponse: false, created: 0, published: 0 });
  });

  const due = (extra: Record<string, unknown> = {}): Promise<unknown> =>
    reels.create({
      driveFileId: 'reel-aaaaaaaaaa',
      fileName: 'a.mp4',
      caption: 'c',
      scheduledAt: new Date(Date.now() - 1000),
      ...extra,
    });
  const job = async (): Promise<ScheduledReelDocument> => reels.findOne({ driveFileId: 'reel-aaaaaaaaaa' }).orFail();

  it('reads times without an offset as Ulaanbaatar time and rejects impossible dates', () => {
    expect(parseScheduledAt('2026-12-06T19:00')?.toISOString()).toBe('2026-12-06T11:00:00.000Z');
    expect(parseScheduledAt('2026-12-06T19:00:00Z')?.toISOString()).toBe('2026-12-06T19:00:00.000Z');
    expect(parseScheduledAt('2026-02-30T10:00')).toBeNull();
    expect(parseScheduledAt('tomorrow')).toBeNull();
  });

  it('streams full and ranged video and refuses files outside the folder', async () => {
    const full = await ctx.http.get('/api/media/drive/reel-aaaaaaaaaa').buffer(true);
    expect(full.status).toBe(200);
    expect(full.headers['content-type']).toBe('video/mp4');
    expect(full.headers['content-length']).toBe('20');
    expect(full.body.toString()).toBe(VIDEO.toString());

    const part = await ctx.http.get('/api/media/drive/reel-aaaaaaaaaa').set('Range', 'bytes=2-5').buffer(true);
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe('bytes 2-5/20');
    expect(part.headers['accept-ranges']).toBe('bytes');
    expect(part.body.toString()).toBe('2345');

    expect((await ctx.http.get('/api/media/drive/reel-aaaaaaaaaa').set('Range', 'bytes=99-')).status).toBe(416);
    expect((await ctx.http.head('/api/media/drive/reel-aaaaaaaaaa')).headers['content-length']).toBe('20');
    expect((await ctx.http.get('/api/media/drive/outside-cccccccc')).status).toBe(403);
    expect((await ctx.http.get('/api/media/drive/unknown-dddddddd')).status).toBe(403);
  });

  it('cancels the Drive download when the client hangs up', async () => {
    const app = ctx.app.getHttpServer() as Server;
    if (!app.listening) {
      await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', () => resolve()));
    }
    const { port } = app.address() as AddressInfo;
    await new Promise<void>((resolve) => {
      get(`http://127.0.0.1:${port}/api/media/drive/endless-eeeeeeee`, (res) => {
        res.once('data', () => {
          res.destroy();
          resolve();
        });
      });
    });
    await vi.waitFor(() => expect(upstream.endlessClosed).toBe(true), { timeout: 5000 });
  });

  it('protects management routes and schedules singly and in bulk', async () => {
    const item = { driveFileId: 'reel-aaaaaaaaaa', fileName: 'a.mp4', caption: 'Токио', scheduledAt: '2026-12-06T19:00' };
    expect((await ctx.http.post('/api/reels/schedule').send(item)).status).toBe(401);

    const one = await ctx.http.post('/api/reels/schedule').set(bearer(admin)).send(item);
    expect(one.status).toBe(200);
    expect(one.body.data.scheduledAt).toBe('2026-12-06T11:00:00.000Z');

    const bulk = await ctx.http
      .post('/api/reels/bulk-schedule')
      .set(bearer(admin))
      .send([item, { ...item, driveFileId: 'reel-bbbbbbbbbb' }, { ...item, driveFileId: 'outside-cccccccc' }]);
    expect(bulk.status).toBe(200);
    expect(bulk.body.data.scheduled).toHaveLength(2);
    expect(bulk.body.data.rejected).toHaveLength(1);
    expect(await reels.countDocuments()).toBe(2);

    const list = await ctx.http.get('/api/reels/drive-files').set(bearer(admin));
    expect(list.body.data[0].reel).toMatchObject({ status: 'pending', caption: 'Токио' });

    await reels.updateOne({ driveFileId: item.driveFileId }, { status: 'published' });
    expect((await ctx.http.post('/api/reels/schedule').set(bearer(admin)).send(item)).status).toBe(409);
  });

  it('answers the cron call with 202 at once and publishes in the background', async () => {
    await due();
    expect((await ctx.http.post('/api/cron/publish-reels').set(bearer('wrong'))).status).toBe(401);
    const res = await ctx.http.post('/api/cron/publish-reels').set(bearer(CRON_SECRET));
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ ok: true, message: 'Queue triggered' });
    await vi.waitFor(async () => expect((await job()).status).toBe('published'));
    expect(await job()).toMatchObject({ igMediaId: 'media-1', igContainerId: 'container-1', lockedAt: null });
  });

  it('retries once per run and fails after three attempts', async () => {
    await due();
    meta.failPublish = true;
    await queue.processQueue();
    expect(await job()).toMatchObject({ status: 'pending', retryCount: 1, lockedAt: null });
    await queue.processQueue();
    await queue.processQueue();
    expect(await job()).toMatchObject({ status: 'failed', retryCount: 3 });
    expect((await job()).errorMessage).toContain('boom');
  });

  it('does not post twice when the publish response is lost', async () => {
    await due();
    meta.loseResponse = true;
    await queue.processQueue();
    await queue.processQueue();
    expect((await job()).status).toBe('published');
    expect(meta.published).toBe(1);
  });

  it('recovers a stale job without republishing, and leaves a fresh lock alone', async () => {
    await due({ status: 'processing', lockedAt: new Date(), igContainerId: 'container-old' });
    meta.containerStatus = 'PUBLISHED';
    await queue.processQueue();
    expect((await job()).status).toBe('processing');

    await reels.updateOne({}, { lockedAt: new Date(Date.now() - 11 * 60 * 1000) });
    await queue.processQueue();
    expect((await job()).status).toBe('published');
    expect(meta.created + meta.published).toBe(0);
  });
});
