/**
 * The ready multi-city plans' real prices under two sets of network data, as the server itself quotes them.
 * Starts two throw-away demo servers (in-memory database, no .env). Needs `npm run build` first.
 *
 *   node compare-routes.mjs <old network.json> <new network.json>
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const DEMO = 'D:/Projects/GoAylal/multi-city/demo/demo-backend.mjs';
const files = process.argv.slice(2);
if (files.length !== 2) throw new Error('usage: node compare-routes.mjs <old network.json> <new network.json>');

async function quote(network, port) {
  const db = mkdtempSync(join(tmpdir(), 'ga-compare-'));
  const server = spawn(process.execPath, [DEMO], {
    env: { ...process.env, DEMO_NETWORK: resolve(network), DEMO_PORT: String(port), DEMO_DB: db },
    stdio: 'ignore',
  });
  try {
    for (let i = 0; i < 120; i += 1) {
      await new Promise((r) => setTimeout(r, 1000));
      if (server.exitCode !== null) throw new Error(`demo server stopped (${server.exitCode}); is port ${port} free?`);
      try {
        const answer = await fetch(`http://127.0.0.1:${port}/api/v1/multi-city/routes`);
        if (!answer.ok) continue;
        const body = await answer.json();
        return new Map((body.data ?? body).map((route) => [route.key, route.perPerson]));
      } catch {
        // not listening yet
      }
    }
    throw new Error('demo server did not start');
  } finally {
    server.kill();
    await new Promise((r) => setTimeout(r, 1500));
    try {
      rmSync(db, { recursive: true, force: true });
    } catch {
      // the database process may still hold its files; the temp folder is cleaned by the system
    }
  }
}

const before = await quote(files[0], 4011);
const after = await quote(files[1], 4012);
const rows = [...after].map(([key, price]) => ({ key, old: before.get(key), new: price, diff: price - (before.get(key) ?? price) }));
for (const row of rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))) console.log(`${row.key} ${row.old} -> ${row.new} ${row.diff}`);
console.log(`up ${rows.filter((r) => r.diff > 0).length}, down ${rows.filter((r) => r.diff < 0).length}, same ${rows.filter((r) => r.diff === 0).length}`);
