// deal_search kind "size": width codes and size matching (no network). Run: node scripts/size-scan-test.mjs
import { widthMatches, sizeMatches, formatSizeScan } from '../server/sizescan.js';

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };

// The 2026-10-24 shoe hunt read women's "6.5 B" as wide.
check('women\'s B is regular, not wide', !widthMatches("Women's Altra Torin 8", '6.5 / B', 'wide', 'women'));
check('women\'s D is wide', widthMatches("Women's Altra Torin 8", '7.5 / D', 'wide', 'women'));
check('"Wide" in the variant is wide', widthMatches("Women's Torin 8", 'Black/White / 7 / Wide', 'wide', 'women'));
check('a "Wide" product title is wide', widthMatches("Altra Women's Torin 7 Wide", '7.5', 'wide', 'women'));
check('men\'s D is regular; men\'s 2E is wide', !widthMatches("Men's Torin 8", '10 / D', 'wide', 'men') && widthMatches("Men's Torin 8", '10 / 2E', 'wide', 'men'));
check('regular asked: a wide variant is skipped', !widthMatches("Women's Torin 8", 'Blue / 7 / Wide', 'regular', 'women'));
check('size 7 matches "7" and "7.0", not "17" or "7.5"', sizeMatches('Blue / 7 / Wide', ['7']) && sizeMatches('7.0 D', ['7']) && !sizeMatches('17 / Wide', ['7']) && !sizeMatches('7.5 / Wide', ['7']));
check('size 7.5 matches "7.5 / D"', sizeMatches('7.5 / D', ['7', '7.5']));
check('no results says the size/width rule', /lists the size and the width separately/.test(formatSizeScan({ rows: [], scanned: 3, skipped: 0 }, { query: 'altra', gender: 'women', sizes: ['7'], width: 'wide' })));
// Turned away by Shopify for asking too fast (2026-11-06: 44 of 46 requests), "no store has it" is wrong.
{
  const ask = { query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide' };
  const none = formatSizeScan({ rows: [], scanned: 14, skipped: 0, turnedAway: 44 }, ask);
  check('turned away with nothing read: says so, never "no store has it"', /^Not read in full: The stores turned away 44 requests/.test(none) && !/No store/.test(none));
  const some = formatSizeScan({ rows: [{ price: 120, store: 'a.com', product: "Men's Clifton 10 Wide", variant: '10 / 2E', url: 'https://a.com/products/c' }], scanned: 14, skipped: 0, turnedAway: 9 }, ask);
  check('turned away with some found: lists them and says pairs may be missing', /- \$120\.00 at a\.com/.test(some) && /pairs may be missing/.test(some));
  check('a few turned away is no note', !/turned away/.test(formatSizeScan({ rows: [], scanned: 14, skipped: 0, turnedAway: 2 }, ask)));
}
// A scan is read back for 20 minutes instead of asking the stores again (data/size-cache.json).
{
  const fs = await import('node:fs');
  const { sizeScan } = await import('../server/sizescan.js');
  const file = new URL('../data/size-cache.json', import.meta.url);
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const q = { query: 'test shoe zz9', gender: 'men', sizes: ['10'], width: 'wide' };
  const key = JSON.stringify(['test shoe zz9', 'men', ['10'], 'wide', '', null]);
  const t0 = Date.parse('2026-11-06T17:00:00Z');
  const kept = { rows: [{ price: 99, store: 'kept.com', product: 'Test', variant: '10 / 2E', url: 'https://kept.com/products/t' }], scanned: 14, skipped: 0, turnedAway: 0 };
  fs.writeFileSync(file, JSON.stringify({ ...(before ? JSON.parse(before) : {}), [key]: { at: t0, scan: kept } }));
  const back = await sizeScan(q, t0 + 10 * 60000);
  check('cache: the same search within 20 minutes is read back, without asking the stores', back.cached === true && back.rows[0]?.store === 'kept.com');
  if (before === null) fs.rmSync(file, { force: true }); else fs.writeFileSync(file, before);
}

// Real store data (scripts/fixtures/size-hoka-clifton.json: three Shopify stores' public product data,
// saved 2026-10-24). The expected pairs are worked out from the raw variants here, not by the code.
{
  const fs = await import('node:fs');
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/size-hoka-clifton.json', import.meta.url), 'utf8'));
  const json = async (u) => { const v = fx.responses[u]; if (!v || v.__status) throw new Error(`HTTP ${v?.__status || 404}`); return v; };
  const { sizeScan } = await import('../server/sizescan.js');
  const scan = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide', stores: fx.stores, json });
  const want = Object.values(fx.responses).filter((p) => p.variants && /clifton/i.test(p.title) && !/wom/i.test(p.title)).flatMap((p) => p.variants
    .filter((v) => v.available && [v.option1, v.option2, v.option3].some((o) => /^10(\.0)?$/.test(String(o).trim())) && /wide|\b2e\b|\b4e\b/i.test([p.title, v.option1, v.option2, v.option3, v.title].join(' ')))
    .map((v) => v.price / 100)).sort((a, b) => a - b);
  const got = scan.rows.map((r) => r.price);
  check('real stores: every in-stock men\'s Clifton 10 wide is found', got.length === want.length && got.every((p, i) => Math.abs(p - want[i]) < 0.01));
  check('real stores: cheapest first', got.every((p, i) => !i || p >= got[i - 1]));
  check('real stores: no 10.5, no women\'s, nothing out of stock', scan.rows.every((r) => !/10\.5/.test(r.variant) && !/wom/i.test(r.product)));
  const half = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10.5'], width: 'wide', stores: fx.stores, json });
  // Non-empty on purpose: "every row is 10.5" is true of no rows, which would prove nothing.
  check('real stores: 10.5 asks find only 10.5', half.rows.length >= 3 && half.rows.every((r) => /10\.5/.test(r.variant)));
  const regular = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'regular', stores: fx.stores, json });
  check('real stores: regular width leaves wide out', regular.rows.length >= 10 && regular.rows.every((r) => !/wide|2e|4e/i.test(`${r.product} ${r.variant}`)));
  const none = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide', stores: fx.stores, json, exclude: ['clifton'] });
  check('real stores: excluded models are left out', none.rows.length === 0);
  // A model number counts: "hoka clifton 9" listed the Clifton 10, 11 and Pro too (2026-10-31). The
  // stores are searched for "hoka clifton" either way (the recorded search); the rows must be Clifton 9s.
  const nine = await sizeScan({ query: 'hoka clifton 9', gender: 'men', sizes: ['10'], stores: fx.stores, json });
  const all9 = Object.values(fx.responses).flatMap((v) => v.products || [v]).filter((p) => /clifton 9\b/i.test(p.title || '') && !/wom/i.test(p.title));
  check('real stores: "clifton 9" finds Clifton 9s only', all9.length > 0 && nine.rows.length > 0 && nine.rows.every((r) => /Clifton 9\b/.test(r.product)), [...new Set(nine.rows.map((r) => r.product))].join(' | '));
  const { modelNumbers } = await import('../server/sizescan.js');
  check('a size isn\'t a model number ("size 10", "men\'s 11"), a model\'s is', modelNumbers('hoka bondi size 10 men\'s 11').length === 0 && modelNumbers('hoka bondi 8 wide').length === 1 && modelNumbers('hoka bondi 8 wide')[0].test('hoka bondi 8 wide d') && !modelNumbers('hoka bondi 8')[0].test('hoka bondi 9 8 d medium'));
  const any = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], stores: fx.stores, json });
  check('real stores: no width asked means wide and regular both', any.rows.length === scan.rows.length + regular.rows.length);
  const capped = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide', stores: fx.stores, json, max: 120 });
  check('real stores: a price limit drops pricier pairs', capped.rows.length === want.filter((p) => p <= 120).length && capped.rows.length > 0);
  const text = formatSizeScan(scan, { query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide' });
  check('real stores: the answer names the stores checked and each pair with its link', /3 stores checked/.test(text) && (text.match(/^- \$/gm) || []).length === scan.rows.length && /https:\/\/www\.grivetoutdoors\.com\/products\//.test(text));
  // New stores are found from web results (made-up results: a Shopify store and a site that isn't one).
  const { findStores } = await import('../server/sizescan.js');
  const fakeSearch = async () => '1. Clifton\n   https://newstore.example/products/x\n2. Big box\n   https://www.amazon.com/dp/1\n3. Not a store\n   https://blog.example/post';
  const found = await (async () => { const prev = globalThis.fetch; globalThis.fetch = async (u) => ({ ok: /newstore/.test(u), status: /newstore/.test(u) ? 200 : 404, json: async () => ({ products: [] }) }); try { return await findStores('hoka clifton', fakeSearch, { remember: false }); } finally { globalThis.fetch = prev; } })();
  check('stores: a site that publishes stock data is added; big boxes and blogs aren\'t', found.length === 1 && found[0] === 'https://newstore.example');
  check('real stores: a store that fails is counted, not fatal', (await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide', stores: [...fx.stores, 'https://unreachable.example'], json })).skipped === 1);
  // Shopify turns away a second request to the same store while one is still open (HTTP 429): asking
  // for all 10 products at once lost 9 in every store and found nothing (2026-11-06). Recorded stores
  // that behave the same must still give every pair.
  const open = new Map();
  const strict = async (u) => {
    const o = new URL(u).origin;
    if (open.get(o)) throw new Error('HTTP 429');
    open.set(o, true);
    try { await new Promise((r) => setTimeout(r, 2)); return await json(u); } finally { open.set(o, false); }
  };
  const busy = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide', stores: fx.stores, json: strict });
  check('real stores: one request at a time per store, so a store that refuses a second gives every pair', busy.rows.length === want.length && busy.skipped === 0);
}

// The store search lists only 10 products. Real data (scripts/fixtures/size-hoka-clifton-wide.json, two
// stores saved 2026-11-06): "hoka clifton" filled them with women's and regular pairs; "hoka clifton
// men wide" lists the wide ones. Expected pairs worked out from the raw variants of every product saved.
{
  const fs = await import('node:fs');
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/size-hoka-clifton-wide.json', import.meta.url), 'utf8'));
  const json = async (u) => { const v = fx.responses[u]; if (!v) throw new Error('HTTP 404'); return v; };
  const { sizeScan } = await import('../server/sizescan.js');
  const want = Object.values(fx.responses).filter((p) => p.variants && !/wom/i.test(p.title)).flatMap((p) => p.variants
    .filter((v) => v.available && [v.option1, v.option2, v.option3].some((o) => /^10(\.0)?$/.test(String(o).trim())) && /wide|\b2e\b|\b4e\b/i.test([p.title, v.option1, v.option2, v.option3].join(' ')))
    .map((v) => v.price / 100)).sort((a, b) => a - b);
  const scan = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide', stores: fx.stores, json });
  const got = scan.rows.map((r) => r.price);
  check('real stores: the gender and width words find the wide pairs a plain search left out', want.length >= 5 && got.length === want.length && got.every((p, i) => Math.abs(p - want[i]) < 0.01));
  const women = await sizeScan({ query: 'hoka clifton', gender: 'women', sizes: ['10'], width: 'wide', stores: fx.stores, json });
  check('real stores: a search with no saved second answer still uses the first', women.skipped === 0 && women.rows.every((r) => /wom/i.test(r.product)));
}
// A store collection (Shopify's /collections/<name>/products.json, 250 products a page): up to 4 pages
// (1,000 products) are read, and reading stops at a page that isn't full. Here the shoe is on page 4.
{
  const { sizeScan } = await import('../server/sizescan.js');
  const asked = [];
  const filler = (page) => Array.from({ length: 250 }, (_, i) => ({ title: `Darn Tough Hiker Sock ${page}-${i}`, handle: `sock-${page}-${i}`, vendor: 'Darn Tough', variants: [{ title: 'M', option1: 'M', available: true, price: '26.00' }] }));
  const shoe = { title: 'Hoka Men\'s Clifton 9 Wide', handle: 'hoka-mens-clifton-9-wide', vendor: 'HOKA', product_type: 'Running Shoes', variants: [{ title: 'Black / 10 / 2E', option1: 'Black', option2: '10', option3: '2E', available: true, price: '139.95', compare_at_price: '145.00' }] };
  const json = async (u) => { asked.push(u); const page = Number(new URL(u).searchParams.get('page')); return { products: page < 4 ? filler(page) : page === 4 ? [shoe] : [] }; };
  const r = await sizeScan({ query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide', stores: ['https://shoes.example.com/collections/hoka'], json });
  check('collection: a shoe on page 4 is found, with its price and link', r.rows.length === 1 && r.rows[0].price === 139.95 && r.rows[0].url === 'https://shoes.example.com/products/hoka-mens-clifton-9-wide', JSON.stringify(r.rows));
  check('collection: pages 1-4 asked, 250 at a time, and no more after a short page', asked.length === 4 && asked.every((u, i) => u === `https://shoes.example.com/collections/hoka/products.json?limit=250&page=${i + 1}`), asked.join(' '));
}

// Planted-bug edges: variant v.title fallback when option1-3 are empty, and formatSizeScan turnedAway >= 5 threshold.
{
  const { sizeScan, formatSizeScan } = await import('../server/sizescan.js');
  const titleOnly = {
    title: 'Hoka Clifton 9 Men Wide',
    handle: 'hoka-clifton-9-men-wide',
    vendor: 'HOKA',
    variants: [{ title: '10 / 2E Wide', available: true, price: '135.00' }],
  };
  const scan = await sizeScan({
    query: 'hoka clifton',
    gender: 'men',
    sizes: ['10'],
    width: 'wide',
    max: 140,
    stores: ['https://run.example.com/collections/shoes'],
    json: async () => ({ products: [titleOnly] }),
  });
  check('variant falls back to v.title when option1-3 are absent',
    scan.rows.length === 1 && scan.rows[0].variant === '10 / 2E Wide', JSON.stringify(scan.rows));

  const queryMeta = { query: 'hoka clifton', gender: 'men', sizes: ['10'], width: 'wide' };
  const at4 = formatSizeScan({ rows: [], scanned: 5, skipped: 0, turnedAway: 4 }, queryMeta);
  const at5 = formatSizeScan({ rows: [], scanned: 5, skipped: 0, turnedAway: 5 }, queryMeta);
  check('formatSizeScan warns on turnedAway >= 5 and stays normal at 4',
    !/turned away/i.test(at4) && /turned away 5 requests/i.test(at5));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
