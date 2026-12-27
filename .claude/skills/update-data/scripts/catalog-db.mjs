/**
 * Reads the catalog with its price sources, or changes listed fields of rows that already exist.
 * Never inserts or deletes. Connects with MONGODB_URI (from the environment, else .env); ask the owner first.
 *
 *   node catalog-db.mjs export <folder>
 *   node catalog-db.mjs apply <changes.json> [--write]     (dry run without --write; saves <changes>.undo.json)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const require = createRequire(join(root, 'package.json'));
if (!process.env.MONGODB_URI && !process.env.DATABASE_URI) require('dotenv').config({ path: join(root, '.env'), quiet: true });
const mongoose = require('mongoose');

/** What finds a row, and what may be changed on it. */
const RULES = {
  destinations: { match: ['key'], set: ['dailyFoodCost', 'dailyFoodCostPlentiful', 'travelTips', 'clubs', 'shops'] },
  attractions: { match: ['destinationKey', 'seedId'], set: ['estimatedCost', 'description', 'sourceUrl', 'priceCheckedAt'] },
  hotels: { match: ['destinationKey', 'seedId'], set: ['pricePerNight', 'name', 'locationDesc', 'sourceUrl', 'priceCheckedAt'] },
  transports: { match: ['destinationKey', 'seedId'], set: ['pricePerPerson', 'durationText', 'description', 'sourceUrl', 'priceCheckedAt'] },
  suggested_trips: { match: ['slug'], set: ['startingPrice'] },
  city_links: { match: ['from', 'to', 'mode'], set: ['price', 'direct', 'estimated', 'checkedAt', 'sourceUrl'] },
};
const MONEY = new Set(['estimatedCost', 'pricePerNight', 'pricePerPerson', 'startingPrice', 'price', 'dailyFoodCost', 'dailyFoodCostPlentiful']);

const [command, target] = process.argv.slice(2);
const write = process.argv.includes('--write');
if (!['export', 'apply'].includes(command) || !target) throw new Error('usage: catalog-db.mjs export <folder> | apply <changes.json> [--write]');
const uri = process.env.MONGODB_URI ?? process.env.DATABASE_URI;
if (!uri) throw new Error('MONGODB_URI is not set');

// Everything is checked before the database is touched.
let changes = [];
if (command === 'apply') {
  changes = JSON.parse(readFileSync(target, 'utf8').replace(/^\uFEFF/, ''));
  for (const [i, { collection, match, set }] of changes.entries()) {
    const rule = RULES[collection];
    if (!rule) throw new Error(`#${i}: unknown collection ${collection}`);
    if (rule.match.some((k) => typeof match?.[k] !== 'string' || !match[k]) || Object.keys(match).length !== rule.match.length) {
      throw new Error(`#${i}: match must be exactly ${rule.match.join(' + ')}`);
    }
    for (const [field, value] of Object.entries(set ?? {})) {
      if (!rule.set.includes(field)) throw new Error(`#${i}: ${collection}.${field} may not be changed here`);
      if (MONEY.has(field) && !(Number.isInteger(value) && value >= 0)) throw new Error(`#${i}: ${field} must be a whole number of MNT`);
    }
  }
}

await mongoose.connect(uri);
try {
  const db = mongoose.connection.db;
  if (command === 'export') {
    mkdirSync(target, { recursive: true });
    for (const name of Object.keys(RULES)) {
      const rows = await db.collection(name).find({}).toArray();
      writeFileSync(join(target, `${name}.json`), JSON.stringify(rows, null, 1));
      console.log(name, rows.length);
    }
  } else {
    const undo = [];
    const missing = [];
    const todo = [];
    for (const { collection, match, set } of changes) {
      const row = await db.collection(collection).findOne(match);
      if (!row) {
        missing.push(`${collection} ${Object.values(match).join('/')}`);
        continue;
      }
      const differs = Object.entries(set).filter(([k, v]) => JSON.stringify(row[k]) !== JSON.stringify(v));
      if (differs.length === 0) continue;
      for (const [k, v] of differs) if (MONEY.has(k)) console.log(`${collection} ${Object.values(match).join('/')} ${k} ${row[k]} -> ${v}`);
      // A field that was not there before is left in place by an undo.
      undo.push({ collection, match, set: Object.fromEntries(differs.filter(([k]) => row[k] !== undefined).map(([k]) => [k, row[k]])) });
      todo.push({ collection, match, set: Object.fromEntries(differs) });
    }
    console.log(`rows to change ${todo.length}, not found ${missing.length}`, missing.slice(0, 20).join(', '));
    if (write && todo.length > 0) {
      const undoFile = `${target}.undo.json`;
      writeFileSync(undoFile, JSON.stringify(undo, null, 1), { flag: 'wx' });
      for (const { collection, match, set } of todo) await db.collection(collection).updateOne(match, { $set: set });
      console.log(`written; to undo: catalog-db.mjs apply ${undoFile} --write`);
    } else if (!write) {
      console.log('dry run: nothing was written');
    }
  }
} finally {
  await mongoose.disconnect();
}
