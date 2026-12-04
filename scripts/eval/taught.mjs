// What the agents have been taught: every graded lesson task that has passed at least once
// (scripts/eval/taught.json, shipped with the code). Once taught, a task must keep passing: a failure
// is retried once (the 9B model varies run to run), and a second failure is a regression that the
// test run, the weekly self-test, the improver and the release check (guard.mjs) all treat as broken.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = path.join(ROOT, 'scripts', 'eval', 'taught.json');

// { id: { since: 'YYYY-MM-DD', passes: n, lastPass: 'YYYY-MM-DD', regressions: n } }
export function loadTaught() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; }
}
export function saveTaught(t) {
  fs.writeFileSync(FILE, `${JSON.stringify(Object.fromEntries(Object.entries(t).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))), null, 1)}\n`);
}
export const isTaught = (id) => !!loadTaught()[id];

// Records one graded result. Only lesson tasks count; returns the updated entry.
export function recordResult(id, pass, regression = false) {
  const t = loadTaught();
  const day = new Date().toISOString().slice(0, 10);
  if (pass) {
    const e = t[id] || { since: day, passes: 0, regressions: 0 };
    e.passes++;
    e.lastPass = day;
    t[id] = e;
  } else if (regression && t[id]) t[id].regressions = (t[id].regressions || 0) + 1;
  saveTaught(t);
  return t[id];
}

// Result files in data/eval, newest first: [{ file, at, results }].
export function evalRuns() {
  const dir = path.join(ROOT, 'data', 'eval');
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /-\d{13}\.json$/.test(f)); } catch { return []; }
  return files.map((f) => {
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return { file: f, at: Number(f.match(/-(\d{13})\.json$/)[1]), code: j.code || '', impact: j.impact || null, results: j.results || [] }; } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.at - a.at);
}

// A fingerprint of what decides how agents behave (server code, playbooks, shipped knowledge). Each
// result file records it, and the release check counts only results from the same code, whatever
// was committed when. Learned data (data/) is left out: agents add to it all the time, and the weekly
// self-test covers what it changes.
export const AGENT_DIRS = ['server', 'playbooks', 'knowledge'];
export function codeHash() {
  const h = crypto.createHash('sha1');
  const walk = (rel) => {
    const abs = path.join(ROOT, rel);
    let entries = [];
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r);
      else if (/\.(js|mjs|cjs|md|json|txt)$/i.test(e.name)) h.update(`${r}\n`).update(fs.readFileSync(path.join(ROOT, r), 'utf8').replace(/\r\n/g, '\n'));
    }
  };
  AGENT_DIRS.forEach(walk);
  return h.digest('hex').slice(0, 12);
}
