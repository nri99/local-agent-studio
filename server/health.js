// Settings → Health (2026-11-20, the owner: make it easy to see whether Ruvo is getting better or worse): one
// screen for what used to need reading files. The startup check (startupcheck.js), recent errors and warnings (log.js),
// the autopilot (paused or not, last good version, lessons that failed), the latest intelligence snapshot's verdict
// (INTELLIGENCE.md) and what the owner flagged lately (feedback.js). healthStatus is read-only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// The last snapshot's verdict in INTELLIGENCE.md ("**Verdict: About the same.**") with the heading above it.
export function latestVerdict(text) {
  const lines = String(text || '').split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(/^\**\s*Verdict:\s*(.+?)\**\s*$/i);
    if (!m) continue;
    let heading = '';
    for (let k = i - 1; k >= 0; k--) { const h = lines[k].match(/^#{2,4}\s+(.+)$/); if (h) { heading = h[1].trim(); break; } }
    return { verdict: m[1].replace(/\*+$/, '').trim(), heading, worse: /\bworse\b/i.test(m[1]) };
  }
  return null;
}

// The autopilot's state in words: paused (and why), testing, or idle, with the last good version and failed lessons.
export function autopilotSummary(a, settings = {}) {
  if (!a) return { state: 'unknown', text: 'The autopilot has never run.' };
  const paused = settings.autopilot === false;
  const failed = a.failed?.lessons?.length ? a.failed.lessons : [];
  const state = paused ? 'paused' : a.phase || 'idle';
  const text = paused
    ? `Paused${a.note ? `: ${a.note}` : ''}. Lessons are not re-run and nothing is released until it's turned back on.`
    : a.phase === 'testing' ? 'Testing the newest committed code now.' : 'On: tests committed code when the PC is idle and releases if every lesson passes.';
  return { state, text, lastGood: a.lastGood || '', failed, failedAt: a.failed?.at || '' };
}

// What's new after an update (2026-11-20): the commits since the version this browser last saw, newest first, each
// with a "This broke something" button. From `git log`; [] when git or the commit isn't there.
export function parseGitLog(text) {
  return String(text || '').split('\n').map((l) => l.split('\u001f')).filter((p) => p.length >= 3 && /^[0-9a-f]{7,40}$/.test(p[0])).map(([hash, date, subject]) => ({ hash, date, subject: subject.trim() }));
}
export async function whatsNew({ since = '', root = ROOT, limit = 30 } = {}) {
  const { execFileSync } = await import('node:child_process');
  const git = (args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] });
  let head = '';
  try { head = git(['rev-parse', '--short', 'HEAD']).trim(); } catch { return { head: '', commits: [] }; }
  const safe = /^[0-9a-f]{7,40}$/.test(String(since)) ? since : '';
  let out = '';
  try { out = git(['log', '--format=%h%x1f%ad%x1f%s', '--date=short', `-n${limit}`, ...(safe ? [`${safe}..HEAD`] : [])]); } catch { out = ''; }
  return { head, commits: parseGitLog(out).filter((c) => !/^Release v/.test(c.subject)) };
}

// One-tap fixes for what Health shows (2026-11-20, the owner: "I like 5"): delete agents left on models that are gone,
// look up prices for cloud models that have none, turn a paused autopilot back on. Each carries what the server needs
// to do it (and re-checks before doing it: index.js health_fix).
export function healthFixes({ startup, autopilot, unpriced = [] }) {
  const fixes = [];
  for (const p of startup?.problems || []) {
    if (!(p.area === 'models' && p.agents?.length)) continue;
    // Leftover test runs can go; the owner's own agents are switched to another model, never deleted (2026-11-20: the
    // Travel agent was on a model removed for zero data retention, and the fix offered was "Delete this agent").
    const test = (a) => /^(eval|practice:|claude:) /i.test(a.name || '');
    const ids = p.agents.map((a) => a.id).filter(Boolean), names = p.agents.map((a) => a.name);
    if (p.agents.every(test)) fixes.push({ kind: 'delete_agents', label: `Delete ${ids.length === 1 ? 'this test run' : `these ${ids.length} test runs`}`, ids, names, model: p.model, about: 'startup' });
    else fixes.push({ kind: 'switch_agents', label: `Switch ${ids.length === 1 ? 'it' : `these ${ids.length} agents`} to Best available`, ids, names, model: p.model, about: 'startup' });
  }
  if (autopilot?.state === 'paused') fixes.push({ kind: 'autopilot_on', label: 'Turn the autopilot on', about: 'autopilot' });
  if (unpriced.length) fixes.push({ kind: 'find_prices', label: `Find prices for ${unpriced.length} cloud model${unpriced.length > 1 ? 's' : ''}`, models: unpriced, about: 'cost' });
  return fixes;
}

export async function healthStatus({ root = ROOT, now = new Date() } = {}) {
  const settings = readJson(path.join(root, 'data', 'settings.json')) || {};
  const startup = readJson(path.join(root, 'data', 'startup-check.json'));
  let errors = [];
  try { errors = (await import('./log.js')).log.recent({ limit: 60 }).filter((l) => l.level !== 'info').slice(-12).reverse(); } catch { /* no log yet */ }
  let intelligence = null;
  try { intelligence = latestVerdict(fs.readFileSync(path.join(root, 'INTELLIGENCE.md'), 'utf8')); } catch { /* no file */ }
  let feedback = [];
  try { feedback = (await import('./feedback.js')).feedbackSummary({ now }); } catch { /* none */ }
  let unpriced = [];
  try {
    const c = await import('./cloud.js');
    const prices = (await import('./cost.js')).cloudPrices();
    unpriced = c.cloudModels().filter((m) => !/^cloud:chatgpt\//.test(m.name) && !prices[m.name] && c.PRESETS[c.parseCloudModel(m.name)?.provider]?.pricingUrl).map((m) => m.name);
  } catch { /* cloud not set up: nothing to price */ }
  return {
    startup: startup ? { at: startup.at, ok: startup.ok, problems: (startup.problems || []).map((p) => p.message) } : null,
    fixes: healthFixes({ startup, autopilot: autopilotSummary(readJson(path.join(root, 'data', 'autopilot.json')), settings), unpriced }),
    errors: errors.map((l) => ({ ts: l.ts, level: l.level, area: l.area, message: l.message })),
    autopilot: autopilotSummary(readJson(path.join(root, 'data', 'autopilot.json')), settings),
    intelligence,
    feedback,
  };
}
