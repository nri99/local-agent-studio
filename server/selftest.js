// Weekly self-test: the graded lesson suite (scripts/eval/lesson-tasks.mjs) runs by itself once a week
// (after the site check, sitecheck.js) so what agents learned keeps working as Ruvo, the travel agent, websites and prices change.
// A taught task (one that has ever passed, scripts/eval/taught.json) that fails twice in a row is a
// regression, and the user's phone is told.
// Sundays from 04:00 (after the 03:00 improver), only when no agent is working and memory allows;
// skipped that week if it can't start by 08:00. State and history: data/selftest.json.
import { isGaming } from './gaming.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadReview, saveReview } from './improver.js';
import { runSiteCheck } from './sitecheck.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'data', 'selftest.json');

// Off on a new install (no data/selftest.json): hours of graded lessons on someone else's PC aren't a default.
// Turned on with "enabled": true in data/selftest.json.
export function loadSelfTest() {
  try { return { enabled: false, day: 0, hour: 4, runs: [], ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { return { enabled: false, day: 0, hour: 4, runs: [] }; }
}
function save(s) { fs.writeFileSync(FILE, JSON.stringify(s, null, 1)); }

let running = null;

// Runs the suite now. Resolves with the run's summary.
export function runSelfTest({ hub, onEvent, only } = {}) {
  if (running) return running;
  const date = new Date().toISOString().slice(0, 10);
  const t0 = Date.now();
  running = (async () => {
    // Sites first: a travel lesson that fails because a site changed is then explained by the check.
    try {
      const review = loadReview();
      const sites = await runSiteCheck({ candidates: review.filter((x) => x.type === 'recipe') });
      saveReview(review);
      const broken = sites.filter((x) => !x.ok).map((x) => x.id);
      onEvent?.(`Site check: ${sites.length - broken.length}/${sites.length} travel sites work${broken.length ? ` (not working: ${broken.join(', ')})` : ''}.`);
    } catch (e) { console.error(`Site check: ${e.message}`); }
  })().then(() => new Promise((resolve) => {
    onEvent?.('Weekly self-test started (the graded lessons, about an hour).');
    let out = '';
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'eval', 'run.mjs'), '--set', 'lessons', '--label', `weekly-${date}`, ...(only ? ['--only', only] : [])], { cwd: ROOT, windowsHide: true, env: { ...process.env, DELETE_ALL: '1' } });
    child.stdout.on('data', (b) => { out += b; });
    child.stderr.on('data', (b) => { out += b; });
    child.on('close', () => {
      const results = [...out.matchAll(/^(PASS|FAIL) (\S+)/gm)].map((m) => ({ id: m[2], pass: m[1] === 'PASS' }));
      const s = loadSelfTest();
      const failed = results.filter((r) => !r.pass).map((r) => r.id);
      const run = {
        date, minutes: Math.round((Date.now() - t0) / 60000), total: results.length,
        passed: results.filter((r) => r.pass).map((r) => r.id), failed,
        regressions: [...out.matchAll(/^REGRESSION (\S+)/gm)].map((m) => m[1]),
        flaky: [...out.matchAll(/^PASS (\S+).*passed on the second try/gm)].map((m) => m[1]),
        details: out.split('\n').filter((l) => /^\s+FAIL /.test(l)).slice(0, 40).map((l) => l.trim()),
      };
      s.runs = [run, ...s.runs].slice(0, 26);
      s.lastRun = date;
      save(s);
      const summary = `Weekly self-test: ${run.passed.length}/${run.total} lessons passed${run.regressions.length ? `; ${run.regressions.length} stopped working: ${run.regressions.join(', ')}` : '; nothing that worked before broke'}.`;
      console.log(`  ${summary}`);
      onEvent?.(summary);
      hub?.push?.({ title: run.regressions.length ? 'Ruvo: something stopped working' : 'Ruvo weekly self-test', body: summary.slice(0, 240), tag: 'selftest' });
      running = null;
      resolve(run);
    });
  }));
  return running;
}

export function startSelfTest(opts) {
  setInterval(() => {
    const s = loadSelfTest();
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (!s.enabled || running || s.lastRun === today || now.getDay() !== s.day) return;
    if (now.getHours() < s.hour || now.getHours() >= s.hour + 4) return;
    if ([...opts.agents.values()].some((a) => a.status === 'running' || a.status === 'waiting')) return;
    if (isGaming()) return; // a game is running: no model work until it closes
    if (os.freemem() < 6 * 1024 ** 3) return; // the suite loads the model and browsers
    runSelfTest(opts).catch((e) => console.error(`Self-test: ${e.message}`));
  }, 10 * 60 * 1000).unref();
}
