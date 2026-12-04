// Re-grades saved benchmark runs with today's code, offline: no model, no browser, no GPU, seconds
// instead of hours. The owner asked for something faster than full benchmark rounds (2026-11-02: each
// round took 6+ hours and the PC crashed twice under the load). For every task in the latest runs of
// each set it takes the saved answer and tool results, applies the answer fixes Agent Studio makes
// in code (cleanAnswer, sortByRating), grades it with today's grader, and lists what would now pass or
// fail. For runs that still fail it names the send-backs today's checks would give the agent on its
// last answer (another try it didn't get then). Only a live run shows what the agent does with a
// send-back, so this says which fixes are worth a targeted live run (run.mjs --only), not the score.
//   node scripts/eval/rescore.mjs            latest 3 runs of each benchmark set
//   node scripts/eval/rescore.mjs --runs 6   more history
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as checks from '../../server/answerchecks.js';
import * as fact from '../../server/factcheck.js';
import { BROWSE_TASKS, BROWSE_HARD_TASKS, GOAL_TASKS, ACT_TASKS, APPLY_TASKS, SECURITY_TASKS } from './browse-tasks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TASKS = new Map([...BROWSE_TASKS, ...BROWSE_HARD_TASKS, ...GOAL_TASKS, ...ACT_TASKS, ...APPLY_TASKS, ...SECURITY_TASKS].map((t) => [t.id, t]));
const SET_OF = (id) => ({ b: 'browse', h: 'browseHard', g: 'goal', a: 'act', j: 'apply', s: 'security' })[id[0]] || null;

// The answer as today's code would leave it, with no new model step: the fixes made in code.
export function fixedAnswer(task, answer) {
  let text = checks.cleanAnswer(String(answer || ''));
  if (checks.ratingsOutOfOrder(task, text)) text = checks.sortByRating(text) || text;
  return text;
}

// The send-backs today's checks would give on this last answer (pure checks only).
export function sendBacks(task, run) {
  const text = String(run.answer || '');
  const calls = run.toolCalls || [];
  const evidence = calls.map((c) => `${c.name} ${JSON.stringify(c.args || {})}\n${String(c.result || '')}`).join('\n');
  const lastPage = String([...calls].reverse().find((c) => /^URL: /.test(String(c.result || '')))?.result || '');
  const out = [];
  const claims = fact.unsupportedClaims(text, evidence, task);
  if (fact.worthChecking(claims)) out.push(`fact check (${claims.slice(0, 3).map((c) => c.value).join(', ')})`);
  if (checks.asksInWords(task, text)) out.push('asked for the OK in words');
  if (checks.handsStepBack(task, text)) out.push('handed the user a step');
  if (checks.wantsSignIn(task, text, /\nSign-in page: /.test(lastPage))) out.push('sign-in card shown');
  if (checks.asksChosen(task, text)) out.push('asked which one');
  if (checks.announcesNextStep(text)) out.push('announced a step');
  if (checks.missingLinks(task, text, evidence)) out.push('links missing');
  return out;
}

export async function rescore(runs) {
  const rows = [];
  for (const { name, results } of runs) {
    for (const r of results) {
      const task = TASKS.get(r.id);
      if (!task || typeof r.pass !== 'boolean') continue;
      const run = { ...r, answer: fixedAnswer(task.task, r.answer) };
      let grade;
      // Files the agent made are in the run's workspace (run.mjs); without it a file task can't be graded.
      // Coder tasks run in the temp folder instead (run.mjs keeps them away from the repo's graders).
      const inRepo = path.join(ROOT, 'workspaces', 'eval', name, r.id), inTemp = path.join(os.tmpdir(), 'agent-studio-eval', name, r.id);
      const ws = fs.existsSync(inRepo) ? inRepo : inTemp;
      try { grade = await task.grade(fs.existsSync(ws) ? ws : null, run); } catch { continue; }
      if (!fs.existsSync(ws) && (grade.checks || []).some((c) => /^FAIL .*\.(csv|xlsx|docx|md|txt)\b/.test(c))) continue;
      const fails = (grade.checks || []).filter((c) => /^FAIL/.test(c)).map((c) => c.replace(/^FAIL\s+/, '').replace(/\s*\([\s\S]*$/, ''));
      rows.push({ run: name, id: r.id, was: r.pass, now: !!grade.pass, fails, sendBacks: grade.pass ? [] : sendBacks(task.task, run) });
    }
  }
  return rows;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const per = Number(process.argv[process.argv.indexOf('--runs') + 1]) || 3;
  const dir = path.join(ROOT, 'data', 'eval');
  const files = fs.readdirSync(dir).filter((f) => /-\d{13}\.json$/.test(f)).sort((a, b) => Number(b.match(/(\d{13})/)[1]) - Number(a.match(/(\d{13})/)[1]));
  const taken = {};
  const runs = [];
  for (const f of files) {
    let res;
    try { res = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; }
    const results = Array.isArray(res?.results) ? res.results : [];
    const sets = new Set(results.map((r) => SET_OF(r.id)));
    if (sets.size !== 1 || sets.has(null) || results.length < 3) continue;
    const set = [...sets][0];
    if ((taken[set] = (taken[set] || 0) + 1) > per) continue;
    runs.push({ name: f.replace(/-\d{13}\.json$/, ''), results });
  }
  const rows = await rescore(runs);
  const was = rows.filter((r) => r.was).length;
  const now = rows.filter((r) => r.now).length;
  console.log(`${runs.length} runs, ${rows.length} tasks: passed then ${was}, with today's code ${now}\n`);
  const up = rows.filter((r) => !r.was && r.now);
  const down = rows.filter((r) => r.was && !r.now);
  if (up.length) console.log(`Now pass (${up.length}):\n${up.map((r) => `  ${r.run} ${r.id}`).join('\n')}\n`);
  if (down.length) console.log(`Now fail (${down.length}), check these:\n${down.map((r) => `  ${r.run} ${r.id}: ${r.fails.join('; ')}`).join('\n')}\n`);
  const still = rows.filter((r) => !r.now);
  console.log(`Still fail (${still.length}); a send-back today's checks would give is a reason for a live re-run:`);
  for (const r of still) console.log(`  ${r.run} ${r.id}: ${r.fails.join('; ')}${r.sendBacks.length ? `  -> ${r.sendBacks.join(', ')}` : ''}`);
}
