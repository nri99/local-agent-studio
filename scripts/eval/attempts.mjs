// Smart benchmark runs (the owner, 2026-11-02: "I don't want regressions so you shouldn't always have to
// retest everything unless you change the code that affects it"). Every task's saved results are its
// attempts; an attempt stays valid while the code it used is unchanged (impact.mjs stillCounts: core,
// the tools it was offered and called, the answer checks deciding the same, the final-answer handling
// unless it was sent back) and it is at most MAX_AGE_DAYS old (live sites change). A task needs
// ATTEMPTS valid attempts; `run.mjs --set X --smart` runs only the ones short of that, so a fix to one
// tool reruns the tasks that use it, and a change to core reruns everything.
// Runs saved before the final-answer handling had its own fingerprint are matched to the commit they
// ran on (its old-style fingerprint equals theirs) and fingerprinted from it; the match is kept in
// data/eval-impact.json.
//   node scripts/eval/attempts.mjs [--set goal]     valid attempts per task, and what --smart would run
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gitSource, impactHashes, IMPACT_VERSION, stillCounts } from './impact.mjs';
import { BROWSE_TASKS, BROWSE_HARD_TASKS, GOAL_TASKS, ACT_TASKS, APPLY_TASKS, SECURITY_TASKS } from './browse-tasks.mjs';
import { LESSON_TASKS } from './lesson-tasks.mjs';
import { WEBQA_TASKS } from './webqa-tasks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EVAL = path.join(ROOT, 'data', 'eval');
const CACHE = path.join(ROOT, 'data', 'eval-impact.json');
export const ATTEMPTS = 3;
export const MAX_AGE_DAYS = 30;
// The Summit goal counts only attempts from the last 7 days; --smart plans with the same window, or it
// says nothing needs a run while the goal sees no valid attempts (Codex review #12, 2026-11-08).
export const SUMMIT_DAYS = 7;
// run.mjs --set names and their tasks.
export const SETS = { lessons: LESSON_TASKS, webqa: WEBQA_TASKS, browse: BROWSE_TASKS, 'browse-hard': BROWSE_HARD_TASKS, goal: GOAL_TASKS, act: ACT_TASKS, apply: APPLY_TASKS, security: SECURITY_TASKS };
const TASK = new Map(Object.values(SETS).flat().map((t) => [t.id, t]));
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const stamp = (f) => Number((f.match(/-(\d{13})\.json$/) || [])[1]) || 0;

// The commit a saved run ran on: the newest of the commits made before it started whose old-style
// fingerprint (impact.mjs legacy) is the one it saved. Returns its new-style fingerprint, or null.
// A commit's fingerprint under a split version, worked out once per run of this.
const byCommit = new Map();
const sources = new Map();
function prints(c, version) {
  const key = `${c}@${version}`;
  if (!byCommit.has(key)) {
    if (!sources.has(c)) sources.set(c, gitSource(c));
    const { owners, ...h } = impactHashes(sources.get(c), { version });
    byCommit.set(key, h);
  }
  return byCommit.get(key);
}
// The versions a saved fingerprint may have been made with: recorded since 2026-11-03; before that, one
// with glue was version 1 or 2 (runs on 2026-11-02 saved version 2 fingerprints without saying so).
const versionsOf = (saved) => (saved.version != null ? [saved.version] : saved.glue ? [2, 1] : [0]);
function backfill(file, saved, cache) {
  const hit = cache[file];
  if (hit === null) return null;
  if (hit?.version === IMPACT_VERSION) return hit.impact;
  let commit = hit?.commit || null;
  try {
    if (!commit) {
      const commits = execFileSync('git', ['-C', ROOT, 'log', '--format=%h', `--before=${new Date(stamp(file)).toISOString()}`, '-n', '15', 'master'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
      commit = commits.find((c) => versionsOf(saved).some((v) => { const h = prints(c, v); return h.core === saved.core && h.checks === saved.checks && (v < 1 || h.glue === saved.glue); })) || null;
    }
    cache[file] = commit ? { commit, version: IMPACT_VERSION, impact: prints(commit, IMPACT_VERSION) } : null;
  } catch { cache[file] = null; }
  return cache[file]?.impact || null;
}

// Every saved result for a known task, newest first: [{ file, at, result, then }]. `then` is the
// fingerprint of the code it ran on (saved, or backfilled), null when unknown.
export function savedResults({ dir = EVAL, cachePath = CACHE, writeCache = true } = {}) {
  const cache = readJson(cachePath) || {};
  const size = Object.keys(cache).length;
  const out = [];
  const files = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => stamp(f)).sort((a, b) => stamp(b) - stamp(a));
  for (const f of files) {
    const run = readJson(path.join(dir, f));
    const results = Array.isArray(run?.results) ? run.results : [];
    if (!results.some((r) => TASK.has(r.id))) continue;
    const saved = run.impact;
    const then = !saved?.core ? null : saved.version === IMPACT_VERSION ? saved : backfill(f, saved, cache);
    for (const r of results) if (TASK.has(r.id) && typeof r.pass === 'boolean' && !r.offline) out.push({ file: f, at: stamp(f), result: r, then });
  }
  // 2026-11-09: forecasts may backfill in memory without touching the running round's cache.
  if (writeCache && Object.keys(cache).length !== size) fs.writeFileSync(cachePath, JSON.stringify(cache, null, 1));
  return out;
}

// Valid attempts per task id, newest first, at most ATTEMPTS each.
export function validAttempts(saved, now = Date.now(), maxDays = MAX_AGE_DAYS) {
  const by = new Map();
  for (const s of saved) {
    const list = by.get(s.result.id) || [];
    // A task whose test changed (its `since`) counts only attempts made after the change.
    if (list.length >= ATTEMPTS || now - s.at > maxDays * 86400000 || (TASK.get(s.result.id).since && s.at < Date.parse(TASK.get(s.result.id).since))) continue;
    if (s.then && stillCounts(TASK.get(s.result.id), s.result, s.then)) list.push(s);
    by.set(s.result.id, list);
  }
  return by;
}

// The tasks of a set that need a run: those with fewer than ATTEMPTS valid attempts, fewest first.
export function plan(set, valid) {
  return (SETS[set] || []).map((t, i) => ({ t, i, n: (valid.get(t.id) || []).length })).filter((x) => x.n < ATTEMPTS).sort((a, b) => a.n - b.n || a.i - b.i).map((x) => x.t);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--set');
  const sets = i > 0 ? [process.argv[i + 1]] : Object.keys(SETS).filter((s) => s !== 'lessons');
  const valid = validAttempts(savedResults());
  for (const set of sets) {
    const tasks = SETS[set] || [];
    const need = plan(set, valid);
    const att = tasks.flatMap((t) => valid.get(t.id) || []);
    console.log(`${set}: ${att.filter((a) => a.result.pass).length}/${att.length} valid attempts passed; ${need.length} of ${tasks.length} tasks need a run${need.length ? `: ${need.map((t) => `${t.id} (${(valid.get(t.id) || []).length})`).join(', ')}` : ''}`);
  }
}
