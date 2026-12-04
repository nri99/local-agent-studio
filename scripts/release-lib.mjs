// Frozen releases: what the user runs is exactly the code that passed every taught lesson.
// scripts/release.mjs installs a git tag into %USERPROFILE%\AgentStudio\releases\<tag> after the
// release check (scripts/eval/guard.mjs) passes there, and records every code file's hash in
// RELEASE.json. run-forever.ps1 asks `release.mjs check` which version to start (current.json),
// so the checks below run from the dev folder's launcher and protect any installed version.
// The code (server, public, scripts, package files) is frozen; the user's data, workspaces, the
// engine and the learned playbooks and knowledge live in the dev folder and are shared by every
// version (junctions), so switching versions loses nothing. Learned knowledge has its own checks
// (the improver keeps a change only if no taught lesson breaks).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HOME = path.join(os.homedir(), 'AgentStudio');
export const RELEASES = path.join(HOME, 'releases');
export const CURRENT = path.join(HOME, 'current.json');
export const FROZEN = ['server', 'public', 'scripts', 'package.json', 'package-lock.json'];
// Files inside frozen folders that Agent Studio writes while running.
const WRITABLE = new Set(['scripts/eval/taught.json']);
// Shared with the dev folder (directory junctions).
export const SHARED = ['data', 'workspaces', 'engine', 'models', 'playbooks', 'knowledge'];

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// { "server/agent.js": "<sha256>", ... } for every frozen file under dir.
export function manifestFor(dir) {
  const files = {};
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    let st;
    try { st = fs.lstatSync(abs); } catch { return; }
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) { for (const e of fs.readdirSync(abs).sort()) walk(rel ? `${rel}/${e}` : e); return; }
    if (!WRITABLE.has(rel)) files[rel] = sha(abs);
  };
  for (const f of FROZEN) walk(f);
  return files;
}

export function readRelease(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'RELEASE.json'), 'utf8')); } catch { return null; }
}

// { ok, version, changed, missing, added } — ok when every frozen file is exactly as installed.
export function verify(dir) {
  const rel = readRelease(dir);
  if (!rel) return { ok: false, reason: 'no RELEASE.json' };
  const now = manifestFor(dir);
  const changed = Object.keys(rel.files).filter((f) => now[f] && now[f] !== rel.files[f]);
  const missing = Object.keys(rel.files).filter((f) => !now[f]);
  const added = Object.keys(now).filter((f) => !rel.files[f]);
  return { ok: !changed.length && !missing.length && !added.length, version: rel.version, changed, missing, added };
}

export function loadCurrent() {
  try { return JSON.parse(fs.readFileSync(CURRENT, 'utf8')); } catch { return null; }
}
export function saveCurrent(c) {
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(CURRENT, `${JSON.stringify({ ...c, at: new Date().toISOString() }, null, 1)}\n`);
}

// At startup: a release whose code was changed after it was installed doesn't run. Agent Studio
// switches to the previous release (if that one still verifies), or the dev folder, and exits so
// run-forever starts that one. Returns null when this is fine to run.
export function startupCheck(root) {
  if (!readRelease(root)) return null; // the dev folder
  const v = verify(root);
  if (v.ok) return null;
  const cur = loadCurrent() || {};
  const prev = cur.previous && readRelease(cur.previous.path) && verify(cur.previous.path).ok ? cur.previous : null;
  const devPath = cur.dev || null;
  const why = v.reason || [...v.changed.map((f) => `changed ${f}`), ...v.missing.map((f) => `missing ${f}`), ...v.added.map((f) => `added ${f}`)].slice(0, 8).join(', ');
  saveCurrent({ ...(prev || { version: 'dev', path: devPath }), previous: null, dev: devPath, refused: { version: v.version, why } });
  return { refused: v.version, why, next: prev?.version || 'dev' };
}

// After a weekly self-test (data/selftest.json, newer than the switch to this version) that found
// regressions in a release: switch back to the previous release once (not again if this version is
// itself a rollback). Returns { from, to, regressions } or null.
export function rollBackIfRegressed(devRoot) {
  const cur = loadCurrent();
  if (!cur || cur.version === 'dev' || cur.rolledBackFrom || !cur.previous) return null;
  const file = path.join(devRoot, 'data', 'selftest.json');
  let s;
  try { if (fs.statSync(file).mtimeMs <= Date.parse(cur.at)) return null; s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  const run = s.runs?.[0];
  if (!run?.regressions?.length || !readRelease(cur.previous.path) || !verify(cur.previous.path).ok) return null;
  saveCurrent({ ...cur.previous, previous: null, dev: cur.dev, rolledBackFrom: { version: cur.version, regressions: run.regressions, date: run.date } });
  return { from: cur.version, to: cur.previous.version, regressions: run.regressions };
}
