// A coding run that starts with `cd <folder>;` counts as a run of the program (2026-11-16 c-trace-pricing-bugs: the
// coder ran `cd C:\...\proj; node test.js`, the review was shown "executable/artifact output; not independent", said
// nothing proved the tests passed and sent a finished, correct fix back).
import { Agent } from '../server/agent.js';
import { withoutCd } from '../server/grounding.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('a leading cd is dropped', withoutCd('cd C:\\proj\\shop; node test.js') === 'node test.js');
check('quoted folders, && and several cds too', withoutCd('cd "C:/my proj" && cd sub; npm test') === 'npm test');
check('a command without cd is unchanged', withoutCd('node test.js') === 'node test.js');
check('cd inside another command is not touched', withoutCd('echo cd x; node y.js') === 'echo cd x; node y.js');

const request = 'Fix the shipping bug and make sure `node test.js` passes.';
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const packet = (command) => {
  const messages = [
    { role: 'user', content: request },
    { role: 'assistant', content: '', tool_calls: [call('b', 'run_command', { command })] },
    { role: 'tool', tool_call_id: 'b', tool_name: 'run_command', content: '[exit code 0]\nall 3 tests passed' },
  ];
  const a = Object.assign(Object.create(Agent.prototype), { role: 'coder', messages, evidence: [], workspace: process.cwd(), approvalAsked: false, files: [] });
  return a.reviewPacket(0, 'Fixed; node test.js passes.');
};
const withCd = packet('cd C:\\work\\shop; node test.js');
check('the review sees the test output of `cd <folder>; node test.js`', /result: \[exit code 0\] all 3 tests passed/.test(withCd), withCd.slice(0, 500));
check('an echo is still not program output', /not independent/.test(packet('cd C:\\work; echo all 3 tests passed')));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
