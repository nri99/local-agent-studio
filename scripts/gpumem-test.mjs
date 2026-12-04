// Video memory report (server/gpumem.js), offline. Run: node scripts/gpumem-test.mjs
import { parseGpuMem, spillReport } from '../server/gpumem.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` (${detail})` : ''}`); if (!ok) failed++; };

// The machine on 2026-11-06 after a gaming session (gpumem.ps1's lines).
const real = parseGpuMem('2116 dwm 6339 0\r\n23060 llama-server 5555 1315\r\n26304 steamwebhelper 412 42\r\n25140 brave 321 71\r\n20756 steam 222 0\r\n10796 parsecd 0 162\r\n19496 EACefSubProcess 135 18\r\n5568 EADesktop 73 10\r\n10788 WindowsTerminal 69 0\r\nnot a line\r\n');
check('parse: one row per process line, junk skipped', real.length === 9 && real[1].name === 'llama-server' && real[1].shared === 1315);
const r = spillReport(real);
check('spill: llama-server\'s shared memory', r.spilled === 1315);
check('spill: the biggest other holders, without Windows\' own', r.holders.map((h) => h.name).join(',') === 'steamwebhelper,brave,steam,EACefSubProcess,EADesktop', JSON.stringify(r.holders));
check('spill: a note that says how much, why it\'s slow, and what to close', /1315 MB in system RAM instead of video memory/.test(r.note) && /2-3x slower/.test(r.note) && /steamwebhelper \(412 MB\)/.test(r.note));
check('spill: none below the threshold, and no counters at all', spillReport(parseGpuMem('1 llama-server 6064 778')).note === '' && spillReport(null).note === '' && spillReport(null).spilled === 0);
check('spill: 1,000 MB is the threshold (the ~750 MB llama-server keeps in RAM by design is normal)', spillReport(parseGpuMem('1 llama-server 5500 999')).note === '' && spillReport(parseGpuMem('1 llama-server 5500 1000')).note !== '');
{
  const note = spillReport(parseGpuMem('1 llama-server 5500 1200\n2 tinyapp 40 0\n3 bigapp 400 0')).note;
  check('spill: programs under 60 MB aren\'t named', !/tinyapp/.test(note) && /bigapp/.test(note), note);
}
{
  const { slowGpuNote } = await import('../server/gpumem.js');
  const read = async () => real;
  const t0 = Date.parse('2026-11-06T16:00:00Z');
  const first = await slowGpuNote(t0, read);
  const again = await slowGpuNote(t0 + 10 * 60000, read);
  const later = await slowGpuNote(t0 + 31 * 60000, read);
  check('note: once, then not again for 30 minutes', /instead of video memory/.test(first) && again === '' && /instead of video memory/.test(later));
  check('note: a reader that fails gives no note', (await slowGpuNote(t0 + 99 * 60000, async () => { throw new Error('no counters'); })) === '');
  // Last note at t0 + 31 min: exactly 30 minutes later it may come again (at most once every 30 minutes).
  check('note: again exactly 30 minutes after the last one', /instead of video memory/.test(await slowGpuNote(t0 + 61 * 60000, read)));
  // 2026-11-15: in gaming mode the model is on the CPU on purpose; its RAM is no spill.
  check('note: none while the model runs CPU-only (gaming mode)', (await slowGpuNote(t0 + 999 * 60000, read, true)) === '');
}
{
  const note = spillReport(parseGpuMem('1 llama-server 5500 1200\n2 Parsec 60 0')).note;
  check('spill: a program holding 60 MB is named', /Parsec \(60 MB\)/.test(note), note);
}
// Reading the counters: gpumem.ps1 runs in a hidden PowerShell (no console window flashing up on the
// user's screen during a task), and its lines are parsed. PowerShell is replaced here (nothing is run).
{
  const mod = await import('node:module');
  const cp = mod.createRequire(import.meta.url)('node:child_process');
  const real = cp.execFile;
  const calls = [];
  cp.execFile = (cmd, args, opts, cb) => { calls.push({ cmd, args, opts }); setImmediate(() => cb(null, '23060 llama-server 5555 1315\r\n20756 steam 222 0\r\n')); };
  mod.syncBuiltinESMExports();
  const { gpuMemory } = await import('../server/gpumem.js');
  const got = await gpuMemory();
  if (process.platform === 'win32') {
    check('counters: read through gpumem.ps1 in a hidden PowerShell', calls.length === 1 && calls[0].cmd === 'powershell.exe' && calls[0].args.some((a) => /gpumem\.ps1$/.test(a)) && calls[0].opts.windowsHide === true, JSON.stringify(calls));
    check('counters: its lines become process rows', got?.length === 2 && got[0].name === 'llama-server' && got[0].shared === 1315 && got[1].dedicated === 222, JSON.stringify(got));
  } else check('counters: none off Windows', got === null && calls.length === 0);
  cp.execFile = (cmd, args, opts, cb) => setImmediate(() => cb(new Error('no GPU counters')));
  mod.syncBuiltinESMExports();
  check('counters: PowerShell failing gives null, not a throw', (await gpuMemory()) === null);
  cp.execFile = real;
  mod.syncBuiltinESMExports();
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
