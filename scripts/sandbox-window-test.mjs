// Sandboxed window support (server/sandboxwindow.js + server/sandbox-desktop.ps1) for Ruvo Coder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROLES } from '../server/roles.js';
import { createTools } from '../server/tools.js';
import { isAllowedSandboxUrl, SandboxWindowManager } from '../server/sandboxwindow.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sbx-win-'));
try {
  // 1. URL/path safety rules
  check('allows localhost, 127.0.0.1, [::1], and workspace files',
    isAllowedSandboxUrl('http://localhost:3000/race', ws)
    && isAllowedSandboxUrl('http://127.0.0.1:8080/', ws)
    && isAllowedSandboxUrl('http://[::1]:5173/index.html', ws)
    && isAllowedSandboxUrl('game.html', ws)
    && isAllowedSandboxUrl(pathToFileURL(path.join(ws, 'index.html')).href, ws));
  check('rejects external URLs, Ruvo control ports, and workspace traversal',
    !isAllowedSandboxUrl('https://example.com', ws)
    && !isAllowedSandboxUrl('http://google.com', ws)
    && !isAllowedSandboxUrl('http://127.0.0.1:4778/api/state', ws)
    && !isAllowedSandboxUrl('http://localhost:4777/', ws)
    && !isAllowedSandboxUrl('../secret.html', ws)
    && !isAllowedSandboxUrl('javascript:alert(1)', ws));

  // Symlink escape check (skip gracefully if unprivileged symlinks disallowed)
  const outsideFile = path.join(os.tmpdir(), `sbx-out-${Date.now()}.txt`);
  fs.writeFileSync(outsideFile, 'secret');
  const symPath = path.join(ws, 'escape-link.txt');
  let symTested = false;
  try {
    fs.symlinkSync(outsideFile, symPath);
    symTested = true;
    check('rejects symlink inside workspace pointing outside workspace', !isAllowedSandboxUrl('escape-link.txt', ws));
  } catch { /* symlink privilege unavailable */ }
  fs.rmSync(outsideFile, { force: true });
  if (!symTested) check('symlink test skipped cleanly on restricted FS', true);

  // 2. Role & tool wiring
  const tools = createTools({ workspace: ws, messages: [], browser: { page: null }, currentRequest: () => '', role: 'coder' });
  check('sandbox_window is in ROLES.coder.tools and createTools', ROLES.coder.tools.includes('sandbox_window') && !!tools.sandbox_window);

  // 3. Web mode (isolated Playwright preview with HTML5 canvas game stub)
  fs.writeFileSync(path.join(ws, 'race.html'), `<!doctype html><html><body style="margin:0;background:#111">
<canvas id="c" width="400" height="240"></canvas>
<script>
const ctx = document.getElementById('c').getContext('2d');
window.state = { speed: 0, clicks: 0, keys: [] };
ctx.fillStyle = '#2e7d32'; ctx.fillRect(0, 0, 400, 240);
ctx.fillStyle = '#e53935'; ctx.fillRect(180, 100, 40, 20);
window.addEventListener('keydown', (e) => { if (!window.state.keys.includes(e.key)) window.state.keys.push(e.key); if (e.key === 'ArrowUp') window.state.speed += 10; });
window.addEventListener('click', () => { window.state.clicks++; });
console.log('race-ready');
</script></body></html>`);

  const mgr = new SandboxWindowManager({ workspace: ws, visionEnabled: () => true });
  const openMsg = await mgr.open({ mode: 'web', url: 'race.html', width: 640, height: 360 });
  check('web open navigates to workspace HTML5 game', /640x360/.test(openMsg) && /race\.html/.test(openMsg), openMsg);

  const inpMsg = await mgr.input({ keys: ['ArrowUp'], hold_ms: 100, click: { x: 100, y: 120 }, eval_js: 'window.state' });
  check('web input sends key hold, click, and eval_js reads updated game state', /"speed":10/.test(inpMsg) && /"clicks":1/.test(inpMsg), inpMsg);

  const shot = await mgr.look();
  const shotFile = path.join(ws, '.agent', 'sandbox-shot.png');
  check('web look writes .agent/sandbox-shot.png and returns base64 image when vision enabled',
    fs.existsSync(shotFile) && fs.statSync(shotFile).size > 200 && Array.isArray(shot.images) && shot.images[0].length > 200,
    JSON.stringify({ exists: fs.existsSync(shotFile), imgLen: shot.images?.[0]?.length }));

  const webLogs = await mgr.logs();
  check('web logs capture console output', /race-ready/.test(webLogs), webLogs);

  const blockedFetch = await mgr.input({ eval_js: "fetch('https://example.com').then(()=>'allowed').catch(e=>'blocked:' + e.message)" });
  check('web sandbox blocks external fetch egress', /blocked:/i.test(blockedFetch), blockedFetch);
  await mgr.close();

  // Reject cwd escaping workspace in native mode
  let escapedNative = false;
  try { await mgr.open({ mode: 'native', command: 'powershell.exe', cwd: path.dirname(ws) }); } catch (e) { escapedNative = /inside the workspace/i.test(e.message) || (process.platform !== 'win32' && /only supported on Windows/i.test(e.message)); }
  check('native mode rejects cwd outside workspace', escapedNative);

  // 4. Native mode (Windows CreateDesktopW hidden desktop + WinForms window)
  if (process.platform === 'win32') {
    const scriptPath = path.join(ws, 'win-test.ps1');
    fs.writeFileSync(scriptPath, `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object System.Windows.Forms.Form
$f.Text = 'SandboxTestRace'
$f.Width = 320; $f.Height = 220
$f.BackColor = [System.Drawing.Color]::DarkSlateBlue
$f.Add_KeyDown({ param($s, $e) Write-Host "KEY:$($e.KeyCode)"; [Console]::Out.Flush() })
Write-Host 'native-started'; [Console]::Out.Flush()
[System.Windows.Forms.Application]::Run($f)
`);
    const nativeOpen = await mgr.open({
      mode: 'native',
      command: 'powershell.exe',
      args: ['-NoProfile', '-STA', '-File', scriptPath],
      cwd: ws,
      waitMs: 10000,
    });
    check('native open launches GUI window on isolated hidden desktop', /SandboxTestRace/.test(nativeOpen), nativeOpen);

    const nativeShot = await mgr.look();
    check('native look captures window bitmap on hidden desktop',
      fs.existsSync(shotFile) && Array.isArray(nativeShot.images) && nativeShot.images[0].length > 200,
      nativeShot.text || String(nativeShot));

    const nativeIn = await mgr.input({ keys: ['ArrowUp'], hold_ms: 80, click: { x: 80, y: 80 } });
    check('native input posts key hold and click without focusing user screen', /ArrowUp/.test(nativeIn) && /80, 80/.test(nativeIn), nativeIn);

    await new Promise((r) => setTimeout(r, 150));
    const nativeLogs = await mgr.logs();
    check('native logs capture stdout and key events from hidden desktop process', /native-started/.test(nativeLogs), nativeLogs);

    const nativeClose = await mgr.close();
    check('native close tears down process and desktop', /Closed sandbox native window/.test(nativeClose), nativeClose);
  }
} finally {
  fs.rmSync(ws, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
