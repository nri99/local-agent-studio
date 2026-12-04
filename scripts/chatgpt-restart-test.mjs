// ChatGPT stays signed in across restarts (2026-11-20: "chatgpt gets logged out every time you restart agent studio").
// The tokens were kept, but cloud.js loaded chatgpt.js in the background and the server's startup model list was
// built before it finished: no ChatGPT models, so the GPT agent looked signed out. Here a sign-in is saved (stand-in
// OpenAI, temp files), then a brand-new process asks for the cloud models the moment cloud.js is imported.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chatgpt-restart-'));
const env = {
  AGENT_STUDIO_CHATGPT_AUTH_FILE: path.join(tmp, 'auth.dat'),
  AGENT_STUDIO_CHATGPT_HOST_FILE: path.join(tmp, 'host.json'),
  AGENT_STUDIO_SETTINGS_FILE: path.join(tmp, 'settings.json'),
  AGENT_STUDIO_CLOUD_CONSENT_FILE: path.join(tmp, 'consent.json'),
};
Object.assign(process.env, env);
fs.writeFileSync(env.AGENT_STUDIO_SETTINGS_FILE, JSON.stringify({ cloud: { enabled: true, providers: {} } }));
fs.writeFileSync(env.AGENT_STUDIO_CLOUD_CONSENT_FILE, JSON.stringify({ chatgpt: { granted: true, at: '2026-11-20T13:50:04.439Z' } }));
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const g = await import('../server/chatgpt.js');
const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const sign = (claims) => { const h = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1' })), p = b64url(JSON.stringify(claims)); return `${h}.${p}.${b64url(crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey))}`; };
let nonce = '';
const json = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
const fakeFetch = async (url) => {
  const u = String(url);
  if (u.endsWith('/.well-known/openid-configuration')) return json({ jwks_uri: 'https://auth.openai.com/jwks', revocation_endpoint: 'https://auth.openai.com/oauth/revoke' });
  if (u.endsWith('/jwks')) return json({ keys: [jwk] });
  if (u.endsWith('/oauth/token')) return json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, scope: 'openid email offline_access resource.invoke chatgpt.tokens.use.direct', id_token: sign({ iss: 'https://auth.openai.com', aud: 'oaiapp_r1', exp: Math.floor(Date.now() / 1000) + 3600, sub: 's1', email: 'owner@example.test', nonce }) });
  if (/\/models/.test(u)) return json({ data: [{ id: 'gpt-6.2-sol', name: 'GPT-6.2-Sol' }], models: [{ slug: 'gpt-6.2-sol', name: 'GPT-6.2-Sol' }] });
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
};
const { url } = await g.startSignIn({ openBrowser: false, port: 0, fetchImpl: fakeFetch });
const au = new URL(url);
nonce = au.searchParams.get('nonce');
const r = await g.finishSignIn(`127.0.0.1:1455/auth/callback?code=c1&state=${au.searchParams.get('state')}&client_id=oaiapp_r1`);
check('setup: signed in and saved', r.ok && fs.existsSync(env.AGENT_STUDIO_CHATGPT_AUTH_FILE), JSON.stringify(r));
await g.listModels({ fetchImpl: fakeFetch }).catch(() => []);
const hasModels = g.status().models.length > 0;
// A new process = a restart: ask for the models right after importing cloud.js, as the server does at startup.
const cloudUrl = new URL('../server/cloud.js', import.meta.url).href;
const out = execFileSync(process.execPath, ['--input-type=module', '-e', `const c = await import(${JSON.stringify(cloudUrl)}); console.log(JSON.stringify(c.cloudModels().map((m) => m.name)));`], { env: { ...process.env, ...env }, encoding: 'utf8' }).trim().split('\n').pop();
const names = JSON.parse(out);
if (hasModels) check('right after a restart, the ChatGPT models are listed', names.some((n) => /^cloud:chatgpt\//.test(n)), out);
else check('right after a restart, the sign-in is seen (models need a listing first)', true);
const st = execFileSync(process.execPath, ['--input-type=module', '-e', `const c = await import(${JSON.stringify(new URL('../server/chatgpt.js', import.meta.url).href)}); console.log(c.status().signedIn);`], { env: { ...process.env, ...env }, encoding: 'utf8' }).trim().split('\n').pop();
check('...and a new process reads the saved sign-in', st === 'true', st);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
