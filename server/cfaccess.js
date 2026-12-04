// Sign-in through Cloudflare Access. example.org sits behind a Cloudflare Access login; for every
// request that passed it, Cloudflare adds a token (Cf-Access-Jwt-Assertion header, CF_Authorization
// cookie) signed with the team's private key. A valid token for an allowed email signs the user in to
// Agent Studio too, so there is no second password on the phone. The token can't be forged without
// Cloudflare's key, and is checked for the right team (issuer), application (audience), expiry and
// email. Opening the app on the PC itself (localhost) still uses the password.
//
// data/settings.json:
//   "cloudflareAccess": { "teamDomain": "<team>.cloudflareaccess.com", "aud": "<application AUD tag>",
//                         "emails": ["you@example.com"] }
import crypto from 'node:crypto';

const CERTS_TTL_MS = 60 * 60 * 1000;
let certs = { at: 0, team: '', keys: [] };

async function fetchKeys(team, force = false) {
  if (!force && certs.team === team && Date.now() - certs.at < CERTS_TTL_MS) return certs.keys;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Cloudflare certs HTTP ${res.status}`);
  const keys = (await res.json()).keys || [];
  certs = { at: Date.now(), team, keys };
  return keys;
}

const b64json = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

// Returns the signed-in email when `token` is a valid Access token for this app, else null.
// `getKeys(team, force)` is injectable for tests.
// Why the last token was refused (for the server log; never contains the token itself).
export let lastRefusal = '';
const refuse = (why) => { lastRefusal = why; return null; };

export async function verifyAccessToken(token, config, getKeys = fetchKeys) {
  const { teamDomain, aud, emails = [] } = config || {};
  if (!teamDomain || !aud) return refuse('cloudflareAccess settings incomplete');
  if (!token) return refuse('no Access token on the request');
  const parts = String(token).split('.');
  if (parts.length !== 3) return refuse('token is not a JWT');
  let header, payload;
  try { header = b64json(parts[0]); payload = b64json(parts[1]); } catch { return refuse('token not decodable'); }
  if (header.alg !== 'RS256' || !header.kid) return refuse(`unexpected alg ${header.alg}`);
  let keys = await getKeys(teamDomain).catch(() => []);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { keys = await getKeys(teamDomain, true).catch(() => []); jwk = keys.find((k) => k.kid === header.kid); } // key rotation
  if (!jwk) return refuse(`no Cloudflare key with kid ${header.kid}`);
  let ok = false;
  try {
    ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  } catch (e) { return refuse(`signature check error: ${e.message}`); }
  if (!ok) return refuse('bad signature');
  const now = Date.now() / 1000;
  if (payload.iss !== `https://${teamDomain}`) return refuse(`issuer ${payload.iss}`);
  if (!(Array.isArray(payload.aud) ? payload.aud : [payload.aud]).includes(aud)) return refuse(`audience ${JSON.stringify(payload.aud)}`);
  if (!(payload.exp > now - 60) || (payload.nbf && payload.nbf > now + 60)) return refuse('token expired or not yet valid');
  const email = String(payload.email || '').toLowerCase();
  if (!email || (emails.length && !emails.map((e) => String(e).toLowerCase()).includes(email))) {
    return refuse(`${email || 'no email'} is not in cloudflareAccess.emails`);
  }
  return email;
}

// The Access token on a request: Cloudflare's header, or its cookie.
export function accessTokenFrom(req) {
  return req.headers['cf-access-jwt-assertion'] || (req.headers.cookie || '').match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1] || null;
}
