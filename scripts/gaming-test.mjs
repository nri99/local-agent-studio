// Gaming mode (server/gaming.js): what counts as a game. Run: node scripts/gaming-test.mjs
import { gamesIn } from '../server/gaming.js';

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const list = [
  { name: 'BeamNG.drive.x64', path: 'D:\\Steam\\steamapps\\common\\BeamNG.drive\\Bin64\\BeamNG.drive.x64.exe' },
  { name: 'UnityCrashHandler64', path: 'D:\\Steam\\steamapps\\common\\Among Us\\UnityCrashHandler64.exe' },
  { name: 'steamwebhelper', path: 'C:\\Program Files (x86)\\Steam\\bin\\cef\\steamwebhelper.exe' },
  { name: 'FortniteClient', path: 'C:\\Program Files\\Epic Games\\Fortnite\\FortniteClient.exe' },
  { name: 'EpicGamesLauncher', path: 'C:\\Program Files (x86)\\Epic Games\\Launcher\\EpicGamesLauncher.exe' },
  { name: 'node', path: 'C:\\Program Files\\nodejs\\node.exe' },
];
const games = gamesIn(list);
check('a Steam library game counts', games.includes('BeamNG.drive.x64'));
check('an Epic game counts, the Epic launcher does not', games.includes('FortniteClient') && !games.includes('EpicGamesLauncher'));
check('crash handlers and Steam itself do not', !games.includes('UnityCrashHandler64') && !games.includes('steamwebhelper'));
check('ordinary programs do not', !games.includes('node') && gamesIn([]).length === 0);
// 2026-11-14: games installed outside Steam/Epic, named in settings "gameProcesses" (hollowbrook.exe).
check('a game named in settings counts wherever it is installed; other programs still do not', JSON.stringify(gamesIn([{ name: 'hollowbrook.exe', path: 'D:\\Games\\Hollowbrook\\hollowbrook.exe' }, { name: 'notepad.exe', path: 'C:\\Windows\\notepad.exe' }], ['hollowbrook'])) === '["hollowbrook.exe"]');

// A whole session, minute by minute (gamingStep): what happens to the model and Google Drive.
{
  const { gamingStep } = await import('../server/gaming.js');
  const did = [];
  const act = { unloadAfter: (m) => did.push(`unload ${m}`), stopDrive: () => did.push('drive off'), startDrive: () => did.push('drive on'), log: () => {}, changed: () => did.push('changed') };
  const s = { gaming: false, games: [], since: null, driveStopped: false, lastSeen: 0 };
  const game = { name: 'BeamNG.drive.x64', path: 'D:\\Steam\\steamapps\\common\\BeamNG.drive\\Bin64\\BeamNG.drive.x64.exe' };
  const drive = { name: 'GoogleDriveFS', path: 'C:\\Program Files\\Google\\Drive File Stream\\GoogleDriveFS.exe' };
  const other = { name: 'Teardown', path: 'D:\\Steam\\steamapps\\common\\Teardown\\teardown.exe' };
  const step = (list, min) => gamingStep(s, list, min * 60000, { act, userMinutes: () => 30, closeDrive: true });
  step([drive], 0);
  check('session: nothing happens with no game', did.length === 0 && !s.gaming);
  step([game, drive], 1);
  check('session: a game starts: model unloads after 1 min, Drive paused', s.gaming && did.join() === 'unload 1,drive off,changed' && s.games.join() === 'BeamNG.drive.x64');
  step([game, other], 2);
  check('session: a second game is noticed, nothing redone', did.join() === 'unload 1,drive off,changed,changed' && s.games.length === 2);
  step([], 3);
  check('session: right after the games close it stays on (no flapping)', s.gaming && did.length === 4);
  step([], 3.9);
  check('session: still on just under 2 minutes after the last game (seen at minute 2)', s.gaming);
  step([], 4);
  check('session: 2 minutes after the last game: model back to 30 min, Drive back on', !s.gaming && did.slice(4).join() === 'unload 30,drive on,changed' && !s.driveStopped && s.games.length === 0);
  const s2 = { gaming: false, games: [], since: null, driveStopped: false, lastSeen: 0 };
  const did2 = [];
  const act2 = { ...act, stopDrive: () => did2.push('drive off'), startDrive: () => did2.push('drive on') };
  gamingStep(s2, [game], 0, { act: act2, userMinutes: () => 30, closeDrive: true });
  gamingStep(s2, [], 3 * 60000, { act: act2, userMinutes: () => 30, closeDrive: true });
  check('session: Drive wasn\'t running, so it isn\'t started afterwards', !s2.gaming && did2.length === 0);
  // Default (no "gamingClosesDrive" setting): a game unloads the model but leaves Google Drive alone.
  const s3 = { gaming: false, games: [], since: null, driveStopped: false, lastSeen: 0 };
  const did3 = [];
  const act3 = { ...act, unloadAfter: (m) => did3.push(`unload ${m}`), stopDrive: () => did3.push('drive off'), startDrive: () => did3.push('drive on'), changed: () => {} };
  gamingStep(s3, [game, drive], 0, { act: act3, userMinutes: () => 30 });
  gamingStep(s3, [drive], 3 * 60000, { act: act3, userMinutes: () => 30 });
  check('default: Google Drive is never closed or restarted unless the setting asks', did3.join() === 'unload 1,unload 30', did3.join());
}
// The whole watcher (startGamingMode), with Windows replaced: PowerShell's process list, taskkill and
// Drive's launcher are stand-ins (nothing is run or killed), the clock and the 15-second poll are driven
// by hand. Background PowerShell runs hidden (no console window over the user's game), Drive is
// restarted detached (it must outlive Ruvo) and hidden.
if (process.platform === 'win32') {
  const mod = await import('node:module');
  const req = mod.createRequire(import.meta.url);
  const cp = req('node:child_process');
  const fsMod = req('node:fs');
  const real = { execFile: cp.execFile, spawn: cp.spawn, existsSync: fsMod.existsSync, setInterval: globalThis.setInterval, now: Date.now };
  const BEAM = 'BeamNG.drive.x64|D:\\Steam\\steamapps\\common\\BeamNG.drive\\Bin64\\BeamNG.drive.x64.exe';
  const DRIVE = 'GoogleDriveFS|C:\\Program Files\\Google\\Drive File Stream\\116.0.1.0\\GoogleDriveFS.exe';
  let ps = `${BEAM}\r\n${DRIVE}\r\nexplorer|C:\\Windows\\explorer.exe\r\n`;
  const calls = [];
  cp.execFile = (cmd, args, opts, cb) => { calls.push({ cmd, args, opts }); setImmediate(() => cb(null, cmd === 'powershell.exe' ? ps : '')); };
  cp.spawn = (cmd, args, opts) => { calls.push({ cmd, args, opts, spawned: true }); return { unref: () => calls.push({ unref: true }) }; };
  mod.syncBuiltinESMExports();
  fsMod.existsSync = (p) => (/Drive File Stream\\launch\.bat$/.test(String(p)) ? true : real.existsSync(p));
  let poll = null;
  globalThis.setInterval = (fn, ms) => { poll = { fn, ms }; return { unref() {} }; };
  let now = Date.parse('2026-11-06T20:00:00Z');
  Date.now = () => now;
  const settle = () => new Promise((r) => setTimeout(r, 30));
  // Its own settings file (not the PC's data/settings.json): Drive-closing on, as the owner set it.
  const os = await import('node:os');
  const settingsFile = req('node:path').join(fsMod.mkdtempSync(req('node:path').join(os.tmpdir(), 'gaming-')), 'settings.json');
  fsMod.writeFileSync(settingsFile, JSON.stringify({ gamingClosesDrive: true }));
  process.env.AGENT_STUDIO_SETTINGS_FILE = settingsFile;
  try {
    const { startGamingMode, runningGames, gamingStatus } = await import('../server/gaming.js');
    check('watcher: the running games are read from PowerShell\'s process list', (await runningGames()).join() === 'BeamNG.drive.x64');
    check('watcher: PowerShell runs hidden', calls[0]?.cmd === 'powershell.exe' && calls[0].opts.windowsHide === true, JSON.stringify(calls[0]));
    calls.length = 0;
    const unloads = [];
    const changes = [];
    startGamingMode({ engine: { setUnloadAfter: (m) => unloads.push(m) }, userMinutes: () => 30, onChange: (st) => changes.push(st.gaming) });
    await settle();
    check('watcher: polls every 15 seconds', poll?.ms === 15000);
    check('watcher: a game running at start: gaming mode on, model unloads after 1 min', gamingStatus().gaming && unloads.join() === '1' && changes.join() === 'true', `${unloads} ${changes}`);
    check('watcher: Google Drive is closed (taskkill, hidden)', calls.some((c) => c.cmd === 'taskkill' && c.args.includes('GoogleDriveFS.exe') && c.opts.windowsHide === true), JSON.stringify(calls));
    ps = 'explorer|C:\\Windows\\explorer.exe\r\n';
    now += 60000; poll.fn(); await settle();
    check('watcher: a minute after the game closes: still on', gamingStatus().gaming && unloads.length === 1);
    now += 60000; poll.fn(); await settle();
    const launch = calls.find((c) => c.spawned);
    check('watcher: 2 minutes after: off, model back to the user\'s 30 min', !gamingStatus().gaming && unloads.join() === '1,30');
    check('watcher: Drive started again, detached and hidden', launch?.cmd === 'cmd.exe' && /launch\.bat$/.test(launch.args.at(-1)) && launch.opts.detached === true && launch.opts.windowsHide === true && calls.some((c) => c.unref), JSON.stringify(launch));
  } finally {
    Object.assign(cp, { execFile: real.execFile, spawn: real.spawn });
    mod.syncBuiltinESMExports();
    fsMod.existsSync = real.existsSync;
    globalThis.setInterval = real.setInterval;
    Date.now = real.now;
  }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
