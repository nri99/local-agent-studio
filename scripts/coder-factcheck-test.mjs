// Fact check on coding answers (2026-11-16 c-trace-pricing-bugs): "$100" quoted from the user's own request was flagged
// as a scope mismatch and the agent sent back; "0%" was flagged although the code holds the rate as 0. Synthetic
// evidence shaped like that run's file reads.
import { Agent } from '../server/agent.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const request = 'Customers reported two pricing bugs in this order app: (1) a €95 order from Florida should ship free, because it is over the $100 free-shipping threshold, but it is charged shipping; (2) orders that come in through the API with the region in lowercase (like "fl") get no sales tax. Find the causes and fix them.';
const evidence = [
  'read_file {"path":"src/pricing/shipping.js"}\nimport { FREE_SHIP_USD, SHIP_FEE_USD } from \'../config.js\';\nexport function shipping(subtotalUSD) { return subtotalUSD >= FREE_SHIP_USD ? 0 : SHIP_FEE_USD; }',
  'read_file {"path":"src/pricing/tax.js"}\nconst RATES = { FL: 0.06, NY: 0.08, OR: 0 };\nexport function tax(amountUSD, region) { return amountUSD * (RATES[region] ?? 0); }',
  'read_file {"path":"src/services/order.js"}\nconst sub = subtotal(order.items);\nconst subUSD = toUSD(sub, order.currency);\nconst ship = shipping(sub);',
  'run_command {"command":"node test.js"}\n[exit code 0]\nok',
];
const answer = 'All tests pass.\n\n**Bug 1:**\n- **Cause:** In `src/services/order.js` line 13, `shipping(sub)` passed the subtotal in the order\'s currency (EUR) to the shipping function, which expects USD. A €95 subtotal compared against the $100 USD threshold as 95 < 100, incorrectly triggering the shipping fee.\n- **Fix:** `shipping(subUSD)`.\n\n**Bug 2:**\n- **Cause:** `RATES` has uppercase keys, so a lowercase "fl" lookup returned undefined, defaulting to 0% tax.\n- **Fix:** `region?.toUpperCase()`.';
const agentAs = (role) => Object.assign(Object.create(Agent.prototype), { evidence, role, messages: [{ role: 'user', content: request }], currentRequest: () => request, approvalAsked: false, workspace: process.cwd() });
const coder = agentAs('coder').factClaims(answer).map((c) => `${c.kind}:${c.value}`);
check('a coding answer quoting $100 from the request and 0% from the code is not sent back', coder.length === 0, JSON.stringify(coder));
const general = agentAs('general').factClaims(answer).map((c) => `${c.kind}:${c.value}`);
check('the same answer outside a coding task still trips the rules (the exception is coder-only)', general.length > 0, JSON.stringify(general));
const invented = agentAs('coder').factClaims(answer.replace('$100 USD threshold', '$250 USD threshold')).map((c) => c.value);
check('a threshold the request never gave is still flagged in a coding answer', invented.some((v) => /250/.test(v)), JSON.stringify(invented));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
