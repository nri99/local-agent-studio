// Video memory by process (scripts/gpumem.ps1, Windows performance counters), and what it means for the
// model. When other programs hold video memory, Windows moves part of llama-server's buffers into system
// RAM ("shared" GPU memory), which the GPU reads over PCIe: every step gets 2-3x slower and nothing says
// why. On 2026-11-06 Steam, the EA app, Parsec and browsers held ~1 GB of an 8 GB card after a gaming
// session, 1.3 GB of the model spilled, writing fell from 32 to 13 tokens a second, and a whole benchmark
// round timed out.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// "<pid> <name> <dedicated MB> <shared MB>" lines -> [{ pid, name, dedicated, shared }].
export function parseGpuMem(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim().match(/^(\d+) (\S+) (\d+) (\d+)$/)).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), name: m[2], dedicated: Number(m[3]), shared: Number(m[4]) }));
}

// [{ pid, name, dedicated, shared }], or null where the counters can't be read (not Windows, no GPU).
export function gpuMemory() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'scripts', 'gpumem.ps1')], { windowsHide: true, timeout: 30000 }, (err, out) => resolve(err ? null : parseGpuMem(out)));
  });
}

// Programs that hold video memory but aren't needed for the model or the agent's own browser.
const SYSTEM = /^(dwm|csrss|explorer|System|Idle|svchost|SearchHost|StartMenuExperienceHost|ShellExperienceHost|TextInputHost|SystemSettings|WindowsTerminal|ApplicationFrameHost)$/i;

// The note for the user at the start of a task, at most once every 30 minutes ('' otherwise), so a model
// running slow for this reason says why. Never throws.
let lastNoteAt = 0;
// cpuOnly: the model runs on the CPU on purpose (gaming mode), so its memory in system RAM is no spill: the job search
// on 2026-11-15 got "13179 MB in system RAM instead of video memory ... 2-3x slower" while hollowbrook was open.
export async function slowGpuNote(now = Date.now(), read = gpuMemory, cpuOnly) {
  if (cpuOnly === undefined) { try { cpuOnly = !!(await import('./llamacpp.js')).llamaServer?.cpuOnly; } catch { cpuOnly = false; } }
  if (cpuOnly) return '';
  if (now - lastNoteAt < 30 * 60000) return '';
  try {
    const { note } = spillReport(await read());
    if (note) lastNoteAt = now;
    return note;
  } catch { return ''; }
}

// What the processes mean for the model: { spilled: MB of llama-server in shared memory, holders: the
// biggest other programs holding dedicated memory, note: a sentence for the user or the run log, or '' }.
// llama-server keeps ~700-800 MB in system RAM by design (the token embeddings, staging buffers): with the
// gaming apps closed it had 720-780 MB there and wrote 33 tokens a second; with them open, 1,160-1,315 MB
// and 13 (2026-11-06). Hence 1,000 MB.
export function spillReport(procs, { engine = /^llama-server$/i, threshold = 1000 } = {}) {
  if (!procs) return { spilled: 0, holders: [], note: '' };
  const spilled = procs.filter((p) => engine.test(p.name)).reduce((n, p) => n + p.shared, 0);
  const byName = new Map();
  for (const p of procs) if (!engine.test(p.name) && !SYSTEM.test(p.name)) byName.set(p.name, (byName.get(p.name) || 0) + p.dedicated);
  const holders = [...byName].map(([name, mb]) => ({ name, mb })).filter((h) => h.mb >= 60).sort((a, b) => b.mb - a.mb).slice(0, 5);
  const note = spilled >= threshold
    ? `The model has ${spilled} MB in system RAM instead of video memory (about 750 MB is normal), so it runs about 2-3x slower.${holders.length ? ` Programs holding video memory: ${holders.map((h) => `${h.name} (${h.mb} MB)`).join(', ')}. Closing the ones you aren't using frees it.` : ''}`
    : '';
  return { spilled, holders, note };
}
