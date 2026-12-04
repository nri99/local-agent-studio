// offerchecks.js bagInclusionClaims: "Delta includes a carry-on" needs a source line about Delta's bags (2026-11-15).
import { bagInclusionClaims, feeInclusionClaims } from '../server/offerchecks.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const recs = (t) => [{ kind: 'source', name: 'deal_search', text: t }];
const answer = 'All three top options are the same price. Delta includes a carry-on; United\'s cheapest fare does not.';
check('an unsourced "Delta includes a carry-on" is flagged', bagInclusionClaims(answer, recs('Delta $786 1 stop ATL\nUnited $786 Basic Economy'))[0]?.value === 'Delta bag included');
check('a source line about Delta\'s carry-on backs it', bagInclusionClaims(answer, recs('Delta $786 1 stop ATL, 1 carry-on included')).length === 0);
check('"does not include" and answers without an airline are left alone', bagInclusionClaims('United does not include a carry-on.', recs('x')).length === 0 && bagInclusionClaims('The fare includes a carry-on.', recs('x')).length === 0);
check('the fee-inclusion check passes bag findings on', feeInclusionClaims(answer, recs('Delta $786')).some((c) => c.value === 'Delta bag included'));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
