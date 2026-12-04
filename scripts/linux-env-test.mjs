// Linux parity: saved tools launch through bash (not PowerShell syntax), and the agent's description
// of a Linux computer names the distro and graphics card.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toolScriptCommand } from '../server/tools.js';
import { osReleaseName, lspciGpus } from '../server/environment.js';
import { needsHeadless } from '../server/browser.js';

let failed = 0;
function check(name, fn) {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); }
}

// Expected strings written out by hand from bash's quoting rule: inside '...' a quote is written '\''.
check('Linux python saved tool: bash env prefix, python3, quotes escaped', () => {
  assert.equal(
    toolScriptCommand('python', '/home/u/my tools/t.py', { name: "O'Brien" }, 'linux'),
    `TOOL_ARGS='{"name":"O'\\''Brien"}' PYTHONIOENCODING=utf-8 MPLBACKEND=Agg python3 -X utf8 '/home/u/my tools/t.py'`);
});
check('Linux PowerShell saved tool: pwsh -File, clear message without pwsh', () => {
  const cmd = toolScriptCommand('powershell', '/d/t.ps1', { a: 1 }, 'linux');
  assert.match(cmd, /^command -v pwsh >\/dev\/null \|\| \{ echo '[^']*PowerShell 7 \(pwsh\)[^']*'; exit 127; \}; /);
  assert.ok(cmd.endsWith(`TOOL_ARGS='{"a":1}' pwsh -NoProfile -NonInteractive -File '/d/t.ps1'`), cmd);
  assert.ok(!/\$env:/.test(cmd));
});
check('Windows saved tool command is unchanged PowerShell', () => {
  assert.equal(
    toolScriptCommand('python', 'C:\\x\\t.py', { a: 1 }, 'win32'),
    `$env:TOOL_ARGS='{"a":1}'; $env:PYTHONIOENCODING='utf-8'; $env:MPLBACKEND='Agg'; & python -X utf8 'C:\\x\\t.py'; exit $LASTEXITCODE`);
});

// On a real Linux box, run it: the script must receive the arguments intact, quote included.
const hasPy = process.platform !== 'win32' && spawnSync('sh', ['-c', 'command -v python3']).status === 0;
if (hasPy) check('Linux: bash runs the saved python tool with intact arguments', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tool it-'));
  const file = path.join(dir, "it's.py");
  fs.writeFileSync(file, 'import os, json\nprint(json.loads(os.environ["TOOL_ARGS"])["name"])\n');
  const r = spawnSync('bash', ['-lc', toolScriptCommand('python', file, { name: "O'Brien & $HOME" })], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "O'Brien & $HOME");
});

check('browser goes headless only on Linux with no display', () => {
  assert.equal(needsHeadless('linux', {}), true);
  assert.equal(needsHeadless('linux', { DISPLAY: ':0' }), false);
  assert.equal(needsHeadless('linux', { WAYLAND_DISPLAY: 'wayland-0' }), false);
  assert.equal(needsHeadless('win32', {}), false);
  assert.equal(needsHeadless('darwin', {}), false);
});

check('os-release PRETTY_NAME, quoted or not', () => {
  assert.equal(osReleaseName('NAME="Debian GNU/Linux"\nPRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nID=debian\n'), 'Debian GNU/Linux 12 (bookworm)');
  assert.equal(osReleaseName('PRETTY_NAME=Arch Linux\n'), 'Arch Linux');
  assert.equal(osReleaseName('ID=x\n'), '');
});
check('lspci: graphics cards, revision dropped, other devices ignored', () => {
  const out = [
    '00:02.0 VGA compatible controller: Intel Corporation UHD Graphics 630 (rev 02)',
    '01:00.0 3D controller: NVIDIA Corporation GA107M [GeForce RTX 3050 Mobile] (rev a1)',
    '00:1f.3 Audio device: Intel Corporation Cannon Lake PCH cAVS (rev 10)',
    '3D controller: NVIDIA GeForce RTX 4070',
  ].join('\n');
  assert.deepEqual(lspciGpus(out), ['Intel Corporation UHD Graphics 630', 'NVIDIA Corporation GA107M [GeForce RTX 3050 Mobile]', 'NVIDIA GeForce RTX 4070']);
  assert.deepEqual(lspciGpus(''), []);
});

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
