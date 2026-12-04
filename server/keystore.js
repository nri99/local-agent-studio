// Cloud providers' API keys pasted in Settings (the owner, 2026-11-20: "I want to be able to just paste the Google AI
// studio and other provider's API keys directly into agent studio settings and then it just stores the key for me
// securely"). Kept like the ChatGPT sign-in: encrypted for the owner's Windows account (DPAPI, chatgpt.js protect) in
// data/cloud-keys.dat, which no agent tool can read (tools.js isSecretPath, SECRET_MENTION), never backed up, never sent
// back to the page (Settings only learns whether a key is saved), and used only by cloud.js after its checks (cloud on,
// the owner's permission for that provider). Agents' code runs without any keys (cloud.js agentEnv).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { protect, unprotect } from './chatgpt.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
// With a test's own settings file (AGENT_STUDIO_SETTINGS_FILE), the keys file sits next to it, never the real one: a test
// that forgot to name a keys file once used (and printed part of) the owner's real key (2026-11-20).
export const KEYS_FILE = () => process.env.AGENT_STUDIO_CLOUD_KEYS_FILE || (process.env.AGENT_STUDIO_SETTINGS_FILE ? path.join(path.dirname(process.env.AGENT_STUDIO_SETTINGS_FILE), 'cloud-keys.dat') : path.join(DATA, 'cloud-keys.dat'));
const ID = /^[a-z0-9][a-z0-9_-]{0,40}$/i;

// Decrypted once per change of the file (the model list asks often; DPAPI goes through PowerShell).
let cache = { stamp: '', keys: {} };
function loadKeys() {
  let st;
  try { st = fs.statSync(KEYS_FILE()); } catch { cache = { stamp: '', keys: {} }; return cache.keys; }
  const stamp = `${KEYS_FILE()}|${st.mtimeMs}|${st.size}`;
  if (cache.stamp !== stamp) {
    let keys = {};
    try { keys = JSON.parse(unprotect(fs.readFileSync(KEYS_FILE(), 'utf8'))) || {}; } catch { keys = {}; }
    cache = { stamp, keys };
  }
  return cache.keys;
}
function saveKeys(keys) {
  fs.mkdirSync(path.dirname(KEYS_FILE()), { recursive: true });
  const tmp = `${KEYS_FILE()}.tmp`;
  fs.writeFileSync(tmp, protect(JSON.stringify(keys)));
  fs.renameSync(tmp, KEYS_FILE());
  cache = { stamp: '', keys: {} };
}

// What a pasted key must look like: one token, no spaces, a sensible length. Errors never repeat the key.
export function checkKey(key) {
  const k = String(key ?? '').trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '');
  if (!k) throw new Error('Paste the API key first.');
  if (/\s/.test(k)) throw new Error('That doesn\'t look like an API key (it has spaces in it). Paste only the key.');
  if (k.length < 16 || k.length > 400) throw new Error('That doesn\'t look like an API key (keys are usually 20 to 200 characters).');
  return k;
}

export function saveKey(provider, key) {
  if (!ID.test(String(provider))) throw new Error('Unknown provider.');
  const k = checkKey(key);
  saveKeys({ ...loadKeys(), [provider]: k });
  return true;
}
export function deleteKey(provider) {
  const keys = { ...loadKeys() };
  if (!(provider in keys)) return false;
  delete keys[provider];
  saveKeys(keys);
  return true;
}
export const hasKey = (provider) => !!loadKeys()[provider];
// Only cloud.js calls this, for a call it has already allowed.
export const storedKey = (provider) => loadKeys()[provider] || '';
