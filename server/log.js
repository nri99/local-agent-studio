// Ruvo's own event log (2026-11-20, the owner: make bugs easier to spot). The server's stdout logs were empty,
// so a refused ChatGPT sign-in paste left no trace anywhere. Every error the user is shown (an error toast), every
// failed request handler and every crash is written here as one JSON line: data/logs/events.jsonl, kept under 2 MB
// (the older half moves to events.1.jsonl). Secrets never go in: sign-in codes, tokens, keys and passwords are
// masked before writing. Read it with the task_trace tool (command "log").
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Test runs write to a scratch log, never the owner's (2026-11-23: tests that stub the network logged 850 fake
// "jobs:weworkremotely: 404" warnings in two days into the real log, and Health showed them as errors). A test run on
// its own (node scripts/x-test.mjs, as mutate.mjs and fix sessions run them) counts too: only the unit runner set the
// marker, and 570 more "fetch failed (offline test)" warnings reached the real log by 2026-12-02.
export const isTestRun = ({ env = process.env, script = process.argv[1] } = {}) =>
  !!(env.AGENT_STUDIO_UNIT || env.AGENT_STUDIO_SETTINGS_FILE || /-test\.m?js$/i.test(String(script || '')));
export const LOG_FILE = process.env.AGENT_STUDIO_LOG_FILE
  || (isTestRun() ? path.join(os.tmpdir(), `agent-studio-test-events-${process.pid}.jsonl`) : null)
  || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'logs', 'events.jsonl');
const DEFAULT_FILE = LOG_FILE;
const SECRET_PARAM = /([?&#\s"']|^)(code|state|token|access_token|refresh_token|id_token|password|passwd|pwd|secret|client_secret|api[_-]?key|key|auth|session|sig|signature)=([^&#\s"']+)/gi;

// Masks what must never be written: OAuth codes and state, tokens, keys, passwords, JWTs, long opaque strings.
export function redact(text) {
  return String(text ?? '')
    .replace(SECRET_PARAM, (m, pre, k) => `${pre}${k}=[hidden]`)
    .replace(/\b(Bearer|Basic|token|apikey|api_key|password|secret)(\s*[:=]?\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1$2[hidden]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+)?/g, '[token]')
    .replace(/\b(sk|pk|rk|ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{16,}/g, '[key]')
    .replace(/\b[A-Za-z0-9+/_-]{40,}={0,2}/g, '[hidden]');
}

export function createLog({ file = DEFAULT_FILE, maxBytes = 2 * 1024 * 1024, now = () => new Date(), echo = true } = {}) {
  const write = (level, area, message, extra) => {
    const line = { ts: now().toISOString(), level, area: String(area || ''), message: redact(message).slice(0, 2000) };
    if (extra && typeof extra === 'object') for (const [k, v] of Object.entries(extra)) line[k] = typeof v === 'string' ? redact(v).slice(0, 2000) : v;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try { if (fs.statSync(file).size > maxBytes) fs.renameSync(file, file.replace(/\.jsonl$/, '.1.jsonl')); } catch { /* no file yet */ }
      fs.appendFileSync(file, JSON.stringify(line) + '\n');
    } catch { /* logging must never break the server */ }
    if (echo && level !== 'info') console.error(`[${line.area}] ${line.message}`);
    return line;
  };
  const recent = ({ limit = 30, level = '', area = '', since = 0 } = {}) => {
    const lines = [];
    for (const f of [file.replace(/\.jsonl$/, '.1.jsonl'), file]) {
      let text = '';
      try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
      for (const l of text.split('\n')) { if (!l) continue; try { lines.push(JSON.parse(l)); } catch { /* torn line */ } }
    }
    return lines.filter((l) => (!level || l.level === level) && (!area || String(l.area).includes(area)) && (!since || Date.parse(l.ts) >= since)).slice(-Math.max(1, limit));
  };
  return { file, write, recent, error: (a, m, x) => write('error', a, m, x), warn: (a, m, x) => write('warn', a, m, x), info: (a, m, x) => write('info', a, m, x) };
}

export const log = createLog();

// For best-effort steps whose failure changes what the user gets (an agent's context, a saved rating, a search
// source): `.catch(failed('agent:playbooks', []))` keeps going with the fallback but logs why, instead of a silent
// `.catch(() => [])`. scripts/silent-catch-test.mjs keeps new silent catches from creeping in.
export const failed = (area, fallback, to = log) => (e) => { to.warn(area, String(e?.message || e).split('\n')[0]); return fallback; };
