/**
 * Puts checked flight fares into the local multi-city data. Without --write it only shows the changes.
 *
 *   node apply-network.mjs <price-check.json> [--write] [--network <network.json>]
 *
 * price-check.json: { "checkedOn": "YYYY-MM-DD", "legs": [{ "from": "beijing", "to": "seoul", "new": 422800 }] }
 */
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const at = args.indexOf('--network');
const file = at >= 0 ? args[at + 1] : 'D:/Projects/GoAylal/multi-city/data/network.json';
const checkFile = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
if (!checkFile) throw new Error('usage: node apply-network.mjs <price-check.json> [--write] [--network <network.json>]');
const read = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));

const check = read(checkFile);
if (!/^\d{4}-\d{2}-\d{2}$/.test(check.checkedOn ?? '')) throw new Error('checkedOn must be YYYY-MM-DD');
const network = read(file);
let changed = 0;
const missing = [];
for (const leg of check.legs) {
  if (!Number.isInteger(leg.new) || leg.new <= 0) throw new Error(`${leg.from}>${leg.to}: price must be a positive integer`);
  const link = network.links.find((l) => l.mode === 'flight' && l.from === leg.from && l.to === leg.to);
  if (!link) {
    missing.push(`${leg.from}>${leg.to}`);
    continue;
  }
  if (link.price !== leg.new) {
    changed += 1;
    console.log(`${leg.from}>${leg.to} ${link.price} -> ${leg.new}`);
  }
  Object.assign(link, { price: leg.new, estimated: false, checkedAt: check.checkedOn });
}
console.log(`legs ${check.legs.length}, changed ${changed}, not in the network ${missing.length}`, missing.join(' '));

if (args.includes('--write')) {
  const backup = `${file}.bak-${check.checkedOn}`;
  if (!existsSync(backup)) copyFileSync(file, backup);
  writeFileSync(file, JSON.stringify(network, null, 1));
  console.log(`written; previous file: ${backup}`);
} else {
  console.log('dry run: add --write to save');
}
