// A self-check right after every start (2026-11-20, the owner: make bugs easier to spot). ChatGPT's models once
// vanished after every restart and nothing said so. Once the server is up it checks what a restart can quietly break
// and writes each problem to the event log (log.js) and the summary to data/startup-check.json:
// - every tool a role lists exists, and each tool's schema carries its own name and a description;
// - signed in with ChatGPT (cloud on) means ChatGPT models are listed;
// - every agent's model is one Ruvo can run.
// startupProblems is pure (tested); runStartupCheck gathers the inputs.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RESULT_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'startup-check.json');

/**
 * The port the server listens on, the same way index.js picks it: PORT, then settings.json, then 4777. The helper
 * scripts (ask, review, coder) use it; a fresh install has no settings.json until a setting changes.
 */
export function configuredPort({ env = process.env, file = path.join(path.dirname(RESULT_FILE), 'settings.json') } = {}) {
  let settings = {};
  try { settings = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* no settings file yet (fresh install): defaults */ }
  return Number(env.PORT) || Number(settings.port) || 4777;
}

/** Whether nothing listens on 127.0.0.1:port yet (a second Ruvo start checks this before anything else). */
export function portFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer().once('error', () => resolve(false)).once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

/** The command that opens url in the default browser: [program, args]. */
export function browserOpenCommand(url, platform = process.platform) {
  // start's first quoted argument is the window title: an empty one (Node quotes '' as "").
  if (platform === 'win32') return ['cmd.exe', ['/c', 'start', '', url]];
  if (platform === 'darwin') return ['open', [url]];
  return ['xdg-open', [url]];
}

// skip: tools a role may list that this OS leaves out on purpose (the desktop tools exist only on Windows).
export function startupProblems({ tools = {}, roles = {}, models = [], agents = [], chatgpt = null, cloudOn = false, skip = new Set() }) {
  const problems = [];
  const names = new Set(Object.keys(tools));
  for (const [name, t] of Object.entries(tools)) {
    const f = t?.schema?.function;
    if (!f) { problems.push({ area: 'tools', message: `Tool ${name} has no schema.` }); continue; }
    if (f.name !== name) problems.push({ area: 'tools', message: `Tool ${name}'s schema is named "${f.name}".` });
    if (!String(f.description || '').trim()) problems.push({ area: 'tools', message: `Tool ${name} has no description.` });
    if (typeof t.run !== 'function') problems.push({ area: 'tools', message: `Tool ${name} has no run function.` });
  }
  for (const [id, r] of Object.entries(roles)) {
    const missing = (r.tools || []).filter((n) => !names.has(n) && !skip.has(n));
    if (missing.length) problems.push({ area: 'tools', message: `Role ${r.name || id} lists tools that don't exist: ${missing.join(', ')}.` });
  }
  const modelNames = new Set(models.map((m) => m.name));
  if (cloudOn && chatgpt?.signedIn && !models.some((m) => /^cloud:chatgpt\//.test(m.name))) {
    problems.push({ area: 'cloud', message: `Signed in with ChatGPT, but no ChatGPT models are listed${chatgpt.models?.length ? ` (${chatgpt.models.length} saved with the sign-in)` : ''}.` });
  }
  if (modelNames.size) {
    const byModel = new Map();
    for (const a of agents) if (a.model && !/^auto:/.test(a.model) && !modelNames.has(a.model)) byModel.set(a.model, [...(byModel.get(a.model) || []), a]);
    // The agents are kept (id and name) so Settings → Health can offer to delete them in one tap (health.js).
    for (const [m, who] of byModel) problems.push({ area: 'models', model: m, agents: who.map((a) => ({ id: a.id, name: a.name })), message: `${who.length} agent${who.length > 1 ? 's use' : ' uses'} ${m}, which isn't available: ${who.slice(0, 5).map((a) => a.name).join(', ')}${who.length > 5 ? '…' : ''}.` });
  }
  return problems;
}

export async function runStartupCheck({ agents, log, file = RESULT_FILE }) {
  const started = Date.now();
  let problems = [];
  try {
    const [{ createTools, WINDOWS_ONLY_TOOLS }, { ROLES },{ listModels }, { cloudConfig }, { status }] = await Promise.all([
      import('./tools.js'), import('./roles.js'), import('./llm.js'), import('./cloud.js'), import('./chatgpt.js'),
    ]);
    const stub = { id: 'startup-check', name: 'startup-check', role: 'general', workspace: '', browser: null, messages: [], extraTools: [], currentRequest: () => '', recordFileChange: () => {}, setActivity: () => {}, askUser: async () => '', hub: { broadcast: () => {} } };
    const models = await listModels().catch((e) => { problems.push({ area: 'models', message: `Couldn't list models: ${e.message}` }); return []; });
    problems.push(...startupProblems({ tools: createTools(stub), roles: ROLES, models, agents: [...agents].filter((a) => !a.parentId).map((a) => ({ id: a.id, name: a.name, model: a.model })), chatgpt: status(), cloudOn: !!cloudConfig().enabled, skip: process.platform === 'win32' ? new Set() : WINDOWS_ONLY_TOOLS }));
  } catch (e) {
    problems.push({ area: 'startup', message: `The startup check itself failed: ${e.message}` });
  }
  for (const p of problems) log?.warn(`startup:${p.area}`, p.message);
  const result = { at: new Date().toISOString(), seconds: Math.round((Date.now() - started) / 100) / 10, ok: !problems.length, problems };
  try { fs.writeFileSync(file, JSON.stringify(result, null, 2)); } catch (e) { log?.warn('startup', `Couldn't save the startup check: ${e.message}`); }
  log?.info('startup', problems.length ? `Startup check: ${problems.length} problem(s)` : 'Startup check: all good');
  return result;
}
