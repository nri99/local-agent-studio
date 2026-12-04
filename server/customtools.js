// Tools agents write for themselves. When an agent has built something reusable (a price checker,
// a log parser, a report formatter), save_tool stores it after a successful test run, and every agent
// can then call it as my_<name>. Stored in data/custom-tools/ as <name>.json plus the script.
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CUSTOM_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'custom-tools');
export const NAME_RE = /^[a-z][a-z0-9_]{2,39}$/;

const HEADERS = {
  python: 'import json, os, sys\nargs = json.loads(os.environ.get("TOOL_ARGS") or "{}")\n# ---- tool code ----\n',
  powershell: '$ToolArgs = $env:TOOL_ARGS | ConvertFrom-Json\n# ---- tool code ----\n',
};
export const EXT = { python: '.py', powershell: '.ps1' };

let cache = { at: 0, list: [] };

// [{ name, description, language, parameters: { arg: { type, description, required } }, created, uses }]
export function listCustomTools() {
  if (Date.now() - cache.at < 3000) return cache.list;
  let list = [];
  try {
    list = fsSync.readdirSync(CUSTOM_DIR).filter((f) => f.endsWith('.json')).map((f) => {
      try { return JSON.parse(fsSync.readFileSync(path.join(CUSTOM_DIR, f), 'utf8')); } catch { return null; }
    }).filter((t) => t && NAME_RE.test(t.name));
  } catch { /* no tools yet */ }
  cache = { at: Date.now(), list };
  return list;
}

export function scriptPath(def) {
  return path.join(CUSTOM_DIR, `${def.name}${EXT[def.language]}`);
}

// Writes the script (with the argument-loading header) to a temporary path for a test run.
export async function writeScript(file, language, code) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, HEADERS[language] + code, 'utf8');
}

export async function saveCustomTool(def, code) {
  await fs.mkdir(CUSTOM_DIR, { recursive: true });
  await writeScript(scriptPath(def), def.language, code);
  await fs.writeFile(path.join(CUSTOM_DIR, `${def.name}.json`), JSON.stringify({ ...def, code }, null, 1));
  cache.at = 0;
}

export async function deleteCustomTool(name) {
  if (!NAME_RE.test(name)) return;
  for (const ext of ['.json', '.py', '.ps1']) await fs.rm(path.join(CUSTOM_DIR, `${name}${ext}`), { force: true });
  cache.at = 0;
}

export function recordUse(name) {
  const file = path.join(CUSTOM_DIR, `${name}.json`);
  try {
    const def = JSON.parse(fsSync.readFileSync(file, 'utf8'));
    def.uses = (def.uses || 0) + 1;
    fsSync.writeFileSync(file, JSON.stringify(def, null, 1));
  } catch { /* best effort */ }
}
