// expertcheck.js testedValueFindings: a review finding that calls a number wrong is dropped when a passing test the agent
// wrote asserts it (2026-11-17 c-feature-freeship: "total = 54 EUR is incorrect"; 50 EUR -> USD 55.56 -> +8% = 60.00 ->
// EUR 54.00, and test.js asserted 54 and passed).
import { testedValueFindings } from '../server/expertcheck.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const call = (id, name, args) => ({ id, function: { name, arguments: JSON.stringify(args) } });
const run = (out) => [{ role: 'assistant', tool_calls: [call('r', 'run_command', { command: 'node test.js' })] }, { role: 'tool', tool_call_id: 'r', content: out }];
const wrote = [{ role: 'assistant', tool_calls: [call('w', 'edit_file', { path: 'test.js', old_text: "console.log('ok');", new_text: "assert.equal(priceOrder({ items: [{ price: 50, qty: 1 }], currency: 'EUR', code: 'FREESHIP', region: 'NY' }).total, 54);\nconsole.log('ok');" })] }, { role: 'tool', tool_call_id: 'w', content: 'Edited test.js' }];
const finding = 'unsupported claim: The EUR case converted back at 0.9 rate. The final answer states "total = 54 EUR" which is incorrect.';
const other = 'The README was not updated to mention FREESHIP.';
check('a "54 is incorrect" finding is dropped when a passing test asserts 54', JSON.stringify(testedValueFindings([finding, other], [...wrote, ...run('[exit code 0]\nok')])) === JSON.stringify([finding]));
check('findings that are not about a wrong number stay', !testedValueFindings([finding, other], [...wrote, ...run('[exit code 0]\nok')]).includes(other));
check('a failing test run keeps the finding', testedValueFindings([finding], [...wrote, ...run('[exit code 1]\nAssertionError')]).length === 0);
check('an edit after the run keeps it', testedValueFindings([finding], [...wrote, ...run('[exit code 0]\nok'), ...wrote]).length === 0);
check('a number no test asserts keeps it', testedValueFindings(['The answer states "total = 61 EUR" which is incorrect.'], [...wrote, ...run('[exit code 0]\nok')]).length === 0);
check('assertions in non-test files do not count', testedValueFindings([finding], [{ role: 'assistant', tool_calls: [call('w', 'edit_file', { path: 'src/order.js', old_text: 'x', new_text: 'assert(total === 54)' })] }, { role: 'tool', tool_call_id: 'w', content: 'ok' }, ...run('[exit code 0]\nok')]).length === 0);
// The rerun's real findings (the coder passed the local-currency subtotal): never dropped, though 50 is asserted.
const real1 = 'FREESHIP compares the raw subtotal in the order\'s currency (from `shipping(sub, order.code)` in `order.js`), not `subUSD`, so the `>= 50` comparison is wrong for non-USD orders.';
const real2 = 'FREESHIP tests for non-USD currency are incorrect: the EUR test asserts total = 50, which actually equals USD 55.56.';
const wrote50 = [{ role: 'assistant', tool_calls: [call('w', 'edit_file', { path: 'test.js', old_text: 'x', new_text: "assert.equal(priceOrder({ items: [{ price: 50, qty: 1 }], currency: 'EUR', code: 'FREESHIP' }).total, 50);" })] }, { role: 'tool', tool_call_id: 'w', content: 'ok' }];
check('a real finding about a >= 50 comparison is kept', testedValueFindings([real1], [...wrote50, ...run('[exit code 0]\nok')]).length === 0);
check('a finding that says a test asserts a wrong value is kept', testedValueFindings([real2], [...wrote50, ...run('[exit code 0]\nok')]).length === 0);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
