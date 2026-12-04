// Ephemeral git-worktree isolation for parallel coding delegates: lets multiple editing helpers
// work simultaneously in isolated checkouts, merges non-conflicting changes back, and cleans up.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKSPACES = path.resolve(fileURLToPath(new URL('../workspaces', import.meta.url)));

function gitExec(cwd, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 << 20 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        out: String(stdout || '').replace(/\r\n/g, '\n'),
        err: String(stderr || err?.message || '').trim(),
      });
    });
  });
}

/**
 * Creates a detached git worktree in os.tmpdir() for isolated parallel edits.
 */
export async function createIsolatedWorktree(workspace, label = 'helper') {
  if (!workspace) throw new Error('Isolated delegate requires a workspace path.');
  const absWs = path.resolve(workspace);
  if (absWs.toLowerCase() === WORKSPACES.toLowerCase()) {
    throw new Error('Refused to create worktree at Agent Studio workspaces container.');
  }
  const top = await gitExec(absWs, ['rev-parse', '--show-toplevel']);
  if (!top.ok || !top.out.trim()) throw new Error('Isolated delegate requires a git repository.');
  const repoRoot = path.resolve(top.out.trim());
  const head = await gitExec(repoRoot, ['rev-parse', '--verify', 'HEAD']);
  if (!head.ok || !head.out.trim()) throw new Error('Isolated delegate requires at least one git commit (HEAD).');
  const baseHead = head.out.trim();
  const relSubdir = path.relative(repoRoot, absWs);
  const slug = String(label || 'helper').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 18) || 'helper';
  const wtRoot = path.join(os.tmpdir(), `agy-wt-${slug}-${randomUUID().slice(0, 8)}`);
  const added = await gitExec(repoRoot, ['worktree', 'add', '--detach', wtRoot, baseHead]);
  if (!added.ok) throw new Error(`git worktree add failed: ${added.err || added.out}`);
  const wtDir = relSubdir && !relSubdir.startsWith('..') ? path.join(wtRoot, relSubdir) : wtRoot;
  return { wtRoot, wtDir, repoRoot, baseHead };
}

/**
 * Summarizes modified, added, and deleted files inside an isolated worktree (excluding .agent/).
 */
export async function collectWorktreeChanges(wtRoot) {
  const st = await gitExec(wtRoot, ['status', '--porcelain', '-uall']);
  const modified = [];
  const added = [];
  const deleted = [];
  if (st.ok && st.out.trim()) {
    for (const line of st.out.trimEnd().split('\n')) {
      if (line.length < 4) continue;
      const code = line.slice(0, 2);
      const rel = line.slice(3).trim().replace(/^"(.*)"$/, '$1');
      if (!rel || rel === '.agent' || rel.startsWith('.agent/') || rel.startsWith('.agent\\')) continue;
      if (code === '??') added.push(rel);
      else if (code.includes('D')) deleted.push(rel);
      else modified.push(rel);
    }
  }
  const diffRes = await gitExec(wtRoot, ['diff', '--unified=2', 'HEAD']);
  const patch = diffRes.ok ? diffRes.out : '';
  return {
    modified,
    added,
    deleted,
    patch: patch.length > 16000 ? `${patch.slice(0, 16000)}\n... [diff truncated]` : patch,
  };
}

/**
 * Applies non-conflicting tracked and untracked changes from wtRoot into repoRoot.
 * Never leaves partial tracked patches on conflict.
 */
export async function applyWorktreeToWorkspace(wtRoot, repoRoot) {
  const info = await collectWorktreeChanges(wtRoot);
  const trackedCount = info.modified.length + info.deleted.length;
  const totalCount = trackedCount + info.added.length;
  if (!totalCount) return { merged: [], conflicts: [], skipped: true, patch: '' };

  const merged = [];
  const conflicts = [];

  if (trackedCount > 0) {
    const binDiff = await gitExec(wtRoot, ['diff', '--binary', 'HEAD']);
    if (binDiff.ok && binDiff.out.trim()) {
      const patchFile = path.join(os.tmpdir(), `agy-patch-${randomUUID().slice(0, 8)}.patch`);
      try {
        fs.writeFileSync(patchFile, binDiff.out, 'utf8');
        const check = await gitExec(repoRoot, ['apply', '--check', patchFile]);
        if (check.ok) {
          const applied = await gitExec(repoRoot, ['apply', '--whitespace=nowarn', patchFile]);
          if (applied.ok) merged.push(...info.modified, ...info.deleted);
          else conflicts.push(...info.modified, ...info.deleted);
        } else {
          conflicts.push(...info.modified, ...info.deleted);
        }
      } finally {
        try { fs.unlinkSync(patchFile); } catch { /* ignore temp patch cleanup error */ }
      }
    }
  }

  for (const rel of info.added) {
    const src = path.join(wtRoot, rel);
    const dst = path.join(repoRoot, rel);
    try {
      const srcBuf = fs.readFileSync(src);
      if (fs.existsSync(dst)) {
        const dstBuf = fs.readFileSync(dst);
        if (Buffer.compare(srcBuf, dstBuf) === 0) {
          merged.push(rel);
        } else {
          conflicts.push(rel);
        }
      } else {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, srcBuf);
        merged.push(rel);
      }
    } catch { /* unreadable or unwritable added file treated as conflict */
      conflicts.push(rel);
    }
  }

  return {
    merged: [...new Set(merged)],
    conflicts: [...new Set(conflicts)],
    skipped: false,
    patch: info.patch,
  };
}

/**
 * Force-removes an ephemeral git worktree and prunes git metadata.
 */
export async function removeWorktree(repoRoot, wtRoot) {
  if (!repoRoot || !wtRoot) return;
  const rm = await gitExec(repoRoot, ['worktree', 'remove', '--force', wtRoot]);
  if (!rm.ok || fs.existsSync(wtRoot)) {
    try { fs.rmSync(wtRoot, { recursive: true, force: true }); } catch { /* ignore cleanup permission error */ }
    await gitExec(repoRoot, ['worktree', 'prune']);
  }
}
