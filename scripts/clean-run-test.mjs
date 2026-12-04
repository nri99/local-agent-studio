// expertcheck.js cleanRunFindings: "the code won't run" findings are dropped when the last run after the last edit
// exited 0 (2026-11-16 top_items.py false syntax-error review).
import { cleanRunFindings } from '../server/expertcheck.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const call = (id, name, args = {}) => ({ id, function: { name, arguments: JSON.stringify(args) } });
const msgs = (out, editAfter = false) => [
  { role: 'assistant', tool_calls: [call('a', 'write_file', { path: 'top_items.py' })] }, { role: 'tool', tool_call_id: 'a', content: 'Wrote top_items.py' },
  { role: 'assistant', tool_calls: [call('b', 'run_command', { command: 'python top_items.py' })] }, { role: 'tool', tool_call_id: 'b', content: out },
  ...(editAfter ? [{ role: 'assistant', tool_calls: [call('c', 'edit_file', { path: 'top_items.py' })] }, { role: 'tool', tool_call_id: 'c', content: 'ok' }] : []),
];
const found = ['top_items.py contains syntax errors that would prevent execution', 'The output is not sorted highest first'];
const ok = 'Gadget: $30.00\nWidget: $12.50\n(exit code 0)';
check('a syntax-error claim is dropped after a clean run', JSON.stringify(cleanRunFindings(found, msgs(ok))) === JSON.stringify([found[0]]));
check('other findings stay', !cleanRunFindings(found, msgs(ok)).includes(found[1]));
check('a failed run keeps the claim', cleanRunFindings(found, msgs('Traceback (most recent call last):\nSyntaxError\n(exit code 1)')).length === 0);
check('an edit after the run keeps the claim', cleanRunFindings(found, msgs(ok, true)).length === 0);
check('no run keeps it', cleanRunFindings(found, []).length === 0);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
