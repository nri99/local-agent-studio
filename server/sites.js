// Site knowledge shared by all agents:
// - Recipes: URLs that open a site's results directly, so agents skip search forms and date pickers
//   (an ABQ car-rental task spent most of 150 steps fighting a date picker). Every recipe below was
//   tested with the agent's headless browser; sites that block it are listed as such.
// - Blocked sites: hosts that showed a bot wall, remembered across agents for a day so nobody
//   wastes steps on them, with the Wayback Machine as a way to still read their pages.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteStatus } from './sitehealth.js';

const STATUS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'site-status.json');
// 6 hours, not a day: Open Library was skipped over a bot check 10 hours old (browse-hard-4, 2026-10-31);
// blocks often lift within hours, and stealth browsing (2026-10-29) gets past some.
const BLOCK_TTL_MS = 6 * 60 * 60 * 1000;
// The version of the bot-check rules (browser.js detectBlock) a remembered block was seen with. Raise it
// when the rules change: blocks seen with older rules are tried again instead of trusted for a day. NHTSA
// stayed "blocked" after its reCAPTCHA notice stopped counting as a check (2026-10-30, version 2).
export const BLOCK_RULES = 2;

// ---- travel sites ------------------------------------------------------------------------------
// Each travel site is checked, not assumed: deal_search records whether its site could be read, and
// the weekly site check (sitecheck.js) opens every site below with a sample search. The recipe text
// agents get follows the last result: a site that broke or started blocking gets its "broken" line,
// and one that stopped blocking gets its working recipe back. `check` builds the sample search.
// Learned recipes (knowledge/site-recipes.json) are sites agents found that showed prices, added
// after review and checked the same way.
const RECIPES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'knowledge', 'site-recipes.json');
const us = (d) => d.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$2/$3/$1');

export const TRAVEL_SITES = {
  flights: [
    { id: 'google-flights', host: 'google.com/travel/flights', status: 'working',
      check: (q) => `https://www.google.com/travel/flights?q=${encodeURIComponent(`flights from ${q.from} to ${q.to} on ${q.d1} returning ${q.d2}`)}`,
      works: '- Google Flights: https://www.google.com/travel/flights?q=flights%20from%20SEA%20to%20DEN%20on%202027-03-14%20returning%202027-03-17 (one-way: leave out "returning ..."). Shows "Cheapest from $..." and the top flights; it lists budget airlines and, since 2025, Southwest.',
      broken: '- Google Flights isn\'t showing results to automated browsers right now (failed its last checks); use Kayak.' },
    { id: 'kayak-flights', host: 'kayak.com/flights', status: 'working',
      check: (q) => `https://www.kayak.com/flights/${q.from}-${q.to}/${q.d1}/${q.d2}?sort=price_a`,
      works: '- Kayak, cheapest first: https://www.kayak.com/flights/SEA-DEN/2027-03-14/2027-03-17?sort=price_a (one-way: drop the return date; 2 travelers: .../2027-03-17/2adults?sort=price_a).',
      broken: '- Kayak flights isn\'t showing results to automated browsers right now (failed its last checks).' },
    { id: 'southwest', host: 'southwest.com', status: 'broken',
      check: (q) => `https://www.southwest.com/air/booking/select-depart.html?originationAirportCode=${q.from}&destinationAirportCode=${q.to}&departureDate=${q.d1}&returnDate=${q.d2}&adultPassengersCount=1&tripType=roundtrip`,
      works: '- Southwest\'s own fares: https://www.southwest.com/air/booking/select-depart.html?originationAirportCode=SEA&destinationAirportCode=DEN&departureDate=2027-03-14&returnDate=2027-03-17&adultPassengersCount=1&tripType=roundtrip',
      broken: '- Southwest.com doesn\'t show fares to automated browsers; Southwest fares appear on Google Flights and Kayak.' },
    { id: 'expedia-flights', host: 'expedia.com', status: 'broken', works: '', broken: '- Expedia and Priceline block automated browsers.' },
  ],
  cars: [
    { id: 'kayak-cars', host: 'kayak.com/cars', status: 'working',
      check: (q) => `https://www.kayak.com/cars/${q.to}/${q.d1}-10h/${q.d2}-12h?sort=price_a`,
      works: '- Kayak, cheapest first: https://www.kayak.com/cars/DEN/2027-03-14-10h/2027-03-17-12h?sort=price_a (airport code or city; pick-up and drop-off as YYYY-MM-DD-HHh, 24-hour clock). Results load a few seconds after the page. Kayak\'s "View deal" buttons often lead to Expedia\'s bot wall: link the Kayak results URL (or the rental company\'s own site) as where to book instead of clicking through.',
      broken: '- Kayak cars isn\'t showing results to automated browsers right now (failed its last checks).' },
    { id: 'turo', host: 'turo.com', status: 'working',
      check: (q) => `https://turo.com/us/en/search?location=${encodeURIComponent(q.city)}&startDate=${encodeURIComponent(us(q.d1))}&endDate=${encodeURIComponent(us(q.d2))}&startTime=10%3A00&endTime=12%3A00&age=30&sortType=PRICE_LOW`,
      works: '- Turo (cars from local owners; deal_search car already includes its cheapest): https://turo.com/us/en/search?location=Denver%2C%20CO&startDate=03%2F14%2F2027&endDate=03%2F17%2F2027&startTime=10%3A00&endTime=12%3A00&age=22&sortType=PRICE_LOW (dates MM/DD/YYYY; with the driver\'s age in the URL, totals include Turo\'s young-driver fee).',
      broken: '- Turo isn\'t showing cars to automated browsers right now (failed its last checks).' },
    { id: 'expedia-cars', host: 'expedia.com', status: 'broken', works: '', broken: '- Expedia and Priceline block automated browsers.' },
  ],
  hotels: [
    { id: 'booking-hotels', host: 'booking.com', status: 'working',
      check: (q) => `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(q.where)}&checkin=${q.d1}&checkout=${q.d2}&group_adults=2&no_rooms=1&order=price`,
      works: '- Booking.com: https://www.booking.com/searchresults.html?ss=Denver&checkin=2027-03-14&checkout=2027-03-17&group_adults=2&no_rooms=1&order=price',
      broken: '- Booking.com isn\'t showing results to automated browsers right now (failed its last checks).' },
    { id: 'google-hotels', host: 'google.com/travel/search', status: 'working',
      check: (q) => `https://www.google.com/travel/search?q=${encodeURIComponent(`hotels in ${q.where} ${q.d1} to ${q.d2}`)}`,
      works: '- Google Hotels (compares booking sites and hotels\' own sites; deal_search hotel already includes its cheapest): https://www.google.com/travel/search?q=hotels%20in%20Denver%202027-03-14%20to%202027-03-17 . Prices are per night, often before taxes; open a hotel there to see each site\'s total.',
      broken: '- Google Hotels isn\'t showing results to automated browsers right now (failed its last checks).' },
    { id: 'choice-hotels', host: 'choicehotels.com', status: 'broken', works: '', broken: '- Choice Hotels, Hilton.com, Expedia and Priceline block automated browsers or don\'t load for them; Google Hotels shows those hotels\' own-site prices.' },
  ],
};

export function learnedRecipes() {
  try { return JSON.parse(fs.readFileSync(RECIPES_FILE, 'utf8')); } catch { return []; }
}

// A learned recipe's template filled in: {from} {to} {where} {city}, dates {d1} {d2} as YYYY-MM-DD
// and {d1us} {d2us} as MM/DD/YYYY (URL-encoded where the template had them encoded).
export function fillTemplate(t, q) {
  return t.replace(/\{(from|to|where|city|d1|d2|d1us|d2us|d1usx|d2usx)\}/g, (_, k) => {
    if (k === 'd1us' || k === 'd2us') return us(q[k.slice(0, 2)]);
    if (k === 'd1usx' || k === 'd2usx') return encodeURIComponent(us(q[k.slice(0, 2)]));
    return k === 'where' || k === 'city' ? encodeURIComponent(q[k]) : q[k];
  });
}

// Every travel site with a sample search, built-in and learned, for the site check.
export function travelChecks() {
  const out = [];
  for (const [kind, sites] of Object.entries(TRAVEL_SITES)) for (const site of sites) if (site.check) out.push({ id: site.id, kind, url: site.check });
  for (const r of learnedRecipes()) out.push({ id: r.id, kind: r.kind, url: (q) => fillTemplate(r.template, q) });
  return out;
}

function travelText(kind) {
  const lines = [];
  for (const site of TRAVEL_SITES[kind]) {
    const st = site.check ? siteStatus(site.id) : 'unknown';
    const works = st === 'working' || (st === 'unknown' && site.status === 'working');
    const line = works ? site.works : site.broken;
    if (line && !lines.includes(line)) lines.push(line);
  }
  for (const r of learnedRecipes().filter((x) => x.kind === kind)) {
    if (siteStatus(r.id) !== 'broken') lines.push(`- ${r.text} ${fillTemplate(r.template, { from: 'SEA', to: 'DEN', where: 'Denver', city: 'Denver, CO', d1: '2027-03-14', d2: '2027-03-17' })}`);
  }
  return lines.join('\n');
}

export const RECIPES = [
  {
    id: 'flights',
    match: /\b(flights?|airfare|plane tickets?|fly(ing)? (to|from|out))\b|\b[A-Z]{3} ?(to|-|→) ?[A-Z]{3}\b/i,
    get text() {
      return `Flights (airport codes, dates YYYY-MM-DD):
- First call deal_search with kind "flight": it returns Google Flights' cheapest options as a table in seconds.
${travelText('flights')}`;
    },
  },
  {
    id: 'cars',
    match: /\b(car rentals?|rent(al)? (a )?car|rental cars?|turo)\b/i,
    get text() {
      return `Car rentals:
- First call deal_search with kind "car" (and driver_age if the user is under 25): it returns Kayak's cheapest results with each rental company's under-25 fee where known, plus Turo's cheapest cars, in one table.
${travelText('cars')}
- Drivers under 25: Kayak and other aggregators usually price for drivers 25+ and leave out the daily young-renter fee (paid at the counter), so don't call their totals fee-inclusive unless the page says so.`;
    },
  },
  {
    id: 'hotels',
    match: /\b(hotels?|motels?|lodging|place to stay|airbnb|accommodations?|resorts?)\b/i,
    get text() {
      return `Hotels (dates YYYY-MM-DD):
- First call deal_search with kind "hotel": it returns Booking.com's cheapest stays plus Google Hotels' cheapest (which includes hotels' own sites) in seconds.
${travelText('hotels')}`;
    },
  },
  {
    id: 'shopping',
    match: /\b(buy|cheapest|price of|prices? for|deals? on|shop(ping)? for|in stock|best (budget|value)|amazon|ebay|walmart|best ?buy|newegg)\b/i,
    text: `Shopping (put the query in the URL; + for spaces):
- Walmart: https://www.walmart.com/search?q=usb+c+hub
- Best Buy: https://www.bestbuy.com/site/searchpage.jsp?st=usb+c+hub
- Newegg (computer parts): https://www.newegg.com/p/pl?d=usb+c+hub
- Craigslist (used, local): https://denver.craigslist.org/search/sss?query=bike (city subdomain)
- Amazon and eBay block automated browsers; use web_search snippets or the stores above.`,
  },
  {
    id: 'local',
    match: /\b(near me|nearby|near [A-Z][a-z]+|restaurants?|coffee|stores? in|open now|directions)\b/i,
    text: `Local places:
- Google Maps search: https://www.google.com/maps/search/coffee+near+Denver+CO (lists names, ratings, addresses, hours).
- Yelp blocks automated browsers.`,
  },
  {
    // Measured 2026-10-17 with the agents' browser: the date, time and party size in the URL are
    // preselected; the time picker itself didn't respond to clicks (l2-booking clicked it for 12
    // minutes). A fresh browser profile gets "Access Denied" from OpenTable.
    id: 'reservations',
    match: /\b(book (me )?a table|table for \d+|reservations?|reserve a table|opentable|resy|dinner reservation)\b/i,
    text: `Restaurant reservations:
- OpenTable with the details in the link (preselected, no picker clicks needed): https://www.opentable.com/r/<restaurant-slug>?covers=2&dateTime=2026-10-18T19%3A00 (find the restaurant's /r/ page with web_search "<restaurant> <city> opentable"; covers = party size, dateTime = YYYY-MM-DDTHH%3AMM).
- If the page shows "Notify me" or "Next available is ...", there's no table then: tell the user, offer the next available times or another restaurant, and ask. Don't keep clicking the time picker.
- Booking needs the user's name and phone and always asks for approval; stop at that step.`,
  },
  {
    // From the user's Springfield free-food request (2026-10-18): the agent dropped Taco Bell's free
    // app-sign-up item and Panera's new-member treat as "not free", and a roundup listed deals for
    // chains with no Springfield location and a McDonald's offer that had ended Oct 4.
    id: 'freebies',
    match: /\b(free (food|meals?|stuff|items?)|freebies?|food deals?|restaurant deals?|fast[- ]food deals?|promo codes?|deals? (at|from) [a-z]|(chick-?fil-?a|mcdonald'?s|wendy'?s|taco bell|burger king|kfc|subway|arby'?s|popeyes|panera|papa john'?s|domino'?s|pizza hut|sonic|dunkin'?|starbucks|chipotle|applebee'?s|krispy kreme) (deals?|coupons?|offers?|specials?|freebies?)|bogo|buy one get one|coupons?|weekly ads?|grocery (deals?|sales?|prices?)|groceries|publix|winn-?dixie|aldi|kroger|safeway)\b/i,
    text: `Free food and grocery deals:
- Grocery, pharmacy and dollar-store sales: deal_search with kind "grocery" and zip. Leave query out for this week's biggest deals on everyday food (meat, eggs, milk, bread, cereal... ranked by how much they're marked down, with BOGOs); give query for one item ("chicken"). It reads every nearby store's own weekly ad with its sale dates in seconds. List real items from it (store, item, price, end date), never "various items - check the ad".
- Coupon-listing sites (offers.com, retailmenot, couponfollow, dailybitedeals, knoji, dealspotr, slickdeals, dealnews...) are leads, not proof: a headline like "50% Off Chick-fil-A Deals & Coupons" is an ad for the site, and their codes are often expired. A deal counts only when the chain's own site, app page or terms, or a dated news report, shows it with its end date. Never cite a coupon-listing site as the proof link.
- Restaurant freebies: start from roundups updated daily (thekrazycouponlady.com/tips/money/food-deals-near-me, and thefreebieguy.com/food-deals-freebies/, which shows only the date each deal was posted, not when it ends), then prove each deal on the chain's own offers page or its terms: read the end date ("valid through", "thru 10/4/26") and the days it runs (Sunday-only, Wednesday-only). Drop a deal whose end date has passed or whose day isn't today.
- Check the chain has a location in the user's area that is open today (its store locator page, e.g. locations.tacobell.com/<state>/<city>) before listing it.
- A reward for signing up to a chain's free app or rewards program (Taco Bell, Panera, Wendy's...) IS a free deal: list it as free with no purchase, with "needs the free app / sign-up" as the catch. Don't drop it as "only for new members".
- Say which deals are free with no purchase and which need a purchase, and quote the words on the page that prove each is on today.`,
  },
  {
    id: 'housing',
    match: /\b(apartments?|rentals? in|homes? for sale|houses? for (rent|sale)|real estate|zillow|redfin|rent prices?)\b/i,
    text: `Housing:
- Zillow rentals: https://www.zillow.com/denver-co/rentals/ ; for sale: https://www.zillow.com/denver-co/ (city-state slug).`,
  },
  {
    id: 'jobs',
    match: /\b(jobs?|hiring|job openings?|careers?|positions? (in|at))\b/i,
    text: `Jobs: Indeed blocks automated browsers. Use web_search with the role and city (for example "IT support jobs Denver site:linkedin.com OR site:usajobs.gov"), and employers' own career pages.`,
  },
  {
    id: 'code',
    match: /\b(error|exception|traceback|python|javascript|typescript|powershell|bash|api|library|package|npm|pip|github|stack ?overflow|code|script|regex)\b/i,
    text: `Programming (JSON APIs, read with fetch_url):
- Stack Overflow: https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=openpyxl+conditional+formatting&site=stackoverflow (add &accepted=True for solved questions).
- GitHub repositories: https://api.github.com/search/repositories?q=local+llm+agent&sort=stars
- Microsoft docs (PowerShell, Windows, Azure): https://learn.microsoft.com/api/search?search=Get-WinEvent%20filterhashtable&locale=en-us&$top=5`,
  },
  {
    id: 'security',
    match: /\bCVE-\d{4}-\d+|\b(vulnerabilit(y|ies)|exploit(ed)?|advisor(y|ies)|patch tuesday|kev)\b/i,
    text: `Security advisories:
- NVD API (severity, affected versions): https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=CVE-2024-3094
- CVE record: https://www.cve.org/CVERecord?id=CVE-2024-3094
- CISA Known Exploited Vulnerabilities: https://www.cisa.gov/known-exploited-vulnerabilities-catalog`,
  },
  {
    id: 'weather',
    match: /\b(weather|forecast|temperature|rain|snow)\b/i,
    text: `Weather:
- Quick 3-day forecast: https://wttr.in/Denver?format=v2 (any city name).
- US National Weather Service: https://forecast.weather.gov/MapClick.php?textField1=35.08&textField2=-106.65 (latitude, longitude).`,
  },
  {
    id: 'papers',
    match: /\b(papers?|research (on|into)|studies|arxiv|academic|preprints?)\b/i,
    text: `Research papers: arXiv API: http://export.arxiv.org/api/query?search_query=all:agent%20tool%20use&max_results=5`,
  },
  {
    id: 'video',
    match: /\b(youtube|videos?|tutorials?|how to video)\b/i,
    text: `Videos: YouTube results: https://www.youtube.com/results?search_query=how+to+open+a+joint+bank+account`,
  },
  {
    id: 'news',
    match: /\b(news|latest|rumou?rs?|leaks?|announce(d|ments?)?|what'?s new|this week|upcoming)\b/i,
    text: `News, rumors and announcements: read at least 3 independent sources (not just one roundup), date every item, and keep confirmed releases apart from rumors and leaks, saying who reported each rumor. Search with the current month and year in the query to get recent coverage.`,
  },
  {
    id: 'forums',
    match: /\b(reddit|forums?|what (do )?people (say|think)|reviews?|experiences?)\b/i,
    text: `Forums and reviews: Reddit blocks automated browsers (old.reddit.com needs a login). Use web_search with "site:reddit.com <topic>" and read the snippets, or read a thread with fetch_url (it falls back to an archived copy).`,
  },
];

const ALWAYS = `- The example URLs use made-up places and dates: put in the user's own airport or city, dates and times. Times are 24-hour, from the request: 5 PM = 17h, 6 AM = 06h, noon = 12h.
- General rule: to search a site, open its results URL with the query and options in it instead of typing into its search form and date pickers. Results pages usually have such a URL; copy the pattern from one result page to make others.
- Pages that block automated browsers (banks, insurers, some stores): fetch_url reads the Wayback Machine's most recent copy automatically and says its date. Prices and availability in an archived copy may be out of date; say so.`;

// Coupon-listing sites. A Researcher answer (2026-10-18) offered "Chick-fil-A - 50% Off Sitewide" with
// offers.com as its proof; the number was that page's headline ("50% Off Chick-fil-A Deals & Coupons"),
// and Chick-fil-A has no such offer. Pages read from these get a note saying so (couponSiteNote), and
// an answer that cites one as proof is sent back (factcheck couponProof).
export const COUPON_SITES = /(^|\.)(offers\.com|retailmenot\.com|couponfollow\.com|dailybitedeals\.com|knoji\.com|dealspotr\.com|couponbirds\.com|couponcabin\.com|savings\.com|wethrift\.com|promocodes\.com|couponchief\.com|slickdeals\.net|dealnews\.com|coupons\.slickdeals\.net|couponsplusdeals\.com|dontpayfull\.com|goodshop\.com|lovecoupons\.com|hotdeals\.com|tenereteam\.com)$/i;
const hostOfUrl = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
export function couponSiteNote(url) {
  const host = hostOfUrl(url);
  return COUPON_SITES.test(host) ? `(Note: ${host} is a coupon-listing site. Its headlines ("50% Off X Deals & Coupons") are ads for the site, not offers, and its codes are often expired. Use what it lists only as leads: a deal counts only when the chain's own site, app page or terms, or a dated news report, shows it with its end date. Don't cite ${host} as proof.)\n` : '';
}

// Recipes relevant to a task, by keywords in the request.
export function recipesFor(text) {
  const hits = RECIPES.filter((r) => r.match.test(String(text || ''))).slice(0, 4);
  return `${hits.map((r) => r.text).join('\n\n')}${hits.length ? '\n\n' : ''}${ALWAYS}`;
}

// ---- blocked sites ------------------------------------------------------------------------------
function loadStatus() {
  try { return JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8')); } catch { return {}; }
}

export function knownBlock(host, all = loadStatus()) {
  const s = all[host];
  return s && Date.now() - s.at < BLOCK_TTL_MS && s.rules === BLOCK_RULES ? s : null;
}

// ---- sites' search addresses -----------------------------------------------------------------------
// After a search typed into a site's own search form, the results page's address usually holds the words
// (rei.com/search?q=rain+jacket). Kept as that site's search address with {q} for the words, an agent
// searches it next time in one step instead of finding the box, typing and waiting: fewer steps and
// fewer page loads (each one a chance of a bot check). Learned only from search forms, never other fields.
const SEARCH_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'site-search.json');
const SEARCH_KEY = /^(q|query|k|kw|keywords?|search|searchterm|term|text|_nkw|st|p|s|find|searchquery|search_query)$/i;
const TRACKING = /^(utm_|ref_?$|_trk|_from$|sr_|spm$|fbclid|gclid|msclkid|cid$|source$|semantictoken|utf8$)/i;
const words = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

// The search address in a results page's address for what was typed: '...?q={q}', or null when the words
// aren't in it as a search (a redirect to a category page that only mentions them, a filled-in form).
export function searchTemplate(url, typed) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const want = words(typed);
  if (!want || want.length > 80) return null;
  let hit = null;
  for (const [k, v] of [...u.searchParams]) {
    if (TRACKING.test(k)) { u.searchParams.delete(k); continue; }
    // A search key only: on fueleconomy.gov a make picked from a list ("make=Toyota") isn't a search box.
    if (!hit && words(v) === want && SEARCH_KEY.test(k)) hit = k;
  }
  if (!hit) return null;
  u.searchParams.set(hit, '{q}');
  return u.href.replace(/%7Bq%7D/i, '{q}');
}

// The address with the words in: '{q}' filled in as a search box would send them.
export const searchUrl = (template, q) => template.replace('{q}', encodeURIComponent(String(q).trim()).replace(/%20/g, '+'));

export function learnSearch(host, template, file = SEARCH_FILE) {
  let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  host = String(host).replace(/^www\./, '');
  // The general search stays over a narrower one (arXiv's physics-only search after its search of everything).
  const had = all[host]?.template;
  if (had && had !== template && template.length > had.length) return;
  all[host] = { template, at: new Date().toISOString(), uses: (had === template ? all[host].uses || 0 : 0) + 1 };
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(all, null, 1)); } catch { /* best effort */ }
}

export function searchAddress(host, file = SEARCH_FILE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8'))[String(host).replace(/^www\./, '')]?.template || null; } catch { return null; }
}

export function recordBlock(host, reason) {
  const all = loadStatus();
  for (const [h, s] of Object.entries(all)) if (Date.now() - s.at > BLOCK_TTL_MS * 7) delete all[h];
  all[host] = { at: Date.now(), reason: String(reason).slice(0, 160), rules: BLOCK_RULES };
  try {
    fs.mkdirSync(path.dirname(STATUS_FILE), { recursive: true });
    fs.writeFileSync(STATUS_FILE, JSON.stringify(all, null, 1));
  } catch { /* best effort */ }
}

export function waybackUrl(url) {
  return `https://web.archive.org/web/${new Date().getFullYear()}/${url}`;
}

// Sign-in pages for request_sign_in. Any other site opens at its home page and follows its
// "Sign in" / "Log on" link.
const SIGN_IN = {
  'usaa.com': 'https://www.usaa.com/my/logon',
  'google.com': 'https://accounts.google.com/',
  'amazon.com': 'https://www.amazon.com/gp/css/order-history',
};

export function signInUrl(site) {
  site = String(site || '').trim();
  if (!site) return '';
  let url;
  try { url = new URL(/^[a-z]+:/i.test(site) ? site : `https://${site}`); } catch { return ''; }
  const host = url.hostname.replace(/^www\./, '');
  if (!host.includes('.')) return '';
  if (url.hostname.split('.').length === 2) url.hostname = `www.${url.hostname}`; // statefarm.com
  const known = Object.entries(SIGN_IN).find(([h]) => host === h || host.endsWith(`.${h}`));
  // A bare site name ("usaa.com") uses the known page; a full sign-in URL is kept as given.
  return known && url.pathname.length <= 1 ? known[1] : url.href;
}

// OpenTable restaurant pages take the party size, date and time in the URL (measured 2026-10-17);
// its time picker doesn't respond to the agents' clicks, and a recipe line alone was ignored. So
// browser_open fills them in from the request. Returns { url, note } (note '' when unchanged).
export function withBookingDetails(url, request, now = new Date()) {
  const u = String(url || '');
  if (!/^https?:\/\/(www\.)?opentable\.com\/r\//i.test(u) || /[?&](dateTime|covers)=/i.test(u)) return { url: u, note: '' };
  const req = String(request || '');
  const party = Number((req.match(/\b(?:table|reservation|booking) for (\d{1,2})\b|\bfor (\d{1,2}) (?:people|persons|guests|adults)\b|\bparty of (\d{1,2})\b/i) || []).slice(1).find(Boolean));
  const pad = (n) => String(n).padStart(2, '0');
  let day = null;
  if (/\b(tonight|today|this evening)\b/i.test(req)) day = new Date(now);
  else if (/\btomorrow\b/i.test(req)) day = new Date(now.getTime() + 86400000);
  else {
    const wd = req.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    const md = req.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s+(20\d\d))?\b/i);
    const iso = req.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
    if (iso) day = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    else if (md) {
      const m = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(md[1].toLowerCase().slice(0, 3));
      day = new Date(Number(md[3]) || now.getFullYear(), m, Number(md[2]));
      if (!md[3] && day < new Date(now.getFullYear(), now.getMonth(), now.getDate())) day.setFullYear(day.getFullYear() + 1);
    } else if (wd) {
      const target = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(wd[1].toLowerCase());
      day = new Date(now);
      day.setDate(day.getDate() + (((target - day.getDay()) + 7) % 7 || 7));
    }
  }
  const t = req.match(/\b(?:at|for)\s+(\d{1,2})(?::(\d\d))?\s*([ap])\.?m\.?\b/i) || req.match(/\bat\s+(\d{1,2})(?::(\d\d))?\b(?=[^.?!]*\b(tonight|evening|dinner)\b)/i);
  let hour = null;
  if (t) {
    hour = Number(t[1]) % 12;
    if (!t[3] || /p/i.test(t[3])) hour += 12;
    if (t[3] && /a/i.test(t[3])) hour = Number(t[1]) % 12;
  }
  const params = [];
  if (party > 0 && party < 21) params.push(`covers=${party}`);
  if (day && hour !== null) params.push(`dateTime=${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T${pad(hour)}%3A${pad(t[2] ? Number(t[2]) : 0)}`);
  if (!params.length) return { url: u, note: '' };
  const out = `${u}${u.includes('?') ? '&' : '?'}${params.join('&')}`;
  return { url: out, note: `[Agent Studio] Opened with the party size, date and time from the request filled in (${params.join(', ').replace('%3A', ':')}); OpenTable preselects them. If the page shows "Notify me" or "Next available", there's no table then: tell the user and offer the next available times or another restaurant.\n\n` };
}
