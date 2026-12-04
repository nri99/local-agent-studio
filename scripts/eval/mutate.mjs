// Are the tests any good? Plants small bugs in Agent Studio's code one at a time (a flipped comparison,
// && for ||, some for every, true for false), runs the tests that cover that file, and puts the code
// back. A planted bug no test notices marks a weak test; the share caught is the tests' strength,
// tracked in INTELLIGENCE.md. The user asked how they can know the tests aren't flawed (2026-10-24):
// this measures it instead of trusting them.
//   node scripts/eval/mutate.mjs [--per 8] [--only jobs.js,stays.js]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MUTATION_FILE = path.join(ROOT, 'data', 'mutation.json');
const MUTATIONS = [
  [/ === /, ' !== '], [/ !== /, ' === '], [/ >= /, ' > '], [/ <= /, ' < '], [/ > /, ' >= '], [/ < (?![<=])/, ' <= '],
  [/ && /, ' || '], [/ \|\| /, ' && '], [/\.some\(/, '.every('], [/\.every\(/, '.some('], [/\btrue\b/, 'false'], [/\bfalse\b/, 'true'],
];

// The test files that import a module (by its file name), so each planted bug runs only those.
function testsFor(file) {
  const name = path.basename(file);
  return fs.readdirSync(path.join(ROOT, 'scripts')).filter((f) => f.endsWith('-test.mjs') && fs.readFileSync(path.join(ROOT, 'scripts', f), 'utf8').includes(`server/${name}`));
}

// Did this test fail? Only when it reports a failed check (or crashed before finishing its checks): a
// test that passed and then crashed while exiting (Windows, open network handle) didn't fail.
function testFails(t) {
  const r = spawnSync(process.execPath, [path.join('scripts', t)], { cwd: ROOT, timeout: 120000, encoding: 'utf8' });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  return /^FAIL /m.test(out) || /check\(s\) failed/.test(out) || (r.status !== 0 && !/all checks passed/.test(out));
}

// Spread-out lines a mutation applies to (not comments, not imports, not strings-only lines).
export function candidates(src, per) {
  const lines = src.split('\n');
  const all = [];
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');
    if (/^\s*(import|export \{|\*|\/\/)/.test(line) || !code.trim()) return;
    for (const [re, to] of MUTATIONS) if (re.test(code)) { all.push({ line: i, re, to }); break; }
  });
  if (all.length <= per) return all;
  return Array.from({ length: per }, (_, k) => all[Math.floor((k + 0.5) * all.length / per)]);
}

export function runMutations({ only = [], per = 8 } = {}) {
  // Never while the autopilot tests: a planted bug in a file Agent Studio loads during a lesson run
  // would be graded as the real code (it overlapped once, 2026-10-24).
  try {
    const ap = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'autopilot.json'), 'utf8'));
    if (ap.phase === 'testing' && ap.pid) { process.kill(ap.pid, 0); throw new Error('the autopilot is testing right now; run this when it is idle'); }
  } catch (e) { if (/autopilot is testing/.test(e.message)) throw e; }
  const files = fs.readdirSync(path.join(ROOT, 'server')).filter((f) => f.endsWith('.js') && (!only.length || only.includes(f)));
  const report = [];
  const skippedFiles = [];
  for (const f of files) {
    const tests = testsFor(f);
    if (!tests.length) continue;
    // The tests must pass on the real code first: one that already fails makes every planted bug look
    // caught (gaming.js scored a false 100% that way, 2026-10-24).
    const broken = tests.filter(testFails);
    if (broken.length) { skippedFiles.push(`${f} (${broken.join(', ')} fail on the real code)`); console.log(`SKIPPED ${f}: ${broken.join(', ')} already fail without a planted bug`); continue; }
    const file = path.join(ROOT, 'server', f);
    const original = fs.readFileSync(file, 'utf8');
    const backup = `${file}.mutation-backup`;
    fs.writeFileSync(backup, original); // put back by hand if this is ever killed mid-run
    try {
      for (const m of candidates(original, per)) {
        const lines = original.split('\n');
        const before = lines[m.line];
        lines[m.line] = before.replace(m.re, m.to);
        if (lines[m.line] === before) continue;
        fs.writeFileSync(file, lines.join('\n'));
        const caught = tests.some(testFails);
        report.push({ file: f, line: m.line + 1, change: `${m.re.source.replace(/\\/g, '').trim()} -> ${m.to.trim()}`, code: before.trim().slice(0, 140), caught });
        console.log(`${caught ? 'caught ' : 'MISSED '} ${f}:${m.line + 1}  ${before.trim().slice(0, 90)}`);
      }
    } finally {
      fs.writeFileSync(file, original);
      fs.rmSync(backup, { force: true });
    }
  }
  const caught = report.filter((r) => r.caught).length;
  const run = { at: new Date().toISOString(), planted: report.length, caught, missed: report.filter((r) => !r.caught), skippedFiles };
  let history = [];
  try { history = JSON.parse(fs.readFileSync(MUTATION_FILE, 'utf8')); } catch { /* first run */ }
  if (!only.length) fs.writeFileSync(MUTATION_FILE, JSON.stringify([...history, run].slice(-30), null, 1));
  return run;
}

// The latest full run for INTELLIGENCE.md: { at, planted, caught }.
export function latestMutation() {
  try { const r = JSON.parse(fs.readFileSync(MUTATION_FILE, 'utf8')).at(-1); return r && { at: r.at.slice(0, 10), planted: r.planted, caught: r.caught }; } catch { return null; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const run = runMutations({ only: String(arg('--only') || '').split(',').filter(Boolean), per: Number(arg('--per')) || 8 });
  console.log(`\nTests caught ${run.caught} of ${run.planted} planted bugs (${run.planted ? Math.round((100 * run.caught) / run.planted) : 0}%). Missed ones are listed above as MISSED: each needs a test that would notice it.`);
  process.exit(0);
}
