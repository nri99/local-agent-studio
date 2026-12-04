// Does a travel search link match the request? An agent asked for "5 PM January 23 through 6 AM
// January 26" opened Kayak for 4 PM to 8 AM: it copied the example times from the site recipes. When
// a booking/search site's URL carries dates or hours that the request doesn't mention, the tool result
// says so, and the agent fixes the link before trusting the prices.

const TRAVEL_HOSTS = /(^|\.)(kayak|momondo|cheapflights|skyscanner|booking|expedia|priceline|hotels|hotwire|orbitz|travelocity|airbnb|vrbo|turo|hertz|enterprise|avis|budget|alamo|nationalcar|sixt|southwest|united|delta|aa|jetblue|alaskaair|spirit|frontierairlines|carrentals|rentalcars|economybookings|gotrentalcars|autoeurope)\.[a-z.]+$|(^|\.)google\.[a-z.]+$/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');

// Hours (0-23) mentioned in the request: "5 PM", "6am", "17:00", "noon", "midnight".
export function requestHours(text) {
  const hours = new Set();
  for (const m of String(text).matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/gi)) {
    let h = Number(m[1]) % 12;
    if (/p/i.test(m[3])) h += 12;
    hours.add(h);
  }
  for (const m of String(text).matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?m)/gi)) hours.add(Number(m[1]));
  if (/\bnoon\b/i.test(text)) hours.add(12);
  if (/\bmidnight\b/i.test(text)) hours.add(0);
  return hours;
}

// Month-day pairs ("MM-DD") in the request: "January 23", "Jan 23rd", "23 January", "1/23", "2027-01-23".
// "January 23 through 26" also yields 01-26.
export function requestDates(text) {
  const dates = new Set();
  const t = String(text);
  const monthRe = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  for (const m of t.matchAll(new RegExp(`\\b${monthRe}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:\\s*(?:-|–|to|through|thru|until)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:am|pm|:)))?`, 'gi'))) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    dates.add(`${pad(mo)}-${pad(m[2])}`);
    if (m[3]) dates.add(`${pad(mo)}-${pad(m[3])}`);
  }
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${monthRe}\\b`, 'gi'))) {
    dates.add(`${pad(MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1)}-${pad(m[1])}`);
  }
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) dates.add(`${m[2]}-${m[3]}`);
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g)) if (Number(m[1]) <= 12) dates.add(`${pad(m[1])}-${pad(m[2])}`);
  return dates;
}

// eBay sold prices (2026-11-15 flip task: 8 eBay searches with guessed parameters, never the sold filter, so it
// "could not retrieve sold prices" and gave no profit). A request about what things sell or sold for, on an eBay
// search page without the filter, gets the address that shows completed sales.
export function ebaySoldHint(url, request) {
  let u;
  try { u = new URL(url); } catch { return ''; }
  if (!/(^|\.)ebay\.[a-z.]+$/i.test(u.hostname) || !/^\/sch\//i.test(u.pathname)) return '';
  if (!/\b(sold|sells? for|resell|re-sell|flip|resale|worth|went for|market value)\b/i.test(String(request))) return '';
  if (u.searchParams.get('LH_Sold') === '1') return '';
  const q = u.searchParams.get('_nkw') || '';
  const fixed = `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q).replace(/%20/g, '+')}&LH_Sold=1&LH_Complete=1`;
  return `[Agent Studio] These are items for sale now, not sales. For what ${q ? `"${q}"` : 'it'} actually sold for, open ${fixed} (eBay's sold-listings filter: green prices are completed sales).\n`;
}

// A warning for the tool result, or '' when the link matches the request (or isn't a travel search).
export function checkSearchUrl(url, request) {
  const sold = ebaySoldHint(url, request);
  if (sold) return sold;
  let u;
  try { u = new URL(url); } catch { return ''; }
  if (!TRAVEL_HOSTS.test(u.hostname) || (/google\./i.test(u.hostname) && !/\/travel\//.test(u.pathname))) return '';
  const link = decodeURIComponent(`${u.pathname}${u.search}`);
  const problems = [];
  const wantDates = requestDates(request);
  const urlDates = [...link.matchAll(/\b20\d\d-(\d{2})-(\d{2})\b/g)].map((m) => `${m[1]}-${m[2]}`);
  const badDates = urlDates.filter((d) => !wantDates.has(d));
  if (wantDates.size && badDates.length) problems.push(`dates ${[...new Set(badDates)].join(', ')} (MM-DD) aren't in the request, which asks for ${[...wantDates].join(', ')}`);
  const wantHours = requestHours(request);
  const urlHours = [...link.matchAll(/\b20\d\d-\d{2}-\d{2}-(\d{1,2})h\b/g)].map((m) => Number(m[1]));
  const badHours = urlHours.filter((h) => !wantHours.has(h));
  if (wantHours.size && badHours.length) problems.push(`times ${[...new Set(badHours)].map((h) => `${pad(h)}h`).join(', ')} don't match the request's ${[...wantHours].sort((a, b) => a - b).map((h) => `${pad(h)}h`).join(', ')} (24-hour)`);
  return problems.length ? `⚠ This link doesn't match the request: ${problems.join('; ')}. Fix the link and open it again before using these prices.\n` : '';
}
