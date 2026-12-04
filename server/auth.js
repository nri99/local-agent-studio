// Password login for Agent Studio. Anyone who can use the UI can run commands on this computer, so
// once the app is reachable from the internet (e.g. through a tunnel) a login is essential.
// - The password is stored only as a scrypt hash in data/auth.json.
// - On first start a random password is generated and written to data/initial-password.txt so the
//   owner can read it locally; it can be changed from the UI.
// - Sessions are random tokens in an HttpOnly, Secure, SameSite=Strict cookie, stored hashed.
// - Failed logins are rate limited globally (behind a tunnel every client has the same address).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUTH_FILE = path.join(ROOT, 'data', 'auth.json');
const SESSIONS_FILE = path.join(ROOT, 'data', 'sessions.json');
export const INITIAL_PASSWORD_FILE = path.join(ROOT, 'data', 'initial-password.txt');
const COOKIE = 'as_session';
const SESSION_DAYS = 30;
const MAX_FAILURES = 8; // per 15 minutes, across all clients
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = (password, salt) => crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
}

function generatePassword() {
  // 20 characters from an unambiguous alphabet (~100 bits), grouped for readability.
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(20);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return chars.match(/.{5}/g).join('-');
}

export function setPassword(password) {
  if (typeof password !== 'string' || password.length < 10) throw new Error('Use at least 10 characters.');
  const salt = crypto.randomBytes(16).toString('hex');
  writeJson(AUTH_FILE, { salt, hash: scrypt(password, salt), updatedAt: new Date().toISOString() });
}

// Creates a password on first start. Returns the new password (also saved to a file), or null.
export function ensurePassword() {
  if (process.env.AGENT_STUDIO_PASSWORD && !fs.existsSync(AUTH_FILE)) setPassword(process.env.AGENT_STUDIO_PASSWORD);
  if (fs.existsSync(AUTH_FILE)) return null;
  const pw = generatePassword();
  setPassword(pw);
  fs.writeFileSync(INITIAL_PASSWORD_FILE, `Agent Studio password (generated ${new Date().toISOString()}):\n${pw}\n\nChange it after logging in, then delete this file.\n`, { mode: 0o600 });
  return pw;
}

export function checkPassword(password) {
  const auth = readJson(AUTH_FILE, null);
  if (!auth || typeof password !== 'string') return false;
  const a = Buffer.from(scrypt(password, auth.salt), 'hex');
  const b = Buffer.from(auth.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- sessions ----------------------------------------------------------------------

let sessions = readJson(SESSIONS_FILE, {}); // sha256(token) -> { created, expires }
const saveSessions = () => writeJson(SESSIONS_FILE, sessions);

function pruneSessions() {
  const now = Date.now();
  for (const [k, v] of Object.entries(sessions)) if (v.expires < now) delete sessions[k];
}

export function createSession() {
  pruneSessions();
  const entries = Object.entries(sessions).sort((a, b) => (a[1].created || 0) - (b[1].created || 0));
  while (entries.length >= 50) delete sessions[entries.shift()[0]];
  const token = crypto.randomBytes(32).toString('base64url');
  sessions[sha256(token)] = { created: Date.now(), expires: Date.now() + SESSION_DAYS * 86400e3 };
  saveSessions();
  return token;
}

export function endSession(token) {
  if (token) delete sessions[sha256(token)];
  saveSessions();
}

// Signs out every device (used after a password change).
export function endAllSessions(exceptToken) {
  const keep = exceptToken ? sha256(exceptToken) : null;
  sessions = keep && sessions[keep] ? { [keep]: sessions[keep] } : {};
  saveSessions();
}

export function tokenFromCookie(header = '') {
  for (const part of header.split(/;\s*/)) {
    const [k, ...v] = part.split('=');
    if (k === COOKIE) {
      try { return decodeURIComponent(v.join('=')); } catch { /* malformed cookie */ return null; }
    }
  }
  return null;
}

export function validSession(token) {
  if (!token) return false;
  const s = sessions[sha256(token)];
  return !!s && s.expires > Date.now();
}

export function sessionCookie(token, { clear = false } = {}) {
  // Secure is honored by browsers on https and on http://localhost alike.
  return `${COOKIE}=${clear ? '' : encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${clear ? 0 : SESSION_DAYS * 86400}`;
}

// ---- rate limiting -------------------------------------------------------------------

const failures = [];
export function loginBlockedFor() {
  const now = Date.now();
  while (failures.length && failures[0] < now - FAILURE_WINDOW_MS) failures.shift();
  return failures.length >= MAX_FAILURES ? Math.ceil((failures[0] + FAILURE_WINDOW_MS - now) / 60000) : 0;
}
export function recordFailure() {
  failures.push(Date.now());
}
