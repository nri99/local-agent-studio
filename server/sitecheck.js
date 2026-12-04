// The site check: opens every travel site in the recipes (sites.js), built-in and learned, with a
// sample search 6-7 weeks out, and records whether prices showed (sitehealth.js). It also checks the
// site recipes waiting for review, so a reviewer sees whether each one works. Runs before the weekly
// self-test and by hand: node scripts/sitecheck.mjs. Uses its own headless browser, not the user's.
import { AgentBrowser, detectBlock } from './browser.js';
import { checked } from './sitehealth.js';
import { fillTemplate, travelChecks } from './sites.js';

function readPrices() {
  const t = document.body?.innerText || '';
  const prices = t.match(/\$\s?\d[\d,]*/g) || [];
  return { items: prices.length >= 3 ? prices.slice(0, 5) : [], count: prices.length, title: document.title, text: t.slice(0, 3000) };
}

export function sampleSearch() {
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  return { from: 'LAX', to: 'DEN', where: 'Denver', city: 'Denver, CO', d1: day(45), d2: day(48) };
}

// { ok, prices, note } for one URL. A page counts as working when it shows 3+ prices, isn't a bot
// wall, and is about the sample destination (so a template that ignored its placeholders fails).
export async function checkUrl(browser, url, q = sampleSearch()) {
  try {
    const r = await browser.extract(url, readPrices, null, { waitMs: 25000, scroll: true });
    const blocked = detectBlock(r.title, r.text);
    if (blocked) return { ok: false, note: blocked };
    if (!r.items.length) return { ok: false, note: `no prices showed (${r.count} found)` };
    if (!/denver|DEN\b/i.test(`${r.title} ${r.text}`)) return { ok: false, note: 'prices showed, but not for the sample destination (Denver)' };
    return { ok: true, prices: r.items };
  } catch (e) {
    return { ok: false, note: String(e.message).slice(0, 160) };
  }
}

export async function runSiteCheck({ log = () => {}, candidates = [] } = {}) {
  const browser = new AgentBrowser({ isolated: true });
  const q = sampleSearch();
  const results = [];
  try {
    for (const c of travelChecks()) {
      const r = await checkUrl(browser, c.url(q), q);
      checked(c.id, r.ok, r.note);
      results.push({ id: c.id, kind: c.kind, ...r });
      log(`${r.ok ? 'works ' : 'BROKEN'} ${c.id}${r.ok ? ` (${r.prices.slice(0, 3).join(', ')})` : `: ${r.note}`}`);
    }
    for (const item of candidates) {
      const r = await checkUrl(browser, fillTemplate(item.template, q), q);
      item.check = { ...r, at: new Date().toISOString().slice(0, 10) };
      log(`${r.ok ? 'works ' : 'FAILS '} candidate recipe ${item.id} (${item.site})${r.ok ? '' : `: ${r.note}`}`);
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return results;
}
