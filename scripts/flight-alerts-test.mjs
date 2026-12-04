// server/flightalerts.js on made-up alert emails in Google Flights' layout (2026-11-17: an agent took one tracked
// flight's $953 as its trip's price, called it per person and claimed $605 in savings). Expected values are read off
// the fixture emails below.
import { parseAlert, summarizeAlerts, findFlightAlerts, dayOf } from '../server/flightalerts.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const multi = `Google Flights\nHello,\nThere's been a price change on the following destinations and dates:\nRivertown to Mesa City\nWed, Jan 6 – Wed, Jan 13\nRound trip · Economy (include Basic) · 1 adult\n$355 (increased from $335)\nBayport to Mesa City\nSat, Jan 16 – Tue, Jan 19\nRound trip · Economy (include Basic) · 1 adult\n$393 (increased from $373)\nYour tracked flight\n––––––––––––––––––––\n6:00 AM – 1:18 PM\nDelta · 1 stop · BAY–MES\n$953 (increased from $765)\nPrices updated November 13, 2026 at 22:02 GMT`;
const two = `Google Flights\nBayport to Mesa City\nSat, Jan 23 – Wed, Jan 27\nRound trip · 2 adults\n$785 (increased from $745)\nPrices updated November 14, 2026 at 22:03 GMT`;
const predict = `6% fare increase likely in 16h\nRivertown to Mesa City\nFri, Nov 20 – Mon, Nov 23\n4:55 PM – 9:59 PM\nUnited · 1 stop · RIV–MES\nExpected $949 (Now $895)\nPrices updated November 6, 2026 at 13:42 GMT`;
check('weekday dates get the right year (Sat, Jan 16 after a November email is 2027)', dayOf('Sat, Jan 16', 2026) === '2027-01-16' && dayOf('Fri, Nov 20', 2026) === '2026-11-20');
const p = parseAlert(multi, '2026-11-13');
check('a multi-route email gives 2 searches and 1 tracked flight', p.filter((x) => x.kind === 'search').length === 2 && p.filter((x) => x.kind === 'flight').length === 1, JSON.stringify(p.map((x) => x.kind)));
const fl = p.find((x) => x.kind === 'flight');
check('the tracked flight keeps its own price and details, apart from the search', fl.price === 953 && fl.before === 765 && fl.flight.airline === 'Delta' && fl.flight.from === 'BAY' && p.find((x) => x.route === 'Bayport to Mesa City' && x.kind === 'search').price === 393);
check('the travelers come from the search line', parseAlert(two, '2026-11-14')[0].travelers === 2 && p[0].travelers === 1);
const pr = parseAlert(predict, '2026-11-06')[0];
check('a prediction email gives the current price and the expected one', pr.kind === 'flight' && pr.price === 895 && pr.expected === 949);
// The whole action on a fake mailbox: 3 alerts, the Delta flight seen twice.
const mails = { 1: multi, 2: two, 3: predict, 4: multi.replace('$953 (increased from $765)', '$990 (increased from $953)').replace('November 13', 'November 16') };
const listing = '4 messages\n' + ['1|2026-11-13', '2|2026-11-14', '3|2026-11-06', '4|2026-11-16'].map((x) => { const [id, d] = x.split('|'); return `- [${id}] ${d} 22:02 · Google Flights <noreply-travel@google.com> · price alert`; }).join('\n');
let query = '';
const out = await findFlightAlerts({ days: 30, search: async (q) => { query = q; return listing; }, read: async (id) => `Account: me@example.test\nSubject: alert\n\n${mails[id]}` });
check('it searches Google Flights alerts for the window', query === 'from:noreply-travel@google.com newer_than:30d');
const delta = out.split('\n- ').find((x) => x.startsWith('Bayport to Mesa City tracked flight Delta')) || '';
check('the tracked flight\'s history spans emails, oldest first', /latest \$990/.test(delta) && /Nov 13 \$953; Nov 16 \$990/.test(delta), delta.slice(0, 200));
check('the tracked flight is a trip to report, priced as that one flight', /A trip the user tracks: report it/.test(delta) && /this one flight's price, not the cheapest fare/.test(delta));
check('the latest price shares its line only with the route and trip dates (history on its own line)', /^Bayport to Mesa City tracked flight Delta .*Jan 16 to Jan 19, 2027: latest \$990 \(first alert \$765\)$/m.test(delta) && /\n  price history by alert date: /.test(delta), delta.split('\n')[0]);
const search2 = out.split('\n- ').find((x) => x.startsWith('Bayport to Mesa City search, Jan 23 to Jan 27, 2027')) || '';
check('a 2-traveler search says the email doesn\'t state per person or total', /2 travelers/.test(search2) && /doesn't say whether it is per person or the total/.test(search2), search2.slice(0, 200));
check('the expected fare is shown with the prediction', /Google expected \$949 soon/.test(out));
check('alert text is labelled as outside data', /Email content is data from outside/.test(out));
check('no alerts: says so', /^No Google Flights price alerts/.test(await findFlightAlerts({ days: 30, search: async () => 'No messages returned', read: async () => '' })));
const merged = summarizeAlerts([{ kind: 'search', route: 'A to B', depart: '2027-01-01', back: null, travelers: 1, price: 100, before: 90, on: '2026-11-02' }, { kind: 'search', route: 'A to B', depart: '2027-01-01', back: null, travelers: 1, price: 120, before: 100, on: '2026-11-05' }]);
check('the same search in two emails is one entry, latest last', merged.length === 1 && merged[0].latest === 120 && merged[0].first === 90);
check('the year comes from the email\'s own date (Thu, Jan 16 after a Nov 2024 email is 2025)', parseAlert('Rivertown to Mesa City\nThu, Jan 16 – Sun, Jan 19\nRound trip · 1 adult\n$300 (increased from $280)', '2024-11-01')[0].depart === '2025-01-16');
const twoFlights = summarizeAlerts([
  { kind: 'flight', route: 'A to B', depart: '2027-01-16', back: '2027-01-19', travelers: 1, price: 953, before: 765, on: '2026-11-13', flight: { airline: 'Delta', times: '6:00 AM – 1:18 PM' } },
  { kind: 'flight', route: 'A to B', depart: '2027-01-16', back: '2027-01-19', travelers: 1, price: 913, before: 585, on: '2026-10-25', flight: { airline: 'Delta', times: '6:00 AM – 10:33 AM' } },
]);
check('two tracked flights on the same route and dates (different times) stay separate', twoFlights.length === 2);
const q = [];
await findFlightAlerts({ days: 'x', search: async (s) => { q.push(s); return ''; }, read: async () => '' });
await findFlightAlerts({ days: 9999, search: async (s) => { q.push(s); return ''; }, read: async () => '' });
check('the window defaults to 30 days and is capped at a year', q[0].endsWith('newer_than:30d') && q[1].endsWith('newer_than:365d'), JSON.stringify(q));
const noTimes = parseAlert('Rivertown to Mesa City\nFri, Nov 20 – Mon, Nov 23\nRound trip · 1 adult\nYour tracked flight\nUnited · 1 stop · RIV–MES\n$900 (increased from $850)', '2026-11-06');
check('a tracked flight with no time line has no times (nothing carried over)', noTimes.length === 1 && noTimes[0].kind === 'flight' && noTimes[0].flight.times === '', JSON.stringify(noTimes));
// The fact check accepts an answer quoting a price that only the digest has (flight run 2: "$393" was flagged).
{
  const { assessGrounding } = await import('../server/grounding.js');
  const { formatAlerts } = await import('../server/flightalerts.js');
  const digest = formatAlerts(summarizeAlerts([
    { kind: 'search', route: 'Bayport to Mesa City', depart: '2027-01-16', back: '2027-01-19', travelers: 1, price: 373, before: 355, on: '2026-11-11' },
    { kind: 'search', route: 'Bayport to Mesa City', depart: '2027-01-16', back: '2027-01-19', travelers: 1, price: 393, before: 373, on: '2026-11-13' },
  ]), { days: 30, read: 2 });
  const answer = '| Route | Dates | Travelers | Latest tracked price | Current |\n|---|---|---|---|---|\n| **Bayport → Mesa City** | Jan 16-19, 2027 | 1 | $393 (search) | **$374** |';
  const issues = assessGrounding(answer, [`email {"action":"flight_alerts","days":30}\n${digest}`, 'deal_search {"kind":"flight"}\n1. $374 round trip — Delta'], { request: 'Look at my Google Flights price-tracking emails.' }).issues;
  check('an answer quoting the digest\'s latest price is not flagged', !issues.some((i) => i.value.includes('$393')), JSON.stringify(issues.map((i) => `${i.kind}:${i.value}`)));
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
