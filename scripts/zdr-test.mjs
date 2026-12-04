// OpenRouter with zero data retention only (2026-11-20, the owner: "add only the ones you can prove you can use with
// ZDR"): every request asks OpenRouter to route only to zero-retention endpoints, and only free, tool-using models whose
// endpoint is on OpenRouter's zero-retention list without a safety-retention exception are offered. Temp files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zdr-'));
for (const [k, f] of [['SETTINGS_FILE', 'settings.json'], ['CLOUD_CONSENT_FILE', 'consent.json'], ['CLOUD_KEYS_FILE', 'keys.dat'], ['CHATGPT_AUTH_FILE', 'auth.dat'], ['TRACE_DIR', 'traces']]) process.env[`AGENT_STUDIO_${k}`] = path.join(tmp, f);
fs.writeFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, JSON.stringify({ cloud: { enabled: true } }));
const c = await import('../server/cloud.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const free = { prompt: '0', completion: '0' };
const list = [
  { model_id: 'inclusionai/ling-3.2-flash:free', pricing: free, safety_retention: false, supported_parameters: ['tools', 'temperature'] },
  { model_id: 'some/free-but-safety-retained:free', pricing: free, safety_retention: true, supported_parameters: ['tools'] },
  { model_id: 'perplexity/pplx-decider-v1.3:free', pricing: free, safety_retention: false, supported_parameters: ['temperature'] },
  { model_id: 'anthropic/paid-model', pricing: { prompt: '0.000003', completion: '0.000015' }, safety_retention: false, supported_parameters: ['tools'] },
];
check('only free, tool-using models with no safety retention qualify', JSON.stringify(c.zdrFreeModels(list)) === '["inclusionai/ling-3.2-flash:free"]', JSON.stringify(c.zdrFreeModels(list)));
const env = { OR_TEST_KEY: 'or-test-key-1234567890' };
c.addPreset('openrouter');
c.setProvider('openrouter', { name: c.PRESETS.openrouter.name, baseUrl: c.PRESETS.openrouter.baseUrl, keyEnv: 'OR_TEST_KEY', models: [], zdrOnly: true });
c.setConsent('openrouter', true);
const calls = [];
const fetchImpl = async (url, init = {}) => {
  calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
  if (String(url).endsWith('/endpoints/zdr')) return new Response(JSON.stringify({ data: list }), { status: 200 });
  return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
};
const models = await c.refreshProviderModels('openrouter', { fetchImpl, env });
check('Refresh models reads OpenRouter\'s zero-retention list and keeps only what qualifies', calls[0].url === 'https://openrouter.ai/api/v1/endpoints/zdr' && JSON.stringify(models) === '["inclusionai/ling-3.2-flash:free"]' && c.cloudConfig().providers.openrouter.zdrOnly === true);
await c.chatCloud({ model: 'cloud:openrouter/inclusionai/ling-3.2-flash:free', messages: [{ role: 'user', content: 'hi' }] }, { fetchImpl, env });
check('every request makes OpenRouter route only to zero-retention endpoints and not collect data', JSON.stringify(calls.at(-1).body.provider) === JSON.stringify({ zdr: true, data_collection: 'deny' }), JSON.stringify(calls.at(-1).body.provider));
c.setProvider('openrouter', { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OR_TEST_KEY', models: ['x/y'] });
check('saving the provider again keeps zero retention on', c.cloudConfig().providers.openrouter.zdrOnly === true);
c.setProvider('google', { name: 'Google AI Studio', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'OR_TEST_KEY', models: ['gemini-4-hydrogen'] });
c.setConsent('google', true);
await c.chatCloud({ model: 'cloud:google/gemini-4-hydrogen', messages: [{ role: 'user', content: 'hi' }] }, { fetchImpl, env });
check('other providers don\'t get OpenRouter\'s routing field', calls.at(-1).body.provider === undefined);
// A model that loses its zero-retention endpoint leaves the list (2026-11-22: Ling stayed listed and every task failed).
c.setProvider('openrouter', { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OR_TEST_KEY', models: ['inclusionai/ling-3.2-flash:free'], zdrOnly: true });
list.length = 0;
let emptyErr = '';
try { await c.refreshProviderModels('openrouter', { fetchImpl, env }); } catch (e) { emptyErr = e.message; }
check('no zero-retention free models left: the old ones are removed, and it says so', /no free models/.test(emptyErr) && !c.cloudConfig().providers.openrouter.models.length && c.cloudConfig().providers.openrouter.zdrOnly === true, emptyErr);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
