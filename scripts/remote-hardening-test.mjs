// Remote hardening, runtime bugfixes, and UI polish checks (2026-11-26).
// Uses temp settings/consent/keys files and stubbed fetch: touches nothing in data/ or the network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };

// 1. CSP & inline-script removal across HTML pages + pre-auth static scripts.
const indexSrc = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
check('server/index.js sets Content-Security-Policy with script-src self (no unsafe-inline) and Plaid/WS',
  /Content-Security-Policy/.test(indexSrc)
  && /script-src 'self' https:\/\/cdn\.plaid\.com/.test(indexSrc)
  && /connect-src 'self' ws: wss: https:\/\/\*\.plaid\.com/.test(indexSrc)
  && /img-src 'self' data: blob: https:\/\/\*\.plaid\.com/.test(indexSrc));
check('server/index.js serves theme.js and login.js before session auth',
  /for \(const f of \[[^\]]*'theme\.js'[^\]]*'login\.js'[^\]]*\]\)/.test(indexSrc));
check('WebSocketServer raises maxPayload >= 8 MB, enables perMessageDeflate, and has 25s ping heartbeat',
  /maxPayload:\s*10\s*\*\s*1024\s*\*\s*1024/.test(indexSrc)
  && /perMessageDeflate:\s*\{\s*threshold:\s*1024\s*\}/.test(indexSrc)
  && /ws\.on\('pong'/.test(indexSrc)
  && /ws\.ping\(\)/.test(indexSrc));
check('hub.broadcast scopes event_delta and screenshot to ws.selectedAgentId when set',
  /SCOPED_WS_TYPES\s*=\s*new Set\(\['event_delta',\s*'screenshot'\]\)/.test(indexSrc)
  && /ws\.selectedAgentId\s*=\s*id\s*\|\|\s*null/.test(indexSrc)
  && /ws\.selectedAgentId\s*!==\s*msg\.agentId/.test(indexSrc));
check('secret WS handlers require decryptSecret',
  /cloud_save_key\s*\([^)]*enc[^)]*\)[\s\S]{0,400}decryptSecret\(enc/.test(indexSrc)
  && /cloud_set_provider\s*\([^)]*enc[^)]*\)[\s\S]{0,400}decryptSecret\(enc/.test(indexSrc)
  && /finance_save_plaid\s*\([^)]*clientIdEnc,\s*secretEnc/.test(indexSrc)
  && /finance_link_done\s*\([^)]*publicTokenEnc/.test(indexSrc));

for (const page of ['index.html', 'login.html', 'experts.html']) {
  const html = fs.readFileSync(path.join(ROOT, 'public', page), 'utf8');
  check(`public/${page} has no inline <script> blocks`, !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html));
}
for (const js of ['theme.js', 'login.js', 'experts.js']) {
  check(`public/${js} exists`, fs.existsSync(path.join(ROOT, 'public', js)));
}

const appJs = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
check('public/app.js uses encryptForServer for cloud keys and Plaid secrets',
  /encryptForServer\(key\)[\s\S]{0,160}cloud_save_key/.test(appJs)
  && /encryptForServer\(rawKey\)[\s\S]{0,240}cloud_set_provider/.test(appJs)
  && /type:\s*'finance_save_plaid',\s*clientIdEnc,\s*secretEnc/.test(appJs)
  && /type:\s*'finance_link_done',\s*publicTokenEnc/.test(appJs));
check('public/app.js uses WS backoff + online/visibilitychange reconnect without WebSocket.OPEN static access',
  /reconnectDelay\s*=\s*Math\.min\(15000/.test(appJs)
  && /addEventListener\('online',\s*reconnectNow\)/.test(appJs)
  && !/WebSocket\.OPEN/.test(appJs));

// 2. jobs.js negative caching for 404 feeds.
const origFetch = globalThis.fetch;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-hard-'));
for (const [k, f] of [['SETTINGS_FILE', 'settings.json'], ['CLOUD_CONSENT_FILE', 'consent.json'], ['CLOUD_KEYS_FILE', 'keys.dat'], ['CHATGPT_AUTH_FILE', 'auth.dat'], ['TRACE_DIR', 'traces']]) {
  process.env[`AGENT_STUDIO_${k}`] = path.join(tmp, f);
}
fs.writeFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, JSON.stringify({ engine: 'ollama', cloud: { enabled: true } }));
process.env.RH_TEST_KEY = 'rh-test-key-1234567890';

try {
  const jobs = await import('../server/jobs.js');
  jobs.clearDeadCache();
  let wwrCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('weworkremotely.com')) { wwrCalls++; return new Response('Not found', { status: 404 }); }
    return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
  };
  await jobs.searchJobs({ query: 'support', sources: ['weworkremotely'] }).catch(() => {});
  const firstCalls = wwrCalls;
  await jobs.searchJobs({ query: 'support', sources: ['weworkremotely'] }).catch(() => {});
  check('jobs.js caches 404 feeds across consecutive calls without re-fetching', firstCalls === 10 && wwrCalls === firstCalls, `${firstCalls} -> ${wwrCalls}`);

  // 3. cloud.js quietIfAlreadyEmpty + cloudVision / cloudThinking.
  const cloud = await import('../server/cloud.js');
  cloud.setProvider('openrouter', { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'RH_TEST_KEY', models: [], zdrOnly: true });
  cloud.setConsent('openrouter', true);
  const emptyZdrFetch = async () => new Response(JSON.stringify({ data: [] }), { status: 200 });
  const quietRes = await cloud.refreshProviderModels('openrouter', { fetchImpl: emptyZdrFetch, quietIfAlreadyEmpty: true });
  check('openrouter ZDR quietIfAlreadyEmpty returns [] when list is already empty', Array.isArray(quietRes) && quietRes.length === 0);
  let manualErr = '';
  try { await cloud.refreshProviderModels('openrouter', { fetchImpl: emptyZdrFetch }); } catch (e) { manualErr = e.message; }
  check('manual openrouter ZDR refresh still explains why no models were returned', /no free models/.test(manualErr), manualErr);

  check('cloudVision detects vision-capable cloud models accurately',
    cloud.cloudVision('cloud:anthropic/claude-sonnet-4.5')
    && cloud.cloudVision('cloud:google/gemini-2.5-flash')
    && cloud.cloudVision('cloud:openai/gpt-5.1')
    && cloud.cloudVision('cloud:openrouter/anthropic/claude-opus-4')
    && !cloud.cloudVision('cloud:groq/llama-3.3-70b-versatile')
    && !cloud.cloudVision('cloud:google/gemini-embedding-001'));
  check('cloudThinking detects thinking-capable cloud models accurately',
    cloud.cloudThinking('cloud:anthropic/claude-sonnet-4.5')
    && cloud.cloudThinking('cloud:google/gemini-2.5-pro')
    && cloud.cloudThinking('cloud:groq/gpt-oss-120b')
    && !cloud.cloudThinking('cloud:groq/llama-3.3-70b-versatile'));

  // 4. llm.js autoOrder ignores parameter counts (120b, 70b, 32b) when comparing generations.
  const llm = await import('../server/llm.js');
  const ranked = llm.autoOrder([
    'cloud:cloudflare/@cf/openai/gpt-oss-120b',
    'cloud:groq/llama-3.3-70b-versatile',
    'cloud:openrouter/qwen/qwen3-32b',
    'cloud:anthropic/claude-sonnet-4.5',
    'cloud:google/gemini-4-hydrogen',
  ], { cooldown: new Map() });
  check('autoOrder ranks claude-sonnet-4.5 and gemini-4 above 120b/70b/32b parameter-named models',
    ranked[0] === 'cloud:anthropic/claude-sonnet-4.5' && ranked[1] === 'cloud:google/gemini-4-hydrogen',
    JSON.stringify(ranked));

  // 5. Async serialized agents.json saves & synchronous shutdown flush.
  check('server/index.js uses serialized async saveAsync() and synchronous saveNowSync() on shutdown',
    /setTimeout\(saveAsync,\s*1000\)/.test(indexSrc)
    && /saveInFlight/.test(indexSrc)
    && /savePending/.test(indexSrc)
    && /await fs\.promises\.writeFile\(`\$\{DATA_FILE\}\.tmp`, data\)/.test(indexSrc)
    && /await renameRetry\(`\$\{DATA_FILE\}\.tmp`, DATA_FILE\)/.test(indexSrc)
    && /renameRetrySync\(`\$\{DATA_FILE\}\.shutdown\.tmp`, DATA_FILE\)/.test(indexSrc)
    && /async function shutdown\(\)[\s\S]{0,300}hub\.shuttingDown = true;[\s\S]{0,60}saveNowSync\(\);/.test(indexSrc));

  // 5b. Malformed WebSocket messages and stray rejections don't end the server (2026-12-05 fuzz of every handler on a
  // fresh Linux install: the message "null" ended it; 2026-12-02 a Stop during an expert plan did).
  check('a WebSocket message that is null, not an object or an inherited name ("__proto__") is ignored before any property read',
    /msg = JSON\.parse\(raw\); \} catch \{ return; \}\s*(?:\/\/[^\n]*\n\s*)*if \(!msg \|\| typeof msg !== 'object' \|\| typeof msg\.type !== 'string' \|\| !Object\.hasOwn\(handlers, msg\.type\)\) return;/.test(indexSrc));
  check('saved agents load through loadAgents, which copies an unreadable agents.json aside before a save can overwrite it',
    /loadAgents\(DATA_FILE, \(d\) => new Agent\(hub, d\)/.test(indexSrc) && !/splitForArchive\(JSON\.parse\(fs\.readFileSync\(DATA_FILE/.test(indexSrc));
  check('an unhandled rejection is logged and the server keeps running',
    /process\.on\('unhandledRejection', \(e\) => \{\s*log\.error\(/.test(indexSrc));

  // 6. Low-RAM watchdog unloads idle llamaServer before warning.
  check('memory watchdog unloads idle llamaServer when free RAM < 1.5 GB and no local agent is active',
    /if \(free < 1\.5\)[\s\S]{0,500}await llamaServer\.stop\(\);[\s\S]{0,120}llamaServer\.emit\(\{ unloaded: true \}\)/.test(indexSrc));

  // 7. run-forever.ps1 checks and heals WireGuard + agent-studio-forward.
  const psSrc = fs.readFileSync(path.join(ROOT, 'run-forever.ps1'), 'utf8');
  check('run-forever.ps1 auto-heals wg-quick@wg0 and agent-studio-forward in Ensure-WslKeepalive',
    /systemctl is-active wg-quick@wg0 agent-studio-forward/.test(psSrc)
    && /systemctl restart wg-quick@wg0 agent-studio-forward/.test(psSrc));
} finally {
  globalThis.fetch = origFetch;
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
