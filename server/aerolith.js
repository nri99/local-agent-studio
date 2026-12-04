// Aerolith Agent as an optional page-reading engine (2026-11-17, phase 1 of using the user's standalone Aerolith
// browser for agentic browsing). Aerolith stays its own project: Agent Studio only calls its local HTTP API when it is
// running and the user turned it on (settings browserEngine: "aerolith"). Any failure falls back to the built-in
// browser. The access token comes from AEROLITH_AGENT_TOKEN and is only ever sent to Aerolith on 127.0.0.1.

import { execFileSync } from 'node:child_process';

const MIN_TEXT = 200; // shorter than this is an empty shell or a bot wall: let the built-in reader handle it
const BOT_WALL = /verify(?:ing)? (?:you are|you're) (?:a )?human|are you a robot|unusual traffic|access denied|captcha|press (?:&|and) hold|just a moment|checking your browser/i;

let healthCache = { at: 0, ok: false };

// The token saved as a Windows user variable after the server started isn't in process.env (a process keeps the
// environment it was started with): read it from HKCU\Environment once, without printing it.
let savedToken;
function userEnvToken() {
  if (savedToken !== undefined) return savedToken;
  savedToken = '';
  if (process.platform !== 'win32') return savedToken;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', 'AEROLITH_AGENT_TOKEN'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 });
    savedToken = out.match(/AEROLITH_AGENT_TOKEN\s+REG_(?:EXPAND_)?SZ\s+(\S+)/)?.[1] || '';
  } catch { /* not set */ }
  return savedToken;
}

export function aerolithConfig(settings = {}, env = process.env) {
  const port = Number(settings.aerolithPort) || 8765;
  const token = String(env.AEROLITH_AGENT_TOKEN || (env === process.env ? userEnvToken() : ''));
  return { on: settings.browserEngine === 'aerolith' && token.length >= 32, port, token, base: `http://127.0.0.1:${port}` };
}

async function call(cfg, method, path, body, timeoutMs, fetchImpl = fetch) {
  const res = await fetchImpl(cfg.base + path, {
    method, headers: { authorization: `Bearer ${cfg.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.success === false) throw new Error(`Aerolith ${path}: ${json?.error || `HTTP ${res.status}`}`);
  return json.data ?? json;
}

// Up and answering, checked at most every 30 s.
export async function aerolithUp(cfg, fetchImpl = fetch, now = Date.now()) {
  if (!cfg.on) return false;
  if (now - healthCache.at < 30000) return healthCache.ok;
  let ok = false;
  try { ok = (await call(cfg, 'GET', '/health', null, 1500, fetchImpl))?.status === 'ok'; } catch { ok = false; }
  healthCache = { at: now, ok };
  return ok;
}
export function resetAerolithHealth() { healthCache = { at: 0, ok: false }; }

// Reads a page as { url, title, text }, or null when Aerolith can't give a usable reading (the caller then uses the
// built-in browser). Never throws.
export async function aerolithRead(url, settings, { fetchImpl = fetch, env = process.env } = {}) {
  // Quick tests (AGENT_STUDIO_UNIT, set by scripts/eval/unit.mjs) never reach a real Aerolith: with the user's Aerolith
  // running, browser-read-test's stubbed reads went to it (2026-11-17). Tests of this module pass their own fetchImpl.
  if (process.env.AGENT_STUDIO_UNIT === '1' && fetchImpl === fetch) return null;
  const cfg = aerolithConfig(settings, env);
  // Local pages (this PC's apps, test servers) stay with the built-in reader: a reading test went through Aerolith
  // once the setting was on (2026-11-17) and measured Aerolith instead of the reader it tests.
  try { if (/^(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(new URL(url).host)) return null; } catch { return null; }
  if (!(await aerolithUp(cfg, fetchImpl))) return null;
  try {
    await call(cfg, 'POST', '/navigate', { url }, 20000, fetchImpl);
    await call(cfg, 'GET', '/wait_for_idle?idle=600&timeout=15000', null, 17000, fetchImpl).catch(() => {});
    const page = await call(cfg, 'GET', '/markdown', null, 15000, fetchImpl);
    const text = String(page?.markdown || '').trim();
    if (text.length < MIN_TEXT || BOT_WALL.test(text.slice(0, 1500))) return null;
    return { url: String(page?.url || url), title: String(page?.title || ''), text };
  } catch {
    return null;
  }
}
