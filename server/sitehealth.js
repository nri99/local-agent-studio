// Which travel and shopping sites agents' tools can read right now. Every deal_search records whether
// its site gave results, and the weekly site check (scripts/sitecheck.mjs, run by the self-test)
// opens every site in the recipes, so a site that redesigns or starts blocking is noticed, and one
// that stopped blocking is used again. The recipes agents see (sites.js) follow what was measured
// here instead of what was true when they were written. State: data/site-health.json (this computer).
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
// Tests set AGENT_STUDIO_DATA to a scratch folder, never the user's site health.
const file = () => path.join(process.env.AGENT_STUDIO_DATA || DATA, 'site-health.json');
const DAY = 86400000;
let listener = null;

// Kept in memory once read: sources searched at the same time each record, and reading the file
// fresh for every one lost the others' updates.
let cache = null;
let cachePath = null;
export function loadHealth() {
  const f = file();
  if (!cache || cachePath !== f) {
    cachePath = f;
    try { cache = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { cache = {}; }
  }
  return cache;
}
function saveHealth(all) {
  const f = file();
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify(all, null, 1));
  } catch { /* best effort */ }
}

// Called with (id, 'broken' | 'working', entry) when a site changes state.
export function onSiteChange(fn) { listener = fn; }

// Every source a tool reads (sites, job feeds, stores, hiring systems) is recorded the same way, so
// tools learn which answer well (2026-10-24): `count` results and `ms` taken go into the last 20 runs.
export function checked(id, ok, note = '', { count = null, ms = null } = {}) {
  const all = loadHealth();
  const prev = all[id] || { fails: 0 };
  const now = new Date().toISOString();
  const e = { ...prev, at: now, ok: !!ok, note: ok ? '' : String(note || 'no results could be read').slice(0, 200) };
  if (ok) { e.okAt = now; e.fails = 0; } else { e.failAt = now; e.fails = (prev.fails || 0) + 1; }
  e.runs = [...(prev.runs || []), [ok ? 1 : 0, count, ms]].slice(-20);
  all[id] = e;
  saveHealth(all);
  // Two failures in a row (one can be a slow page or a network blip) make it broken.
  const was = siteState(prev);
  const is = siteState(e);
  if (was !== is && is !== 'unknown') listener?.(id, is, e);
  return e;
}

function siteState(e) {
  if (!e?.at) return 'unknown';
  if (Date.now() - new Date(e.at) > 30 * DAY) return 'unknown';
  if (e.ok) return 'working';
  return e.fails >= 2 ? 'broken' : 'unknown';
}

// 'working', 'broken' or 'unknown' (not checked in the last 30 days, or failed only once).
export function siteStatus(id) { return siteState(loadHealth()[id]); }

// Forgets a source (a site that's gone, or a test's own entries).
export function forget(id) {
  const all = loadHealth();
  if (!(id in all)) return;
  delete all[id];
  saveHealth(all);
}

// Worth trying now? A source that keeps failing rests (1 hour after 2 failures in a row, doubling up to
// a day) and is tried again after; one that answers is always used.
export function usable(id, all = loadHealth()) {
  const e = all[id];
  if (!e || e.ok || (e.fails || 0) < 2) return true;
  const rest = Math.min(DAY, 3600000 * 2 ** Math.min(5, e.fails - 2));
  return Date.now() - new Date(e.failAt) > rest;
}

// How a source has done lately: { runs, success (0-1), avgCount, avgMs }.
export function sourceStats(id, all = loadHealth()) {
  const runs = all[id]?.runs || [];
  const avg = (i) => { const v = runs.map((r) => r[i]).filter((x) => typeof x === 'number'); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  return { runs: runs.length, success: runs.length ? runs.filter((r) => r[0]).length / runs.length : null, avgCount: avg(1), avgMs: avg(2) };
}

// Runs fn for a source unless it's resting, and records how it went. A source that answered with no
// results still worked (a narrow search can have none); only an error counts as failing.
export async function fromSource(id, fn, { empty = [] } = {}) {
  if (!usable(id)) return { skipped: true, value: empty };
  const t0 = Date.now();
  try {
    const value = await fn();
    checked(id, true, '', { count: Array.isArray(value) ? value.length : null, ms: Date.now() - t0 });
    return { value };
  } catch (e) {
    checked(id, false, e.message, { ms: Date.now() - t0 });
    return { error: e.message, value: empty };
  }
}

const TRANSPORT_TTL = 7 * DAY;
export function normalizeDomain(hostOrUrl) {
  const s = String(hostOrUrl || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('://')) {
    try { return new URL(s).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* not a full URL */ }
  }
  return s.replace(/^domain:/, '').replace(/^www\./, '').split('/')[0].split(':')[0];
}

// Remembers whether a domain serves clean HTML over plain HTTP, needs impit TLS/HTTP2, or requires a JS browser.
export function recordTransport(host, transport, { ms = null } = {}) {
  const d = normalizeDomain(host);
  if (!d || (transport !== 'http' && transport !== 'impit' && transport !== 'browser')) return null;
  const all = loadHealth();
  const key = `domain:${d}`;
  const prev = all[key] || {};
  const entry = { ...prev, transport, transportAt: new Date().toISOString(), ...(typeof ms === 'number' ? { transportMs: Math.round(ms) } : {}) };
  all[key] = entry;
  saveHealth(all);
  return entry;
}

export function domainTransport(host) {
  const d = normalizeDomain(host);
  if (!d) return 'unknown';
  const e = loadHealth()[`domain:${d}`];
  if (!e?.transport || !e.transportAt) return 'unknown';
  if (Date.now() - new Date(e.transportAt) > TRANSPORT_TTL) return 'unknown';
  return e.transport === 'http' || e.transport === 'impit' || e.transport === 'browser' ? e.transport : 'unknown';
}

// Polite per-domain concurrency & spacing: same domain queues/spaces while distinct domains fan out in parallel.
// AsyncLocalStorage makes nested calls for the same domain (e.g. deepResearch -> readWeb -> browser.readUrl) re-entrant.
const domainQueues = new Map();
const heldDomains = new AsyncLocalStorage();
export function domainSlot(host, fn, { maxConcurrent = 1, gapMs = 350 } = {}) {
  const d = normalizeDomain(host) || '_global';
  const held = heldDomains.getStore();
  if (held?.has(d)) return Promise.resolve().then(fn);
  const max = Math.max(1, Number(maxConcurrent) || 1);
  const gap = Math.max(0, Number(gapMs) || 0);
  let state = domainQueues.get(d);
  if (!state) { state = { running: 0, lastStart: 0, wait: [] }; domainQueues.set(d, state); }

  return new Promise((resolve, reject) => {
    const start = () => {
      state.running++;
      const delay = Math.max(0, state.lastStart + gap - Date.now());
      state.lastStart = Date.now() + delay;
      const run = () => {
        const nextHeld = new Set(held || []);
        nextHeld.add(d);
        heldDomains.run(nextHeld, () => Promise.resolve().then(fn)).then(
          (val) => { done(); resolve(val); },
          (err) => { done(); reject(err); },
        );
      };
      if (delay > 0) setTimeout(run, delay);
      else run();
    };
    const done = () => {
      state.running--;
      if (state.wait.length > 0 && state.running < max) {
        const next = state.wait.shift();
        next();
      } else if (state.running === 0 && state.wait.length === 0) {
        domainQueues.delete(d);
      }
    };
    if (state.running < max) start();
    else state.wait.push(start);
  });
}

// Classify why a page blocked or stopped automated reading so tools can pivot or ask the user once.
export function classifyGate(textOrErr = '', status = 0) {
  const code = Number(status) || 0;
  const s = String(textOrErr || '');
  if (code === 401) return 'login';
  if (code === 402) return 'paywall';
  if (code === 403 || code === 429) return 'bot_wall';
  if (/\b(sign[- ]in to|log[- ]in to|login required|sign in required|please sign in|please log in|authentication required|account required|member sign[- ]in)\b/i.test(s)) return 'login';
  if (/\b(paywall|subscribers?[- ]only|subscribe to (continue|read|unlock)|membership required|paid subscribers?|unlock this (article|story))\b/i.test(s)) return 'paywall';
  if (/\b(captcha|cloudflare|turnstile|bot check|blocks automated access|verify you are human|are you a robot|access denied|too many requests|rate[- ]limit|http\s*(?:403|429))\b/i.test(s)) return 'bot_wall';
  return null;
}

// Connected Sites registry: domain-only record of sites the user legitimately signed into via the persistent
// Agent browser profile (no cookies, tokens or passwords stored here).
export function recordConnectedSite(hostOrUrl, { note = '' } = {}) {
  const d = normalizeDomain(hostOrUrl);
  if (!d) return null;
  const all = loadHealth();
  all.connectedSites ||= {};
  const prev = all.connectedSites[d] || {};
  const entry = { domain: d, connectedAt: new Date().toISOString(), note: String(note || prev.note || '').slice(0, 140) };
  all.connectedSites[d] = entry;
  saveHealth(all);
  return entry;
}

export function removeConnectedSite(hostOrUrl) {
  const d = normalizeDomain(hostOrUrl);
  const all = loadHealth();
  if (!d || !all.connectedSites?.[d]) return false;
  delete all.connectedSites[d];
  saveHealth(all);
  return true;
}

export function connectedSites() {
  const map = loadHealth().connectedSites || {};
  return Object.values(map).sort((a, b) => String(b.connectedAt || '').localeCompare(String(a.connectedAt || '')));
}

export function isConnectedSite(hostOrUrl) {
  const d = normalizeDomain(hostOrUrl);
  if (!d) return false;
  const map = loadHealth().connectedSites || {};
  return Boolean(map[d]);
}

const keyTag = (key) => createHash('sha256').update(String(key || '')).digest('hex').slice(0, 12);
const HARD_EXHAUST_RE = /\b(quota|out of credits|insufficient|credit|balance|payment required|exhausted|billing|limit exceeded|exceeded.*limit|plan limit)\b/i;

// Per-provider API quota/rate-limit circuit breaker (stored in site-health.json without storing raw keys).
// Automatically resets when the cooldown expires or when the user replaces the API key.
export function isProviderAvailable(provider, key = '', now = Date.now()) {
  const p = String(provider || '').trim().toLowerCase();
  if (!p) return false;
  const entry = loadHealth().apiQuota?.[p];
  if (!entry || !entry.until) return true;
  if (key && entry.keyHash && entry.keyHash !== keyTag(key)) return true;
  return now >= entry.until;
}

export function markProviderFailure(provider, key = '', status = 0, body = '', now = Date.now()) {
  const p = String(provider || '').trim().toLowerCase();
  if (!p) return null;
  const code = Number(status) || 0;
  const text = String(body || '');
  const hard = code === 401 || code === 402 || code === 403 || HARD_EXHAUST_RE.test(text);
  const soft = code === 429 || code === 502 || code === 503 || code === 504 || code === 0;
  if (!hard && !soft) return null;

  const all = loadHealth();
  all.apiQuota ||= {};
  const prev = all.apiQuota[p];
  const sameKey = !key || !prev?.keyHash || prev.keyHash === keyTag(key);
  const hits = (sameKey && prev?.hits ? prev.hits : 0) + 1;

  const cooldownMs = hard
    ? (p === 'serper' ? 24 * 3600 * 1000 : 6 * 3600 * 1000)
    : (hits >= 2 ? 15 * 60 * 1000 : 5 * 60 * 1000);

  const entry = {
    provider: p,
    keyHash: key ? keyTag(key) : '',
    reason: hard ? `exhausted (${code || 'quota'})` : `rate_limited (${code || 'timeout'})`,
    status: code,
    hits,
    at: new Date(now).toISOString(),
    until: now + cooldownMs,
  };
  all.apiQuota[p] = entry;
  saveHealth(all);
  return entry;
}

export function providerQuotaStatus(now = Date.now()) {
  const map = loadHealth().apiQuota || {};
  const out = {};
  for (const [p, e] of Object.entries(map)) {
    out[p] = {
      available: !e?.until || now >= e.until,
      reason: e?.reason || '',
      until: e?.until ? new Date(e.until).toISOString() : null,
      remainingMinutes: e?.until && now < e.until ? Math.ceil((e.until - now) / 60000) : 0,
    };
  }
  return out;
}

export function resetProviderCooldowns(provider = '') {
  const all = loadHealth();
  if (!all.apiQuota) return;
  if (provider) delete all.apiQuota[String(provider).trim().toLowerCase()];
  else all.apiQuota = {};
  saveHealth(all);
}
