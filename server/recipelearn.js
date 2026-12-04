// Learning new travel sites from agents' own browsing. When an agent opens a travel results page on
// a site the recipes don't know (an airline, a hotel chain, a local rental company) and the page shows
// prices, its URL is turned into a template ({from}, {to}, {where}, {d1}, {d2}) and queued for review
// (data/review.json). The weekly site check tries each queued template with a sample search, and
// only a reviewed one that worked joins the shipped recipes (knowledge/site-recipes.json), which every
// copy of Agent Studio uses and keeps checking.
import { detectBlock } from './browser.js';
import { queueForReview, loadReview } from './improver.js';
import { isPersonal } from './scope.js';
import { learnedRecipes, RECIPES, TRAVEL_SITES } from './sites.js';

const NOT_CODES = new Set(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'MXN', 'WWW', 'COM', 'NET', 'ORG', 'API', 'APP', 'CAR', 'HTM', 'PHP', 'ASP', 'ALL', 'AND', 'THE', 'NEW']);
const proposedHosts = new Set();

function kindOf(request, url) {
  const u = url.toLowerCase();
  if (/flight|air|fare|fly/.test(u)) return 'flights';
  if (/car|rental|vehicle|drive/.test(u)) return 'cars';
  if (/hotel|stay|lodg|resort|inn|room/.test(u)) return 'hotels';
  for (const id of ['flights', 'cars', 'hotels']) if (RECIPES.find((r) => r.id === id).match.test(request)) return id;
  return null;
}

function known(host) {
  const h = host.replace(/^www\./, '');
  const hosts = [...Object.values(TRAVEL_SITES).flat().map((s) => s.host.split('/')[0]), ...learnedRecipes().map((r) => r.host), ...loadReview().filter((x) => x.type === 'recipe').map((x) => x.host)];
  return hosts.some((k) => h === k || h.endsWith(`.${k}`));
}

// The URL with the trip's dates and places replaced by placeholders, or null if it has no dates
// (then it isn't a results URL that can be reused).
export function templateOf(url, request, kind) {
  let t = url;
  const isoDates = [...new Set(t.match(/\d{4}-\d\d-\d\d/g) || [])];
  const usx = [...new Set(t.match(/\d\d%2F\d\d%2F\d{4}/gi) || [])];
  const usd = [...new Set(t.match(/\d\d\/\d\d\/\d{4}/g) || [])];
  if (!isoDates.length && !usx.length && !usd.length) return null;
  isoDates.slice(0, 2).forEach((d, i) => { t = t.split(d).join(`{d${i + 1}}`); });
  usx.slice(0, 2).forEach((d, i) => { t = t.split(d).join(`{d${i + 1}usx}`); });
  usd.slice(0, 2).forEach((d, i) => { t = t.split(d).join(`{d${i + 1}us}`); });
  const codes = [...new Set((t.match(/(?<![A-Za-z{])[A-Z]{3}(?![A-Za-z}])/g) || []).filter((c) => !NOT_CODES.has(c)))];
  if (kind === 'flights') {
    if (codes[0]) t = t.split(codes[0]).join('{from}');
    if (codes[1]) t = t.split(codes[1]).join('{to}');
  } else if (codes[0]) {
    t = t.split(codes[0]).join('{to}');
  }
  // City names from the request that are in the URL (as typed, or URL-encoded).
  for (const w of new Set(String(request).match(/\b[A-Z][a-z]{3,}(?:\s[A-Z][a-z]+)?\b/g) || [])) {
    for (const form of [encodeURIComponent(w), w.replace(/ /g, '+'), w.replace(/ /g, '-'), w]) {
      if (t.includes(form)) { t = t.split(form).join('{where}'); break; }
    }
  }
  // "Denver%2C%20Colorado": the city with its state or country becomes {city} ("Denver, CO").
  t = t.replace(/\{where\}(?:%2C|,)(?:%20|\+|\s)?[A-Za-z]+(?:(?:%20|\+)[A-Za-z]+)?/g, '{city}');
  return /\{(from|to|where|city)\}/.test(t) ? t : null;
}

// Called after browser_open / fetch_url. Never throws.
export function maybeProposeRecipe({ request, url, pageText, title = '' }) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (proposedHosts.has(host) || known(host)) return;
    const kind = kindOf(String(request || ''), url);
    if (!kind) return;
    if (!RECIPES.filter((r) => ['flights', 'cars', 'hotels'].includes(r.id)).some((r) => r.match.test(String(request || '')))) return;
    if ((String(pageText).match(/\$\s?\d[\d,]*/g) || []).length < 3 || detectBlock(title, pageText)) return;
    const template = templateOf(url, request, kind);
    if (!template || template.length > 600) return;
    proposedHosts.add(host);
    const generic = template.replace(/\{[a-z0-9]+\}/g, '');
    queueForReview({
      id: `r-${Date.now().toString(36)}`, type: 'recipe', kind, host, site: host, template,
      text: `${host}, results with prices:`, example: url.slice(0, 600),
      personal: isPersonal(generic), request: String(request).slice(0, 300), problems: [], date: new Date().toISOString().slice(0, 10),
    });
  } catch { /* never in the way of the task */ }
}
