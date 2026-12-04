import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checked, usable } from './sitehealth.js';

// deal_search kind "size": which stores have an item in the user's exact size and width IN STOCK,
// cheapest first. Reads each store's own stock data, not search snippets: Shopify stores publish every
// variant (size, width, price, available) at /collections/<handle>/products.json and /products/<handle>.js.
// Built after a shoe hunt (2026-10-24) where agents "confirmed" a size from pages that only listed a size
// and a width separately, and read women's "6.5 B" (regular) as wide; this scan found the best in-stock
// pair in seconds. Width codes: women's B = regular, D = wide; men's D = regular, 2E/4E = wide.
// Also run from the command line: node scripts/tool.mjs deal_search {"kind":"size",...}.

// Stores whose stock data is public (Shopify): searched for whatever is asked, any brand or item. It
// was a list of one brand's collection pages (Altra, from the user's own shoe hunt), so any other brand
// found almost nothing (2026-10-24). More stores are found on the web per search and remembered
// (data/size-stores.json), so the list grows with every search anyone runs.
export const SIZE_STORES = ['https://relaygoods.com', 'https://www.grivetoutdoors.com', 'https://www.stridesrunning.com', 'https://orleansshoes.com', 'https://runpacers.com', 'https://www.peltzshoes.com', 'https://performancerunning.com', 'https://tcrunningco.com', 'https://prrunandwalk.com', 'https://www.runnersplus.com', 'https://therunningwellstore.com'];
const LEARNED = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'size-stores.json');
const learned = () => { try { return JSON.parse(fs.readFileSync(LEARNED, 'utf8')); } catch { return []; } };
// Sites that aren't Shopify stores (or won't share stock data) aren't probed.
const NOT_A_STORE = /amazon\.|walmart\.|ebay\.|target\.|zappos\.|dickssportinggoods|rei\.com|reddit\.|youtube\.|facebook\.|pinterest\.|wikipedia|runningwarehouse|google\.|bing\.|instagram\./i;
// Stores the web turns up for this item that publish stock data, added to the remembered list.
export async function findStores(query, search, { remember = true } = {}) {
  if (!search) return [];
  const pages = await Promise.all([`${query} buy online`, `${query} sale in stock`, `${query} shop`].map((q) => search(q).catch(() => '')));
  const origins = [...new Set(pages.join('\n').match(/https?:\/\/[^\s/)"']+/g) || [])].filter((o) => !NOT_A_STORE.test(o)).slice(0, 25);
  const ok = (await Promise.all(origins.map(async (o) => { try { const d = await getJson(`${o}/products.json?limit=1`); return Array.isArray(d.products) ? o : null; } catch { return null; } }))).filter(Boolean);
  const all = [...new Set([...learned(), ...ok])];
  if (ok.length && remember) try { fs.writeFileSync(LEARNED, JSON.stringify(all, null, 1)); } catch { /* read-only */ }
  return ok;
}
// A store's products matching the words (Shopify's own search), each with all its variants.
// One request at a time per store: Shopify answers only one at once from the same visitor and turns the
// rest away (HTTP 429). Fetched all at once, 9 of every store's 10 products failed and "hoka clifton men
// 10 wide" found nothing in 15 stores that had it (2026-11-06); one by one, all 10 come back.
// The search lists only 10 products, so a second search adds the gender and width words: at
// stridesrunning.com "hoka clifton" filled its 10 with women's and regular pairs, and "hoka clifton men
// wide" put the Men's Clifton 11 Wide first (2026-11-06).
async function storeSearch(origin, query, extra = '') {
  const handles = [];
  for (const q of [...new Set([query, `${query} ${extra}`.trim()])]) {
    try {
      const d = await getJson(`${origin}/search/suggest.json?q=${encodeURIComponent(q)}&resources[type]=product&resources[limit]=10`);
      handles.push(...(d.resources?.results?.products || []).map((p) => p.handle).filter(Boolean));
    } catch (e) { if (q === query) throw e; }
  }
  const products = [];
  for (const h of new Set(handles)) {
    try {
      const p = await getJson(`${origin}/products/${h}.js`);
      products.push({ ...p, variants: p.variants.map((v) => ({ ...v, price: v.price / 100, compare_at_price: v.compare_at_price ? v.compare_at_price / 100 : null })) });
    } catch { /* gone or turned away: the others still count */ }
  }
  return products;
}

const WIDE = /\bwide\b|\b2e\b|\b4e\b|(^|[\s/-])d($|[\s/-])|\(d\)/i;

// Is this variant (its title and options) the wanted width? `gender` decides what D means.
export function widthMatches(productTitle, variantText, width, gender = '') {
  if (!width) return true;
  const t = String(variantText).replace(/\b\d+(\.\d)?\b/g, '');
  let wide = /\bwide\b/i.test(productTitle) || /\bwide\b|\b[24]e\b/i.test(t);
  if (!wide && /^wom/i.test(gender)) wide = WIDE.test(t) || WIDE.test(productTitle);
  return /^wide/i.test(width) ? wide : !wide;
}

export function sizeMatches(variantText, sizes) {
  const re = new RegExp(`(?:^|[\\s/-])(${sizes.map((s) => s.replace('.', '\\.') + (s.includes('.') ? '' : '(?:\\.0)?')).join('|')})(?:$|[\\s/-]|\\s?(?:wide|w|d|b))`, 'i');
  return re.test(` ${variantText} `);
}

const genderOk = (t, gender) => !gender || (/^wom/i.test(gender) ? /wom|ladies/i.test(t) : /\bmen/i.test(t) && !/wom/i.test(t));

// Tests hand in recorded store responses (sizeScan's `json`); everyone else reads the stores live.
let jsonFrom = null;
async function getJson(u) {
  if (jsonFrom) return jsonFrom(u);
  for (let tries = 0; ; tries++) {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(20000) });
    // Turned away for asking too fast (429): wait as told (at most 3 s) and ask once more.
    if (r.status === 429 && !tries) { await r.arrayBuffer().catch(() => {}); await new Promise((ok) => setTimeout(ok, Math.min(3, Number(r.headers.get('retry-after')) || 1) * 1000)); continue; }
    if (r.status === 429) turnedAway++;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
}

// A model number right after a model name ("clifton 9", "bondi 8") must follow that name in a product's
// title: dropped as a one-letter word, "hoka clifton 9" listed Clifton 10s, 11s and Pros (2026-10-31).
// A size ("size 10", "men's 11") isn't a model number.
export function modelNumbers(query) {
  return [...String(query).toLowerCase().matchAll(/\b([a-z][a-z'-]+)\s+(\d{1,2})\b/g)]
    .filter((m) => !/^(size|sizes|width|us|men'?s?|women'?s?|wide|in|for|and|or)$/.test(m[1]))
    .map((m) => new RegExp(`\\b${m[1].replace(/[^a-z]/g, '.')}\\s+${m[2]}\\b`));
}

// Returns { rows: [{ store, product, variant, price, was, url }], scanned, skipped }.
// The recorded responses last only for this one search (they leaked into the next call, 2026-10-24).
// Requests the stores turned away for coming too fast, this scan. Shopify limits one visitor across all its
// stores: three scans in a row had 0, then 364, then 44 of 46 requests turned away, and a scan that found
// 15 pairs a minute earlier found none (2026-11-06).
let turnedAway = 0;
// A scan is kept 20 minutes (in memory's place, data/size-cache.json), so asking again, or an agent
// checking its answer, reads it back instead of being turned away.
const CACHE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'size-cache.json');
const KEEP_MS = 20 * 60000;
const cacheKey = (o) => JSON.stringify([o.query, o.gender, [].concat(o.sizes || []).map(String), o.width, String(o.exclude || ''), o.max ?? null].map((x) => (typeof x === 'string' ? x.toLowerCase().trim() : x)));
const readCache = () => { try { return JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { return {}; } };

export async function sizeScan(opts = {}, now = Date.now()) {
  jsonFrom = opts.json || null;
  const live = !opts.json && !opts.stores; // tests hand in recorded stores: never cached
  const key = cacheKey(opts);
  const cache = live ? readCache() : {};
  if (cache[key] && now - cache[key].at < KEEP_MS) { jsonFrom = null; return { ...cache[key].scan, cached: true }; }
  turnedAway = 0;
  try {
    const scan = { ...(await scanStores(opts)), turnedAway };
    // Only a scan the stores answered in full is kept.
    if (live && turnedAway < 5) {
      for (const [k, v] of Object.entries(cache)) if (now - v.at >= KEEP_MS) delete cache[k];
      cache[key] = { at: now, scan };
      try { fs.writeFileSync(CACHE, JSON.stringify(cache)); } catch { /* read-only */ }
    }
    return scan;
  } finally { jsonFrom = null; }
}
async function scanStores({ query = '', gender = '', sizes = [], width = '', exclude = [], max = Infinity, stores = null, search = null, json = null } = {}) {
  // json: recorded responses in tests (and no site-health records for them).
  const record = !json;
  // The known stores, the ones learned from earlier searches, and new ones the web turns up for this item.
  if (!stores) stores = [...new Set([...SIZE_STORES, ...learned(), ...(await findStores(query, search).catch(() => []))])];
  const words = String(query).toLowerCase().split(/\s+/).filter((w) => w.length > 1 && !/^(women'?s?|men'?s?|shoes?|wide|size)$/.test(w));
  const models = modelNumbers(query);
  const ex = (Array.isArray(exclude) ? exclude : String(exclude).split(',')).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const want = (Array.isArray(sizes) ? sizes : String(sizes).split(/[,\s]+/)).map((s) => String(s).trim()).filter(Boolean);
  const found = [];
  let skipped = 0;
  await Promise.all(stores.map(async (src) => {
    const base = new URL(src).origin;
    const id = `store:${base.replace(/^https?:\/\/(www\.)?/, '')}`;
    // A store that keeps failing rests (sitehealth.js); each answer is recorded.
    if (record && !usable(id)) { skipped++; return; }
    const t0 = Date.now();
    let products = [];
    try {
      if (!new URL(src).pathname.replace(/\/$/, '')) {
        products = await storeSearch(base, words.join(' ') || query, [gender && (/^wom/i.test(gender) ? 'women' : /^men/i.test(gender) ? 'men' : ''), /^wide/i.test(width) ? 'wide' : ''].filter(Boolean).join(' '));
      } else if (/\/collections\//.test(src)) {
        for (let page = 1; page <= 4; page++) { const d = await getJson(`${src.replace(/\/$/, '')}/products.json?limit=250&page=${page}`); products.push(...(d.products || [])); if ((d.products || []).length < 250) break; }
      } else {
        const p = await getJson(`${src.replace(/\?.*$/, '').replace(/\/$/, '')}.js`);
        products = [{ ...p, variants: p.variants.map((v) => ({ ...v, price: v.price / 100, compare_at_price: v.compare_at_price ? v.compare_at_price / 100 : null })) }];
      }
    } catch (e) { if (record) checked(id, false, e.message, { ms: Date.now() - t0 }); skipped++; return; }
    if (record) checked(id, true, '', { count: products.length, ms: Date.now() - t0 });
    for (const p of products) {
      const title = `${p.title} ${p.vendor || ''} ${p.product_type || ''} ${(Array.isArray(p.tags) ? p.tags : []).join(' ')}`.toLowerCase();
      if (!words.every((w) => title.includes(w)) || !models.every((re) => re.test(title)) || !genderOk(title, gender) || ex.some((x) => p.title.toLowerCase().includes(x))) continue;
      for (const v of p.variants || []) {
        const vt = [...new Set([v.option1, v.option2, v.option3].filter(Boolean))].join(' / ') || v.title;
        if (!v.available || !sizeMatches(vt, want) || !widthMatches(p.title, vt, width, gender)) continue;
        const price = Number(v.price);
        if (price > max) continue;
        found.push({ store: base.replace(/^https?:\/\/(www\.)?/, ''), product: p.title, variant: vt, price, was: v.compare_at_price ? Number(v.compare_at_price) : null, url: `${base}/products/${p.handle}` });
      }
    }
  }));
  const seen = new Set();
  const rows = found.sort((a, b) => a.price - b.price).filter((f) => { const k = `${f.url}|${f.variant}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { rows, scanned: stores.length, skipped };
}

export function formatSizeScan({ rows, scanned, skipped, turnedAway = 0 }, { query, gender, sizes, width }) {
  const what = `${query} ${gender || ''} size ${[].concat(sizes).join('/')}${width ? ` ${width}` : ''}`.replace(/\s+/g, ' ').trim();
  const outcome=text=>{const lines=text.split('\n');lines.splice(1,0,`COUNTS: UNREACHABLE STORES=${skipped}; RATE LIMITED REQUESTS=${turnedAway}; OFFERS NOT SHOWN=${Math.max(0,rows.length-15)}`);return lines.join('\n');};
  // Turned away, "no store has it" would be wrong: say what happened instead.
  const busy = turnedAway >= 5 ? `The stores turned away ${turnedAway} requests for coming too fast (Shopify limits how often one visitor asks), so pairs may be missing: the same search a few minutes from now reads them.` : '';
  if (!rows.length) return outcome(busy ? `Not read in full: ${busy} (${scanned} stores tried.)` : `No stock confirmed in the size list for ${what} (${scanned} stores tried${skipped ? `, ${skipped} unreachable` : ''}). Other stores' pages can still be checked; a page that lists the size and the width separately does not prove that combination is in stock.`);
  return outcome(`In stock in exactly ${what}, from each store's own stock data (${scanned} stores checked${skipped ? `, ${skipped} unreachable` : ''}), cheapest first. Quote these; each line is a variant the store says is available:\n${rows.slice(0, 15).map((f) => `- $${f.price.toFixed(2)}${f.was && f.was > f.price ? ` (was $${f.was.toFixed(2)})` : ''} at ${f.store}: ${f.product} — ${f.variant}: ${f.url}`).join('\n')}${busy?'\n'+busy:''}`);
}
