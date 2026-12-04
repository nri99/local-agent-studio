// day_trip: the place asked for comes first when it is a sight, the better of two same-named map entries is kept, a
// wreck is no stop, and real driving minutes (not straight lines) decide what's near (2026-11-19 tool tour: "Fort
// Pickens" got Fort Barrancas and a lighthouse across the bay channel, and never Fort Pickens).
import { dayTrip, driveMatrix } from '../server/daytrip.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const el = (name, lat, lon, tags) => ({ lat, lon, tags: { name, ...tags } });
const C = { lat: 30.3273, lon: -87.2906 };
const map = [
  el('Fort Pickens', 30.3270, -87.2900, { historic: 'fort', website: 'https://nps.example/pickens' }), // weak copy first
  el('Fort Pickens', 30.3271, -87.2903, { tourism: 'museum', website: 'https://nps.example/pickens', wikidata: 'Q1', wikipedia: 'en:Fort Pickens' }),
  el('Fort Barrancas', 30.3480, -87.2970, { historic: 'fort', website: 'https://nps.example/barrancas', wikidata: 'Q2', wikipedia: 'en:Fort Barrancas', 'name:es': 'x', 'name:fr': 'x' }),
  el('Springfield Lighthouse', 30.3460, -87.3080, { tourism: 'attraction', website: 'https://light.example', wikidata: 'Q3' }),
  el('USS Massachusetts', 30.3200, -87.3100, { historic: 'wreck', website: 'https://wreck.example', wikidata: 'Q4' }),
  el('Battery Worth', 30.3260, -87.2950, { tourism: 'attraction', website: 'https://nps.example/worth' }),
];
const deps = {
  route: async () => ({ a: { name: 'Springfield' }, b: { latitude: C.lat, longitude: C.lon, label: 'Fort Pickens' }, r: { distance: 29000, duration: 44 * 60 } }),
  overpass: async (q) => (/restaurant/.test(q) ? [] : map),
  today: new Date(2026, 10, 19),
  // Across the channel by road: Barrancas and the lighthouse are ~50 minutes from anything on the island.
  driveMatrix: async (points) => (a, b) => {
    const island = (p) => p === points[0] || p.lon > -87.30 && p.lat < 30.335;
    return island(a) === island(b) ? 10 : 55;
  },
};
const out = await dayTrip({ from: 'Springfield, FL', to: 'Fort Pickens, FL', date: '2026-11-22', stops: 3, lunch: false }, deps);
const stops = out.split('\n').filter((l) => /^\d+\. \d/.test(l) && !/leave|drive home/.test(l));
check('the place asked for is the first stop', /Fort Pickens/.test(stops[0] || ''), stops.join(' | '));
check('...using its better map entry (the museum, with its 2-hour visit)', /Fort Pickens \(museum\)/.test(stops[0] || ''), stops[0]);
check('a stop across the channel (50+ minutes by road) is left out', !/Barrancas|Lighthouse/.test(out), stops.join(' | '));
check('a wreck is never a stop', !/Massachusetts/.test(out));
check('a nearby stop by road is kept', /Battery Worth/.test(out), stops.join(' | '));
check('the note says why fewer stops fit', /within 45 minutes' drive/.test(out), out.slice(-400));
// driveMatrix reads the router's table: seconds -> minutes (5-minute steps, +5 to park); no route = unreachable.
const fake = async () => ({ ok: true, json: async () => ({ code: 'Ok', durations: [[0, 600, null], [600, 0, 3000], [null, 3000, 0]] }) });
const a = { lat: 1, lon: 1 }, b = { lat: 1, lon: 2 }, c = { lat: 1, lon: 3 };
const h = await driveMatrix([a, b, c], fake);
check('router seconds become planned minutes', h(a, b) === 15 && h(b, c) === 55, `${h(a, b)} ${h(b, c)}`);
check('no road between two points means unreachable', h(a, c) === 999);
check('a router error gives no matrix (straight lines are used)', (await driveMatrix([a, b], async () => ({ ok: false }))) === null);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
