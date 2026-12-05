#!/usr/bin/env node
// Claude Code-style terminal interface for Ruvo's Coder role.
// Talks only to the running localhost Ruvo WebSocket API (zero server changes), defaults
// to local models for privacy unless --model cloud:... is chosen, and supports both interactive
// REPL (/help, /model, /auto, /think, /selfcheck, /plan, /diff, /clear, /stop, /exit) and -p one-shot runs.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { approvalDecision } from './ask-approvals.mjs';
import { configuredPort } from '../server/startupcheck.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TOOL_LABELS = {
  read_file: ['Read', 'path'],
  edit_file: ['Edit', 'path'],
  write_file: ['Write', 'path'],
  list_dir: ['List', 'path'],
  search_files: ['Search', 'query'],
  run_command: ['Bash', 'command'],
  run_python: ['Python', 'code'],
  web_search: ['WebSearch', 'query'],
  fetch_url: ['Fetch', 'url'],
  update_plan: ['Plan', 'steps'],
  delegate: ['Delegate', 'task'],
  sandbox_window: ['Sandbox', 'action'],
  remember: ['Remember', 'fact'],
  recall: ['Recall', 'query'],
  ask_user: ['AskUser', 'question'],
};

function makeStyle(color = true) {
  const wrap = (code) => (s) => (color ? `\x1b[${code}m${String(s)}\x1b[0m` : String(s));
  return {
    bold: wrap('1'),
    dim: wrap('2'),
    italic: wrap('3'),
    red: wrap('31'),
    green: wrap('32'),
    yellow: wrap('33'),
    blue: wrap('34'),
    magenta: wrap('35'),
    cyan: wrap('36'),
    gray: wrap('90'),
  };
}

export function stripAnsi(s) {
  return String(s || '').replace(/\x1b\[[0-9;]*m/g, '');
}

export function parseCliArgs(argv = []) {
  const out = {
    prompt: '',
    model: '',
    workspace: process.cwd(),
    autoApprove: false,
    think: 'auto',
    selfCheck: true,
    showThinking: false,
    keep: false,
    resume: '',
    timeoutMin: 20,
    bestOf: 1,
    color: !process.env.NO_COLOR,
    help: false,
  };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i] || '');
    const next = () => (i + 1 < argv.length ? String(argv[++i]) : '');
    if (a === '-h' || a === '--help') out.help = true;
    else if (a === '-p' || a === '--prompt') out.prompt = next();
    else if (a === '-m' || a === '--model') out.model = next();
    else if (a === '-w' || a === '--workspace' || a === '--cwd') out.workspace = path.resolve(next() || '.');
    else if (a === '--auto' || a === '--yolo') out.autoApprove = true;
    else if (a === '--think') {
      const v = next().toLowerCase();
      if (['auto', 'on', 'off'].includes(v)) out.think = v;
    } else if (a === '--no-selfcheck') out.selfCheck = false;
    else if (a === '--show-thinking') out.showThinking = true;
    else if (a === '--keep') out.keep = true;
    else if (a === '--resume') out.resume = next();
    else if (a === '--best-of') out.bestOf = Math.min(3, Math.max(1, Number(next()) || 1));
    else if (a === '--timeout') out.timeoutMin = Math.max(1, Number(next()) || 20);
    else if (a === '--no-color') out.color = false;
    else if (!a.startsWith('-')) rest.push(a);
  }
  if (!out.prompt && rest.length) out.prompt = rest.join(' ');
  return out;
}

export function parseSlashCommand(line = '') {
  const trimmed = String(line || '').trim();
  if (!trimmed.startsWith('/')) return null;
  const sp = trimmed.search(/\s/);
  const cmd = (sp < 0 ? trimmed.slice(1) : trimmed.slice(1, sp)).toLowerCase();
  const arg = sp < 0 ? '' : trimmed.slice(sp + 1).trim();
  return { cmd, arg };
}

export function formatBanner({ version = '', model = '', workspace = '', branch = '', dirtyCount = 0, autoApprove = false, port = 4777, selfCheck = true, color = true } = {}) {
  const c = makeStyle(color);
  const scope = /^cloud:/i.test(model) ? c.yellow('cloud') : c.green('local · private');
  const shortModel = String(model || 'auto').replace(/^cloud:[^/]+\//, '');
  const gitInfo = branch ? `  ${c.dim('git:')} ${c.cyan(branch)}${dirtyCount ? c.yellow(` *${dirtyCount}`) : c.green(' clean')}` : '';
  const modeStr = autoApprove ? c.yellow('auto-approve ON') : c.green('interactive approvals');
  const reviewStr = selfCheck ? 'self-check on' : 'fast (--no-selfcheck)';
  const width = 72;
  const top = `╭─ ${c.magenta('◆')} ${c.bold('Ruvo Coder')}${version ? ` ${c.dim(`v${version}`)}` : ''} ${c.gray('─'.repeat(Math.max(4, width - 27 - (version ? version.length + 2 : 0))))}╮`;
  const row = (txt) => {
    const pad = Math.max(0, width - 4 - stripAnsi(txt).length);
    return `${c.gray('│')} ${txt}${' '.repeat(pad)} ${c.gray('│')}`;
  };
  const bot = `${c.gray(`╰${'─'.repeat(width - 2)}╯`)}`;
  return [
    top,
    row(`${c.dim('Model:')}     ${c.bold(shortModel)} ${c.dim('(')}${scope}${c.dim(')')}`),
    row(`${c.dim('Workspace:')} ${workspace}${gitInfo}`),
    row(`${c.dim('Mode:')}      ${modeStr}  ${c.dim('·')}  ${c.dim(reviewStr)}  ${c.dim('·')}  ${c.dim(`127.0.0.1:${port}`)}`),
    row(`${c.dim('Commands:')}  /help  /diff  /test  /checkpoint  /rewind  /exit`),
    bot,
  ].join('\n');
}

export function formatToolCall(ev = {}, { color = true } = {}) {
  const c = makeStyle(color);
  const name = String(ev.name || 'tool');
  const [label, primaryKey] = TOOL_LABELS[name] || [name, ''];
  const args = ev.args && typeof ev.args === 'object' ? ev.args : {};
  let summary = '';
  if (primaryKey && args[primaryKey] !== undefined) {
    if (Array.isArray(args[primaryKey])) summary = `${args[primaryKey].length} step(s)`;
    else summary = String(args[primaryKey]).replace(/\s+/g, ' ').trim();
  } else {
    const first = Object.values(args).find((v) => v !== undefined && v !== null && v !== '');
    if (first !== undefined) summary = String(first).replace(/\s+/g, ' ').trim();
  }
  if (summary.length > 74) summary = `${summary.slice(0, 71)}...`;

  const st = ev.status || 'running';
  const dot = st === 'error' ? c.red('✗') : st === 'done' ? c.green('✓') : st === 'awaiting_approval' ? c.yellow('?') : c.cyan('●');
  const head = `${dot} ${c.bold(label)}${summary ? `${c.dim('(')}${c.gray(summary)}${c.dim(')')}` : ''}`;

  if ((st === 'done' || st === 'error') && ev.result) {
    const lines = String(ev.result).split('\n').map((l) => l.trim()).filter(Boolean);
    const preview = (lines.find((l) => !/^File:|^Characters /.test(l)) || lines[0] || '').slice(0, 96);
    if (preview) {
      const sub = st === 'error' ? c.red(preview) : c.dim(preview);
      return `${head}\n  ${c.gray('⎿')}  ${sub}`;
    }
  }
  return head;
}

export function formatPlan(plan = [], { color = true } = {}) {
  const c = makeStyle(color);
  if (!Array.isArray(plan) || !plan.length) return c.dim('(no active plan)');
  return plan.map((s) => {
    const st = String(s?.status || 'pending');
    const mark = st === 'done' ? c.green('☑') : st === 'in_progress' ? c.cyan('◐') : st === 'skipped' ? c.gray('⊘') : c.gray('☐');
    return `  ${mark} ${s?.step || ''}`;
  }).join('\n');
}

export function formatApprovalBox(ev = {}, { color = true } = {}) {
  const c = makeStyle(color);
  const argsText = JSON.stringify(ev.args || {}).slice(0, 140);
  const title = c.yellow(`⚠ Approval required: ${ev.name || 'tool'}`);
  return [
    `${c.yellow('╭─')} ${title}`,
    `${c.yellow('│')}  ${c.dim(argsText)}`,
    ev.approval ? `${c.yellow('│')}  ${ev.approval}` : '',
    `${c.yellow('╰─')} Allow? ${c.bold('[y]es')} / ${c.bold('[a]lways')} / ${c.bold('[n]o')}: `,
  ].filter(Boolean).join('\n');
}

function readGitMeta(workspace) {
  try {
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: workspace, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const st = execFileSync('git', ['status', '--short'], { cwd: workspace, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return { branch, dirtyCount: st ? st.split('\n').length : 0 };
  } catch { return { branch: '', dirtyCount: 0 }; }
}

function loadSettingsSafe() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'settings.json'), 'utf8'));
  } catch { return {}; } // no settings file yet (fresh install): defaults; the port comes from configuredPort()
}

async function resolvePassword(rlAsk) {
  if (process.env.AGENT_STUDIO_PASSWORD) return String(process.env.AGENT_STUDIO_PASSWORD).trim();
  const pwFile = path.join(ROOT, 'data', 'initial-password.txt');
  if (fs.existsSync(pwFile)) {
    const line = fs.readFileSync(pwFile, 'utf8').split('\n')[1]?.trim();
    if (line) return line;
  }
  return (await rlAsk('Ruvo password: ', { hidden: true })).trim();
}

export function helpText() {
  return [
    'Usage: asc [options] [prompt]',
    '       npm run coder -- [options] [prompt]',
    '',
    'Options:',
    '  -p, --prompt <text>    Run a single coding prompt cleanly and exit',
    '  -w, --workspace <dir>  Working directory for edits and commands (default: cwd)',
    '  -m, --model <name>     Model override (default: local coder or everyday tier)',
    '  --auto                 Auto-approve tool actions (commands, file writes)',
    '  --think <auto|on|off>  Reasoning mode (default: auto)',
    '  --no-selfcheck         Skip post-turn self-check for faster local iterations',
    '  --show-thinking        Stream reasoning tokens to terminal',
    '  --keep                 Keep agent chat saved in Ruvo after exit',
    '  --resume <agentId>     Attach to an existing Coder agent',
    '  --best-of <1-3>        Run N parallel isolated worktree attempts on -p and merge winner',
    '  --timeout <min>        One-shot timeout in minutes (default: 20)',
    '  --no-color             Disable ANSI colors',
    '  -h, --help             Show help',
    '',
    'Slash commands (interactive mode):',
    '  /help  /model [name]  /models  /auto  /think [auto|on|off]  /selfcheck',
    '  /plan  /diff [file]  /test  /undo [file]  /checkpoint [label]  /rewind [id]',
    '  /clear  /stop  /exit   (Tip: use @path/to/file in prompts for Tab completion)',
  ].join('\n');
}

const CLI_COMMANDS = ['/help', '/model', '/models', '/auto', '/think', '/selfcheck', '/plan', '/diff', '/test', '/undo', '/checkpoint', '/rewind', '/clear', '/stop', '/exit'];
const CLI_SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.cache', 'coverage', 'data', 'workspaces', '.agent']);
const CLI_SECRET_RE = /(?:browser-state|agent-profile|initial-password|sessions\.json|auth\.json|email\.json|push\.json|cloud-keys|chatgpt-auth|transactions\.json|finance\.json)/i;

function listWorkspaceFiles(workspace, maxFiles = 1000) {
  if (!workspace) return [];
  const root = path.resolve(workspace);
  try {
    const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const list = tracked
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/\\/g, '/'))
      .filter((rel) => rel && !/^(?:data|workspaces|\.agent|node_modules|\.git|dist|build)\//i.test(rel))
      .slice(0, maxFiles);
    if (list.length) return list;
  } catch { /* fallback to directory walk outside git repos */ }
  const out = [];
  const queue = [root];
  while (queue.length && out.length < maxFiles) {
    const dir = queue.shift();
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { /* unreadable dir */ continue; }
    for (const ent of entries) {
      if (out.length >= maxFiles) break;
      if (CLI_SKIP_DIRS.has(ent.name)) continue;
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) queue.push(abs);
      else if (ent.isFile()) out.push(path.relative(root, abs).replace(/\\/g, '/'));
    }
  }
  return out;
}

export function completeCliInput(line = '', workspace = process.cwd()) {
  const s = String(line || '');
  if (s.startsWith('/') && !/\s/.test(s)) {
    const hits = CLI_COMMANDS.filter((c) => c.startsWith(s));
    return [hits, s];
  }
  const at = s.match(/@([^\s]*)$/);
  if (at) {
    const prefix = at[1] || '';
    const low = prefix.toLowerCase();
    const files = listWorkspaceFiles(workspace, 5000);
    const hits = files
      .filter((f) => !low || f.toLowerCase().includes(low))
      .sort((a, b) => Number(b.toLowerCase().startsWith(low)) - Number(a.toLowerCase().startsWith(low)) || a.length - b.length || a.localeCompare(b))
      .slice(0, 20)
      .map((f) => `@${f}`);
    return [hits, `@${prefix}`];
  }
  return [[], s];
}

export function expandAtFiles(promptText = '', workspace = process.cwd()) {
  const text = String(promptText || '');
  if (!text.includes('@') || !workspace) return text;
  const root = path.resolve(workspace);
  const refs = [];
  const seen = new Set();
  for (const m of text.matchAll(/(?:^|[\s(\['"])@([^\s)\]'"]+)/g)) {
    const raw = m[1].replace(/[.,:;!?]+$/, '');
    if (!raw || raw.includes('..') || path.isAbsolute(raw) || CLI_SECRET_RE.test(raw)) continue;
    const abs = path.resolve(root, raw);
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || seen.has(rel)) continue;
    try {
      const st = fs.statSync(abs);
      if (!st.isFile() || st.size > 262144) continue;
      const body = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
      const lines = body.split('\n');
      seen.add(rel);
      if (lines.length <= 80 && body.length <= 3000) {
        refs.push(`--- @${rel} (${lines.length} lines) ---\n${body}`);
      } else {
        refs.push(`--- @${rel} (${lines.length} lines; call read_file on ${rel}) ---`);
      }
      if (refs.length >= 6) break;
    } catch { /* skip missing or unreadable @file */ }
  }
  return refs.length ? `${text}\n\n[Referenced workspace files]\n${refs.join('\n\n')}` : text;
}

export function formatColorDiff(diffText = '', { color = true, maxLines = 120 } = {}) {
  const raw = String(diffText || '').trimEnd();
  if (!raw) return '';
  const c = makeStyle(color);
  const lines = raw.split(/\r?\n/);
  const truncated = lines.length > maxLines;
  const shown = (truncated ? lines.slice(0, maxLines) : lines).map((l) => {
    if (/^(?:diff --git|index |\+\+\+ |--- )/.test(l)) return c.bold(l);
    if (l.startsWith('@@')) return c.cyan(l);
    if (l.startsWith('+')) return c.green(l);
    if (l.startsWith('-')) return c.red(l);
    return l;
  });
  if (truncated) shown.push(c.dim(`... (${lines.length - maxLines} more diff lines omitted; run /diff <file>)`));
  return shown.join('\n');
}

function resolveCheckpointFile(workspace) {
  const gitDirRaw = execFileSync('git', ['rev-parse', '--git-dir'], { cwd: workspace, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  return path.join(path.resolve(workspace, gitDirRaw), 'agy-checkpoints.json');
}

export function listCheckpoints(workspace) {
  try {
    const file = resolveCheckpointFile(workspace);
    if (!fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch { /* no checkpoints outside git repos */
    return [];
  }
}

export function createCheckpoint(workspace, label = '') {
  try {
    const file = resolveCheckpointFile(workspace);
    const stashHash = execFileSync('git', ['stash', 'create'], { cwd: workspace, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const headHash = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workspace, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const hash = stashHash || headHash;
    if (!hash) return null;
    const list = listCheckpoints(workspace);
    const maxNum = list.reduce((m, x) => Math.max(m, Number(String(x.id || '').replace(/^cp-/, '')) || 0), 0);
    const cp = {
      id: `cp-${maxNum + 1}`,
      label: String(label || '').trim().slice(0, 60) || (stashHash ? 'working-tree' : 'clean-head'),
      hash,
      dirty: Boolean(stashHash),
      time: new Date().toISOString(),
    };
    const next = [...list, cp].slice(-30);
    fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf8');
    return cp;
  } catch { /* git repo with HEAD required for checkpoints */
    return null;
  }
}

export function rewindCheckpoint(workspace, targetId = '') {
  const list = listCheckpoints(workspace);
  if (!list.length) return { ok: false, reason: 'No checkpoints saved yet.' };
  const cp = targetId ? list.find((x) => x.id === targetId || x.hash.startsWith(targetId)) : list.at(-1);
  if (!cp) return { ok: false, reason: `Checkpoint "${targetId}" not found.` };
  try {
    execFileSync('git', ['checkout', cp.hash, '--', '.'], { cwd: workspace, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, checkpoint: cp };
  } catch (e) {
    return { ok: false, reason: String(e.stderr || e.message).trim() };
  }
}

export async function runCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) { console.log(helpText()); return 0; }

  const c = makeStyle(opts.color);
  const cfg = loadSettingsSafe();
  const port = configuredPort(); // the server's own choice: PORT, settings.json, else 4777
  const base = `http://127.0.0.1:${port}`;
  const isOneShot = Boolean(opts.prompt);

  if (opts.bestOf > 1 && isOneShot) {
    const { runBestOfAttempts } = await import('../server/bestof.js');
    const expanded = expandAtFiles(opts.prompt, opts.workspace);
    const suffixes = [
      '',
      '\n\n[Focus] Double-check edge cases, input validation, order preservation, and write thorough tests before editing.',
      '\n\n[Focus] Prefer the smallest surgical edit possible and verify with tests immediately.',
    ];
    const attempts = Array.from({ length: opts.bestOf }, (_, idx) => ({
      label: `attempt-${idx + 1}`,
      prompt: `${expanded}${suffixes[idx] || ''}`,
    }));
    console.log(c.cyan(`Running Best-of-${opts.bestOf} isolated worktree attempts...`));
    const res = await runBestOfAttempts(opts.workspace, {
      attempts,
      runAttempt: async (attempt, wt) => {
        const subArgs = [
          '-w', wt.wtDir,
          '--timeout', String(opts.timeoutMin),
          ...(opts.model ? ['-m', opts.model] : []),
          ...(opts.autoApprove ? ['--auto'] : []),
          ...(opts.think ? ['--think', opts.think] : []),
          ...(opts.selfCheck ? [] : ['--no-selfcheck']),
          ...(opts.color ? [] : ['--no-color']),
          '-p', attempt.prompt,
        ];
        return await runCli(subArgs);
      },
    });
    for (const cand of res.candidates) {
      const badge = cand.testsPassed && cand.diagnosticsOk ? c.green('PASS') : c.yellow('FAIL');
      console.log(`  ${badge} ${cand.label}: score=${cand.score}, tests=${cand.testsPassed}, diag=${cand.diagnosticsOk}, files=${cand.changedFiles}, diff=${cand.diffLines}`);
    }
    if (res.winner && res.merged?.length) {
      console.log(c.green(`✓ Merged ${res.winner.label} (${res.merged.join(', ')})`));
    } else if (res.conflicts?.length) {
      console.log(c.red(`✗ Winner ${res.winner?.label} had merge conflicts: ${res.conflicts.join(', ')}`));
      return 1;
    } else {
      console.log(c.yellow('No winning file changes were merged.'));
      return 1;
    }
    return res.winner?.testsPassed ? 0 : 1;
  }

  const rl = isOneShot ? null : readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: c.bold(c.cyan('❯ ')),
    completer: (line) => completeCliInput(line, opts.workspace),
  });
  const askLine = (q, { hidden = false } = {}) => new Promise((resolve) => {
    if (!rl) {
      const tmpRl = readline.createInterface({ input: process.stdin, output: process.stdout });
      tmpRl.question(q, (ans) => { tmpRl.close(); resolve(ans); });
      return;
    }
    if (hidden) rl._writeToOutput = () => {};
    rl.question(q, (ans) => {
      if (hidden) delete rl._writeToOutput;
      resolve(ans);
    });
  });

  const password = await resolvePassword(askLine);
  const login = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  }).catch(() => null);
  if (!login?.ok) {
    console.error(c.red(`Could not connect/authenticate to Ruvo at ${base}. Is it running?`));
    rl?.close();
    return 2;
  }
  const cookie = login.headers.get('set-cookie')?.split(';')[0] || '';

  return await new Promise((resolveExit) => {
    const ws = new WebSocket(base.replace(/^http/, 'ws'), { origin: `http://localhost:${port}`, headers: { cookie } });
    const send = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };

    let agentId = opts.resume || '';
    let activeModel = opts.model;
    let availableModels = [];
    let currentPlan = [];
    let activeRun = false;
    let sawRunning = false;
    let awaitingPromptInput = false;
    let streamOpen = false;
    let thinkOpen = false;
    let lastSigInt = 0;
    let exited = false;
    let oneShotOutcome = 0;
    const seenTools = new Map();
    const seenNotices = new Set();
    const streamedEvents = new Set();

    const finishStream = () => {
      if (thinkOpen) { process.stdout.write('\n'); thinkOpen = false; }
      if (streamOpen) { process.stdout.write('\n'); streamOpen = false; }
    };

    const cleanupAndExit = (code = 0) => {
      if (exited) return;
      exited = true;
      finishStream();
      if (agentId && !opts.keep && !opts.resume) send({ type: 'delete_agent', id: agentId });
      setTimeout(() => { try { ws.close(); } catch { /* closing socket */ } rl?.close(); resolveExit(code); }, 180);
    };

    if (isOneShot) {
      setTimeout(() => {
        if (!exited) {
          console.error(c.yellow(`\nTimed out after ${opts.timeoutMin} minutes; stopping run.`));
          if (agentId) send({ type: 'stop', id: agentId });
          cleanupAndExit(1);
        }
      }, opts.timeoutMin * 60000).unref();
    }

    const handleToolEvent = async (ev) => {
      if (!ev?.id) return;
      if (ev.status === 'awaiting_approval') {
        finishStream();
        if (opts.autoApprove) { send({ type: 'approve', id: agentId, eventId: ev.id, decision: 'approve' }); return; }
        if (isOneShot) {
          const p = approvalDecision(ev, { workspace: opts.workspace, mode: 'safe', allowTests: true });
          send({ type: 'approve', id: agentId, eventId: ev.id, decision: p.decision === 'approve' ? 'approve' : 'deny', ...(p.decision === 'approve' ? {} : { note: p.reason }) });
          return;
        }
        awaitingPromptInput = true;
        const ans = (await askLine(formatApprovalBox(ev, { color: opts.color }))).trim().toLowerCase();
        awaitingPromptInput = false;
        if (ans === 'a' || ans === 'always') send({ type: 'approve', id: agentId, eventId: ev.id, decision: 'always' });
        else if (ans === '' || ans === 'y' || ans === 'yes') send({ type: 'approve', id: agentId, eventId: ev.id, decision: 'approve' });
        else send({ type: 'approve', id: agentId, eventId: ev.id, decision: 'deny', note: 'Denied by user in CLI.' });
        return;
      }
      const key = `${ev.status}|${String(ev.result || '').length}`;
      if (seenTools.get(ev.id) === key) return;
      seenTools.set(ev.id, key);
      if (['running', 'done', 'error'].includes(ev.status)) {
        finishStream();
        console.log(formatToolCall(ev, { color: opts.color }));
        if (ev.status === 'error') oneShotOutcome = 1;
      }
    };

    const handleQuestion = async (ev) => {
      finishStream();
      if (isOneShot) {
        console.log(c.yellow(`? ${ev.question || 'Agent asked a question (cannot answer in non-interactive -p mode).'}`));
        send({ type: 'answer_question', id: agentId, eventId: ev.id, text: (ev.options && ev.options[0]) || 'Proceed with your best judgment.' });
        return;
      }
      awaitingPromptInput = true;
      console.log(`\n${c.cyan('?')} ${c.bold(ev.question || '')}`);
      const choices = Array.isArray(ev.options) ? ev.options : [];
      choices.forEach((o, i) => console.log(`  ${c.bold(`[${i + 1}]`)} ${o}`));
      const ans = (await askLine(c.cyan('Answer: '))).trim();
      awaitingPromptInput = false;
      const picked = /^\d+$/.test(ans) && choices[Number(ans) - 1] ? choices[Number(ans) - 1] : (ans || choices[0] || '');
      send({ type: 'answer_question', id: agentId, eventId: ev.id, text: picked });
    };

    ws.on('error', (e) => {
      console.error(c.red(`WebSocket error: ${e.message}`));
      cleanupAndExit(2);
    });

    ws.on('message', (raw) => {
      if (exited) return;
      let m;
      try { m = JSON.parse(raw); } catch { /* ignore malformed frame */ return; }

      if (m.type === 'init') {
        availableModels = Array.isArray(m.models) ? m.models : [];
        if (!activeModel) {
          const tiers = cfg.tiers || {};
          activeModel = tiers.coder || tiers.everyday || availableModels.find((x) => x.tools && !/^cloud:|^auto:/.test(x.name))?.name || 'Qwen3.5-9B-IQ4_XS';
        }
        const { branch, dirtyCount } = readGitMeta(opts.workspace);
        console.log(formatBanner({
          version: m.version || '',
          model: activeModel,
          workspace: opts.workspace,
          branch,
          dirtyCount,
          autoApprove: opts.autoApprove,
          port,
          selfCheck: opts.selfCheck,
          color: opts.color,
        }));
        if (opts.resume) {
          send({ type: 'get_agent', id: opts.resume });
        } else {
          const baseName = `CLI: ${path.basename(opts.workspace)}`.slice(0, 42);
          const oneShotText = isOneShot ? expandAtFiles(opts.prompt, opts.workspace) : '';
          send({
            type: 'create_agent',
            role: 'coder',
            name: baseName,
            model: activeModel,
            workspace: opts.workspace,
            think: opts.think,
            autoApprove: opts.autoApprove,
            ...(isOneShot && opts.selfCheck ? { task: oneShotText } : {}),
          });
          if (isOneShot && opts.selfCheck) { activeRun = true; sawRunning = false; }
        }
        return;
      }

      if (m.type === 'agent_created' && !agentId) {
        agentId = m.id;
        if (!opts.selfCheck) send({ type: 'update_agent', id: agentId, patch: { selfCheck: false } });
        if (isOneShot && !opts.selfCheck) {
          activeRun = true;
          sawRunning = false;
          send({ type: 'send', id: agentId, text: expandAtFiles(opts.prompt, opts.workspace) });
        } else if (!isOneShot) {
          rl.prompt();
        }
        return;
      }

      if (m.type === 'toast' && m.level === 'error') {
        finishStream();
        console.error(c.red(`Error: ${m.message}`));
        if (isOneShot && !agentId) cleanupAndExit(2);
        return;
      }

      if (!agentId) return;
      if (m.agentId && m.agentId !== agentId) return;
      if (m.agent && m.agent.id !== agentId) return;

      if (m.type === 'agent_full' && opts.resume && !isOneShot) {
        activeModel = m.agent?.model || activeModel;
        currentPlan = m.agent?.plan || [];
        rl?.prompt();
        return;
      }

      if (m.type === 'plan') {
        currentPlan = m.plan || [];
        finishStream();
        console.log(formatPlan(currentPlan, { color: opts.color }));
        return;
      }

      if (m.type === 'event_delta' && m.field === 'thinking' && opts.showThinking) {
        if (!thinkOpen) { process.stdout.write(c.dim('[thinking] ')); thinkOpen = true; }
        process.stdout.write(c.dim(m.text || ''));
        return;
      }

      if (m.type === 'event_delta' && m.field === 'content') {
        if (m.eventId) streamedEvents.add(m.eventId);
        if (thinkOpen) { process.stdout.write('\n'); thinkOpen = false; }
        if (!streamOpen) { process.stdout.write(`\n${c.magenta('◆')} `); streamOpen = true; }
        process.stdout.write(m.text || '');
        return;
      }

      const ev = m.event;
      if (ev?.type === 'tool') { handleToolEvent(ev); return; }
      if (ev?.type === 'question' && m.type === 'event_add') { handleQuestion(ev); return; }
      if (ev?.type === 'notice' && m.type === 'event_add' && ev.content && !seenNotices.has(ev.id)) {
        seenNotices.add(ev.id);
        finishStream();
        console.log(c.dim(`  · ${ev.content}`));
        return;
      }
      if (ev?.type === 'error' && m.type === 'event_add' && ev.content) {
        finishStream();
        console.error(c.red(`✗ ${ev.content}`));
        oneShotOutcome = 1;
        return;
      }
      if (ev?.type === 'assistant' && !ev.streaming && ev.content?.trim() && !streamOpen && !streamedEvents.has(ev.id)) {
        streamedEvents.add(ev.id);
        console.log(`\n${c.magenta('◆')} ${ev.content.trim()}`);
      }

      if (m.type === 'agent_summary' && m.agent) {
        if (m.agent.status === 'running') { activeRun = true; sawRunning = true; }
        if (activeRun && sawRunning && ['idle', 'error'].includes(m.agent.status)) {
          activeRun = false;
          sawRunning = false;
          finishStream();
          if (m.agent.status === 'error') oneShotOutcome = 1;
          if (isOneShot) cleanupAndExit(oneShotOutcome);
          else if (!awaitingPromptInput) rl?.prompt();
        }
      }
    });

    if (rl) {
      rl.on('line', (rawLine) => {
        if (awaitingPromptInput) return;
        const line = rawLine.trim();
        if (!line) { rl.prompt(); return; }
        const sc = parseSlashCommand(line);
        if (sc) {
          if (sc.cmd === 'exit' || sc.cmd === 'quit') { cleanupAndExit(0); return; }
          if (sc.cmd === 'help') { console.log(helpText()); rl.prompt(); return; }
          if (sc.cmd === 'stop') { send({ type: 'stop', id: agentId }); console.log(c.yellow('Stopping current task…')); return; }
          if (sc.cmd === 'clear') { send({ type: 'clear_agent', id: agentId }); console.log(c.dim('Cleared conversation.')); rl.prompt(); return; }
          if (sc.cmd === 'plan') { console.log(formatPlan(currentPlan, { color: opts.color })); rl.prompt(); return; }
          if (sc.cmd === 'auto') {
            opts.autoApprove = !opts.autoApprove;
            send({ type: 'update_agent', id: agentId, patch: { autoApprove: opts.autoApprove } });
            console.log(`Auto-approve: ${opts.autoApprove ? c.yellow('ON') : c.green('OFF')}`);
            rl.prompt(); return;
          }
          if (sc.cmd === 'selfcheck') {
            opts.selfCheck = !opts.selfCheck;
            send({ type: 'update_agent', id: agentId, patch: { selfCheck: opts.selfCheck } });
            console.log(`Self-check: ${opts.selfCheck ? 'ON' : 'OFF (fast)'}`);
            rl.prompt(); return;
          }
          if (sc.cmd === 'think') {
            if (!['auto', 'on', 'off'].includes(sc.arg)) { console.log('Usage: /think auto|on|off'); }
            else { opts.think = sc.arg; send({ type: 'update_agent', id: agentId, patch: { think: sc.arg } }); console.log(`Think: ${sc.arg}`); }
            rl.prompt(); return;
          }
          if (sc.cmd === 'models') {
            for (const m of availableModels.filter((x) => x.tools)) console.log(`  ${m.name === activeModel ? c.green('*') : ' '} ${m.name}`);
            rl.prompt(); return;
          }
          if (sc.cmd === 'model') {
            if (!sc.arg) console.log(`Active model: ${activeModel}`);
            else { activeModel = sc.arg; send({ type: 'update_agent', id: agentId, patch: { model: activeModel } }); console.log(`Switched model to ${activeModel}`); }
            rl.prompt(); return;
          }
          if (sc.cmd === 'diff') {
            try {
              const targetArgs = sc.arg ? ['--', sc.arg] : [];
              const st = execFileSync('git', ['status', '--short', ...targetArgs], { cwd: opts.workspace }).toString().trim();
              const stat = execFileSync('git', ['diff', '--stat', ...targetArgs], { cwd: opts.workspace }).toString().trim();
              const patch = execFileSync('git', ['diff', ...targetArgs], { cwd: opts.workspace }).toString();
              const colored = formatColorDiff(patch, { color: opts.color });
              console.log([st || '(clean working tree)', stat, colored].filter(Boolean).join('\n\n'));
            } catch { console.log('(not a git repository)'); }
            rl.prompt(); return;
          }
          if (sc.cmd === 'checkpoint') {
            const cp = createCheckpoint(opts.workspace, sc.arg || 'manual');
            if (cp) console.log(c.green(`✓ Saved ${cp.id} (${cp.label}, ${cp.hash.slice(0, 7)})`));
            else console.log(c.yellow('Checkpoints require a git repository with at least one commit.'));
            rl.prompt(); return;
          }
          if (sc.cmd === 'rewind') {
            if (sc.arg === 'list') {
              const list = listCheckpoints(opts.workspace);
              console.log(list.length ? list.map((x) => `  ${x.id}  ${x.hash.slice(0, 7)}  ${x.label}  (${x.time})`).join('\n') : '(no checkpoints saved yet)');
            } else {
              const res = rewindCheckpoint(opts.workspace, sc.arg);
              if (res.ok) console.log(c.green(`✓ Rewound workspace to ${res.checkpoint.id} (${res.checkpoint.label}, ${res.checkpoint.hash.slice(0, 7)})`));
              else console.log(c.yellow(res.reason));
            }
            rl.prompt(); return;
          }
          if (sc.cmd === 'test') {
            let cmd = '';
            try {
              const pkgPath = path.join(opts.workspace, 'package.json');
              if (fs.existsSync(pkgPath)) {
                const scripts = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).scripts || {};
                if (scripts.test) cmd = 'npm test';
              }
              if (!cmd && (fs.existsSync(path.join(opts.workspace, 'pyproject.toml')) || fs.existsSync(path.join(opts.workspace, 'pytest.ini')))) cmd = 'pytest';
              if (!cmd && fs.existsSync(path.join(opts.workspace, 'Cargo.toml'))) cmd = 'cargo test';
              if (!cmd && fs.existsSync(path.join(opts.workspace, 'go.mod'))) cmd = 'go test ./...';
              if (!cmd && fs.readdirSync(opts.workspace).some((f) => /\.test\.[cm]?js$/i.test(f))) cmd = 'node --test';
            } catch { /* fallback detection error ignored */ }
            if (!cmd) { console.log(c.yellow('No test command detected in this workspace.')); rl.prompt(); return; }
            console.log(c.dim(`Running ${cmd}…`));
            try {
              const out = execFileSync(cmd, { cwd: opts.workspace, shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
              console.log(out.trim());
              console.log(c.green('✓ Tests passed'));
            } catch (e) {
              const out = `${e.stdout || ''}\n${e.stderr || ''}`.trim();
              if (out) console.log(out);
              console.log(c.red('✗ Tests failed'));
            }
            rl.prompt(); return;
          }
          if (sc.cmd === 'undo') {
            if (!sc.arg) {
              try {
                const st = execFileSync('git', ['status', '--short'], { cwd: opts.workspace }).toString().trim();
                console.log(st ? `Changed files:\n${st}\nUsage: /undo <file>` : '(clean working tree) Usage: /undo <file>');
              } catch { console.log('Usage: /undo <file>'); }
              rl.prompt(); return;
            }
            try {
              execFileSync('git', ['checkout', '--', sc.arg], { cwd: opts.workspace, stdio: ['ignore', 'pipe', 'pipe'] });
              console.log(c.green(`✓ Restored ${sc.arg} from git HEAD`));
            } catch (e) {
              console.log(c.red(`Could not restore ${sc.arg}: ${String(e.stderr || e.message).trim()}`));
            }
            rl.prompt(); return;
          }
          console.log(c.yellow(`Unknown command /${sc.cmd}. Type /help.`));
          rl.prompt();
          return;
        }
        if (activeRun) {
          console.log(c.yellow('Queued message for the running agent…'));
        } else {
          createCheckpoint(opts.workspace, 'pre-turn');
          sawRunning = false;
        }
        activeRun = true;
        send({ type: 'send', id: agentId, text: expandAtFiles(line, opts.workspace) });
      });

      rl.on('SIGINT', () => {
        if (activeRun) {
          send({ type: 'stop', id: agentId });
          console.log(c.yellow('\nStopping active task (press Ctrl+C again to exit CLI)…'));
          return;
        }
        const now = Date.now();
        if (now - lastSigInt < 2000) { cleanupAndExit(0); return; }
        lastSigInt = now;
        console.log(c.dim('\nPress Ctrl+C again or type /exit to quit.'));
        rl.prompt();
      });
    } else {
      process.on('SIGINT', () => {
        if (agentId) send({ type: 'stop', id: agentId });
        cleanupAndExit(1);
      });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const code = await runCli(process.argv.slice(2));
  process.exit(code);
}
