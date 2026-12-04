// Final-report lead time for scripts/ask.mjs (scripts/ask-timing.mjs). Run: node scripts/ask-timing-test.mjs
import { finalLeadMinutes } from './ask-timing.mjs';
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
check('normal 15- and 25-minute runs keep three or five minutes', finalLeadMinutes(15) === 3 && finalLeadMinutes(25) === 5);
check('a 40-minute run of a slow model gets eight minutes (three left it with no answer, 2026-11-12)', finalLeadMinutes(40) === 8);
check('short or missing limits never go below three', finalLeadMinutes(5) === 3 && finalLeadMinutes(undefined) === 3);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
