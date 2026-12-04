// Release check: every taught lesson (taught.json) must have passed on exactly the agent code being
// released (codeHash: server, playbooks, knowledge). Run by the pre-push hook (scripts/hooks/pre-push)
// when a version tag is pushed, or by hand: node scripts/eval/guard.mjs. Exit code 1 lists what to run:
//   node scripts/eval/run.mjs --set lessons --label guard --only <ids>
// Results from several runs combine (each task's newest result on this code counts), so only what's
// stale or broken has to be re-run. Not counted: the improver's trial runs (they test a change it
// may undo) and tasks that ran with no internet. SKIP_LESSON_GUARD=1 skips it (say why in the
// release notes).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { travelAgentExe } from '../../server/travelagent.js';
import { LESSON_TASKS } from './lesson-tasks.mjs';
import { AGENT_DIRS, codeHash, evalRuns, loadTaught } from './taught.mjs';
import { impactHashes, stillCounts } from './impact.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
if (process.env.SKIP_LESSON_GUARD) { console.log('Lesson guard skipped (SKIP_LESSON_GUARD).'); process.exit(0); }
const code = codeHash();
let dirty = '';
try { dirty = execFileSync('git', ['status', '--porcelain', '--', ...AGENT_DIRS], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { /* not a git checkout */ }
const taught = loadTaught();
const tasks = new Map(LESSON_TASKS.map((t) => [t.id, t]));
const hasTravelAgent = (() => { try { return !!travelAgentExe({ fresh: true }); } catch { return false; } })();

// A result counts when it ran on exactly this code, or (impact.mjs) when the parts of the code that
// lesson depends on are unchanged since it ran: core, plus the tools it could use.
const newest = new Map();
let carried = 0;
for (const run of evalRuns()) {
  if (run.file.startsWith('improver-check')) continue;
  for (const r of run.results) {
    if (r.offline || newest.has(r.id)) continue;
    const task = tasks.get(r.id);
    const same = run.code === code;
    if (!same && !(task && stillCounts(task, r, run.impact))) continue;
    if (!same) carried++;
    newest.set(r.id, r);
  }
}
const stale = [];
const broken = [];
for (const id of Object.keys(taught)) {
  const task = tasks.get(id);
  if (!task) continue; // a removed lesson
  if ((task.needs || []).includes('travel_agent') && !hasTravelAgent) continue;
  const r = newest.get(id);
  if (!r) stale.push(id);
  else if (!r.pass) broken.push(id);
}
console.log(`Taught lessons: ${Object.keys(taught).length}. Agent code ${code} (core ${impactHashes().core}; ${carried} result(s) carried over from earlier code they don't depend on)${dirty ? ' (includes changes not committed yet: commit them before tagging)' : ''}.`);
// The quick tests first (unit.mjs, seconds): a failing one blocks the release whatever the lessons say.
const { runUnitTests } = await import('./unit.mjs');
const unit = await runUnitTests({ quiet: true });
if (unit.failed.length) {
  console.log(`Quick tests failing: ${unit.failed.map((f) => f.file).join(', ')}\n${unit.failed.map((f) => f.output).join('\n')}`);
  process.exit(1);
}
console.log(`Quick tests: all ${unit.passed} passed (${Math.round(unit.ms / 1000)}s).`);
if (!stale.length && !broken.length) { console.log('Every taught lesson passed on this code.'); process.exit(0); }
if (broken.length) console.log(`Failing now: ${broken.join(', ')}`);
if (stale.length) console.log(`Not run on this code: ${stale.length} (${stale.slice(0, 12).join(', ')}${stale.length > 12 ? ', ...' : ''})`);
console.log(`Run: node scripts/eval/run.mjs --set lessons --label guard --only ${[...broken, ...stale].join(',')}`);
process.exit(1);
