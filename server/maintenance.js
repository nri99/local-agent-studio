// Maintenance jobs that used to be side scripts, now run by Agent Studio itself (2026-10-24: "one unified
// tool"): from Settings → Maintenance and from the model_scout and backup agent tools. Each job runs its
// script (one implementation, also usable from a terminal) and returns the script's output.
//   model_scout   scripts/model-scout.mjs     better local models that fit this PC (read-only)
//   backup        scripts/backup-drive.mjs    copy data to settings.backupDir (a personal Drive folder)
//   versions      scripts/release.mjs list    installed versions
//   use_version   scripts/release.mjs use V   switch version (restarts Agent Studio)
//   setup_engine  scripts/setup-engine.mjs    download or repair the llama.cpp engine
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isGaming } from './gaming.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS = path.join(ROOT, 'data', 'settings.json');
// 2026-11-09: excluded credentials/caches are intentional; a failed copy is incomplete work.
// Keep the counts separate so a successful process exit cannot hide a partial backup.
export const backupCounts=({copied,skipped,failed})=>`COUNTS: ITEMS COPIED=${copied}; ITEMS FAILED=${failed}; INTENTIONALLY EXCLUDED=${Math.max(0,skipped-failed)}`;
export const readSettings = () => { try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch { return {}; } };

// [script, ...args] for each job, or an error message.
export function jobArgs(action, { version } = {}, settings = readSettings()) {
  if (action === 'model_scout') return ['scripts/model-scout.mjs'];
  if (action === 'versions') return ['scripts/release.mjs', 'list'];
  if (action === 'setup_engine') return ['scripts/setup-engine.mjs'];
  if (action === 'backup') {
    // Always an explicit folder: the script refuses to guess when two Google Drives are signed in (a school
    // Drive must never receive this data), so the folder is a setting.
    if (!settings.backupDir) return 'No backup folder set: add "backupDir" (your personal Google Drive folder, e.g. "C:/Users/you/My Drive (you@gmail.com)/Agent Studio backup") to Settings.';
    return ['scripts/backup-drive.mjs', settings.backupDir];
  }
  if (action === 'use_version') {
    if (!/^(dev|v\d+\.\d+\.\d+)$/.test(String(version || ''))) return 'use_version needs a version: "dev" or "vX.Y.Z".';
    return ['scripts/release.mjs', 'use', version];
  }
  return `Unknown maintenance job "${action}".`;
}

// Runs a job; resolves { ok, text }. use_version restarts Agent Studio, so it runs detached and returns at once.
export function runMaintenance(action, opts = {}) {
  const a = jobArgs(action, opts);
  if (typeof a === 'string') return Promise.resolve({ ok: false, text: a });
  if (action === 'use_version') {
    spawn(process.execPath, a, { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return Promise.resolve({ ok: true, text: `Switching to ${opts.version}: Agent Studio restarts in about 10 seconds.` });
  }
  return new Promise((resolve) => {
    const p = spawn(process.execPath, a, { cwd: ROOT, windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => p.kill(), action === 'setup_engine' ? 15 * 60000 : 5 * 60000);
    p.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, text: out.trim().slice(-6000) || `(exit code ${code})` }); });
    p.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, text: e.message }); });
  });
}

// Starts the autopilot (scripts/eval/autopilot.mjs: test the newest code, release it if nothing regressed)
// when the PC is idle: no game running and none of the user's tasks for 10 minutes. The user's own tasks
// come first: one starting mid-test stops the test, and Agent Studio goes back to the last good version
// once that task is done (the user chose this, 2026-10-24). Off with "autopilot": false in settings.

const IDLE_MS = 10 * 60000;
// Agents the autopilot runs itself: lessons, and practice tasks (scripts/ask.mjs --practice).
const isLesson = (a) => /^(eval|practice:) /.test(a.name || '') || /[\\/]workspaces[\\/](eval|practice)[\\/]?/i.test(a.workspace || '');
const alive = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };

// deps: tests pass stand-ins for starting and stopping processes, the clock, the game check and the
// timer (timer: false), so nothing real is started; the tick is returned for them to call.
export function startAutopilot({ agents, devDir, settings = () => ({}), runningVersion = () => '', log = console.log, deps = {} }) {
  const run = { spawn, spawnSync, alive, isGaming, now: Date.now, timer: true, ...deps };
  if (!devDir || !fs.existsSync(path.join(devDir, 'scripts', 'eval', 'autopilot.mjs'))) return;
  const stateFile = path.join(devDir, 'data', 'autopilot.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; } };
  const save = (s) => fs.writeFileSync(stateFile, `${JSON.stringify(s, null, 1)}\n`);
  let lastBusy = run.now();
  let lastCheck = 0;
  const tick = () => {
    if (settings().autopilot === false) return;
    const st = read();
    const running = run.alive(st.pid);
    const userBusy = [...agents.values()].some((a) => !isLesson(a) && (a.status === 'running' || a.status === 'waiting'));
    if (userBusy) lastBusy = run.now();
    // The user's task comes first: stop the test (its results so far are kept) and its lesson agents.
    // A practice run just stops (it uses the version in use: nothing to switch back).
    if (running && userBusy && st.phase === 'practicing') {
      run.spawnSync('taskkill', ['/PID', String(st.pid), '/T', '/F'], { windowsHide: true });
      for (const a of agents.values()) if (isLesson(a)) a.stop?.();
      save({ ...st, pid: null, phase: 'idle' });
      return;
    }
    if (running && userBusy && st.phase === 'testing') {
      run.spawnSync('taskkill', ['/PID', String(st.pid), '/T', '/F'], { windowsHide: true });
      for (const a of agents.values()) if (isLesson(a)) a.stop?.();
      save({ ...st, pid: null, phase: 'paused', returnTo: st.lastGood, pausedAt: new Date().toISOString() });
      log(`Autopilot paused for your task; back to ${st.lastGood} when it's done.`);
      return;
    }
    // Paused on the untested code: back to the last good version once the user's task is done.
    if (!running && st.returnTo && !userBusy && runningVersion() === 'dev') {
      save({ ...st, returnTo: null });
      run.spawn(process.execPath, ['scripts/release.mjs', 'use', st.returnTo], { cwd: devDir, detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return;
    }
    if (running || run.isGaming() || run.now() - lastBusy < IDLE_MS || run.now() - lastCheck < 5 * 60000) return;
    lastCheck = run.now();
    // Anything to test? (autopilot.mjs --dry says why not; it's quick.)
    const dry = run.spawnSync(process.execPath, ['scripts/eval/autopilot.mjs', '--dry'], { cwd: devDir, encoding: 'utf8', windowsHide: true, timeout: 60000 });
    if (!/^Would test/.test(dry.stdout || '')) {
      // Nothing to test: practice tasks, at most every 3 hours (settings "practice": false turns it off).
      if (settings().practice === false || (st.lastPractice && run.now() - new Date(st.lastPractice) < 3 * 3600000)) return;
      log('Autopilot: practicing on a few everyday tasks to find what to improve.');
      run.spawn(process.execPath, ['scripts/eval/autopilot.mjs', '--practice'], { cwd: devDir, detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return;
    }
    log(`Autopilot: ${dry.stdout.trim()} Starting.`);
    run.spawn(process.execPath, ['scripts/eval/autopilot.mjs'], { cwd: devDir, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  };
  if (run.timer) setInterval(() => { try { tick(); } catch (e) { log(`Autopilot: ${e.message}`); } }, 60000).unref();
  return { tick };
}
