// pc_health temperatures (server/temps.js): limits and wording. Run: node scripts/temps-test.mjs
import { temperatureReport } from '../server/temps.js';

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const ok = temperatureReport({ c: 58, sensor: 'Core (Tctl/Tdie)', stale: false }, [{ gpu: 'RX 6650 XT', sensor: 'GPU Core', c: 62 }, { gpu: 'RX 6650 XT', sensor: 'GPU Hot Spot', c: 80 }]);
check('normal temperatures are OK', !/NEEDS ATTENTION/.test(ok) && /58/.test(ok) && /Hot Spot: 80/.test(ok));
check('a hot CPU (90+) needs attention', /CPU[^\n]*NEEDS ATTENTION/.test(temperatureReport({ c: 91, sensor: 'Tctl', stale: false }, [])));
check('GPU core 85+ and hot spot 100+ need attention', /Core: 86[^\n]*NEEDS/.test(temperatureReport(null, [{ gpu: 'G', sensor: 'GPU Core', c: 86 }])) && !/NEEDS/.test(temperatureReport({ c: 50, sensor: 'T', stale: false }, [{ gpu: 'G', sensor: 'GPU Hot Spot', c: 95 }])));
check('a stale CPU reading says so', /over 10 minutes old/.test(temperatureReport({ c: 50, sensor: 'T', stale: true }, [])));
check('missing sources are named, not guessed', /CPU: not available/.test(temperatureReport(null, null)) && /GPU: not available/.test(temperatureReport(null, null)));
// Reading the CPU task's file (a temporary copy here, never the real one): stale at 10 minutes old.
{
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { cpuTemp } = await import('../server/temps.js');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cpu-')), 'cpu-temp.json');
  const at = (min) => fs.writeFileSync(f, JSON.stringify({ c: 61.5, sensor: 'Tctl', at: new Date(Date.now() - min * 60000).toISOString() }));
  at(2); const fresh = cpuTemp(f);
  check('cpu: a fresh reading, its value and sensor', fresh.c === 61.5 && fresh.sensor === 'Tctl' && fresh.stale === false);
  at(10.01); check('cpu: 10 minutes old is stale', cpuTemp(f).stale === true);
  at(9.9); check('cpu: just under 10 minutes is not', cpuTemp(f).stale === false);
  check('cpu: no file, no reading', cpuTemp(path.join(path.dirname(f), 'none.json')) === null);
  // Exactly 10 minutes old (the clock held still, so it is exactly 10): stale.
  const realNow = Date.now;
  const now = Date.parse('2026-11-06T16:00:00Z');
  Date.now = () => now;
  fs.writeFileSync(f, JSON.stringify({ c: 61.5, sensor: 'Tctl', at: new Date(now - 10 * 60000).toISOString() }));
  check('cpu: exactly 10 minutes old is stale', cpuTemp(f).stale === true);
  Date.now = realNow;
  fs.rmSync(path.dirname(f), { recursive: true, force: true });
}
// GPU sensors through gputemp.ps1, with PowerShell replaced (nothing is run): it runs hidden (no
// console window flashing up on the user's screen), one sensor or a list of them, and failures give null.
{
  const mod = await import('node:module');
  const cp = mod.createRequire(import.meta.url)('node:child_process');
  const realExec = cp.execFile;
  const calls = [];
  let reply = [null, '[{"gpu":"AMD Radeon RX 6650 XT","sensor":"GPU Core","c":61},{"gpu":"AMD Radeon RX 6650 XT","sensor":"GPU Hot Spot","c":79}]\r\n'];
  cp.execFile = (cmd, args, opts, cb) => { calls.push({ cmd, args, opts }); setImmediate(() => cb(...reply)); };
  mod.syncBuiltinESMExports();
  const { gpuTemps } = await import('../server/temps.js');
  const two = await gpuTemps();
  check('gpu: gputemp.ps1 runs in a hidden PowerShell', calls[0]?.cmd === 'powershell.exe' && calls[0].args.some((a) => /gputemp\.ps1$/.test(a)) && calls[0].opts.windowsHide === true, JSON.stringify(calls[0]));
  check('gpu: every sensor it reports', two?.length === 2 && two[1].sensor === 'GPU Hot Spot' && two[1].c === 79, JSON.stringify(two));
  reply = [null, '{"gpu":"AMD Radeon RX 6650 XT","sensor":"GPU Core","c":55}'];
  const one = await gpuTemps();
  check('gpu: a single sensor (PowerShell prints an object, not a list) becomes a list of one', one?.length === 1 && one[0].c === 55, JSON.stringify(one));
  reply = [null, ''];
  check('gpu: no sensors found: an empty list', (await gpuTemps())?.length === 0);
  reply = [new Error('LibreHardwareMonitorLib.dll not found')];
  check('gpu: PowerShell failing: null (shown as not available)', (await gpuTemps()) === null);
  cp.execFile = realExec;
  mod.syncBuiltinESMExports();
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
