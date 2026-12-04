// tools.js posixPipes: `| head -N`, `| tail -N`, `| wc -l` work in Windows PowerShell (2026-11-16: the coder's
// `git diff HEAD -- . | head -80` failed twice with "head is not recognized"). On Windows the translated commands
// also run for real through run_command.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { posixPipes, createTools } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('| head -80', posixPipes('git diff | head -80') === 'git diff | Select-Object -First 80');
check('| head -n 5 and | tail -n 3', posixPipes('a | head -n 5') === 'a | Select-Object -First 5' && posixPipes('a | tail -n 3') === 'a | Select-Object -Last 3');
check('bare | head means 10 lines', posixPipes('a | head') === 'a | Select-Object -First 10');
check('| wc -l counts lines', /Measure-Object -Line/.test(posixPipes('a | wc -l')));
check('a later command after ; is kept', posixPipes('a | head -2; b') === 'a | Select-Object -First 2 ; b');
check('head as an argument or file name is left alone', posixPipes('git log --format=head') === 'git log --format=head' && posixPipes('node head.js') === 'node head.js');
// && chains (PowerShell 5.1 has none): the next part runs only if the previous one succeeded; quoted && is kept.
check('a && b becomes a guarded chain', posixPipes('cd app && npm test') === 'cd app; if ($?) { npm test }');
check('three parts nest', posixPipes('a && b && c') === 'a; if ($?) { b; if ($?) { c } }');
check('&& inside quotes is left alone', posixPipes('node -e "a && b"') === 'node -e "a && b"');
check('pipes inside a chain are translated too', posixPipes('git diff | head -2 && echo done') === 'git diff | Select-Object -First 2; if ($?) { echo done }');
check("cmd's timeout /t becomes Start-Sleep", posixPipes('timeout /t 3 /nobreak && node demo.js') === 'Start-Sleep -Seconds 3; if ($?) { node demo.js }');
if (process.platform === 'win32') {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'posix-'));
  try {
    fs.writeFileSync(path.join(tmp, 'lines.txt'), 'one\ntwo\nthree\nfour\n');
    const tools = createTools({ workspace: tmp, messages: [], browser: { page: null }, currentRequest: () => '', recordFileChange: () => {} });
    const head = await tools.run_command.run({ command: 'Get-Content lines.txt | head -2' }, {});
    check('head -2 runs in PowerShell', /exit code 0/.test(head) && /one/.test(head) && /two/.test(head) && !/three/.test(head), head);
    const tail = await tools.run_command.run({ command: 'Get-Content lines.txt | tail -1' }, {});
    check('tail -1 runs in PowerShell', /four/.test(tail) && !/three/.test(tail), tail);
    const wc = await tools.run_command.run({ command: 'Get-Content lines.txt | wc -l' }, {});
    check('wc -l runs in PowerShell', /\b4\b/.test(wc.split('\n').slice(1).join(' ')), wc);
    const both = await tools.run_command.run({ command: 'node -e "console.log(111)" && node -e "console.log(222)"' }, {});
    check('a && b runs both when the first succeeds', /111/.test(both) && /222/.test(both), both);
    const stop = await tools.run_command.run({ command: 'node -e "process.exit(2)" && node -e "console.log(333)"' }, {});
    check('a && b skips b when a fails', !/333/.test(stop), stop);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
