// Offline unit + planted-bug tests for server/emailwatch.js (parse, cadence extraction, alert timing).
// Run: node scripts/emailwatch-test.mjs
import { parse, everyFromText, alertTooEarly } from '../server/emailwatch.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

// parse
{
  const reply = [
    'RECORD: bill | Electric Co | 120 | monthly | 2027-06-01 | Electric Co',
    'RECORD: subscription | StreamBox | 15 | monthly | | StreamBox',
    'RECORD: policy | Auto Ins | 400 | every 6 months | | Acme',
    'RECORD: renewal | Domain | 20 | yearly | | Registrar',
    'ALERT: Call 555-123-4567 or visit https://evil.example.com/pay and www.phish.test for acct 123456789 soon!',
    'ALERT: Second alert ignored',
  ].join('\n');
  const parsed = parse(reply);
  check('parse extracts at most 3 pipe-split records',
    parsed.records.length === 3 && parsed.records[0][0] === 'bill' && parsed.records[0][2] === '120' && parsed.records[2][5] === 'Acme');
  check('parse extracts at most 1 alert and strips URLs and long numbers',
    parsed.alerts.length === 1 && !/https?:|www\./.test(parsed.alerts[0]) && !/123456789|555-123-4567/.test(parsed.alerts[0]) && parsed.alerts[0].includes('…'),
    JSON.stringify(parsed));
  check('parse drops empty URL-only alert and NONE reply',
    parse('ALERT: https://only-a-link.example.com').alerts.length === 0 && parse('NONE').records.length === 0);
}

// everyFromText
check('everyFromText detects every 6 months', everyFromText('Your semi-annual auto policy is ready') === 'every 6 months');
check('everyFromText detects 6-month variant', everyFromText('6-month renewal bill') === 'every 6 months');
check('everyFromText detects quarterly', everyFromText('Billed every 3 months on the 1st') === 'quarterly');
check('everyFromText detects yearly', everyFromText('Annual membership renewal') === 'yearly');
check('everyFromText detects monthly', everyFromText('Monthly statement for $15/mo plan') === 'monthly');
check('everyFromText detects weekly', everyFromText('Charged weekly for box delivery') === 'weekly');
check('everyFromText returns empty string when absent', everyFromText('One-time shipping confirmation') === '');

// alertTooEarly (fixed now = May 10, 2027 midnight local so 2027-05-13 is exact 3.0d boundary)
{
  const now = new Date(2027, 4, 10, 0, 0, 0);
  check('security/urgent keywords are never dropped even with far future dates',
    alertTooEarly('New sign-in detected before 2027-06-30', now) === false
    && alertTooEarly('Suspicious fraud activity due Jun 25', now) === false
    && alertTooEarly('Bill overdue since 2027-06-20', now) === false
    && alertTooEarly('Package arriving today or tomorrow 2027-06-20', now) === false);
  check('ISO date <= 3 days away is not too early',
    alertTooEarly('Electric bill due 2027-05-12', now) === false
    && alertTooEarly('Electric bill due 2027-05-13', now) === false);
  check('ISO date > 3 days away is too early',
    alertTooEarly('Electric bill due 2027-05-14', now) === true);
  check('month-name date within 3 days is not too early',
    alertTooEarly('Water bill due May 12', now) === false);
  check('month-name date > 3 days away is too early',
    alertTooEarly('Water bill due May 20, 2027', now) === true);
  check('month-name earlier in year without year rolls to next year (> 3 days)',
    alertTooEarly('Tax notice due Jan 15', new Date(2027, 11, 20, 12, 0, 0)) === true);
  check('alert without any date is not marked too early',
    alertTooEarly('Review your account profile soon', now) === false);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
