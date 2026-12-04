// Places to stay (deal_search kinds "rental" and "stay").

// deal_search kind "rental": vacation rentals (Airbnb) for a place and dates, cheapest total first, with
// rating, type (whole place or a room in a host's home) and link. Read from Airbnb's own search results.
// Added 2026-10-24 for a Rio Rancho trip (188 listings across 4 nearby areas in one pass); Vrbo showed no
// prices to automated readers, so it isn't used.

// "Rio Rancho, NM" -> "Rio-Rancho--NM" (Airbnb's search path).
export const airbnbPlace = (where) => String(where).split(',').map((s) => s.trim().replace(/\s+/g, '-')).filter(Boolean).join('--');

// One card's text -> { total, rating, reviews, kind, title } or null. Totals are for the whole stay.
export function parseCard(text, nights) {
  const t = String(text).replace(/\s+/g, ' ');
  const total = Number((t.match(/\$([\d,]+)\s*(?:total|for \d+ nights?)/i) || [])[1]?.replace(/,/g, '')) || null;
  if (!total) return null;
  const r = t.match(/(\d\.\d{1,2}) out of 5 average rating,? (\d+) reviews?/i) || t.match(/(\d\.\d{1,2})\s*\((\d+)\)/);
  const kind = (t.match(/\b(Room|Private room|Shared room|Apartment|Loft|Guest suite|Guesthouse|Home|Tiny home|Condo|Cabin|Townhouse|Bungalow|Casita|Camper\/RV|Place)\b in ([A-Z][\w .'-]{1,30}?)(?= \d| Guest| Top| New|$|[A-Z][a-z]+ [a-z])/) || []);
  return {
    total, perNight: nights ? Math.round(total / nights) : null,
    rating: r ? Number(r[1]) : (/\bNew place to stay\b|\bNew\b/.test(t) ? 'new' : null), reviews: r ? Number(r[2]) : 0,
    kind: kind[1] || '', town: (kind[2] || '').trim(), guestFavorite: /guest favorite/i.test(t),
    whole: kind[1] ? !/room/i.test(kind[1]) : null,
    // What the card says that rules a stay out for some guests: near Rio Rancho both cheapest rooms were
    // "Men Only" with a shared bathroom, and a $150 "listing" was a tent (2026-10-24).
    onlyFor: (t.match(/\b(men|women|male|female|ladies)[- ]only\b/i) || [])[1]?.toLowerCase().replace(/^(male)$/, 'men').replace(/^(female|ladies)$/, 'women') || null,
    sharedBath: /\bshared (bath|bathroom)\b/i.test(t),
    outdoor: /\b(tent|yurt|camping|campsite|camper|rv\b|teepee|tipi|bell tent)/i.test(t),
  };
}

// The cautions shown with a listing, so nobody books a men-only room or a tent by mistake.
export function cautions(r) {
  return [r.onlyFor && `${r.onlyFor} only`, r.sharedBath && 'shared bathroom', r.outdoor && 'tent or camping'].filter(Boolean);
}

const nightsBetween = (a, b) => Math.max(1, Math.round((new Date(b) - new Date(a)) / 86400000));

// places: one or more "City, ST". Returns text for the agent.
export async function rentalDeals(browser, { where, checkin, checkout, adults = 2, max_price: maxPrice, pickup, dropoff, driver_age: driverAge }) {
  // "rental" is a vacation rental (a house or apartment); car dates (pickup/dropoff, driver_age) mean a rental car,
  // which is kind "car" (2026-11-19 tool tour: kind "rental" with pickup/dropoff got only "needs checkin and checkout").
  if ((pickup || dropoff || driverAge) && !checkin) throw new Error('kind "rental" is a vacation rental (house or apartment). For a rental car use kind "car" with where, pickup and dropoff (and driver_age).');
  if (!where || !checkin || !checkout) throw new Error('rental needs where ("Asheville, NC"), checkin and checkout (YYYY-MM-DD).');
  const nights = nightsBetween(checkin, checkout);
  const places = String(where).split(/;|\band\b/).map((s) => s.trim()).filter(Boolean);
  const rows = [];
  for (const place of places) {
    const url = `https://www.airbnb.com/s/${encodeURIComponent(airbnbPlace(place)).replace(/%2D/g, '-')}/homes?checkin=${checkin}&checkout=${checkout}&adults=${adults}${maxPrice ? `&price_max=${Math.round(maxPrice)}` : ''}`;
    const cards = await browser.extract(url, () => [...document.querySelectorAll('[data-testid="card-container"], [itemprop="itemListElement"]')]
      .map((c) => ({ link: c.querySelector('a[href*="/rooms/"]')?.href?.split('?')[0], text: c.innerText.slice(0, 500) })).filter((c) => c.link), null, { waitMs: 20000, scroll: true });
    for (const c of cards || []) { const p = parseCard(c.text, nights); if (p) rows.push({ ...p, link: c.link, searched: place }); }
  }
  const seen = new Set();
  // Two or more guests: a room for one gender only can't take them, so it isn't listed at all.
  const fits = (r) => !(r.onlyFor && Number(adults) >= 2);
  const list = rows.sort((a, b) => a.total - b.total).filter((r) => fits(r) && !seen.has(r.link) && seen.add(r.link));
  if (!list.length) return `No Airbnb listings with a price could be read for ${where}, ${checkin} to ${checkout}. Search link: https://www.airbnb.com/s/${airbnbPlace(places[0])}/homes?checkin=${checkin}&checkout=${checkout}&adults=${adults}`;
  const line = (r) => `- $${r.total} for ${nights} night${nights > 1 ? 's' : ''} (about $${r.perNight}/night) — ${r.kind || 'listing'}${r.town ? ` in ${r.town}` : ''}${r.whole === false ? ' (a room in the host\'s home)' : ''}, ${r.rating === 'new' ? 'new listing' : r.rating ? `rated ${r.rating}/5 from ${r.reviews} reviews` : 'no rating shown'}${r.guestFavorite ? ', guest favorite' : ''}${cautions(r).length ? ` — CAUTION: ${cautions(r).join(', ')}` : ''}: ${r.link}`;
  return `Airbnb stays for ${adults} adults, ${checkin} to ${checkout} (${nights} nights), cheapest total first (Airbnb totals usually include its fees but not local taxes; the listing shows the final price and cancellation terms). A listing's town is where it is; search areas spill into nearby towns:\nCOUNTS: RENTAL OFFERS NOT SHOWN=${Math.max(0,list.length-15)}\nSCOPE: ${where}; ${checkin} to ${checkout}\n${list.slice(0, 15).map(line).join('\n')}`;
}

// deal_search kind "stay": everywhere to sleep for a trip in one search — hotels (Booking.com, Google,
// hotels' own sites) in each place asked for, and Airbnb whole places and rooms across them — ending
// with one verdict on the whole stay's cost with tax. A Rio Rancho trip (2026-10-24) took four rounds
// of separate hotel and rental searches compared by hand; hotels show totals with tax and Airbnb
// totals leave the tax out, so the cheapest-looking listing wasn't the cheapest stay.

const num = (s) => Number(String(s).replace(/,/g, ''));
const money = (v) => `$${Math.round(v).toLocaleString('en-US')}`;

// The cheapest hotel line of each list: { total, allIn, name, line }, and the area's tax rate.
export function hotelPicks(texts) {
  const out = [];
  let tax = 0;
  for (const text of texts) {
    const t = String(text);
    tax ||= Number((t.match(/estimated at (?:the )?([\d.]+)%/) || t.match(/with its ([\d.]+)% tax/) || [])[1]) || 0;
    for (const m of t.matchAll(/^\d+\.\s+(?:about )?\$([\d,]+(?:\.\d\d)?)(.*?)— ([^:—\n]+)/gm)) {
      const allIn = /with tax|taxes included/.test(m[2]);
      out.push({ total: num(m[1]), allIn, name: m[3].trim(), line: m[0].slice(0, 200) });
    }
    // Google Hotels' lines (other booking sites and hotels' own): often the lowest price, before tax.
    for (const m of t.matchAll(/^- \$[\d,]+\/night \(about \$([\d,]+) for \d+ nights? before taxes\) — ([^,\n]+)/gm)) out.push({ total: num(m[1]), allIn: false, name: `${m[2].trim()} (Google Hotels price)`, line: m[0].slice(0, 200) });
  }
  return { hotels: out, tax };
}

// Airbnb lines from rentalDeals: { total, whole, name, link, caution }.
export function rentalPicks(text) {
  return [...String(text).matchAll(/^- \$([\d,]+) for \d+ nights?[^—\n]*— (.+?)(?:: (https?:\/\/\S+))?$/gm)].map((m) => ({
    total: num(m[1]), whole: !/a room in the host's home/.test(m[2]), link: m[3] || '', caution: /CAUTION/.test(m[2]),
    name: m[2].replace(/ — CAUTION:.*$/, '').replace(/,\s*(rated|new listing|no rating|guest favorite).*$/, '').trim(),
  }));
}

// One verdict: the cheapest hotel, whole place and room, each with tax (Airbnb's estimated at the
// area's hotel tax rate, which lodgers' tax there roughly matches), and the cheapest overall.
export function stayVerdict(hotelTexts, rentalText) {
  const { hotels, tax } = hotelPicks(hotelTexts);
  const rentals = rentalPicks(rentalText).filter((r) => !r.caution);
  const withTax = (v) => (tax ? v * (1 + tax / 100) : v);
  const options = [];
  const hotel = hotels.map((h) => ({ ...h, est: h.allIn ? h.total : withTax(h.total) })).sort((a, b) => a.est - b.est)[0];
  if (hotel) options.push({ kind: 'hotel', est: hotel.est, text: `Cheapest hotel: ${hotel.name}, ${hotel.allIn ? `${money(hotel.est)} with tax` : tax ? `about ${money(hotel.est)} with tax (estimated)` : `${money(hotel.total)} before tax`}` });
  const whole = rentals.filter((r) => r.whole).sort((a, b) => a.total - b.total)[0];
  if (whole) options.push({ kind: 'whole place', est: withTax(whole.total), text: `Cheapest whole place (Airbnb): ${whole.name}, ${money(whole.total)}${tax ? `, about ${money(withTax(whole.total))} with tax (estimated at ${tax}%)` : ' before tax'}${whole.link ? `: ${whole.link}` : ''}` });
  const room = rentals.filter((r) => !r.whole).sort((a, b) => a.total - b.total)[0];
  if (room) options.push({ kind: 'room in a home', est: withTax(room.total), text: `Cheapest room in a host's home (Airbnb): ${room.name}, ${money(room.total)}${tax ? `, about ${money(withTax(room.total))} with tax (estimated)` : ' before tax'}${room.link ? `: ${room.link}` : ''}` });
  if (!options.length) return '';
  const best = [...options].sort((a, b) => a.est - b.est)[0];
  return ['Whole stay compared (hotels and Airbnb, with tax):', ...options.map((o) => `- ${o.text}`), `Cheapest overall: the ${best.kind} (${money(best.est)}). Check its cancellation terms before booking; a refundable rate can be worth a little more.`].join('\n');
}

// search(kind, args) runs deal_search's own hotel and rental searches (so caching and multi-place
// handling stay in one place).
export async function stayDeals(args, search) {
  if (!args.where || !args.checkin || !args.checkout) throw new Error('stay needs where (one or more places separated by ";"), checkin and checkout (YYYY-MM-DD).');
  // 2026-11-08: these independent background reads used to wait for each other. Keep both complete
  // lists and their checks, but overlap the network waits; only compare after both have finished.
  const [hotelText, rentalText] = await Promise.all([
    search('hotel', args).catch((e) => `Couldn't read hotels: ${e.message}`),
    search('rental', args).catch((e) => `Couldn't read Airbnb: ${e.message}`),
  ]);
  const parts = String(hotelText).split(/\n(?====== )/);
  const verdict = stayVerdict(parts, rentalText);
  return [verdict, '', '##### Hotels #####', hotelText, '', '##### Airbnb #####', rentalText].filter((s, i) => i || s).join('\n');
}
