// Unit & integration tests for the 4 frontier Coder upgrades:
// 1. CLOUD_CODER_CTX (128K) & adaptive cloud Coder read_file chunking (<= 24K chars, preserving local < 10K)
// 2. Cross-repo symbol definitions, references & workspaceDiagnostics (server/codeintel.js + search_files modes)
// 3. Git-worktree isolation for parallel editing delegates (server/worktree.js + Agent.allParallelSafe / delegate)
// 4. Coder CLI UX: @file + /slash tab-completion, @file prompt expansion, color diff, git checkpoints & rewind.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent, CLOUD_CODER_CTX, CLOUD_CTX, isIsolatedDelegate } from '../server/agent.js';
import { findSymbolDefinitions, findSymbolReferences, workspaceDiagnostics } from '../server/codeintel.js';
import { createTools } from '../server/tools.js';
import { applyWorktreeToWorkspace, createIsolatedWorktree, removeWorktree } from '../server/worktree.js';
import { completeCliInput, createCheckpoint, expandAtFiles, formatColorDiff, listCheckpoints, rewindCheckpoint } from './coder-cli.mjs';

let failed = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${info})`}`);
  if (!ok) failed++;
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coder-frontier-'));
try {
  // === Gap 1: Cloud 128K context & larger read_file chunking ===
  check('CLOUD_CTX stays 64000 for general/token-saving compatibility and CLOUD_CODER_CTX is 128000',
    CLOUD_CTX === 64000 && CLOUD_CODER_CTX === 128000, `${CLOUD_CTX} / ${CLOUD_CODER_CTX}`);

  const rws = path.join(tmp, 'gap1');
  fs.mkdirSync(rws, { recursive: true });
  const bigCode = Array.from({ length: 420 }, (_, i) => `export function fn_${i}(x) { return x + ${i} + "${'a'.repeat(40)}"; }`).join('\n');
  fs.writeFileSync(path.join(rws, 'big.js'), bigCode);

  const localTools = createTools({ workspace: rws, role: 'coder', model: 'Qwen3.5-9B-IQ4_XS', messages: [], browser: { page: null }, currentRequest: () => '', recordFileChange: () => {} });
  const cloudTools = createTools({ workspace: rws, role: 'coder', model: 'cloud:anthropic/claude-sonnet', messages: [], browser: { page: null }, currentRequest: () => '', recordFileChange: () => {} });

  const localRead = await localTools.read_file.run({ path: 'big.js' });
  const cloudRead = await cloudTools.read_file.run({ path: 'big.js' });
  check('local coder read_file stays compact (~9K char cap)',
    localRead.length < 11000 && /use start_line=/.test(localRead), `len=${localRead.length}`);
  check('cloud coder read_file returns wider 20K+ chunk in fewer calls',
    cloudRead.length > 18000 && cloudRead.length < 28000 && cloudRead.length > localRead.length * 1.8, `cloud=${cloudRead.length}, local=${localRead.length}`);

  // === Gap 2: Cross-repo symbol definitions, references & diagnostics ===
  const symWs = path.join(tmp, 'gap2');
  fs.mkdirSync(path.join(symWs, 'src'), { recursive: true });
  fs.mkdirSync(path.join(symWs, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(symWs, 'src', 'billing.js'), [
    'export function computeTax(amountCents, rate) {',
    '  return Math.round(amountCents * rate);',
    '}',
    'export class InvoiceBuilder {}',
  ].join('\n'));
  fs.writeFileSync(path.join(symWs, 'src', 'app.ts'), [
    'import { computeTax } from "./billing.js";',
    'export interface LineItem { cents: number; }',
    'export const calcLine = (item: LineItem) => computeTax(item.cents, 0.08);',
  ].join('\n'));
  fs.writeFileSync(path.join(symWs, 'src', 'lib.py'), 'def format_receipt(total):\n    return f"${total}"\nclass Receipt:\n    pass\n');
  fs.writeFileSync(path.join(symWs, 'src', 'engine.rs'), 'pub fn tick_world(dt: f32) -> f32 { dt }\npub struct WorldState {}\n');
  fs.writeFileSync(path.join(symWs, 'src', 'server.go'), 'package main\nfunc StartServer() {}\ntype Config struct{}\n');
  fs.writeFileSync(path.join(symWs, 'tests', 'billing.test.js'), [
    '// computeTax comment should be ignored by findSymbolReferences',
    'import { computeTax } from "../src/billing.js";',
    'const res = computeTax(1000, 0.1);',
  ].join('\n'));

  const defsOut = findSymbolDefinitions(symWs, '');
  check('findSymbolDefinitions discovers JS/TS/Python/Rust/Go symbols',
    defsOut.includes('computeTax') && defsOut.includes('InvoiceBuilder') && defsOut.includes('LineItem')
    && defsOut.includes('calcLine') && defsOut.includes('format_receipt')
    && defsOut.includes('tick_world') && defsOut.includes('StartServer'), defsOut);

  const refsOut = findSymbolReferences(symWs, 'computeTax');
  check('findSymbolReferences separates Definitions, Imports, and Usages and skips comments',
    refsOut.includes('Definitions:\n  src/billing.js:1')
    && refsOut.includes('Imports:\n') && refsOut.includes('src/app.ts:1') && refsOut.includes('tests/billing.test.js:2')
    && refsOut.includes('Usages:\n') && refsOut.includes('src/app.ts:3') && refsOut.includes('tests/billing.test.js:3')
    && !refsOut.includes('comment should be ignored'), refsOut);

  const symTool = await localTools.search_files.run({ mode: 'symbols', query: 'Invoice', path: symWs });
  const refTool = await localTools.search_files.run({ mode: 'references', query: 'computeTax', path: symWs });
  check('search_files routes symbols & references modes cleanly',
    symTool.includes('InvoiceBuilder') && refTool.includes('SYMBOL REFERENCES for "computeTax"'), `${symTool}\n${refTool}`);

  const okDiag = await workspaceDiagnostics(symWs);
  check('workspaceDiagnostics reports clean JS workspace as ok', okDiag.ok === true, JSON.stringify(okDiag));
  fs.writeFileSync(path.join(symWs, 'src', 'broken.js'), 'function bad( {');
  const badDiag = await workspaceDiagnostics(symWs);
  check('workspaceDiagnostics catches syntax error in JS workspace',
    badDiag.ok === false && badDiag.diagnostics.some((d) => d.file.endsWith('broken.js')), JSON.stringify(badDiag));

  // === Gap 3: Git-worktree isolation for parallel editing delegates ===
  const wtRepo = path.join(tmp, 'gap3-git');
  fs.mkdirSync(path.join(wtRepo, 'src'), { recursive: true });
  const g = (...a) => execFileSync('git', a, { cwd: wtRepo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'test@example.com');
  g('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(wtRepo, 'src', 'a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(wtRepo, 'src', 'b.js'), 'export const b = 1;\n');
  g('add', '.');
  g('commit', '-q', '-m', 'init');

  const wt1 = await createIsolatedWorktree(wtRepo, 'worker-a');
  const wt2 = await createIsolatedWorktree(wtRepo, 'worker-b');
  try {
    fs.writeFileSync(path.join(wt1.wtRoot, 'src', 'a.js'), 'export const a = 42;\n');
    fs.writeFileSync(path.join(wt1.wtRoot, 'src', 'added1.js'), 'export const added1 = true;\n');
    fs.writeFileSync(path.join(wt2.wtRoot, 'src', 'b.js'), 'export const b = 99;\n');

    const m1 = await applyWorktreeToWorkspace(wt1.wtRoot, wt1.repoRoot);
    const m2 = await applyWorktreeToWorkspace(wt2.wtRoot, wt2.repoRoot);
    check('two isolated worktrees editing distinct files merge cleanly into parent repo',
      m1.conflicts.length === 0 && m2.conflicts.length === 0
      && fs.readFileSync(path.join(wtRepo, 'src', 'a.js'), 'utf8').includes('42')
      && fs.readFileSync(path.join(wtRepo, 'src', 'added1.js'), 'utf8').includes('added1')
      && fs.readFileSync(path.join(wtRepo, 'src', 'b.js'), 'utf8').includes('99'),
      JSON.stringify({ m1, m2 }));
  } finally {
    await removeWorktree(wt1.repoRoot, wt1.wtRoot);
    await removeWorktree(wt2.repoRoot, wt2.wtRoot);
  }
  check('removeWorktree deletes ephemeral directories cleanly',
    !fs.existsSync(wt1.wtRoot) && !fs.existsSync(wt2.wtRoot));

  // Conflict detection on same file/line
  const wtC = await createIsolatedWorktree(wtRepo, 'conflict');
  try {
    // wtC was branched from main (a = 1), while parent currently has uncommitted a = 42
    fs.writeFileSync(path.join(wtC.wtRoot, 'src', 'a.js'), 'export const a = 777;\n');
    const mc = await applyWorktreeToWorkspace(wtC.wtRoot, wtC.repoRoot);
    check('conflicting worktree change is flagged without overwriting parent workspace',
      mc.conflicts.length > 0 && fs.readFileSync(path.join(wtRepo, 'src', 'a.js'), 'utf8').includes('42'),
      JSON.stringify(mc));
  } finally {
    await removeWorktree(wtC.repoRoot, wtC.wtRoot);
  }

  // Parallel delegate allowance when isolate: true
  const dummyTool = { approval: () => null };
  const fakeParent = { tools: { delegate: dummyTool } };
  const isoA = { function: { name: 'delegate', arguments: { task: 'Edit src/a.js to add helpers', role: 'coder', isolate: true } } };
  const isoB = { function: { name: 'delegate', arguments: { task: 'Edit src/b.js to add helpers', role: 'coder', isolate: true } } };
  const nonIso = { function: { name: 'delegate', arguments: { task: 'Edit src/c.js to add helpers', role: 'coder' } } };
  check('isIsolatedDelegate and allParallelSafe allow parallel isolated editing delegates while blocking non-isolated ones',
    isIsolatedDelegate(isoA.function.arguments)
    && (await Agent.prototype.allParallelSafe.call(fakeParent, [isoA, isoB])) === true
    && (await Agent.prototype.allParallelSafe.call(fakeParent, [isoA, nonIso])) === false);

  // === Gap 4: Coder CLI @file expansion, completion, colored diff, and checkpoints ===
  const [slashHits] = completeCliInput('/ch', wtRepo);
  check('completeCliInput completes /checkpoint slash command', slashHits.includes('/checkpoint'), JSON.stringify(slashHits));

  const [atHits] = completeCliInput('Fix @src/a', wtRepo);
  check('completeCliInput autocompletes @src/a to @src/a.js', atHits.includes('@src/a.js'), JSON.stringify(atHits));

  const expanded = expandAtFiles('Inspect @src/a.js and ignore @../secret.txt please.', wtRepo);
  const expandedFooter = expanded.split('[Referenced workspace files]')[1] || '';
  check('expandAtFiles includes safe workspace @file context and skips traversal',
    expandedFooter.includes('src/a.js') && expandedFooter.includes('export const a = 42;') && !expandedFooter.includes('secret.txt'),
    expanded);

  const rawDiff = 'diff --git a/src/a.js b/src/a.js\n@@ -1 +1 @@\n-old\n+new';
  const coloredDiff = formatColorDiff(rawDiff, { color: true });
  const plainDiff = formatColorDiff(rawDiff, { color: false });
  check('formatColorDiff adds ANSI escapes when color=true and stays clean when color=false',
    /\x1b\[32m\+new/.test(coloredDiff) && /\x1b\[31m-old/.test(coloredDiff) && plainDiff === rawDiff);

  g('checkout', '--', '.');
  fs.rmSync(path.join(wtRepo, 'src', 'added1.js'), { force: true });
  const cp = createCheckpoint(wtRepo, 'before-edit');
  fs.writeFileSync(path.join(wtRepo, 'src', 'a.js'), 'export const a = 123456;\n');
  const cps = listCheckpoints(wtRepo);
  const rewound = rewindCheckpoint(wtRepo, cp?.id);
  check('createCheckpoint + rewindCheckpoint restores files cleanly with zero untracked pollution',
    Boolean(cp) && cps.length === 1 && rewound.ok === true
    && fs.readFileSync(path.join(wtRepo, 'src', 'a.js'), 'utf8').trim() === 'export const a = 1;'
    && g('status', '--short') === '', JSON.stringify({ cp, rewound, status: g('status', '--short') }));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
