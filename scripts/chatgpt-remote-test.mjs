// Sign in with ChatGPT from another device (2026-11-20: Agent Studio used through its own website): the browser there
// can't reach the PC's 127.0.0.1 at the end, so the owner pastes that address and finishSignIn completes the same
// checked exchange. Wrong state, wrong addresses and no pending sign-in are refused. Stand-in OpenAI, no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chatgpt-remote-'));
process.env.AGENT_STUDIO_CHATGPT_AUTH_FILE = path.join(tmp, 'auth.dat');
process.env.AGENT_STUDIO_CHATGPT_HOST_FILE = path.join(tmp, 'host.json');
const g = await import('../server/chatgpt.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' };
const sign = (claims) => { const h = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1' })), p = b64url(JSON.stringify(claims)); return `${h}.${p}.${b64url(crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey))}`; };
let nonce = '';
const fakeFetch = async (url, init = {}) => {
  const u = String(url);
  const json = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
  if (u.endsWith('/.well-known/openid-configuration')) return json({ jwks_uri: 'https://auth.openai.com/jwks', revocation_endpoint: 'https://auth.openai.com/oauth/revoke' });
  if (u.endsWith('/jwks')) return json({ keys: [jwk] });
  if (u.endsWith('/oauth/token')) return json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600, scope: 'openid email profile offline_access resource.invoke chatgpt.tokens.use.direct', id_token: sign({ iss: 'https://auth.openai.com', aud: 'oaiapp_r1', exp: Math.floor(Date.now() / 1000) + 3600, sub: 's1', email: 'owner@example.test', nonce }) });
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
};
check('no pending sign-in: a clear message', /No ChatGPT sign-in is waiting/.test((await g.finishSignIn('http://127.0.0.1:1455/auth/callback?code=x&state=y')).message));
let done = null;
const finished = new Promise((r) => { done = r; });
const { url } = await g.startSignIn({ openBrowser: false, port: 0, fetchImpl: fakeFetch, onDone: (e) => done(e) });
const au = new URL(url);
nonce = au.searchParams.get('nonce');
const cb = `${au.searchParams.get('redirect_uri')}?code=c1&state=${au.searchParams.get('state')}&client_id=oaiapp_r1&scope=chatgpt.tokens.use.direct`;
check('while waiting, Settings gets the sign-in link (to open it again from any device)', g.status().pendingUrl === url);
check('something that isn\'t the sign-in address is refused, and the sign-in keeps waiting', /doesn't look like the sign-in address/.test((await g.finishSignIn('https://chatgpt.com/')).message) && g.status().pending);
check('a code without its state is refused', /whole address/.test((await g.finishSignIn('code=abc')).message) && g.status().pending);
// The shapes phones copy the address in (all are read as the same callback).
const q = `code=c1&state=${au.searchParams.get('state')}&client_id=oaiapp_r1`;
for (const [what, s] of [['no http://', `127.0.0.1:1455/auth/callback?${q}`], ['spaces and a line break', ` http://127.0.0.1:1455/auth/callback?\n${q} `], ['percent-encoded', encodeURIComponent(`http://127.0.0.1:1455/auth/callback?${q}`)], ['only the query', `?${q}`]]) {
  const u = g.readPastedCallback(s);
  check(`a pasted address ${what} is read`, u && u.searchParams.get('code') === 'c1' && u.searchParams.get('state') === au.searchParams.get('state'), String(u));
}
check('a rejection shows in Settings\' status', /doesn't look like the sign-in address/.test((await g.finishSignIn('hello')).message) && /doesn't look like/.test(g.status().lastError));
const r = await g.finishSignIn(`127.0.0.1:1455/auth/callback?${q}`);
check('the pasted address (as the remote browser shows it) completes the sign-in', r.ok === true && /Signed in with ChatGPT/.test(r.message), JSON.stringify(r));
check('...with the same checks: signed in, plan allowed, account email', g.status().signedIn && g.status().planEnabled && g.status().email === 'owner@example.test');
check('onDone fires once (the PC side refreshes Settings)', (await finished) === null);
check('after finishing, nothing is waiting', !g.status().pending && /No ChatGPT sign-in is waiting/.test((await g.finishSignIn(cb)).message));
// A second attempt with the wrong state.
const p2 = new Promise((res) => { done = res; });
const { url: url2 } = await g.startSignIn({ openBrowser: false, port: 0, fetchImpl: fakeFetch, onDone: (e) => done(e) });
const r2 = await g.finishSignIn(`http://127.0.0.1:1455/auth/callback?code=c2&state=NOT-${new URL(url2).searchParams.get('state')}`);
check('a pasted address from another sign-in (wrong state) is refused', r2.ok === false && /did not match/.test(r2.message), JSON.stringify(r2));
check('...and ends that attempt', (await p2) instanceof Error && !g.status().pending);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
