// Sends malformed messages to every WebSocket handler of a running server and fails on a server crash or a programming
// error (TypeError and the like) shown to the page (2026-12-05: a message "null" ended the server, and inherited names
// like __proto__ reached the handler table; found by this fuzzing on a fresh Linux install). It keeps those from coming
// back on every CI run, Linux and Windows.
// The handlers change real data, so it runs only in a throwaway checkout: CI set (GitHub's runners) and no saved
// sign-in yet. Anywhere else it says so and passes. Sign-in uses AGENT_STUDIO_PASSWORD, never the password file.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.env.CI || fs.existsSync(path.join(ROOT, 'data', 'auth.json'))) {
  console.log('skipped: runs only in a throwaway checkout (CI set, no data/auth.json); the handlers would change real data');
  console.log('all checks passed');
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const PORT = await freePort();
const BASE = `http://localhost:${PORT}`;
const PASSWORD = crypto.randomBytes(18).toString('base64url');

// Handlers and the fields each one reads, from the source.
const src = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
const handlers = [];
for (const m of src.matchAll(/^ {2}(?:async )?([a-z_0-9]+)\((?:_?ws|_)(?:, \{([^}]*)\})?\)/gm)) {
  handlers.push({ name: m[1], fields: (m[2] || '').split(',').map((f) => f.trim().split(/[:=\s]/)[0]).filter(Boolean) });
}
assert.ok(handlers.length > 40, `found only ${handlers.length} handlers in server/index.js: the pattern above needs updating`);
// Sign-in, consent, keys, and anything that reaches outside (web searches, email, pushes, model runs).
const SKIP = new Set(['chatgpt_signin', 'chatgpt_finish', 'chatgpt_signout', 'chatgpt_models', 'cloud_consent', 'finance_consent', 'cloud_save_key',
  'finance_save_plaid', 'finance_link_token', 'finance_link_done', 'finance_sync', 'money_run_staples', 'money_run_jobs', 'cloud_find_price', 'push_test',
  'email_connect', 'maintenance', 'compare_run', 'improve_now']);

let child = null, lastSent = '';
const crashes = [], errors = new Map(), tail = [], unhandled = [];
function startServer() {
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), AGENT_STUDIO_PASSWORD: PASSWORD, AGENT_STUDIO_OPEN_BROWSER: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    // An error that reached the process-wide safety net (index.js "unhandledRejection") is a bug even though the
    // server kept running: with the old guard, "null" now lands there instead of ending the server.
    const onData = (d) => {
      for (const l of String(d).split('\n')) {
        if (!l.trim()) continue;
        tail.push(l); if (tail.length > 40) tail.shift();
        if (/^Unhandled error \(/.test(l)) unhandled.push({ after: lastSent, line: l.slice(0, 300) });
      }
      if (/running at/.test(String(d))) resolve();
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.on('exit', (code, sig) => { if (child?.expected) return; crashes.push({ after: lastSent, code, sig, tail: tail.slice(-12).join('\n') }); child = null; reject(new Error('server exited while starting')); });
    setTimeout(() => reject(new Error(`server did not start:\n${tail.join('\n')}`)), 90000);
  });
}
async function signIn() {
  const r = await fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ password: PASSWORD }) });
  assert.ok(r.ok, `sign-in failed: ${r.status}`);
  return r.headers.get('set-cookie').split(';')[0];
}
// ("Unknown option "[object Object]"" is a correct refusal echoing the junk sent, so it doesn't count.)
const PROGRAMMING = /Cannot read prop|is not a function|is not iterable|is not defined|Cannot convert|Cannot destructure|Maximum call stack|ERR_INVALID_ARG/i;
function connect(cookie) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${PORT}`, { headers: { cookie, origin: BASE } });
    ws.on('message', (d) => {
      let m; try { m = JSON.parse(d); } catch { return; }
      const msg = String((m.type === 'toast' && m.level === 'error' ? m.message : '') || m.error || '');
      if (msg && PROGRAMMING.test(msg)) { const key = `${lastSent.split(',')[0]}: ${msg.slice(0, 200)}`; if (!errors.has(key)) errors.set(key, lastSent); }
    });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

const VALUES = { null: null, number: 12345, negative: -1, array: [], arrayOfJunk: [null, 1, {}], object: {}, string: 'x', empty: '', bool: true, proto: '__proto__', long: 'y'.repeat(20000), path: '../../etc/passwd' };
const RAW = ['null', '1', '"s"', '[]', '{}', '{"type":null}', '{"type":"__proto__"}', '{"type":"constructor"}', '{"type":"toString"}', '{"type":"hasOwnProperty"}', '{"type":"valueOf"}', 'not json'];

await startServer();
let cookie = await signIn();
let ws = await connect(cookie);
async function sendOne(text) {
  lastSent = text.length > 160 ? `${text.slice(0, 160)}…` : text;
  if (!child) { await startServer(); cookie = await signIn(); ws = await connect(cookie); }
  if (ws.readyState !== 1) ws = await connect(cookie);
  ws.send(text);
  await sleep(40);
}
let sent = 0;
for (const r of RAW) { await sendOne(r); sent++; }
for (const h of handlers) {
  if (SKIP.has(h.name)) continue;
  const messages = [{ type: h.name }];
  for (const v of Object.values(VALUES)) {
    const msg = { type: h.name };
    for (const f of h.fields) msg[f] = v;
    if (!h.fields.length) msg.id = v;
    messages.push(msg);
  }
  const real = { type: h.name, id: 'agent-does-not-exist' };
  for (const f of h.fields) if (f !== 'id') real[f] = { $gt: 1 };
  messages.push(real);
  for (const m of messages) { await sendOne(JSON.stringify(m)); sent++; }
}
await sleep(3000);
let alive = false;
try { alive = (await fetch(`${BASE}/login`, { signal: AbortSignal.timeout(5000) })).ok; } catch { /* reported below */ }
try { ws.close(); } catch { /* already closed */ }
if (child) { child.expected = true; child.kill(); }

console.log(`sent ${sent} messages to ${handlers.filter((h) => !SKIP.has(h.name)).length} handlers`);
let failed = false;
for (const c of crashes) { failed = true; console.log(`FAIL server crashed after: ${c.after}\n  exit ${c.code} ${c.sig || ''}\n${c.tail}`); }
for (const u of unhandled.slice(0, 10)) { failed = true; console.log(`FAIL unhandled error after: ${u.after}\n  ${u.line}`); }
for (const [k, v] of errors) { failed = true; console.log(`FAIL programming error shown to the page: ${k}\n  sent: ${v}`); }
if (!alive) { failed = true; console.log('FAIL the server was not answering at the end'); }
if (failed) process.exit(1);
console.log('all checks passed');
process.exit(0);
