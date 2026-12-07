// Offline unit + planted-bug tests for server/cfaccess.js (Cloudflare Access JWT verification).
// Run: node scripts/cfaccess-test.mjs
import crypto from 'node:crypto';
import { verifyAccessToken, accessTokenFrom, lastRefusal } from '../server/cfaccess.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey: wrongPrivateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'key-1', use: 'sig', alg: 'RS256' };
const team = 'testteam.cloudflareaccess.com';
const aud = 'aud-tag-123';
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

function signJwt(payload, header = { alg: 'RS256', kid: 'key-1' }, signKey = privateKey) {
  const head = `${b64(header)}.${b64(payload)}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(head), signKey).toString('base64url');
  return `${head}.${sig}`;
}

const nowSec = () => Math.floor(Date.now() / 1000);
const goodPayload = (over = {}) => ({
  iss: `https://${team}`,
  aud: [aud],
  email: 'Alex@Example.com',
  exp: nowSec() + 600,
  nbf: nowSec() - 30,
  ...over,
});
const getKeys = async () => [jwk];
const cfg = { teamDomain: team, aud, emails: ['alex@example.com'] };

// Valid tokens
check('valid JWT with array aud and case-insensitive email returns lowercased email',
  (await verifyAccessToken(signJwt(goodPayload()), cfg, getKeys)) === 'alex@example.com');
check('valid JWT with string aud succeeds',
  (await verifyAccessToken(signJwt(goodPayload({ aud })), cfg, getKeys)) === 'alex@example.com');
check('empty emails allowlist permits any valid token email',
  (await verifyAccessToken(signJwt(goodPayload({ email: 'other@example.com' })), { teamDomain: team, aud, emails: [] }, getKeys)) === 'other@example.com');

// Key rotation fallback (getKeys called first with force=false, then with force=true)
{
  const calls = [];
  const rotatedKeys = async (_t, force = false) => {
    calls.push(force);
    return force ? [jwk] : [{ ...jwk, kid: 'old-key' }];
  };
  const email = await verifyAccessToken(signJwt(goodPayload()), cfg, rotatedKeys);
  check('key rotation retries getKeys with force=true when kid missing in cached keys',
    email === 'alex@example.com' && calls.length === 2 && calls[0] === false && calls[1] === true);
}

// Refusal cases (every boundary in verifyAccessToken)
check('missing teamDomain or aud refuses',
  (await verifyAccessToken(signJwt(goodPayload()), { teamDomain: team }, getKeys)) === null && /incomplete/.test(lastRefusal));
check('missing token refuses',
  (await verifyAccessToken('', cfg, getKeys)) === null && /no Access token/.test(lastRefusal));
check('non-3-part token refuses',
  (await verifyAccessToken('abc.def', cfg, getKeys)) === null && /not a JWT/.test(lastRefusal));
check('undecodable header/payload refuses',
  (await verifyAccessToken('!!!.@@@.###', cfg, getKeys)) === null && /not decodable/.test(lastRefusal));
check('wrong alg (HS256) refuses',
  (await verifyAccessToken(signJwt(goodPayload(), { alg: 'HS256', kid: 'key-1' }), cfg, getKeys)) === null && /unexpected alg/.test(lastRefusal));
check('missing kid refuses',
  (await verifyAccessToken(signJwt(goodPayload(), { alg: 'RS256' }), cfg, getKeys)) === null);
check('unknown kid after forced refresh refuses',
  (await verifyAccessToken(signJwt(goodPayload(), { alg: 'RS256', kid: 'missing' }), cfg, getKeys)) === null && /no Cloudflare key/.test(lastRefusal));
check('tampered signature refuses deterministically',
  (await verifyAccessToken((() => {
    const tok = signJwt(goodPayload());
    const i = tok.lastIndexOf('.') + 1;
    const flipped = tok[i] === 'A' ? 'B' : 'A';
    return `${tok.slice(0, i)}${flipped}${tok.slice(i + 1)}`;
  })(), cfg, getKeys)) === null && /signature/.test(lastRefusal));
check('valid JWT signed by wrong RSA private key refuses with bad signature',
  (await verifyAccessToken(signJwt(goodPayload(), { alg: 'RS256', kid: 'key-1' }, wrongPrivateKey), cfg, getKeys)) === null
  && /bad signature/.test(lastRefusal));
check('wrong issuer refuses',
  (await verifyAccessToken(signJwt(goodPayload({ iss: 'https://evil.cloudflareaccess.com' })), cfg, getKeys)) === null && /issuer/.test(lastRefusal));
check('wrong audience refuses',
  (await verifyAccessToken(signJwt(goodPayload({ aud: ['other-aud'] })), cfg, getKeys)) === null && /audience/.test(lastRefusal));
check('expired token beyond 60s skew refuses',
  (await verifyAccessToken(signJwt(goodPayload({ exp: nowSec() - 120 })), cfg, getKeys)) === null && /expired/.test(lastRefusal));
check('token within 30s clock skew succeeds',
  (await verifyAccessToken(signJwt(goodPayload({ exp: nowSec() - 20 })), cfg, getKeys)) === 'alex@example.com');
check('not-yet-valid nbf beyond 60s skew refuses',
  (await verifyAccessToken(signJwt(goodPayload({ nbf: nowSec() + 180 })), cfg, getKeys)) === null && /expired or not yet valid/.test(lastRefusal));
check('token without email refuses',
  (await verifyAccessToken(signJwt(goodPayload({ email: '' })), cfg, getKeys)) === null && /emails/.test(lastRefusal));
check('email not in allowlist refuses',
  (await verifyAccessToken(signJwt(goodPayload({ email: 'intruder@example.com' })), cfg, getKeys)) === null && /intruder@example\.com/.test(lastRefusal));

// Built-in fetchKeys path (without custom getKeys): stub globalThis.fetch temporarily and restore.
{
  const prevFetch = globalThis.fetch;
  const fetchedUrls = [];
  let errMode = false;
  try {
    globalThis.fetch = async (url) => {
      fetchedUrls.push(String(url));
      if (errMode) return { ok: false, status: 500, json: async () => ({ keys: [] }) };
      return { ok: true, json: async () => ({ keys: [jwk] }) };
    };
    const email1 = await verifyAccessToken(signJwt(goodPayload()), cfg);
    const email2 = await verifyAccessToken(signJwt(goodPayload()), cfg);
    check('default fetchKeys requests team certs, verifies token, and caches certs across calls',
      email1 === 'alex@example.com'
      && email2 === 'alex@example.com'
      && fetchedUrls.length === 1
      && fetchedUrls[0] === `https://${team}/cdn-cgi/access/certs`,
      JSON.stringify(fetchedUrls));

    const errTeam = 'errteam.cloudflareaccess.com';
    const errCfg = { teamDomain: errTeam, aud, emails: ['alex@example.com'] };
    errMode = true;
    const on500 = await verifyAccessToken(signJwt(goodPayload({ iss: `https://${errTeam}` })), errCfg);
    errMode = false;
    const afterRecover = await verifyAccessToken(signJwt(goodPayload({ iss: `https://${errTeam}` })), errCfg);
    check('default fetchKeys refuses HTTP 500 without caching failure and succeeds on next 200',
      on500 === null && afterRecover === 'alex@example.com' && fetchedUrls.length === 4);
  } finally {
    globalThis.fetch = prevFetch;
  }
}

// accessTokenFrom
check('accessTokenFrom reads header first',
  accessTokenFrom({ headers: { 'cf-access-jwt-assertion': 'hdr-tok', cookie: 'CF_Authorization=ck-tok' } }) === 'hdr-tok');
check('accessTokenFrom falls back to CF_Authorization cookie',
  accessTokenFrom({ headers: { cookie: 'a=1; CF_Authorization=ck-tok; b=2' } }) === 'ck-tok');
check('accessTokenFrom returns null when missing',
  accessTokenFrom({ headers: {} }) === null);

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
