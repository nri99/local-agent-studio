// Background commands for run_command (2026-11-16, coder vs Claude Code): start a dev server, watcher or long
// build, keep working, and read its new output later. Jobs live in this server process, end after their
// time limit (default 30 min, max 120), and at most 5 run at once.
const jobs = new Map();
let seq = 0;
const MAX_RUNNING = 5;
const MAX_KEEP = 200000;

export function startJob(runShell, command, { cwd, minutes = 30 } = {}) {
  const running = [...jobs.values()].filter((j) => !j.done).length;
  if (running >= MAX_RUNNING) throw new Error(`${running} background commands are already running. Stop one first (run_command with job_id and stop: true).`);
  const id = `bg${++seq}`;
  const abort = new AbortController();
  const limit = Math.max(1, Math.min(120, Number(minutes) || 30));
  const job = { id, command, out: '', read: 0, done: false, code: null, killedFor: null, abort, started: Date.now() };
  jobs.set(id, job);
  runShell(command, {
    cwd, timeoutMs: limit * 60000, signal: abort.signal,
    onOutput: (s) => { job.out += s; if (job.out.length > MAX_KEEP) { const cut = job.out.length - MAX_KEEP; job.out = job.out.slice(cut); job.read = Math.max(0, job.read - cut); } },
  }).then((r) => { job.done = true; job.code = r.code; job.killedFor = r.killedFor; }, (e) => { job.done = true; job.out += `\n${e.message}`; });
  return job;
}

function status(job) {
  if (!job.done) return `running for ${Math.round((Date.now() - job.started) / 1000)}s`;
  return job.killedFor === 'timeout' ? 'stopped at its time limit' : job.killedFor === 'stopped' ? 'stopped' : `finished, exit code ${job.code}`;
}

// New output since the last read; the job is forgotten once it has ended and its output was read.
export function readJob(id, limit = 8000) {
  const job = jobs.get(String(id || '').trim());
  if (!job) throw new Error(`No background command ${id}. Running: ${[...jobs.values()].filter((j) => !j.done).map((j) => `${j.id} (${j.command.slice(0, 40)})`).join(', ') || 'none'}.`);
  const fresh = job.out.slice(job.read);
  job.read = job.out.length;
  if (job.done) jobs.delete(job.id);
  const shown = fresh.length > limit ? `…(${fresh.length - limit} earlier characters not shown)\n${fresh.slice(-limit)}` : fresh;
  return `[${job.id}: ${status(job)}]\n${shown.trim() || '(no new output)'}`;
}

export function stopJob(id) {
  const job = jobs.get(String(id || '').trim());
  if (!job) throw new Error(`No background command ${id}.`);
  if (!job.done) job.abort.abort();
  return job;
}

// Waits up to ms for a job's first output (or its end), so the start call can show whether it came up.
export async function firstOutput(job, ms = 4000) {
  const until = Date.now() + ms;
  while (Date.now() < until && !job.done && !job.out.trim()) await new Promise((r) => setTimeout(r, 200));
  if (!job.done) await new Promise((r) => setTimeout(r, Math.min(800, Math.max(0, until - Date.now()))));
}
