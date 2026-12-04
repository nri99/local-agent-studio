// Which experts the big model uses while READING prompts (2026-11-13). Prompt batches run their expert math on the
// GPU, which the live log (experts.js, CPU side) can't see, and reading it back would slow the model. So: every big
// model prompt Agent Studio sends for a review is saved (savePrompt), and when Agent Studio is idle (no model loaded)
// llama-imatrix runs the model over the new ones and adds their per-expert routing counts to a running total
// (data/expert-imatrix.gguf -> data/expert-prompt-counts.json). Loading a model for a task stops it at once
// (stopImatrix, called from llamacpp.js), so it never competes with real work.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROMPTS = path.join(ROOT, 'data', 'expert-prompts');
const IMATRIX = path.join(ROOT, 'data', 'expert-imatrix.gguf');
export const PROMPT_COUNTS = path.join(ROOT, 'data', 'expert-prompt-counts.json');
const STATE = path.join(ROOT, 'data', 'expert-imatrix-state.json');
const BIN = path.join(ROOT, 'engine', 'llama.cpp-big', 'llama-imatrix.exe');
const KEEP = 60;
let child = null;

/** Saves one prompt the big model reads (a review or final-check packet). */
export function savePrompt(text) {
  try {
    fs.mkdirSync(PROMPTS, { recursive: true });
    fs.writeFileSync(path.join(PROMPTS, `${Date.now()}.txt`), String(text));
    const files = fs.readdirSync(PROMPTS).filter((f) => f.endsWith('.txt')).sort();
    for (const f of files.slice(0, Math.max(0, files.length - KEEP))) fs.rmSync(path.join(PROMPTS, f), { force: true });
  } catch { /* optional */ }
}

export function stopImatrix() {
  if (child) { try { child.kill(); } catch { /* gone */ } child = null; return; }
  // A pass started by another Agent Studio process (the server) while this one (scripts/ask.mjs) loads a model.
  if (running('llama-imatrix.exe')) {
    try { execFileSync('taskkill', ['/IM', 'llama-imatrix.exe', '/F'], { stdio: 'ignore', windowsHide: true }); } catch { /* gone */ }
  }
}

// Whether a process with this image name is running anywhere on the PC (Windows tasklist; false elsewhere).
function running(image) {
  if (process.platform !== 'win32') return false;
  try {
    return execFileSync('tasklist', ['/FI', `IMAGENAME eq ${image}`, '/NH'], { encoding: 'utf8', windowsHide: true }).toLowerCase().includes(image);
  } catch { return false; }
}

// 2026-11-13 flights run: the pass started mid-task and held 3.2 GB of VRAM, because the task ran in scripts/ask.mjs's
// own process (its llama-server is invisible to the server's status) between two model loads. So a pass also waits
// for no llama-server running anywhere and no big-model prompt saved in the last 10 minutes (a task in progress).
export const QUIET_MS = 10 * 60 * 1000;
export function idleEnough({ files, now = Date.now(), serverRunning = running('llama-server.exe') }) {
  if (serverRunning) return false;
  const newest = Math.max(0, ...files.map((f) => Number(f.slice(0, -4)) || 0));
  return now - newest >= QUIET_MS;
}

/** The per-expert counts in an imatrix GGUF: { layers: [[count per expert], ...] } or null. */
export function imatrixCounts(file) {
  let buf;
  try { buf = fs.readFileSync(file); } catch { return null; }
  if (buf.toString('latin1', 0, 4) !== 'GGUF') return null;
  let pos = 4;
  const u32 = () => { const v = buf.readUInt32LE(pos); pos += 4; return v; };
  const u64 = () => { const v = Number(buf.readBigUInt64LE(pos)); pos += 8; return v; };
  const str = () => { const n = u64(); const s = buf.toString('utf8', pos, pos + n); pos += n; return s; };
  const SIZES = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
  const skip = (t) => { if (SIZES[t] != null) { pos += SIZES[t]; return; } if (t === 8) { str(); return; } if (t === 9) { const et = u32(); const n = u64(); if (SIZES[et] != null) pos += SIZES[et] * n; else for (let i = 0; i < n; i++) skip(et); return; } throw Error(`type ${t}`); };
  u32(); const nT = u64(); const nKV = u64();
  let alignment = 32;
  for (let i = 0; i < nKV; i++) { const k = str(); const t = u32(); const at = pos; skip(t); if (k === 'general.alignment') alignment = buf.readUInt32LE(at); }
  const tensors = [];
  for (let i = 0; i < nT; i++) { const name = str(); const nd = u32(); const dims = []; for (let d = 0; d < nd; d++) dims.push(u64()); const type = u32(); const off = u64(); tensors.push({ name, dims, type, off }); }
  const dataStart = Math.ceil(pos / alignment) * alignment;
  const layers = [];
  for (const t of tensors) {
    const m = t.name.match(/^blk\.(\d+)\.ffn_down_exps\.weight\.counts$/);
    if (!m || t.type !== 0) continue;
    const n = t.dims.reduce((a, b) => a * b, 1);
    const row = new Array(n);
    for (let i = 0; i < n; i++) row[i] = Math.round(buf.readFloatLE(dataStart + t.off + 4 * i));
    layers[Number(m[1])] = row;
  }
  return layers.length ? { layers: layers.filter(Boolean) } : null;
}

export function promptCounts() {
  try { return JSON.parse(fs.readFileSync(PROMPT_COUNTS, 'utf8')); } catch { return null; }
}

/** One idle pass: new prompts since the last pass, when no model is loaded. `status` is llamaServer.status(). */
export function maybeRun({ status, modelPath }) {
  if (child || !modelPath || !fs.existsSync(BIN) || status?.model) return false;
  let state = {};
  try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { /* first run */ }
  let files = [];
  try { files = fs.readdirSync(PROMPTS).filter((f) => f.endsWith('.txt') && Number(f.slice(0, -4)) > (state.last || 0)).sort(); } catch { return false; }
  if (!files.length || !idleEnough({ files })) return false;
  const batch = path.join(ROOT, 'data', 'expert-imatrix-batch.txt');
  fs.writeFileSync(batch, files.map((f) => fs.readFileSync(path.join(PROMPTS, f), 'utf8')).join('\n\n'));
  const out = `${IMATRIX}.new`;
  const args = ['-m', modelPath, '-f', batch, '-o', out, '-ngl', '99', '-ncmoe', '48', '-fa', 'on', '-c', '2048', '-b', '2048', '-ub', '2048', '--no-ppl'];
  if (fs.existsSync(IMATRIX)) args.push('--in-file', IMATRIX);
  child = spawn(BIN, args, { stdio: 'ignore', windowsHide: true });
  const started = child;
  child.on('exit', (code) => {
    if (child === started) child = null;
    if (code !== 0 || !fs.existsSync(out)) { fs.rmSync(out, { force: true }); return; }
    fs.renameSync(out, IMATRIX);
    const counts = imatrixCounts(IMATRIX);
    if (counts) fs.writeFileSync(PROMPT_COUNTS, JSON.stringify({ ...counts, prompts: (state.prompts || 0) + files.length, updated: new Date().toISOString() }));
    fs.writeFileSync(STATE, JSON.stringify({ last: Number(files.at(-1).slice(0, -4)), prompts: (state.prompts || 0) + files.length }));
  });
  return true;
}
