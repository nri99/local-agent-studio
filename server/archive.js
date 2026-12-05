// Old test-run agents out of data/agents.json (2026-11-20, the owner: "analyze the repo for bloat" -> "do it"). Of 751
// agents (72 MB), 663 were lesson and practice runs (55 MB) and 15 were scripts/ask.mjs runs; the server loaded them all
// and rewrote the whole file every second while any agent worked. At startup, such agents (an eval/practice workspace or
// name, or an ask.mjs "Claude: " name) that aren't working and weren't touched for a day move to
// data/agents-archive.jsonl, one per line: kept, never deleted, out of the way. Their results are already in data/eval.
import fs from 'node:fs';

export const isTestRun = (a) => /[\\/]workspaces[\\/](eval|practice)([\\/]|$)/i.test(a?.workspace || '') || /^(eval|practice:|claude:) /i.test(a?.name || '');

// { keep, archive }: test runs idle for a day go to the archive; everything else (and anything still running) stays.
export function splitForArchive(list, { now = Date.now(), idleMs = 86400000 } = {}) {
  const keep = [], archive = [];
  for (const a of list || []) {
    const idle = !a.activeRun && now - (a.updatedAt || a.createdAt || 0) > idleMs;
    (isTestRun(a) && idle && !a.parentId ? archive : keep).push(a);
  }
  return { keep, archive };
}

// Appends agents to the archive (one JSON line each); nothing is overwritten.
export function appendArchive(list, file) {
  if (!list.length) return 0;
  fs.appendFileSync(file, list.map((a) => JSON.stringify(a)).join('\n') + '\n');
  return list.length;
}

// A copy of a saved file the server couldn't fully load, made before its next save can overwrite it.
function keepCopy(file, now) {
  const copy = `${file}.unreadable-${new Date(now).toISOString().replace(/[:.]/g, '-')}`;
  try { fs.copyFileSync(file, copy); return copy; } catch { return null; }
}

// Loads data/agents.json at startup: { agents, archived, problem, copy }. When the file couldn't be read, or one saved
// agent couldn't be loaded, the server started with fewer agents (none, or only those before the bad one) and its next
// save overwrote the file with them: every other chat was lost. Now the file is copied aside first (`copy`), and one bad
// agent doesn't drop the ones after it.
export function loadAgents(file, make, { archiveFile, now = Date.now() } = {}) {
  let list;
  try { list = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return { agents: [], archived: 0, problem: null, copy: null };
    return { agents: [], archived: 0, problem: `couldn't read the file (${String(e.message).split('\n')[0]})`, copy: keepCopy(file, now) };
  }
  if (!Array.isArray(list)) return { agents: [], archived: 0, problem: 'the file is not a list of agents', copy: keepCopy(file, now) };
  let { keep, archive } = splitForArchive(list, { now });
  let archived = 0;
  try { archived = archiveFile ? appendArchive(archive, archiveFile) : 0; } catch { /* the archive can't be written: keep them loaded */ }
  if (!archived) { keep = [...keep, ...archive]; }
  const agents = [], bad = [];
  for (const d of keep) {
    try { agents.push(make(d)); } catch (e) { bad.push(`${d?.name || d?.id || 'unnamed'}: ${String(e?.message || e).split('\n')[0].slice(0, 100)}`); }
  }
  if (!bad.length) return { agents, archived, problem: null, copy: null };
  return { agents, archived, problem: `${bad.length} saved agent${bad.length > 1 ? 's' : ''} couldn't be loaded (${bad.slice(0, 3).join('; ')})`, copy: keepCopy(file, now) };
}
