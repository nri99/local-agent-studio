// expertcheck.js codeRateBacked: a percentage in a coding answer is backed by the same rate as a decimal in code the
// agent read (2026-11-16: "defaulted to 0%" sent back although tax.js has `OR: 0`).
import { codeRateBacked } from '../server/expertcheck.js';
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const ev = ['read_file {"path":"src/pricing/tax.js"}\nconst RATES = { FL: 0.06, NY: 0.08, OR: 0 };\nexport function tax(a, r) { return a * (RATES[r] ?? 0); }',
  'read_file {"path":"src/pricing/discount.js"}\nif (code === "SAVE10") return subtotalUSD * 0.1;'];
check('6% is backed by 0.06', codeRateBacked('6%', ev));
check('8% is backed by 0.08', codeRateBacked('8%', ev));
check('10% is backed by 0.1', codeRateBacked('10%', ev));
check('0% is backed by a value of 0', codeRateBacked('0%', ev));
check('7% is not backed (no 0.07 anywhere)', !codeRateBacked('7%', ev));
check('60% is not backed by 0.06', !codeRateBacked('60%', ev));
check('a web page is not code: 6% stays unbacked', !codeRateBacked('6%', ['fetch_url {"url":"https://x.com"}\nrate 0.06']));
check('0% needs a real 0 value, not a 0 inside another number', !codeRateBacked('0%', ['read_file {"path":"a.js"}\nconst limit = 100;\nconst fee = 7.05;']));
check('a dollar amount is not a rate', !codeRateBacked('$100', ev));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
