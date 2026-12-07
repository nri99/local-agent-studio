// Offline unit + planted-bug tests for server/recipelearn.js (URL template extraction).
// Run: node scripts/recipelearn-test.mjs
import { templateOf } from '../server/recipelearn.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

// Flights: ISO dates, airport codes, NOT_CODES ignored
{
  const tpl = templateOf(
    'https://fly.example.com/USD/search?from=SEA&to=DEN&depart=2027-05-01&ret=2027-05-05',
    'flights from Seattle to Denver',
    'flights'
  );
  check('flights templateOf replaces ISO dates and 3-letter airport codes (keeping USD intact)',
    tpl === 'https://fly.example.com/USD/search?from={from}&to={to}&depart={d1}&ret={d2}', tpl);
}

// Hotels: city with state -> {city}, slash dates -> {d1us}/{d2us}
{
  const tpl = templateOf(
    'https://stay.example.com/hotels?q=Denver%2C%20Colorado&in=05/01/2027&out=05/05/2027',
    'hotels in Denver next month',
    'hotels'
  );
  check('hotels templateOf converts City, State to {city} and MM/DD/YYYY dates',
    tpl === 'https://stay.example.com/hotels?q={city}&in={d1us}&out={d2us}', tpl);
}

// Cars: plain city name -> {where}, URL-encoded slash dates -> {d1usx}/{d2usx}
{
  const tpl = templateOf(
    'https://cars.example.com/search?loc=Denver&pickup=05%2F01%2F2027&dropoff=05%2F05%2F2027',
    'car rental in Denver',
    'cars'
  );
  check('cars templateOf converts city to {where} and %2F dates to {d1usx}/{d2usx}',
    tpl === 'https://cars.example.com/search?loc={where}&pickup={d1usx}&dropoff={d2usx}', tpl);
}

// Non-flight airport code falls back to {to}
{
  const tpl = templateOf(
    'https://stay.example.com/city/DEN?checkin=2027-06-01&checkout=2027-06-03',
    'hotels near airport',
    'hotels'
  );
  check('hotels templateOf maps single airport code to {to}',
    tpl === 'https://stay.example.com/city/{to}?checkin={d1}&checkout={d2}', tpl);
}

// Returns null without dates or without location placeholder
check('templateOf returns null when URL has no dates',
  templateOf('https://fly.example.com/SEA-DEN', 'flights SEA to DEN', 'flights') === null);
check('templateOf returns null when URL has dates but no location placeholder',
  templateOf('https://stay.example.com/COM/API?in=2027-06-01&out=2027-06-03', 'hotels somewhere', 'hotels') === null);

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
