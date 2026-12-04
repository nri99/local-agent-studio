// projectnotes.js: the coder sees a project's AGENTS.md / CLAUDE.md the first time it touches the project (2026-11-16).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gitDiffStat, projectNotes } from '../server/projectnotes.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'projnotes-'));
try {
  const repo = path.join(tmp, 'repo'), sub = path.join(repo, 'src', 'lib');
  fs.mkdirSync(sub, { recursive: true }); fs.mkdirSync(path.join(repo, '.git'));
  fs.writeFileSync(path.join(repo, 'AGENTS.md'), 'Run npm test before finishing.');
  fs.writeFileSync(path.join(repo, 'src', 'CLAUDE.md'), 'src uses tabs.');
  fs.writeFileSync(path.join(tmp, 'AGENTS.md'), 'OUTSIDE THE REPO');
  fs.writeFileSync(path.join(sub, 'a.js'), 'x');
  const seen = new Set();
  const first = await projectNotes(path.join(sub, 'a.js'), seen);
  check('a file deep in a repo shows the repo and folder instructions', /npm test/.test(first) && /uses tabs/.test(first), first);
  check('the nearest folder comes first', first.indexOf('uses tabs') < first.indexOf('npm test'));
  check('the walk stops at the repository root', !/OUTSIDE THE REPO/.test(first));
  check('each file is shown once per task', (await projectNotes(path.join(sub, 'a.js'), seen)) === '');
  check('a folder with no instructions shows nothing', (await projectNotes(path.join(os.tmpdir(), 'nope-' + Date.now()), new Set(), { maxLevels: 1 })) === '');
  fs.writeFileSync(path.join(repo, 'AGENTS.md'), 'y'.repeat(5000));
  check('a long file is cut with a pointer to the rest', /cut; read the file/.test(await projectNotes(repo, new Set())));

  // A real repository: branch, uncommitted changes and recent commits, once per task.
  const real = path.join(tmp, 'real');
  fs.mkdirSync(real);
  const g = (...a) => execFileSync('git', a, { cwd: real, stdio: 'ignore' });
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 'test@example.com'); g('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(real, 'a.js'), 'x'); fs.writeFileSync(path.join(real, 'package.json'), JSON.stringify({ scripts: { test: 'node test.mjs', lint: 'eslint .' } })); g('add', '.'); g('commit', '-q', '-m', 'first commit');
  fs.writeFileSync(path.join(real, 'a.js'), 'changed'); fs.writeFileSync(path.join(real, 'new.js'), 'y');
  const rs = new Set();
  const gitNote = await projectNotes(path.join(real, 'a.js'), rs);
  check('a git repository shows its branch, changes and recent commits', /branch main/.test(gitNote) && /2 uncommitted changes/.test(gitNote) && /M a\.js/.test(gitNote) && /\?\? new\.js/.test(gitNote) && /first commit/.test(gitNote), gitNote);
  check('the repo map shows directory files and detected verify commands', /REPO MAP/.test(gitNote) && /a\.js/.test(gitNote) && /npm test \(node test\.mjs\)/.test(gitNote) && /npm run lint \(eslint \.\)/.test(gitNote), gitNote);
  const nt = path.join(tmp, 'nodetest');
  fs.mkdirSync(nt);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: nt, stdio: 'ignore' });
  fs.writeFileSync(path.join(nt, 'package.json'), JSON.stringify({ scripts: { test: 'node --test tests/*.test.js' } }));
  const ntNote = await projectNotes(nt, new Set());
  check('node --test emits Targeted test command', /Targeted test: node --test <file>/.test(ntNote), ntNote);
  const second = await projectNotes(path.join(real, 'a.js'), rs);
  check('the git summary and repo map are shown once per task', !second.includes('GIT (') && !second.includes('REPO MAP'));
  const statDirty = await gitDiffStat(real);
  check('gitDiffStat reports uncommitted changes on a dirty repo and skips non-git dirs', /M a\.js/.test(statDirty) && /\?\? new\.js/.test(statDirty) && (await gitDiffStat(tmp)) === '', statDirty);
  // A task folder inside Agent Studio's own repo (workspaces/...) never gets Agent Studio's CLAUDE.md or git state.
  const ws = path.join(fileURLToPath(new URL('../workspaces', import.meta.url)), `projnotes-test-${process.pid}`);
  fs.mkdirSync(ws, { recursive: true });
  try { check('a task folder under workspaces/ gets nothing from Agent Studio itself', (await projectNotes(ws, new Set())) === ''); }
  finally { fs.rmSync(ws, { recursive: true, force: true }); }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
