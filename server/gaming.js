// Gaming mode: while a game runs, Ruvo gets out of the way of the graphics card.
//   - The model unloads as soon as it's idle (1 minute instead of the user's setting; never mid-task:
//     llamacpp.js only unloads an idle engine). The user's saved setting is never changed.
//   - With "gamingClosesDrive": true in settings, Google Drive for desktop is closed, and started again 2 minutes
//     after the last game exits (its files are mirrored on disk; it catches up on its own).
//   - Lesson runs wait (scripts/eval/run.mjs asks /api/gaming before each lesson).
// A game is any process run from a Steam or Epic library folder. Replaces the side script
// scripts/game-watcher.mjs (2026-10-24: "one unified tool").
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import { failed } from './log.js';

const POLL_MS = 15000;
const RESTORE_AFTER_MS = 2 * 60 * 1000;
const GAME_DIR = /\\(steamapps\\common|Epic Games)\\/i;
const NOT_GAME = /^(UnityCrashHandler\d*|CrashReportClient|CrashSender|EasyAntiCheat.*|BEService.*|BattlEye.*|vc_redist.*|dxsetup|UE4PrereqSetup.*|UEPrereqSetup.*|.*Launcher)$/i;
const DRIVE_LAUNCH = 'C:\\Program Files\\Google\\Drive File Stream\\launch.bat';

// Games installed elsewhere (2026-11-14: hollowbrook.exe), by name from data/settings.json "gameProcesses".
// data/settings.json (or the file AGENT_STUDIO_SETTINGS_FILE names, as in llm.js); {} when there is none.
function readSettings() {
  try { return JSON.parse(fs.readFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE || new URL('../data/settings.json', import.meta.url), 'utf8')) || {}; } catch { return {}; /* no settings file yet: defaults */ }
}
function extraGames() {
  return (readSettings().gameProcesses || []).map((n) => String(n).toLowerCase().replace(/\.exe$/, ''));
}
const closesDrive = () => readSettings().gamingClosesDrive === true;
// Game process names in a process list ([{ name, path }]).
export function gamesIn(list, extra = extraGames()) {
  const named = (p) => extra.includes(String(p.name || '').toLowerCase().replace(/\.exe$/, ''));
  return [...new Set((list || []).filter((p) => (GAME_DIR.test(p.path || '') || named(p)) && !NOT_GAME.test(p.name || '')).map((p) => p.name))];
}

// The games running now, for scripts outside the server (scripts/eval/guide.mjs). [] if it can't tell.
export const runningGames = () => processes().then((list) => gamesIn(list || []));

function processes() {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Process | Where-Object Path | ForEach-Object { $_.ProcessName + "|" + $_.Path }'], { windowsHide: true, timeout: 20000, maxBuffer: 8 << 20 }, (err, out) => {
      resolve(err ? null : String(out).split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf('|'); return { name: l.slice(0, i), path: l.slice(i + 1) }; }));
    });
  });
}

const state = { gaming: false, games: [], since: null, driveStopped: false, lastSeen: 0 };

// One look at the running programs: turns gaming mode on when a game appears, and off 2 minutes after
// the last one closes; act does the side effects (unload the model, pause and restart Google Drive).
// Apart from the polling so it can be tested step by step (1 of 10 planted bugs was caught before).
// closeDrive: settings "gamingClosesDrive": true. Off unless asked: closing someone's Google Drive mid-sync is the
// owner's choice for their PC, not a default.
export function gamingStep(s, list, now, { act, userMinutes, closeDrive = false }) {
  const games = gamesIn(list);
  if (games.length) {
    s.lastSeen = now;
    if (!s.gaming) {
      Object.assign(s, { gaming: true, games, since: new Date(now).toISOString() });
      act.unloadAfter(1);
      s.driveStopped = closeDrive && list.some((p) => /^GoogleDriveFS$/i.test(p.name));
      if (s.driveStopped) act.stopDrive();
      act.log(`Gaming mode on (${games.join(', ')}): model unloads when idle${s.driveStopped ? ', Google Drive paused' : ''}.`);
      act.changed();
    } else if (games.join() !== s.games.join()) { s.games = games; act.changed(); }
  } else if (s.gaming && now - s.lastSeen >= RESTORE_AFTER_MS) {
    Object.assign(s, { gaming: false, games: [], since: null });
    act.unloadAfter(userMinutes());
    if (s.driveStopped) act.startDrive();
    act.log(`Gaming mode off: model setting back to ${userMinutes()} min${s.driveStopped ? ', Google Drive started again' : ''}.`);
    s.driveStopped = false;
    act.changed();
  }
  return s;
}
export const gamingStatus = () => ({ gaming: state.gaming, games: state.games, since: state.since });
export const isGaming = () => state.gaming;

// engine: { setUnloadAfter(min) } (llamaServer); userMinutes(): the saved setting; onChange(status).
export function startGamingMode({ engine, userMinutes, onChange = () => {}, log = () => {} }) {
  if (process.platform !== 'win32') return;
  const act = {
    unloadAfter: (min) => engine.setUnloadAfter(min),
    stopDrive: () => execFile('taskkill', ['/F', '/IM', 'GoogleDriveFS.exe', '/T'], { windowsHide: true }, () => {}),
    startDrive: () => { if (fs.existsSync(DRIVE_LAUNCH)) spawn('cmd.exe', ['/c', DRIVE_LAUNCH], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); },
    log, changed: () => onChange(gamingStatus()),
  };
  const tick = async () => {
    const list = await processes();
    if (list) gamingStep(state, list, Date.now(), { act, userMinutes, closeDrive: closesDrive() });
  };
  setInterval(() => tick().catch(failed('gaming:check')), POLL_MS).unref();
  tick().catch(failed('gaming:check'));
}
