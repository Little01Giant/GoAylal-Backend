// Paste into javascript_tool on an open https://www.trip.com tab (see ../reference/collect.md).
// Reads one-way fares for departures 21-42 days from today. JOBS = [from, to, 1 if a nonstop flight exists else 0].
// Starts in the background; poll `window.__scan` (done, total, stop, finished), then run __scan.report().
const JOBS = [['uln', 'bjs', 1], ['bjs', 'uln', 1]];

const day = (n) => new Date(Date.now() + n * 864e5);
// The local date: toISOString() is UTC, which is still yesterday in the early hours here.
const iso = (d) => d.toLocaleDateString('en-CA');
// Each page's date strip covers about a week either side, so these two cover the whole window.
const DATES = [iso(day(28)), iso(day(35))];
const FIRST = iso(day(21));
const LAST = iso(day(42));
const S = (window.__scan = { res: JSON.parse(localStorage.getItem('__gaScan') || '{}'), stop: null, done: 0, finished: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Jan 25" on a page asked about `asked` (YYYY-MM-DD), as YYYY-MM-DD; the year turns over in December. */
function fullDate(month, dayOfMonth, asked) {
  const m = MONTHS.indexOf(month) + 1;
  let year = Number(asked.slice(0, 4));
  const askedMonth = Number(asked.slice(5, 7));
  if (m === 12 && askedMonth === 1) year -= 1;
  if (m === 1 && askedMonth === 12) year += 1;
  return `${year}-${String(m).padStart(2, '0')}-${dayOfMonth.padStart(2, '0')}`;
}

async function one(job) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:0;top:0;width:1300px;height:900px;opacity:0.01;pointer-events:none;z-index:-1';
  frame.src = `/flights/showfarefirst?dcity=${job.from}&acity=${job.to}&ddate=${job.date}&triptype=ow&class=y&lowpricesource=searchform&quantity=1&searchboxarg=t${job.direct ? '&nonstoponly=on' : ''}&locale=en-XX&curr=MNT`;
  document.body.appendChild(frame);
  let last = '';
  let same = 0;
  let prices = {};
  for (let i = 0; i < 40; i += 1) {
    await sleep(1000);
    const doc = frame.contentDocument;
    if (!doc?.body) continue;
    const text = doc.body.innerText || '';
    if (/captcha|verify you are human|unusual traffic|access denied|430 /i.test(`${doc.title} ${text.slice(0, 600)}`)) {
      S.stop = `blocked: ${doc.title}`;
      break;
    }
    const found = {};
    for (const item of doc.querySelectorAll('.calendar-item')) {
      const match = item.innerText.replace(/\s+/g, ' ').replace('MNT ', '').match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})\s+([\d,]+)/);
      if (match) found[fullDate(match[1], match[2], job.date)] = Number(match[3].replace(/,/g, ''));
    }
    const signature = JSON.stringify(found);
    if (signature === last && signature !== '{}') same += 1;
    else {
      same = 0;
      last = signature;
    }
    prices = found;
    const loading = /Loading the best deals/.test(text);
    const count = Object.keys(found).length;
    if (!loading && ((count >= 8 && same >= 3) || same >= 12)) break;
    if (!loading && i > 20 && count === 0) break;
  }
  frame.remove();
  const merged = { ...S.res[job.key]?.p, ...prices };
  S.res[job.key] = { n: Object.keys(merged).length, p: merged };
  S.done += 1;
  localStorage.setItem('__gaScan', JSON.stringify(S.res));
}

const queue = [];
for (const [from, to, direct] of JOBS) {
  for (const date of DATES) {
    const key = `${from}>${to}@${date}`;
    if (!(S.res[key]?.n >= 8)) queue.push({ from, to, direct, date, key });
  }
}
S.total = queue.length;

/** The cheapest fare of each direction inside the window: "uln>bjs 546300 2027-01-25 21" (price, date, days read). */
S.report = (start = 0, size = 12) => {
  const byLeg = {};
  for (const [key, value] of Object.entries(S.res)) {
    const leg = key.split('@')[0];
    for (const [date, price] of Object.entries(value.p)) if (date >= FIRST && date <= LAST) (byLeg[leg] ||= {})[date] = price;
  }
  const rows = Object.entries(byLeg).map(([leg, prices]) => {
    const [date, price] = Object.entries(prices).reduce((a, b) => (b[1] < a[1] ? b : a));
    return `${leg} ${price} ${date} ${Object.keys(prices).length}`;
  });
  return { legs: rows.length, rows: rows.slice(start, start + size).join('; ') };
};

(async () => {
  let next = 0;
  const worker = async () => {
    while (next < queue.length && !S.stop) {
      const job = queue[next];
      next += 1;
      await one(job);
      await sleep(800);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  S.finished = true;
})();
({ total: S.total, window: `${FIRST}..${LAST}` });
