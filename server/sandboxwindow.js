// Isolated window runner for Coder: lets agents open, interact with, screenshot, and read logs from
// either a local/HTML5 preview (ephemeral headless Playwright) or a native Windows GUI/game app on a
// hidden Win32 desktop (CreateDesktopW via sandbox-desktop.ps1) without touching the user's screen.
import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { agentEnv } from './cloud.js';

// Keep Chromium's debug.log out of the repo root when sandboxwindow.js runs standalone.
process.env.CHROME_LOG_FILE ||= path.join(os.tmpdir(), 'agent-studio-chrome.log');

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sandbox-desktop.ps1');
const NATIVE_TIMEOUT_MS = 45000;
const MAX_LOGS = 50;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i;

export function isAgentStudioPort(port) {
  const p = Number(port);
  if (!Number.isInteger(p) || p <= 0) return false;
  const envPort = Number(process.env.PORT);
  return p === 4777 || p === 4778 || (Number.isInteger(envPort) && envPort > 0 && p === envPort);
}

function realPathForCheck(p) {
  const resolved = path.resolve(p);
  try { return fsSync.realpathSync(resolved); } catch { /* target may not exist yet */ }
  const tail = [];
  let cur = resolved;
  while (true) {
    const parent = path.dirname(cur);
    if (parent === cur) return resolved;
    tail.unshift(path.basename(cur));
    try { return path.join(fsSync.realpathSync(parent), ...tail); } catch { /* keep walking to existing ancestor */ }
    cur = parent;
  }
}

function resolveWorkspacePath(target, workspace) {
  if (!workspace) return null;
  let fsPath = String(target || '').trim();
  if (!fsPath) return null;
  if (/^file:/i.test(fsPath)) {
    try { fsPath = fileURLToPath(new URL(fsPath)); } catch { /* malformed file URL */ return null; }
  }
  const root = realPathForCheck(workspace);
  const abs = path.resolve(root, fsPath);
  const realAbs = realPathForCheck(abs);
  const rel = path.relative(root, realAbs);
  if (rel && (rel.startsWith('..') || path.isAbsolute(rel))) return null;
  return realAbs;
}

// Localhost/127.0.0.1/[::1] HTTP(S) URLs (excluding Agent Studio's own control ports), or workspace files.
export function isAllowedSandboxUrl(target, workspace) {
  const raw = String(target || '').trim();
  if (!raw) return false;
  if (/^https?:/i.test(raw)) {
    try {
      const u = new URL(raw);
      const port = u.port ? Number(u.port) : (u.protocol === 'https:' ? 443 : 80);
      return LOCAL_HOST.test(u.hostname) && !isAgentStudioPort(port);
    } catch { /* invalid URL */ return false; }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^file:/i.test(raw) && !/^[A-Za-z]:[\\/]/.test(raw)) return false;
  return !!resolveWorkspacePath(raw, workspace);
}

export function resolveSandboxTarget(target, workspace) {
  const raw = String(target || '').trim();
  if (/^https?:/i.test(raw)) return new URL(raw).href;
  const abs = resolveWorkspacePath(raw, workspace);
  if (!abs) throw new Error('Sandbox URL must be http(s)://localhost (or 127.0.0.1 / [::1]) or a file inside the workspace.');
  return pathToFileURL(abs).href;
}

class NativeSandboxHelper {
  constructor() {
    this.proc = null;
    this.pending = new Map();
    this.seq = 0;
    this.queue = Promise.resolve();
  }

  start() {
    if (this.proc) return;
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', SCRIPT], {
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: agentEnv(),
    });
    this.proc = proc;
    readline.createInterface({ input: proc.stdout }).on('line', (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { /* ignore non-JSON helper noise */ return; }
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result ?? ''); else p.reject(new Error(msg.error || 'native sandbox command failed'));
    });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    proc.on('exit', () => {
      if (this.proc === proc) this.proc = null;
      for (const p of this.pending.values()) p.reject(new Error(`Native sandbox helper exited${stderr ? `: ${stderr.trim().split('\n').slice(-2).join(' ')}` : ''}`));
      this.pending.clear();
    });
  }

  run(cmd, args = {}) {
    if (process.platform !== 'win32') return Promise.reject(new Error('Native hidden desktop mode is only supported on Windows.'));
    const job = this.queue.then(() => new Promise((resolve, reject) => {
      this.start();
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.stop();
        reject(new Error(`Native sandbox window timed out after ${NATIVE_TIMEOUT_MS / 1000}s.`));
      }, NATIVE_TIMEOUT_MS);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.proc.stdin.write(`${JSON.stringify({ id, cmd, args })}\n`);
    }));
    this.queue = job.catch(() => { /* keep queue moving after failure */ });
    return job;
  }

  stop() {
    this.proc?.kill();
    this.proc = null;
  }
}

export class SandboxWindowManager {
  constructor(agent) {
    this.agent = agent;
    this.mode = null;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.native = null;
    this.logsBuf = [];
  }

  shotPath() {
    return path.join(this.agent.workspace, '.agent', 'sandbox-shot.png');
  }

  pushLog(entry) {
    this.logsBuf.push(entry);
    if (this.logsBuf.length > MAX_LOGS) this.logsBuf.shift();
  }

  async open({ mode, url, command, args, cwd, width = 1280, height = 720, waitMs } = {}) {
    const chosen = mode || (command ? 'native' : 'web');
    if (chosen !== 'web' && chosen !== 'native') throw new Error('mode must be "web" or "native".');
    await this.close();
    this.logsBuf = [];

    if (chosen === 'web') {
      if (!url) throw new Error('url is required for web mode.');
      if (!isAllowedSandboxUrl(url, this.agent.workspace)) {
        throw new Error('Blocked sandbox URL: only localhost/127.0.0.1/[::1] HTTP(S) URLs or files inside the workspace are allowed.');
      }
      const target = resolveSandboxTarget(url, this.agent.workspace);
      const w = Math.max(200, Math.min(2560, Number(width) || 1280));
      const h = Math.max(200, Math.min(1600, Number(height) || 720));
      const browser = await chromium.launch({ headless: true });
      try {
        const context = await browser.newContext({ viewport: { width: w, height: h }, acceptDownloads: false, serviceWorkers: 'block' });
        await context.route('**/*', (route) => {
          const reqUrl = route.request().url();
          if (/^(data|blob):/i.test(reqUrl) || isAllowedSandboxUrl(reqUrl, this.agent.workspace)) {
            return route.continue().catch(() => { /* route already settled */ });
          }
          return route.abort('blockedbyclient').catch(() => { /* route already settled */ });
        });
        const page = await context.newPage();
        page.on('console', (m) => this.pushLog(`[console.${m.type()}] ${m.text()}`));
        page.on('pageerror', (e) => this.pushLog(`[pageerror] ${e.message}`));
        await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await new Promise((r) => setTimeout(r, 150));
        this.browser = browser;
        this.context = context;
        this.page = page;
        this.mode = 'web';
        const title = await page.title().catch(() => /* ignore title read error */ '');
        return `Opened sandbox web window (${w}x${h}): ${page.url()}${title ? ` ("${title}")` : ''}. Errors so far: ${this.logsBuf.filter((l) => l.startsWith('[pageerror]')).length}.`;
      } catch (err) {
        await browser.close().catch(() => { /* close failed browser launch */ });
        throw err;
      }
    }

    if (process.platform !== 'win32') throw new Error('Native hidden desktop mode is only supported on Windows.');
    if (!command) throw new Error('command is required for native mode.');
    const runCwd = resolveWorkspacePath(cwd || '.', this.agent.workspace);
    if (!runCwd) throw new Error('cwd must resolve inside the workspace.');
    const helper = new NativeSandboxHelper();
    try {
      const info = await helper.run('launch', {
        command: String(command),
        args: Array.isArray(args) ? args.map(String) : [],
        cwd: runCwd,
        waitMs: Number(waitMs) || 6000,
      });
      this.native = helper;
      this.mode = 'native';
      return `Opened native window on isolated hidden desktop (pid ${info.pid}, ${info.width}x${info.height}): "${info.title || '(untitled)'}".`;
    } catch (err) {
      helper.stop();
      throw err;
    }
  }

  async look() {
    if (!this.mode) throw new Error('No sandbox window is open. Call open first.');
    const saveTo = this.shotPath();
    await fs.mkdir(path.dirname(saveTo), { recursive: true });
    if (this.mode === 'web') {
      await this.page.screenshot({ path: saveTo, type: 'png' });
      const jpg = await this.page.screenshot({ type: 'jpeg', quality: 80 });
      const b64 = jpg.toString('base64');
      const title = await this.page.title().catch(() => /* ignore title read error */ '');
      const errs = this.logsBuf.filter((l) => /\[(?:pageerror|console\.error)\]/.test(l)).slice(-5);
      const rel = path.relative(this.agent.workspace, saveTo);
      const text = `Web preview snapshot saved to ${rel} (${this.page.url()}${title ? `, "${title}"` : ''}).${errs.length ? `\nRecent errors:\n${errs.join('\n')}` : ''}`;
      return this.agent.visionEnabled?.() ? { text, images: [b64] } : text;
    }
    const res = await this.native.run('look', { outPath: saveTo });
    const rel = path.relative(this.agent.workspace, saveTo);
    const text = `Native hidden-desktop snapshot saved to ${rel} (${res.width}x${res.height}, "${res.title || ''}").`;
    return this.agent.visionEnabled?.() && res.image ? { text, images: [res.image] } : text;
  }

  async input({ keys, hold_ms = 80, click, eval_js } = {}) {
    if (!this.mode) throw new Error('No sandbox window is open. Call open first.');
    const hold = Math.max(0, Math.min(5000, Number(hold_ms) || 0));
    const keyList = Array.isArray(keys) ? keys.map(String).filter(Boolean) : keys ? [String(keys)] : [];

    if (this.mode === 'web') {
      const done = [];
      if (keyList.length) {
        for (const k of keyList) await this.page.keyboard.down(k);
        if (hold > 0) await new Promise((r) => setTimeout(r, hold));
        for (const k of [...keyList].reverse()) await this.page.keyboard.up(k);
        done.push(`keys [${keyList.join(', ')}] (${hold}ms)`);
      }
      if (click && typeof click === 'object') {
        const x = Number(click.x) || 0;
        const y = Number(click.y) || 0;
        const btn = click.button === 'right' ? 'right' : 'left';
        await this.page.mouse.click(x, y, { button: btn });
        done.push(`click (${x}, ${y}, ${btn})`);
      }
      if (eval_js) {
        const val = await this.page.evaluate((code) => (0, eval)(code), String(eval_js));
        const out = typeof val === 'string' ? val : JSON.stringify(val);
        done.push(`eval => ${String(out === undefined ? 'undefined' : out).slice(0, 4000)}`);
      }
      if (!done.length) throw new Error('Pass keys, click, or eval_js for input.');
      return `Web input applied: ${done.join('; ')}.`;
    }

    if (eval_js) throw new Error('eval_js is only supported in web mode.');
    if (!keyList.length && !click) throw new Error('Pass keys or click for input.');
    return this.native.run('input', {
      keys: keyList,
      holdMs: hold || 80,
      click: click && typeof click === 'object' ? { x: Number(click.x) || 0, y: Number(click.y) || 0, button: click.button || 'left' } : null,
    });
  }

  async logs() {
    if (!this.mode) throw new Error('No sandbox window is open. Call open first.');
    if (this.mode === 'web') {
      return this.logsBuf.length ? this.logsBuf.join('\n') : '(no console or pageerror logs)';
    }
    const res = await this.native.run('logs', {});
    const out = String(res?.stdout || '').trim();
    const err = String(res?.stderr || '').trim();
    const parts = [];
    if (out) parts.push(`stdout:\n${out.slice(-4000)}`);
    if (err) parts.push(`stderr:\n${err.slice(-4000)}`);
    return parts.length ? parts.join('\n\n') : '(no stdout/stderr output)';
  }

  async close() {
    const prevMode = this.mode;
    this.mode = null;
    if (this.context) await this.context.close().catch(() => { /* close web context */ });
    if (this.browser) await this.browser.close().catch(() => { /* close web browser */ });
    this.context = null;
    this.browser = null;
    this.page = null;
    if (this.native) {
      await this.native.run('close', {}).catch(() => { /* close native window */ });
      this.native.stop();
      this.native = null;
    }
    return prevMode ? `Closed sandbox ${prevMode} window.` : 'No sandbox window was open.';
  }
}
