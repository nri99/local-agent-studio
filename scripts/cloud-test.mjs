// server/cloud.js: cloud models are off by default and need the owner's explicit permission per provider (2026-11-17).
// Temporary settings and consent files and a fake provider: no real cloud service is called.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-'));
process.env.AGENT_STUDIO_CLOUD_KEYS_FILE = path.join(os.tmpdir(), `cloud-keys-test-${process.pid}.dat`); // never the owner's real keys
process.env.AGENT_STUDIO_SETTINGS_FILE = path.join(tmp, 'settings.json');
process.env.AGENT_STUDIO_CLOUD_CONSENT_FILE = path.join(tmp, 'cloud-consent.json');
const settings = (cloud) => fs.writeFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, JSON.stringify({ engine: 'llamacpp', cloud }));
const env = { TEST_CLOUD_KEY: 'sk-test-123' };
const model = 'cloud:testprov/some-model';
let sent = null;
const fakeFetch = async (url, opts) => {
  sent = { url, opts, body: JSON.parse(opts.body) };
  const sse = 'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\ndata: {"choices":[{"delta":{"content":"there"}}]}\n\ndata: [DONE]\n';
  return { ok: true, status: 200, body: [new TextEncoder().encode(sse)] };
};
try {
  const cloud = await import('../server/cloud.js');
  settings(undefined);
  check('no cloud settings: nothing is listed', cloud.cloudModels({ env }).length === 0);
  const prov = { testprov: { name: 'Test Provider', baseUrl: 'https://api.example.test/v1', keyEnv: 'TEST_CLOUD_KEY', models: ['some-model'] } };
  settings({ enabled: false, providers: prov });
  check('providers set up but cloud off: still nothing listed', cloud.cloudModels({ env }).length === 0);
  let err = '';
  try { await cloud.chatCloud({ model, messages: [{ role: 'user', content: 'my address is ...' }] }, { fetchImpl: fakeFetch, env }); } catch (e) { err = e.message; }
  check('cloud off: a call is refused and nothing is sent', /turned off/.test(err) && sent === null, err);
  settings({ enabled: true, providers: prov });
  check('cloud on: the model is listed, marked not ready without permission', cloud.cloudModels({ env })[0]?.ready === false && /permission/.test(cloud.cloudModels({ env })[0].blocked));
  err = '';
  try { await cloud.chatCloud({ model, messages: [{ role: 'user', content: 'hi' }] }, { fetchImpl: fakeFetch, env }); } catch (e) { err = e.message; }
  check('cloud on but no permission: refused, nothing sent', /permission/.test(err) && /nothing was sent/.test(err) && sent === null, err);
  cloud.setConsent('testprov', true, new Date('2026-11-17T12:00:00Z'));
  check('permission is recorded with the time', cloud.consents().testprov.granted === true && cloud.consents().testprov.at === '2026-11-17T12:00:00.000Z');
  err = '';
  try { await cloud.chatCloud({ model, messages: [{ role: 'user', content: 'hi' }] }, { fetchImpl: fakeFetch, env: {} }); } catch (e) { err = e.message; }
  check('permission but no API key: refused, nothing sent', /No API key/.test(err) && sent === null, err);
  const r = await cloud.chatCloud({ model, messages: [{ role: 'user', content: 'hi' }] }, { fetchImpl: fakeFetch, env });
  check('all three in place: the reply streams back', r.content === 'Hello there', JSON.stringify(r));
  check('the call goes to the provider with the key and the remote model name', sent.url === 'https://api.example.test/v1/chat/completions' && sent.opts.headers.authorization === 'Bearer sk-test-123' && sent.body.model === 'some-model');
  cloud.setConsent('testprov', false);
  sent = null; err = '';
  try { await cloud.chatCloud({ model, messages: [{ role: 'user', content: 'hi' }] }, { fetchImpl: fakeFetch, env }); } catch (e) { err = e.message; }
  check('revoking applies to the very next call', /permission/.test(err) && sent === null, err);
  check('the API key is never written to settings or consent files', !fs.readFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, 'utf8').includes('sk-test') && !fs.readFileSync(process.env.AGENT_STUDIO_CLOUD_CONSENT_FILE, 'utf8').includes('sk-test'));
  // Provider setup from Settings: https only, a variable NAME for the key, never the key itself.
  let perr = '';
  try { cloud.setProvider('bad', { baseUrl: 'http://api.example.test/v1', keyEnv: 'X_KEY', models: ['m'] }); } catch (e) { perr = e.message; }
  check('a provider address must be https', /https/.test(perr), perr);
  perr = '';
  try { cloud.setProvider('bad', { baseUrl: 'https://api.example.test/v1', keyEnv: 'sk-live-abc123', models: ['m'] }); } catch (e) { perr = e.message; }
  check('a pasted key instead of a variable name is refused', /NAME of an environment variable/.test(perr), perr);
  const added = cloud.setProvider('openrouter', { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1/', keyEnv: 'OPENROUTER_API_KEY', models: 'anthropic/claude-sonnet-5.5, openai/gpt-6.1' });
  check('a provider is added with its models; adding one leaves cloud as it was', added.models.length === 2 && added.baseUrl === 'https://openrouter.ai/api/v1' && cloud.cloudConfig().enabled === true);
  check('a new provider has no permission until the owner grants it', !cloud.hasConsent('openrouter'));
  cloud.setProvider('openrouter', { remove: true });
  check('a provider can be removed', !cloud.cloudConfig().providers.openrouter);
  check('local model names are not cloud models', !cloud.isCloudModel('Qwen3.5-9B-IQ4_XS') && cloud.isCloudModel(model));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
