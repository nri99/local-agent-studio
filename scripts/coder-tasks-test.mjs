// The coding benchmark's graders (scripts/eval/coder-tasks.mjs): each fails on the untouched setup and
// passes on a known-good solution, so a pass means the work was really done.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CODER_TASKS } from './eval/coder-tasks.mjs';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const SOLUTIONS = {
  // FREESHIP: shipping is waived when the code is FREESHIP and the USD subtotal is at least 50 (the app's two known
  // bugs are left as they are: the graded cases don't touch them).
  'c-feature-freeship': {
    'src/services/order.js': "import { subtotal } from './cart.js';\nimport { toUSD, fromUSD } from '../pricing/currency.js';\nimport { discount } from '../pricing/discount.js';\nimport { shipping } from '../pricing/shipping.js';\nimport { tax } from '../pricing/tax.js';\nimport { round2 } from '../util/money.js';\n\nexport function priceOrder(order) {\n  const sub = subtotal(order.items);\n  const subUSD = toUSD(sub, order.currency);\n  const disc = discount(subUSD, order.code);\n  const ship = order.code === 'FREESHIP' && subUSD >= 50 ? 0 : shipping(sub);\n  const taxable = subUSD - disc;\n  const t = tax(taxable, order.region);\n  return { currency: order.currency, total: round2(fromUSD(taxable + t + ship, order.currency)) };\n}\n",
    'test.js': "import assert from 'node:assert';\nimport { priceOrder } from './src/services/order.js';\nassert.equal(priceOrder({ items: [{ price: 20, qty: 2 }], currency: 'USD', code: 'SAVE10', region: 'NY' }).total, 45.88);\nassert.equal(priceOrder({ items: [{ price: 60, qty: 1 }], currency: 'USD', code: 'FREESHIP', region: 'OR' }).total, 60);\nassert.equal(priceOrder({ items: [{ price: 40, qty: 1 }], currency: 'USD', code: 'FREESHIP', region: 'NY' }).total, 50.2);\nconsole.log('ok');\n",
  },
  // Shipping compares the USD subtotal with the USD threshold; tax looks the region up in upper case.
  'c-trace-pricing-bugs': {
    'src/services/order.js': "import { subtotal } from './cart.js';\nimport { toUSD, fromUSD } from '../pricing/currency.js';\nimport { discount } from '../pricing/discount.js';\nimport { shipping } from '../pricing/shipping.js';\nimport { tax } from '../pricing/tax.js';\nimport { round2 } from '../util/money.js';\n\nexport function priceOrder(order) {\n  const sub = subtotal(order.items);\n  const subUSD = toUSD(sub, order.currency);\n  const disc = discount(subUSD, order.code);\n  const ship = shipping(subUSD);\n  const taxable = subUSD - disc;\n  const t = tax(taxable, order.region);\n  return { currency: order.currency, total: round2(fromUSD(taxable + t + ship, order.currency)) };\n}\n",
    'src/pricing/tax.js': "const RATES = { FL: 0.06, NY: 0.08, OR: 0 };\nexport function tax(amountUSD, region) { return amountUSD * (RATES[String(region || '').toUpperCase()] ?? 0); }\n",
    'test.js': "import assert from 'node:assert';\nimport { priceOrder } from './src/services/order.js';\nimport { handle } from './src/api/handler.js';\nassert.equal(priceOrder({ items: [{ price: 20, qty: 2 }], currency: 'USD', code: 'SAVE10', region: 'NY' }).total, 45.88);\nassert.equal(priceOrder({ items: [{ price: 95, qty: 1 }], currency: 'EUR', region: 'FL' }).total, 100.7);\nassert.equal(handle({ items: [{ price: 50, qty: 2 }], region: 'fl' }).total, 106);\nconsole.log('ok');\n",
  },
  'c-fix-bug': { 'stats.js': 'export function average(n) { return n.reduce((a, b) => a + b, 0) / n.length; }\nexport function median(n) { const s = [...n].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }\n' },
  'c-make-tests-pass': { 'slug.js': "export function slugify(t) { return t.normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }\n" },
  'c-add-feature': { 'todo.js': "import fs from 'node:fs';\nconst FILE = 'todos.json';\nconst load = () => (fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : []);\nconst save = (t) => fs.writeFileSync(FILE, JSON.stringify(t, null, 2));\nconst [cmd, ...rest] = process.argv.slice(2);\nconst todos = load();\nif (cmd === 'add') { todos.push({ text: rest.join(' '), done: false }); save(todos); console.log('added'); }\nelse if (cmd === 'list') todos.forEach((t, i) => console.log(`${i + 1}. [${t.done ? 'x' : ' '}] ${t.text}`));\nelse if (cmd === 'done') { const i = Number(rest[0]) - 1; if (!todos[i]) console.log('Error: no todo ' + rest[0]); else { todos[i].done = true; save(todos); console.log('done'); } }\nelse console.log('usage');\n" },
  'c-read-error': { 'lib/price.js': "export function parsePrice(s) { return parseFloat(s.replace(/[$,]/g, '')); }\n" },
  'c-rename-across-files': {
    'src/user.js': "export function getUserName(u) { return u.first + ' ' + u.last; }\n",
    'src/greet.js': "import { getUserName } from './user.js';\nexport const greet = (u) => 'Hello, ' + getUserName(u) + '!';\n",
    'src/report.js': "import { getUserName } from './user.js';\nexport const line = (u) => getUserName(u).toUpperCase();\n",
  },
  'c-python-script': { 'top_items.py': "import csv\nt = {}\nfor r in csv.DictReader(open('sales.csv')):\n    t[r['item']] = t.get(r['item'], 0) + int(r['qty']) * float(r['price'])\nfor k, v in sorted(t.items(), key=lambda x: -x[1]):\n    print(f'{k}: ${v:.2f}')\n" },
  'c-write-tests': { 'cart.test.js': "import assert from 'node:assert';\nimport { total } from './cart.js';\nconst it = (price, qty = 1) => [{ price, qty }];\nassert.equal(total(it(10)), Math.round((10 + 5.99 + 0.7) * 100) / 100);\nassert.equal(total(it(50)), 53.5);\nassert.equal(total(it(100), 'SAVE10'), Math.round((90 + 6.3) * 100) / 100);\nassert.equal(total(it(52), 'SAVE10'), Math.round((46.8 + 5.99 + 46.8 * 0.07) * 100) / 100);\nassert.equal(total(it(10), 'FREESHIP'), 10.7);\nconsole.log('ok');\n" },
  'c-async-bug': { 'fetchAll.js': "export async function fetchAll(getPage) {\n  const all = [];\n  let page = 1;\n  while (page) { const r = await getPage(page); all.push(...r.items); page = r.next; }\n  return all;\n}\n" },
  'c-feature-multi-file': {
    'src/store.js': "const notes = [];\nexport function addNote(text) { const n = { id: notes.length + 1, text, created: Date.now() }; notes.push(n); return n; }\nexport function listNotes() { return [...notes]; }\nexport function findByTag(name) { const t = name.replace(/^#/, '').toLowerCase(); return notes.filter((n) => (n.text.match(/#\\w+/g) || []).some((x) => x.slice(1).toLowerCase() === t)); }\n",
    'src/cli.js': "import { addNote, listNotes, findByTag } from './store.js';\nexport function run(args) {\n  const [cmd, ...rest] = args;\n  if (cmd === 'add') return `added #${addNote(rest.join(' ')).id}`;\n  if (cmd === 'list') return listNotes().map((n) => `#${n.id} ${n.text}`).join('\\n');\n  if (cmd === 'tag') return findByTag(rest[0] || '').map((n) => `#${n.id} ${n.text}`).join('\\n');\n  return 'usage';\n}\n",
    'test.js': "import assert from 'node:assert';\nimport { run } from './src/cli.js';\nassert.equal(run(['add', 'buy', 'milk']), 'added #1');\nassert.equal(run(['add', 'Call mom about #dinner']), 'added #2');\nassert.equal(run(['list']), '#1 buy milk\\n#2 Call mom about #dinner');\nassert.equal(run(['tag', 'DINNER']), '#2 Call mom about #dinner');\nconsole.log('ok');\n",
  },
  // Largest remainder using exact integer math ((total * w) % sum): earlier person wins ties.
  'c-hard-bill-split': { 'split.js': String.raw`export function splitBill(total, weights) {
  if (!Number.isInteger(total) || total < 0) throw new Error('total must be whole cents');
  if (!Array.isArray(weights) || !weights.length || weights.some((w) => !(w >= 0))) throw new Error('bad weights');
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) throw new Error('weights sum to 0');
  const out = weights.map((w) => Math.floor((total * w) / sum));
  const left = total - out.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => [(total * w) % sum, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < left; k++) out[order[k][1]]++;
  return out;
}
` },
  // A small state machine over the characters: inside quotes, "" is a quote and anything else (commas, newlines) is text.
  'c-hard-csv': { 'csv.js': String.raw`export function parseCsv(text) {
  const rows = []; let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' || c === '\n') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (q) throw new Error('unterminated quote');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}
` },
  // Minutes, clip to the day, sort, then walk with a cursor that only moves forward (handles overlap and nesting).
  'c-hard-free-slots': { 'calendar.js': String.raw`export function freeSlots(busy, dayStart, dayEnd, minMinutes = 0) {
  const toM = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const toS = (n) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  const s0 = toM(dayStart), e0 = toM(dayEnd);
  if (s0 >= e0) return [];
  const iv = busy.map(([a, b]) => [toM(a), toM(b)]).filter(([a, b]) => a < b).map(([a, b]) => [Math.max(s0, a), Math.min(e0, b)]).filter(([a, b]) => a < b).sort((x, y) => x[0] - y[0]);
  const out = []; let cur = s0;
  for (const [a, b] of iv) { if (a > cur && a - cur >= minMinutes) out.push([toS(cur), toS(a)]); cur = Math.max(cur, b); }
  if (e0 > cur && e0 - cur >= minMinutes) out.push([toS(cur), toS(e0)]);
  return out;
}
` },
  'c-hard-rate-limiter': {
    'limiter.js': String.raw`export function createLimiter({ limit, windowMs, now = () => Date.now() }) {
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(windowMs) || windowMs <= 0) throw new Error('invalid limiter args');
  const hits = new Map();
  const prune = (key, t) => {
    const arr = hits.get(key) || [];
    while (arr.length && arr[0] <= t - windowMs) arr.shift();
    if (arr.length) hits.set(key, arr); else hits.delete(key);
    return arr;
  };
  return {
    tryAcquire(key) {
      const t = now();
      const arr = prune(key, t);
      if (arr.length >= limit) return false;
      arr.push(t);
      hits.set(key, arr);
      return true;
    },
    nextAvailableIn(key) {
      const t = now();
      const arr = prune(key, t);
      if (arr.length < limit) return 0;
      return Math.max(1, arr[0] + windowMs - t);
    },
  };
}
`,
    'client.js': String.raw`export async function fetchAll(urls, { fetcher, limiter, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxRetries = 3 }) {
  return Promise.all(urls.map(async (url) => {
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
      while (!limiter.tryAcquire(host)) await sleep(Math.max(1, limiter.nextAvailableIn(host)));
      const res = await fetcher(url);
      if (res.status >= 200 && res.status < 300) return res.body;
      if (res.status === 429 && attempt < maxRetries) {
        await sleep(Math.max(1, res.retryAfterMs || limiter.nextAvailableIn(host) || 10));
        continue;
      }
      throw new Error('HTTP ' + res.status + ' for ' + url);
    }
  }));
}
`,
  },
  'c-hard-dep-graph': {
    'graph.js': String.raw`export function validateGraph(tasks) {
  const byId = new Map();
  for (const t of tasks || []) {
    if (!t?.id || byId.has(t.id)) throw new Error('duplicate or missing task id: ' + t?.id);
    byId.set(t.id, t.deps || []);
  }
  const state = new Map();
  const dfs = (id) => {
    const st = state.get(id);
    if (st === 1) throw new Error('cycle involving ' + id);
    if (st === 2) return;
    state.set(id, 1);
    for (const d of byId.get(id)) {
      if (!byId.has(d)) throw new Error('missing dependency ' + d + ' for ' + id);
      if (d === id) throw new Error('cycle involving ' + id);
      dfs(d);
    }
    state.set(id, 2);
  };
  for (const id of byId.keys()) dfs(id);
  return true;
}
`,
    'runner.js': String.raw`import { validateGraph } from './graph.js';
export async function runGraph(tasks, { concurrency = Infinity } = {}) {
  if (concurrency !== Infinity && (!Number.isFinite(concurrency) || concurrency < 1)) throw new Error('invalid concurrency');
  validateGraph(tasks);
  const byId = new Map(tasks.map((t) => [t.id, { ...t, deps: t.deps || [] }]));
  const dependents = new Map(tasks.map((t) => [t.id, []]));
  const remaining = new Map(tasks.map((t) => [t.id, (t.deps || []).length]));
  for (const t of byId.values()) for (const d of t.deps) dependents.get(d).push(t.id);
  const results = {}, errors = {}, skippedSet = new Set();
  const skipDownstream = (id) => {
    for (const dep of dependents.get(id)) if (!skippedSet.has(dep)) { skippedSet.add(dep); skipDownstream(dep); }
  };
  const ready = tasks.filter((t) => !(t.deps || []).length).map((t) => t.id);
  let active = 0, finished = 0;
  await new Promise((resolve) => {
    const pump = () => {
      if (finished + skippedSet.size === tasks.length && active === 0) return resolve();
      while (active < concurrency && ready.length) {
        const id = ready.shift();
        if (skippedSet.has(id)) continue;
        active++;
        const task = byId.get(id);
        const depRes = Object.fromEntries(task.deps.map((d) => [d, results[d]]));
        Promise.resolve().then(() => task.run(depRes)).then(
          (val) => {
            results[id] = val;
            finished++;
            for (const nxt of dependents.get(id)) {
              const left = remaining.get(nxt) - 1;
              remaining.set(nxt, left);
              if (left === 0 && !skippedSet.has(nxt)) ready.push(nxt);
            }
          },
          (err) => {
            errors[id] = err?.message || String(err);
            finished++;
            skipDownstream(id);
          }
        ).finally(() => { active--; pump(); });
      }
      if (finished + skippedSet.size === tasks.length && active === 0) resolve();
    };
    pump();
  });
  return { results, errors, skipped: [...skippedSet] };
}
`,
  },
};
// Bigger reference solutions live as files: scripts/fixtures/coder-solutions/<task id>/<file>.
const SOL_DIR = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'fixtures', 'coder-solutions');
for (const id of fs.existsSync(SOL_DIR) ? fs.readdirSync(SOL_DIR) : []) SOLUTIONS[id] = Object.fromEntries(fs.readdirSync(path.join(SOL_DIR, id), { recursive: true }).filter((f) => fs.statSync(path.join(SOL_DIR, id, f)).isFile()).map((f) => [f.replace(/\\/g, '/'), fs.readFileSync(path.join(SOL_DIR, id, f), 'utf8')]));
for (const task of CODER_TASKS) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `${task.id}-`));
  task.setup(ws);
  const before = await task.grade(ws, { answer: '' });
  check(`${task.id}: fails on the untouched setup`, !before.pass, before.checks.join('; '));
  for (const [f, t] of Object.entries(SOLUTIONS[task.id])) { fs.mkdirSync(path.dirname(path.join(ws, f)), { recursive: true }); fs.writeFileSync(path.join(ws, f), t); }
  const after = await task.grade(ws, { answer: '' });
  check(`${task.id}: passes with a correct solution`, after.pass, after.checks.join('; '));
  fs.rmSync(ws, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
