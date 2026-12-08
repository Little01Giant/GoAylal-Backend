// Mongo-н бүх collection-д байгаа тэмдэгт мөр доторх нэг URL угтварыг нөгөөгөөр сольно (R2 domain шилжилтэд).
// Анхдагч нь DRY-RUN. Бичихийн тулд --apply (алсын DB бол нэмээд --yes-remote) өгнө.
// Хэрэглээ:
//   node scripts/rewrite-media-urls.mjs --from https://pub-83fc....r2.dev --to https://cdn.goaylal.mn [--apply --yes-remote]
// Өөрчлөгдсөн дээд түвшний талбарыг л $set хийнэ. Идемпотент (дахин ажиллуулахад өөрчлөх зүйл үлдэхгүй).
import 'dotenv/config';
import mongoose from 'mongoose';

const arg = (n) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : undefined; };
const from = arg('--from')?.replace(/\/+$/, '');
const to = arg('--to')?.replace(/\/+$/, '');
const apply = process.argv.includes('--apply');
if (!from || !to) { console.error('--from болон --to шаардлагатай.'); process.exit(1); }
if (from === to) { console.error('--from ба --to ижил байна.'); process.exit(1); }

const uri = process.env.MONGODB_URI;
if (!uri) { console.error('MONGODB_URI тохируулаагүй байна.'); process.exit(1); }
if (apply && /^mongodb\+srv:/.test(uri) && !process.argv.includes('--yes-remote')) {
  console.error('Алсын DB-д бичихийн тулд --yes-remote нэмнэ үү.'); process.exit(1);
}

let hits = 0;
const rewrite = (v) => {
  if (typeof v === 'string') { if (v.startsWith(from + '/') || v === from) { hits++; return to + v.slice(from.length); } return v; }
  if (Array.isArray(v)) return v.map(rewrite);
  if (v && typeof v === 'object' && v.constructor === Object) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x)]));
  return v; // ObjectId, Date г.м. хэвээр
};

await mongoose.connect(uri);
const db = mongoose.connection.db;
let docsChanged = 0;
for (const { name } of await db.listCollections().toArray()) {
  if (name.startsWith('system.')) continue;
  const col = db.collection(name);
  let n = 0;
  for await (const doc of col.find({})) {
    const set = {};
    for (const [k, v] of Object.entries(doc)) {
      if (k === '_id') continue;
      const before = hits;
      const nv = rewrite(v);
      if (hits !== before) set[k] = nv;
    }
    if (!Object.keys(set).length) continue;
    n++;
    if (apply) await col.updateOne({ _id: doc._id }, { $set: set });
  }
  if (n) console.log(`${name}: ${n} document${apply ? ' шинэчлэгдлээ' : ' өөрчлөгдөх болно'}`);
  docsChanged += n;
}
console.log(`\nНийт: ${docsChanged} document, ${hits} URL. ${apply ? 'Хэрэглэгдлээ.' : 'DRY-RUN — юу ч бичээгүй. --apply нэмж ажиллуулна уу.'}`);
await mongoose.disconnect();
