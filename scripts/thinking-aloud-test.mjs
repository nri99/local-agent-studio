// expertcheck.js thinkingAloud: a final reply that is reasoning out loud, not an answer (2026-11-17 c-feature-freeship
// run 7). The first sample is that reply, shortened.
import { thinkingAloud } from '../server/expertcheck.js';
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const run7 = 'Good — no code at $75 → $82 (shipping charged). That\'s the original behavior preserved.\n\nThe feedback says: "No test asserts the original behavior..."\n\nWait, that can\'t be right. FREESHIP is supposed to waive shipping when subtotal ≥ $50. Let me re-read the feedback one more time...\n\nHmm, unless the feedback is saying that the FREESHIP check shouldn\'t bypass';
check('run 7\'s final reply is reasoning out loud', thinkingAloud(run7));
check('a normal answer is not', !thinkingAloud('**Fixed.** FREESHIP waives shipping at $50 or more in USD.\n- src/pricing/shipping.js: new FREESHIP check\n- test.js: 4 new tests\n`node test.js` prints ok.'));
check('one "Actually," in a real answer is not enough', !thinkingAloud('Actually, the bug was in order.js, not shipping.js: it passed the order-currency subtotal. Fixed, and node test.js passes.'));
check('a short reply is left alone', !thinkingAloud('Wait... let me think'));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
