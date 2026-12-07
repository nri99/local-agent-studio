// run_command background jobs end to end (2026-11-16, coder vs Claude Code): start a long-running command,
// read its new output later, stop it. Uses a real process (node printing a tick every 300 ms), plus direct
// unit + planted-bug tests for server/bgjobs.js (limits, read window, sliding MAX_KEEP, cleanup).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTools } from '../server/tools.js';
import { startJob, readJob, stopJob, firstOutput } from '../server/bgjobs.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const throwsSync = (fn) => { try { fn(); return false; } catch { return true; } };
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
} finally {
  await sleep(300);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// Direct unit + mutation coverage for server/bgjobs.js
function fakeShell() {
  const launched = [];
  const runShell = (command, opts) => {
    let settle, rejectFn;
    const p = new Promise((res, rej) => { settle = res; rejectFn = rej; });
    const rec = { command, opts, finish: (r = { code: 0, killedFor: null }) => settle(r), fail: (e) => rejectFn(e) };
    launched.push(rec);
    return p;
  };
  return { runShell, launched };
}

{
  const { runShell, launched } = fakeShell();
  const job = startJob(runShell, 'node build.mjs', { cwd: '/tmp', minutes: 999 });
  check('minutes clamped to max 120 (7200000 ms)', launched[0].opts.timeoutMs === 120 * 60000);
  const jobMin = startJob(runShell, 'node quick.mjs', { minutes: -5 });
  check('minutes clamped to min 1 (60000 ms)', launched[1].opts.timeoutMs === 60000);
  const jobDef = startJob(runShell, 'node def.mjs', { minutes: 0 });
  check('minutes=0 defaults to 30 (1800000 ms)', launched[2].opts.timeoutMs === 30 * 60000);

  launched[0].opts.onOutput('step 1\n');
  const firstRead = readJob(job.id);
  check('readJob reports running status and first chunk',
    firstRead.includes(`[${job.id}: running for`) && firstRead.includes('step 1'));
  check('readJob reports (no new output) when nothing arrived',
    readJob(job.id).includes('(no new output)'));

  launched[0].opts.onOutput('0123456789abcdefghij');
  const capped = readJob(job.id, 10);
  check('readJob truncates output exceeding limit and notes omitted count',
    capped.includes('10 earlier characters not shown') && capped.endsWith('abcdefghij'), capped);

  launched[0].finish({ code: 0, killedFor: null });
  launched[1].finish({ code: 1, killedFor: 'timeout' });
  launched[2].finish({ code: null, killedFor: 'stopped' });
  await Promise.resolve();

  const doneRead = readJob(job.id);
  check('finished job reports exit code and is cleaned up after reading',
    doneRead.includes('finished, exit code 0') && throwsSync(() => readJob(job.id)));
  check('timed-out job reports time limit',
    readJob(jobMin.id).includes('stopped at its time limit'));
  check('stopped job reports stopped',
    readJob(jobDef.id).includes(`[${jobDef.id}: stopped]`));
}

{
  const { runShell, launched } = fakeShell();
  const j = startJob(runShell, 'node flood.mjs');
  launched[0].opts.onOutput('A'.repeat(150000));
  check('pre-overflow read advances offset', readJob(j.id, 200000).includes('AAAA'));
  launched[0].opts.onOutput('B'.repeat(100000));
  const after = readJob(j.id, 200000);
  const body = after.slice(after.indexOf('\n') + 1);
  check('MAX_KEEP sliding trim preserves exact 100000B unread output without replaying trimmed chunk',
    body === 'B'.repeat(100000), `len=${body.length}`);
  launched[0].fail(new Error('spawn failed'));
  await Promise.resolve();
  check('rejected runShell appends error and finishes job', readJob(j.id).includes('spawn failed'));
}

{
  const { runShell, launched } = fakeShell();
  const active = [];
  for (let i = 0; i < 5; i++) active.push(startJob(runShell, `task-${i}`));
  check('starting a 6th concurrent job throws MAX_RUNNING error',
    throwsSync(() => startJob(runShell, 'task-overflow')));

  let aborted = false;
  launched[0].opts.signal.addEventListener('abort', () => { aborted = true; });
  stopJob(active[0].id);
  check('stopJob aborts the job AbortSignal', aborted === true);
  check('stopJob throws on unknown job id', throwsSync(() => stopJob('bg999999')));

  launched[0].finish({ code: null, killedFor: 'stopped' });
  await Promise.resolve();
  const extra = startJob(runShell, 'task-replacement');
  launched[5].finish({ code: 0, killedFor: null });
  for (let i = 1; i < 5; i++) launched[i].finish({ code: 0, killedFor: null });
  await Promise.resolve();
  check('finishing a job frees a slot for a distinct running job that finishes cleanly',
    /^bg\d+$/.test(extra.id) && !active.some((a) => a.id === extra.id) && readJob(extra.id).includes('finished, exit code 0'));
  for (const x of active) readJob(x.id);
}

{
  const { runShell, launched } = fakeShell();
  const j = startJob(runShell, 'node fast.mjs');
  setTimeout(() => { launched[0].opts.onOutput('ready\n'); launched[0].finish({ code: 0, killedFor: null }); }, 15);
  await firstOutput(j, 1500);
  check('firstOutput waits for initial output and returns promptly', readJob(j.id).includes('ready'));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
