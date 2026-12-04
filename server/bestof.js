// Parallel Best-of-N worktree solver for hard coding tasks: spawns isolated worktrees
// concurrently, scores each candidate deterministically by test pass + static diagnostics + diff size,
// merges only the winning patch back into the workspace, and cleans up all temp worktrees.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { workspaceDiagnostics } from './codeintel.js';
import { applyWorktreeToWorkspace, collectWorktreeChanges, createIsolatedWorktree, removeWorktree } from './worktree.js';

/** Auto-detects the workspace test command (empty string if none). */
export function detectTestCommand(workspace) {
  if (!workspace) return '';
  try {
    const pkgPath = path.join(workspace, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const scripts = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).scripts || {};
      if (scripts.test && !/no test specified/i.test(String(scripts.test))) return 'npm test';
    }
  } catch { /* ignore unreadable package.json */ }
  if (fs.existsSync(path.join(workspace, 'pyproject.toml')) || fs.existsSync(path.join(workspace, 'pytest.ini'))) return 'pytest';
  if (fs.existsSync(path.join(workspace, 'Cargo.toml'))) return 'cargo test';
  if (fs.existsSync(path.join(workspace, 'go.mod'))) return 'go test ./...';
  if (fs.existsSync(path.join(workspace, 'test.js'))) return 'node test.js';
  try {
    if (fs.readdirSync(workspace).some((f) => /\.test\.[cm]?js$/i.test(f))) return 'node --test';
  } catch { /* ignore unreadable workspace */ }
  return '';
}

const runShellCmd = (cmd, cwd, timeoutMs = 60000) => new Promise((resolve) => {
  const bin = process.platform === 'win32' ? 'powershell.exe' : 'sh';
  const args = process.platform === 'win32' ? ['-NoProfile', '-Command', cmd] : ['-lc', cmd];
  execFile(bin, args, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 2 << 20 }, (err, stdout, stderr) => {
    const out = `${stdout || ''}\n${stderr || ''}`.trim();
    resolve({ ok: !err, out: out || (err ? err.message : '') });
  });
});

/**
 * Scores a single isolated worktree candidate deterministically.
 */
export async function scoreWorktreeAttempt(wtRoot, testCmd = '', { timeoutMs = 60000 } = {}) {
  const diag = await workspaceDiagnostics(wtRoot, { timeoutMs: Math.min(timeoutMs, 15000) });
  const cmd = testCmd || detectTestCommand(wtRoot);
  const testRes = cmd ? await runShellCmd(cmd, wtRoot, timeoutMs) : { ok: diag.ok, out: '' };
  const changes = await collectWorktreeChanges(wtRoot);
  const changedFiles = changes.modified.length + changes.added.length + changes.deleted.length;
  const diffLines = changes.patch ? changes.patch.split('\n').filter((l) => /^[+-][^+-]/.test(l)).length : 0;
  const score = (testRes.ok ? 1000 : 0)
    + (diag.ok ? 200 : 0)
    + (changedFiles === 0 ? -50 : 0)
    - Math.min(100, Math.floor(diffLines / 5));
  return {
    score,
    testsPassed: Boolean(testRes.ok),
    diagnosticsOk: Boolean(diag.ok),
    changedFiles,
    diffLines,
    testCmd: cmd,
    testOut: testRes.out.slice(0, 600),
    diagSummary: diag.summary,
  };
}

/**
 * Executes N attempts in isolated git worktrees concurrently, scores all candidates,
 * merges the best passing candidate into repoRoot, and removes all ephemeral worktrees.
 */
export async function runBestOfAttempts(workspace, { attempts = [], testCmd = '', runAttempt, timeoutMs = 60000 } = {}) {
  if (!Array.isArray(attempts) || !attempts.length) throw new Error('runBestOfAttempts requires at least one attempt.');
  if (typeof runAttempt !== 'function') throw new Error('runBestOfAttempts requires runAttempt(attempt, wt).');

  const worktrees = await Promise.all(attempts.map((a, idx) => createIsolatedWorktree(workspace, a.label || `bestof-${idx + 1}`)));
  try {
    const settled = await Promise.allSettled(
      attempts.map((attempt, idx) => Promise.resolve().then(() => runAttempt(attempt, worktrees[idx]))),
    );
    const candidates = [];
    for (let i = 0; i < attempts.length; i++) {
      const s = settled[i];
      const wt = worktrees[i];
      const metrics = await scoreWorktreeAttempt(wt.wtRoot, testCmd, { timeoutMs });
      candidates.push({
        label: attempts[i].label || `attempt-${i + 1}`,
        wt,
        runOk: s.status === 'fulfilled',
        error: s.status === 'rejected' ? String(s.reason?.message || s.reason || 'failed') : '',
        ...metrics,
      });
    }
    const ranked = [...candidates].sort((a, b) =>
      Number(b.changedFiles > 0) - Number(a.changedFiles > 0)
      || b.score - a.score
      || a.diffLines - b.diffLines);
    const best = ranked[0];
    let merge = { merged: [], conflicts: [], skipped: true, patch: '' };
    if (best && best.changedFiles > 0) {
      merge = await applyWorktreeToWorkspace(best.wt.wtRoot, best.wt.repoRoot);
    }
    return {
      winner: best ? { label: best.label, score: best.score, testsPassed: best.testsPassed, diagnosticsOk: best.diagnosticsOk, changedFiles: best.changedFiles, diffLines: best.diffLines, testCmd: best.testCmd, diagSummary: best.diagSummary } : null,
      merged: merge.merged || [],
      conflicts: merge.conflicts || [],
      candidates: candidates.map(({ wt: _wt, ...rest }) => rest),
    };
  } finally {
    await Promise.all(worktrees.map((wt) => removeWorktree(wt.repoRoot, wt.wtRoot).catch(() => { /* best-effort cleanup */ })));
  }
}
