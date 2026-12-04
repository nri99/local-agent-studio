// Old test-run agents move out of agents.json at startup (archive.js): only lesson, practice and ask.mjs runs that are
// idle and a day old; the owner's agents and anything still running stay. The archive only grows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { splitForArchive, appendArchive, isTestRun } from '../server/archive.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const now = Date.parse('2026-11-20T12:00:00Z');
const old = now - 3 * 86400000, recent = now - 3600000;
const list = [
  { id: '1', name: 'eval l1-tip', workspace: 'C:\\as\\workspaces\\eval\\run1\\l1-tip', updatedAt: old },
  { id: '2', name: 'Practice: groceries', workspace: 'C:\\as\\workspaces\\practice\\p1', updatedAt: old },
  { id: '3', name: 'Claude: What are the best-rated PC games on sale', workspace: 'C:\\as\\workspaces\\claude', updatedAt: old },
  { id: '4', name: 'Travel agent', workspace: 'C:\\as\\workspaces\\travel-agent', updatedAt: old },
  { id: '5', name: 'eval l2-loan', workspace: 'C:\\as\\workspaces\\eval\\run2\\l2-loan', updatedAt: recent },
  { id: '6', name: 'eval l3-bill', workspace: 'C:\\as\\workspaces\\eval\\run2\\l3-bill', updatedAt: old, activeRun: { startedAt: old } },
  { id: '7', name: 'Researcher', workspace: 'C:\\as\\workspaces\\eval-notes', updatedAt: old },
];
const { keep, archive } = splitForArchive(list, { now });
check('old idle lesson, practice and ask.mjs runs are archived', JSON.stringify(archive.map((a) => a.id)) === '["1","2","3"]', JSON.stringify(archive.map((a) => a.id)));
check('the owner\'s agents stay, even old ones and one whose folder starts with "eval"', keep.some((a) => a.id === '4') && keep.some((a) => a.id === '7'));
check('a test run from the last day, or one still running, stays', keep.some((a) => a.id === '5') && keep.some((a) => a.id === '6'));
check('isTestRun: by workspace or name, any case', isTestRun({ name: 'PRACTICE: x' }) && isTestRun({ workspace: '/home/u/as/workspaces/eval/x' }) && !isTestRun({ name: 'Evaluate my resume' }));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-'));
const file = path.join(tmp, 'agents-archive.jsonl');
appendArchive(archive.slice(0, 2), file);
appendArchive(archive.slice(2), file);
const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
check('the archive keeps every moved agent, appended (never overwritten)', lines.length === 3 && lines.map((a) => a.id).join() === '1,2,3');
check('nothing to move: nothing written', appendArchive([], path.join(tmp, 'none.jsonl')) === 0 && !fs.existsSync(path.join(tmp, 'none.jsonl')));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
