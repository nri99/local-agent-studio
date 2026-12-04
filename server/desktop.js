// Windows desktop control for agents (see desktop.ps1): one long-lived PowerShell helper per agent,
// so element refs from desktop_read stay valid between calls. Commands run one at a time.
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'desktop.ps1');
const TIMEOUT_MS = 45000;

export class DesktopHelper {
  constructor() {
    this.proc = null;
    this.pending = new Map();
    this.seq = 0;
    this.queue = Promise.resolve();
  }

  start() {
    if (this.proc) return;
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', SCRIPT], {
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    this.proc = proc;
    readline.createInterface({ input: proc.stdout }).on('line', (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result ?? ''); else p.reject(new Error(msg.error || 'desktop command failed'));
    });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
      for (const p of this.pending.values()) p.reject(new Error(`Desktop helper exited${stderr ? `: ${stderr.trim().split('\n').slice(-2).join(' ')}` : ''}`));
      this.pending.clear();
    });
  }

  // Runs one command; commands are serialized because refs and focus are shared state.
  run(cmd, args = {}) {
    if (process.platform !== 'win32') return Promise.reject(new Error('Desktop control is only available on Windows.'));
    const job = this.queue.then(() => new Promise((resolve, reject) => {
      this.start();
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.stop(); // a hung UI Automation call can't be cancelled; restart the helper
        reject(new Error(`The app did not respond within ${TIMEOUT_MS / 1000} seconds (desktop helper restarted; refs reset). Call desktop_read again.`));
      }, TIMEOUT_MS);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.proc.stdin.write(`${JSON.stringify({ id, cmd, args })}\n`);
    }));
    this.queue = job.catch(() => {});
    return job;
  }

  stop() {
    this.proc?.kill();
    this.proc = null;
  }
}
