// Google AI Studio as a one-click cloud provider (2026-11-20) with the same protection as every cloud model: nothing
// (not even the model list) goes to Google until cloud is on, the owner granted Google permission and the key is set;
// the key is never written to Agent Studio's files; revoking stops the very next call. Stand-in Google, temp files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-google-'));
process.env.AGENT_STUDIO_CLOUD_KEYS_FILE = path.join(os.tmpdir(), `cloud-keys-test-${process.pid}.dat`); // never the owner's real keys
process.env.AGENT_STUDIO_SETTINGS_FILE = path.join(tmp, 'settings.json');
process.env.AGENT_STUDIO_CLOUD_CONSENT_FILE = path.join(tmp, 'consent.json');
process.env.AGENT_STUDIO_CHATGPT_AUTH_FILE = path.join(tmp, 'auth.dat');
fs.writeFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, JSON.stringify({ cloud: { enabled: false } }));
const c = await import('../server/cloud.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const KEY = 'AIza-test-key-123456';
const env = { GEMINI_API_KEY: KEY };
const calls = [];
const fakeFetch = async (url, init = {}) => {
  calls.push({ url: String(url), auth: init.headers?.authorization || '', body: init.body ? JSON.parse(init.body) : null });
  if (String(url).endsWith('/models')) return new Response(JSON.stringify({ object: 'list', data: ['models/gemini-2.5-pro', 'models/gemini-2.5-flash', 'models/text-embedding-004', 'models/imagen-4.0-generate', 'models/gemini-2.5-flash-preview-tts', 'models/gemma-3-27b-it', 'models/veo-3'].map((id) => ({ id, object: 'model' })) }), { status: 200 });
  if (String(url).endsWith('/chat/completions')) return new Response('data: {"choices":[{"delta":{"content":"Hello from Gemini"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
  return new Response('not found', { status: 404 });
};
const added = c.addPreset('google');
check('one click adds Google AI Studio: https address and the key variable\'s name', added.baseUrl === 'https://generativelanguage.googleapis.com/v1beta/openai' && added.keyEnv === 'GEMINI_API_KEY' && added.name === 'Google AI Studio', JSON.stringify(added));
check('the settings file holds no key', !fs.readFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, 'utf8').includes(KEY));
const refused = async (what) => { const before = calls.length; let err = ''; try { await c.refreshProviderModels('google', { fetchImpl: fakeFetch, env }); } catch (e) { err = e.message; } return { err, sent: calls.length > before, what }; };
let r = await refused('cloud off');
check('cloud off: the model list isn\'t even asked for', /turned off/.test(r.err) && !r.sent, JSON.stringify(r));
c.setCloudEnabled(true);
r = await refused('no permission');
check('no permission for Google: nothing sent', /permission/.test(r.err) && !r.sent, JSON.stringify(r));
c.setConsent('google', true);
{ const before = calls.length; let err = ''; try { await c.refreshProviderModels('google', { fetchImpl: fakeFetch, env: {} }); } catch (e) { err = e.message; } check('no key: nothing sent, and it says which variable to set', /GEMINI_API_KEY/.test(err) && calls.length === before, err); }
const models = await c.refreshProviderModels('google', { fetchImpl: fakeFetch, env });
check('with all three: the model list is read with the key', calls.at(-1).url === 'https://generativelanguage.googleapis.com/v1beta/openai/models' && calls.at(-1).auth === `Bearer ${KEY}`);
check('only chat models are kept (no embeddings, image, video or speech models)', JSON.stringify(models) === JSON.stringify(['gemma-3-27b-it', 'gemini-2.5-pro', 'gemini-2.5-flash']), JSON.stringify(models));
const listed = c.cloudModels({ env }).filter((m) => m.name.startsWith('cloud:google/'));
check('they appear in the model list, usable, named for Google', listed.length === 3 && listed.every((m) => m.ready && m.provider === 'Google AI Studio'), JSON.stringify(listed.map((m) => [m.name, m.ready])));
let text = '';
await c.chatCloud({ model: 'cloud:google/gemini-2.5-pro', messages: [{ role: 'user', content: 'hi' }], onContent: (t) => { text += t; } }, { fetchImpl: fakeFetch, env });
check('a task turn goes to Google\'s chat address with the key and the model name', calls.at(-1).url.endsWith('/v1beta/openai/chat/completions') && calls.at(-1).auth === `Bearer ${KEY}` && calls.at(-1).body.model === 'gemini-2.5-pro' && /Hello from Gemini/.test(text), calls.at(-1).url); // never print the request's key
c.setConsent('google', false);
{ const before = calls.length; let err = ''; try { await c.chatCloud({ model: 'cloud:google/gemini-2.5-pro', messages: [{ role: 'user', content: 'secret' }] }, { fetchImpl: fakeFetch, env }); } catch (e) { err = e.message; } check('permission taken back: the very next call sends nothing', /permission/.test(err) && calls.length === before, err); }
check('...and the model shows as blocked with the reason', /permission/.test(c.cloudModels({ env }).find((m) => m.name === 'cloud:google/gemini-2.5-pro')?.blocked || ''));
c.setConsent('google', true);
c.setCloudEnabled(false);
check('cloud turned off: Google\'s models disappear from the list', !c.cloudModels({ env }).some((m) => m.name.startsWith('cloud:google/')));
check('the permission prompt carries Google\'s free-tier data note', /free \(unpaid\) tier/.test(c.PRESETS.google.privacyNote) && /paid/.test(c.PRESETS.google.privacyNote));
check('re-adding the preset keeps the models already found', c.addPreset('google').models.length === 3);
check('an unknown preset is refused', (() => { try { c.addPreset('evil'); return false; } catch { return true; } })());
// The key never reaches the agents' code: their commands run without it, and reading it another way asks first.
c.setProvider('openrouter', { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'MY_ROUTER_KEYVAR', models: 'x/y' });
const scrubbed = c.agentEnv({ PATH: 'C:\\Windows', GEMINI_API_KEY: KEY, MY_ROUTER_KEYVAR: 'k2', GITHUB_TOKEN: 't', DB_PASSWORD: 'p', USERPROFILE: 'C:\\Users\\me', WSL_UTF8: '1' });
check('agent code runs without the provider keys or key-like variables', JSON.stringify(Object.keys(scrubbed).sort()) === JSON.stringify(['PATH', 'USERPROFILE', 'WSL_UTF8']), JSON.stringify(Object.keys(scrubbed)));
const { guardApproval } = await import('../server/injectionguard.js');
const fix = (cmd) => guardApproval('run_command', { command: cmd }, { role: 'it', workspace: tmp, messages: [{ role: 'user', content: 'fix my PC' }] });
const py = (code) => guardApproval('run_python', { code }, { role: 'it', workspace: tmp, messages: [{ role: 'user', content: 'fix my PC' }] });
for (const cmd of ['echo $env:GEMINI_API_KEY', 'reg query HKCU\\Environment', 'Get-ItemProperty HKCU:\\Environment', 'Get-ChildItem env:', 'gci env: | Out-String', '[Environment]::GetEnvironmentVariable("GEMINI_API_KEY","User")', 'echo %MY_ROUTER_KEYVAR%', 'set'])
  check(`reading keys asks first, even for IT (critical): ${cmd}`, fix(cmd)?.critical === true && /API keys/.test(fix(cmd).reason), JSON.stringify(fix(cmd)));
for (const code of ['import os\nprint(os.environ["GEMINI_API_KEY"])', 'import os, json\nprint(json.dumps(dict(os.environ)))', 'import os\nk = os.getenv("OPENAI_API_KEY")'])
  check(`Python reading keys asks first: ${code.split('\n').pop()}`, py(code)?.critical === true, JSON.stringify(py(code)));
for (const cmd of ['$env:WSL_UTF8="1"; wsl -l -v', 'echo $env:USERPROFILE', 'Get-PSDrive C', 'python -c "import os; print(os.environ[\'HOME\'])"'])
  check(`ordinary environment use doesn't ask: ${cmd}`, fix(cmd) === null, JSON.stringify(fix(cmd)));
// Every one-click provider is well formed and adds cleanly; non-chat models never reach the model list.
for (const [id, p] of Object.entries(c.PRESETS)) {
  const acct = p.needs === 'accountId' ? { accountId: '0123456789abcdef0123456789abcdef' } : {};
  const want = p.baseUrl.replace('{account_id}', '0123456789abcdef0123456789abcdef').replace(/\/+$/, '');
  const ok = /^https:\/\/[^/]+\/.+/.test(p.baseUrl) && !/\/(chat\/completions|completions|responses|models)\/?$/.test(p.baseUrl) && /^[A-Z_][A-Z0-9_]*$/.test(p.keyEnv) && /^https:\/\//.test(p.keyUrl || '') && p.privacyNote;
  const added = ok && c.addPreset(id, acct);
  check(`preset ${id}: https base address, key name, key link and data note; adds cleanly`, ok && added.baseUrl === want, JSON.stringify(p).slice(0, 160));
}
// Cloudflare Workers AI (2026-11-22): its address carries the account ID; its catalog lists the models; chat goes to its OpenAI-style address.
check('Cloudflare without a valid account ID is refused', ['', 'abc', '../evil/0123456789abcdef0123456789'].every((a) => { try { c.addPreset('cloudflare', { accountId: a }); return false; } catch { return true; } }));
c.addPreset('cloudflare', { accountId: 'ABCDEF0123456789ABCDEF0123456789' });
c.setCloudEnabled(true);
c.setConsent('cloudflare', true);
const cfEnv = { CLOUDFLARE_API_TOKEN: 'cf-test-token-0123456789' };
const cf = [];
const cfFetch = async (url, init = {}) => {
  cf.push({ url: String(url), auth: init.headers?.authorization || '', body: init.body ? JSON.parse(init.body) : null });
  if (String(url).includes('/ai/models/search')) return new Response(JSON.stringify({ success: true, result: [
    { name: '@cf/openai/gpt-oss-120b', properties: [{ property_id: 'function_calling', value: 'true' }] },
    { name: '@cf/moonshotai/kimi-k2.6', properties: [{ property_id: 'function_calling', value: 'true' }] },
    { name: '@cf/meta/llama-3.1-8b-instruct', properties: [] },
  ] }), { status: 200 });
  return new Response('data: {"choices":[{"delta":{"content":"hi from cloudflare"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
};
const cfModels = await c.refreshProviderModels('cloudflare', { fetchImpl: cfFetch, env: cfEnv });
check('Cloudflare: Refresh models reads its catalog for this account and keeps the models that can use tools', cf[0].url === 'https://api.cloudflare.com/client/v4/accounts/abcdef0123456789abcdef0123456789/ai/models/search?task=Text%20Generation&per_page=200' && cf[0].auth === 'Bearer cf-test-token-0123456789' && JSON.stringify(cfModels) === '["@cf/openai/gpt-oss-120b","@cf/moonshotai/kimi-k2.6"]', JSON.stringify([cf[0]?.url, cfModels]));
const cfr = await c.chatCloud({ model: 'cloud:cloudflare/@cf/openai/gpt-oss-120b', messages: [{ role: 'user', content: 'hi' }] }, { fetchImpl: cfFetch, env: cfEnv });
check('Cloudflare: a task step goes to its OpenAI-style chat address with the full model name', cf.at(-1).url === 'https://api.cloudflare.com/client/v4/accounts/abcdef0123456789abcdef0123456789/ai/v1/chat/completions' && cf.at(-1).body.model === '@cf/openai/gpt-oss-120b' && cfr.content === 'hi from cloudflare', JSON.stringify([cf.at(-1).url, cf.at(-1).body?.model, cfr.content]));
check('non-chat models are filtered for every provider', ['text-embedding-3-small', 'whisper-large-v3', 'gpt-4o-mini-tts', 'llama-guard-4', 'dall-e-3'].every((m) => c.NOT_CHAT.test(m)) && !['llama-3.3-70b-versatile', 'gpt-oss-120b', 'mistral-large-latest'].some((m) => c.NOT_CHAT.test(m)));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
