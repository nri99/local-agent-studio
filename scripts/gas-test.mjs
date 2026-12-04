// deal_search kind "gas" (server/gas.js): stations near a ZIP from GasBuddy's search page, cheapest first,
// on the page text and search results as read live (2026-10-31). Run: node scripts/gas-test.mjs
import { gasPrices, gasSearchUrl, parseStations, stationLink } from '../server/gas.js';
import { shortlist } from '../server/toolpicker.js';
import { GOAL_TASKS } from './eval/browse-tasks.mjs';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

const PAGE = `URL: https://www.gasbuddy.com/home?search=32501&fuel=1
Title: GasBuddy - Find The Nearest Gas Stations & Cheapest Prices | Save On Gas

Search gas prices by city or zip code...
Fuel Type
Regular
FIND GAS
VIEW MAP
Regular Gas Prices Near 32501
Circle K

182
501 E Cervantes St
Springfield, FL
$3.57
 michellerhudson
2 Hours Ago
CASH
Circle K

97
3109 N Pace Blvd
Springfield, FL
$3.51
 PelicansFan
21 Hours Ago
Shell

77
1 W Cervantes St
Springfield, FL
$3.79
 michellerhudson
3 Hours Ago
BP

51
900 E Cervantes St
Springfield, FL
- - -
`;
const RESULTS = `1. Casey's - 3205 N Pace Blvd - Springfield, FL - GasBuddy.com
   https://www.gasbuddy.com/station/207420
   Stations Near This Location. Circle K. 0.08mi. 97. 3109 N Pace Blvd Springfield, FL. $3.51.
2. Circle K - 3109 N Pace Blvd - Springfield, FL - GasBuddy.com
   https://www.gasbuddy.com/station/16810
   Circle K in Springfield FL Carries Regular, Midgrade, Premium.`;

const stations = parseStations(PAGE);
check('gas: stations with a price, cheapest first; one with no price is left out', stations.map((s) => s.price).join() === '3.51,3.57,3.79', JSON.stringify(stations));
check('gas: name, street, city and report age kept', stations[0].name === 'Circle K' && stations[0].street === '3109 N Pace Blvd' && stations[0].city === 'Springfield, FL' && stations[0].age === '21 Hours Ago');
check('gas: the station link is the result whose title names its street, not a neighbor that mentions it', stationLink(RESULTS, stations[0]) === 'https://www.gasbuddy.com/station/16810');
check('gas: fuel types map to GasBuddy\'s', gasSearchUrl('32501', 'diesel').endsWith('fuel=4') && gasSearchUrl('Springfield, FL').endsWith('search=Springfield%2C%20FL&fuel=1'));

const out = await gasPrices({ where: '32501' }, { read: async () => PAGE, search: async () => RESULTS });
check('gas: answer lines carry station, address, price per gallon and a link', /^1\. Circle K — 3109 N Pace Blvd, Springfield, FL — \$3\.51\/gal \(reported 21 hours ago\) — https:\/\/www\.gasbuddy\.com\/station\/16810$/m.test(out), out);
check('gas: stations without their own page found link the search page', /— \$3\.57\/gal .* — https:\/\/www\.gasbuddy\.com\/home\?search=32501&fuel=1$/m.test(out));
check('gas: cheapest named', /Cheapest: Circle K, 3109 N Pace Blvd, Springfield, FL at \$3\.51\/gal/.test(out));
const none = await gasPrices({ where: '00000' }, { read: async () => 'URL: x\nNo stations', search: async () => '' });
check('gas: no stations says so, with the page', /showed no regular prices near 00000/.test(none));
// 2026-11-08: the quick read came back with only the page's frame; the page loaded in the browser has the list.
const FRAME = 'URL: https://www.gasbuddy.com/home?search=32501&fuel=1\nTitle: GasBuddy\n\nFlorida Gas Price Stats$3.23Lowest$3.83Average';
let rendered = 0;
const late = await gasPrices({ where: '32501' }, { read: async () => FRAME, search: async () => RESULTS, render: async () => { rendered++; return PAGE; } });
check('gas: a read before the list loaded falls back to the loaded page', rendered === 1 && /^1\. Circle K — 3109 N Pace Blvd, Springfield, FL — \$3\.51\/gal/m.test(late), late);
await gasPrices({ where: '32501' }, { read: async () => PAGE, search: async () => RESULTS, render: async () => { rendered++; return PAGE; } });
check('gas: a read with the list doesn\'t load the page again', rendered === 1);

// The goal task's words give the agent deal_search.
const gas = GOAL_TASKS.find((t) => t.id === 'g-gas-one-line').task;
const available = ['read_file', 'write_file', 'web_search', 'fetch_url', 'deal_search', 'places', 'more_tools', 'security', 'money', 'weather'];
check('gas: "cheapest regular gas" shortlists deal_search', shortlist(gas, [...available, ...Array.from({ length: 40 }, (_, i) => `t${i}`)])?.names.includes('deal_search'));

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
