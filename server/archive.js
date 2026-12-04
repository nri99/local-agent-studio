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
