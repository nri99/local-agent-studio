// Nearby places (server/places.js), with the network replaced: the map servers (Overpass) failing and the
// name index (Nominatim) answering by map type. Run: node scripts/places-test.mjs
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${String(info).slice(0, 300)})` : ''}`); if (!ok) failed++; };

const asked = [];
let overpassBody = null; // null: every Overpass mirror is down (504)
let pharmacies = [];
const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const cafe = (name, lat, lon) => ({ name, lat: String(lat), lon: String(lon), display_name: `${name}, Portland`, address: { house_number: '1', road: 'Main St', city: 'Portland', state: 'Oregon', postcode: '97205' }, extratags: {} });
globalThis.fetch = async (url) => {
  const u = String(url);
  asked.push(u);
  if (/geocoding-api\.open-meteo\.com/.test(u)) return json({ results: [{ name: 'Portland', admin1: 'Oregon', country_code: 'US', latitude: 45.52, longitude: -122.68, population: 650000 }] });
  if (/overpass/.test(u)) return overpassBody ? json(overpassBody) : { ok: false, status: 504, json: async () => ({}) };
  if (/nominatim.*amenity=pharmacy/.test(u)) return json(pharmacies);
  if (/nominatim.*amenity=cafe/.test(u)) return json([cafe('Oak Street Coffee', 45.521, -122.679), cafe('Guilder Cafe', 45.523, -122.683)]);
  if (/nominatim.*q=coffee/.test(u)) return json([]);
  if (/nominatim.*q=walgreens/.test(u)) return json([cafe('Walgreens', 45.519, -122.68)]);
  return { ok: false, status: 404, json: async () => ({}) };
};

const { findPlaces } = await import('../server/places.js');
// tool-bench (2026-11-03): every Overpass mirror timed out, and "coffee" by name found nothing; the map
// type "cafe" finds them.
const coffee = await findPlaces({ what: 'coffee', location: 'Portland, OR' });
check('map servers down: a known kind is found by its map type', /2 coffee result\(s\)/.test(coffee) && /Oak Street Coffee/.test(coffee) && /Guilder Cafe/.test(coffee), coffee);
check('map servers down: the type is asked before the word', asked.findIndex((u) => /amenity=cafe/.test(u)) >= 0 && !asked.some((u) => /q=coffee/.test(u)));
// A name (no known kind) goes to the name index by its words only.
asked.length = 0;
const name = await findPlaces({ what: 'Walgreens', location: 'Portland, OR' });
check('a name is looked up by name, with no map type and no Overpass', /Walgreens/.test(name) && !asked.some((u) => /amenity=|overpass/.test(u)), name);
// The name index's address parts become one address line.
check('name index: the street address, city, state and zip are shown', /Walgreens \(0\.\d mi\) — 1 Main St, Portland, Oregon, 97205/.test(name), name);
check('name index: a short list suggests a web search for more', /OpenStreetMap often misses businesses/.test(name), name);

// Nominatim entries without a name of their own (the name is the first part of display_name), and
// one with no address details at all.
overpassBody = null;
pharmacies = [
  { name: '', lat: '45.5205', lon: '-122.6801', display_name: 'CVS Pharmacy, 1 SW Main St, Portland, Oregon, 97204', address: { house_number: '1', road: 'SW Main St', city: 'Portland', state: 'Oregon', postcode: '97204' }, extratags: { phone: '+1 503-555-0110', opening_hours: 'Mo-Su 08:00-21:00' } },
  { name: 'Rite Aid', lat: '45.53', lon: '-122.68', display_name: 'Rite Aid, Portland, Oregon' },
];
const pharm = await findPlaces({ what: 'pharmacy', location: 'Portland, OR' });
check('name index: a place with no name is named by the first part of its display name; its extra tags give phone and hours', /1\. CVS Pharmacy \(0\.0 mi\) — 1 SW Main St, Portland, Oregon, 97204 — \+1 503-555-0110 — hours: Mo-Su 08:00-21:00/.test(pharm), pharm);
check('name index: a place with no address details is still listed', /2\. Rite Aid \(0\.7 mi\)\n/.test(pharm), pharm);

// Overpass answering (the normal path): OSM nodes and ways (a way has its point in "center"), with the
// tag variants mappers use (brand for an unnamed chain, contact:phone, contact:website).
const dentist = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags: { amenity: 'dentist', ...tags } });
overpassBody = { elements: [
  dentist(1, 45.53, -122.68, { name: 'Pearl Dental', phone: '+1 503-555-0101', 'addr:housenumber': '1200', 'addr:street': 'NW Glisan St', 'addr:city': 'Portland', 'addr:state': 'OR', 'addr:postcode': '97209', opening_hours: 'Mo-Fr 08:00-17:00' }),
  { type: 'way', id: 2, center: { lat: 45.521, lon: -122.681 }, tags: { amenity: 'dentist', brand: 'Aspen Dental', 'contact:phone': '+1 503-555-0102', 'contact:website': 'https://www.aspendental.com/' } },
  dentist(3, 45.55, -122.68, { name: 'Overlook Family Dentistry', website: 'https://overlookdental.example/' }),
  dentist(4, 45.9, -122.68, { name: 'Far Away Dental' }), // ~26 miles out
  dentist(5, 45.525, -122.68, {}), // no name or brand: nothing to show
] };
const dent = await findPlaces({ what: 'dentist', location: 'Portland, OR' });
const lines = dent.split('\n');
check('overpass: nearest first, 3 named dentists within 5 miles', /^3 dentist result\(s\) within 5 miles of Portland, Oregon/.test(lines[0]) && /^1\. Aspen Dental/.test(lines[1]) && /^2\. Pearl Dental/.test(lines[2]) && /^3\. Overlook Family Dentistry/.test(lines[3]), dent);
check('overpass: a place beyond the radius is left out', !/Far Away Dental/.test(dent), dent);
check('overpass: an unnamed chain is shown by its brand, with contact:phone and contact:website', /Aspen Dental \(0\.1 mi\) — \+1 503-555-0102 — https:\/\/www\.aspendental\.com\//.test(dent), dent);
check('overpass: address from addr:* tags, phone and hours', /Pearl Dental \(0\.7 mi\) — 1200 NW Glisan St, Portland, OR, 97209 — \+1 503-555-0101 — hours: Mo-Fr 08:00-17:00/.test(dent), dent);
check('overpass: the website tag is shown', /Overlook Family Dentistry \(2\.1 mi\) — https:\/\/overlookdental\.example\//.test(dent), dent);
check('overpass: the map server was asked, not the name index', asked.some((u) => /overpass/.test(u)));

// Five or more results: no "OpenStreetMap often misses businesses" hint.
overpassBody = { elements: [1, 2, 3, 4, 5].map((i) => dentist(10 + i, 45.52 + i / 1000, -122.68, { name: `Dentist ${i}` })) };
const five = await findPlaces({ what: 'dentist', location: 'Portland, OR' });
check('five results: listed without the fuller-list hint', /^5 dentist result/.test(five) && !/often misses businesses/.test(five), five);
check('limit caps the list', /^2 dentist result/.test(await findPlaces({ what: 'dentist', location: 'Portland, OR', limit: 2 })));
overpassBody = { elements: [] };
pharmacies = [];
const none = await findPlaces({ what: 'dentist', location: 'Portland, OR' });
check('nothing found: says so and suggests a bigger radius', /^No dentist found within 5 miles of Portland, Oregon/.test(none), none);
let threw = '';
try { await findPlaces({ what: '', location: 'Portland, OR' }); } catch (e) { threw = e.message; }
check('no kind of place given: asks for one', /Give what/.test(threw), threw);

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
