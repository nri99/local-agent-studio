// run_command background jobs end to end (2026-11-16, coder vs Claude Code): start a long-running command,
// read its new output later, stop it. Uses a real process (node printing a tick every 300 ms).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createTools } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bgjobs-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  fs.writeFileSync(path.join(tmp, 'ticker.js'), "let n = 0; console.log('server up'); setInterval(() => console.log('tick ' + (++n)), 300);\n");
  fs.writeFileSync(path.join(tmp, 'quick.js'), "console.log('done quickly'); process.exit(3);\n");
  const tools = createTools({ workspace: tmp, messages: [], browser: { page: null }, currentRequest: () => '', recordFileChange: () => {} });
  const rc = tools.run_command;
  check('reading a background job needs no approval', rc.approval({ job_id: 'bg1' }) === null);

  const started = Date.now();
  const first = await rc.run({ command: 'node ticker.js', background: true }, {});
  const id = first.match(/background as (bg\d+)/)?.[1];
  check('starting returns at once with a job id', !!id && Date.now() - started < 8000, first);
  check('the start shows the first output', /server up/.test(first), first);
  await sleep(1200);
  const later = await rc.run({ job_id: id }, {});
  check('a later read shows new output and says it is running', /running/.test(later) && /tick \d/.test(later) && !/server up/.test(later), later);
  const stopped = await rc.run({ job_id: id, stop: true }, {});
  check('stop ends it', /stopped/.test(stopped), stopped);
  let gone = '';
  try { await rc.run({ job_id: id }, {}); } catch (e) { gone = e.message; }
  check('an ended job that was read is forgotten', /No background command/.test(gone), gone);

  const q = await rc.run({ command: 'node quick.js', background: true }, {});
  check('a job that finishes at once reports a failing exit code (PowerShell reports any failure as 1)', /finished, exit code [1-9]/.test(q) && /done quickly/.test(q), q);
  let missing = '';
  try { await rc.run({}, {}); } catch (e) { missing = e.message; }
  check('no command and no job_id is an error', /command is required/.test(missing), missing);
} finally { await sleep(300); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
