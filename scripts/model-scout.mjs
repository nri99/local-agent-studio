// Model scout: finds the best local models this PC can run, as new ones come out. It reads Hugging
// Face's public model API (no account, nothing about the user is sent) for GGUF models from trusted
// publishers, picks the best quantization of each that fits this PC's graphics memory and RAM, checks
// that its chat template supports tool calling (Agent Studio needs it), and compares it with the
// model in use. It downloads nothing: trying a candidate is a download the user agrees to, then the
// lesson suite decides (the command is printed).
//
//   node scripts/model-scout.mjs                 the shortlist for this PC
//   node scripts/model-scout.mjs --all           every model looked at, with why it was left out
//   node scripts/model-scout.mjs --vram 8 --ram 32 --reserve 24 --current Qwen3.5-9B-IQ4_XS
//
// Results are saved to data/model-scout.json, so the next run marks what's new since this one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE = path.join(ROOT, 'data', 'model-scout.json');
const API = 'https://huggingface.co/api/models';
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : dflt; };
const GB = 1024 ** 3;

// Model makers and the quantizers whose GGUF files are known to be faithful. Fine-tunes and merges
// from anyone else are skipped: popular ones are often roleplay or "uncensored" variants.
const PUBLISHERS = ['unsloth', 'bartowski', 'lmstudio-community', 'ggml-org', 'Qwen', 'google', 'mistralai', 'microsoft', 'ibm-granite', 'nvidia', 'openai', 'deepseek-ai', 'allenai', 'HuggingFaceTB', 'LiquidAI', 'zai-org', 'moonshotai', 'MiniMaxAI', 'meta-llama', 'tiiuae', 'CohereLabs', 'nex-agi'];
// The labs whose own models count. Quantizers host everyone's fine-tunes (a "Grug-12B" and an image
// model topped the first list), so a model counts only when the model it was made from (its
// base_model tag) comes from one of these. --any-maker turns this off.
const MAKERS = new Set(['qwen', 'google', 'mistralai', 'microsoft', 'ibm-granite', 'nvidia', 'openai', 'deepseek-ai', 'allenai', 'huggingfacetb', 'liquidai', 'zai-org', 'thudm', 'moonshotai', 'minimaxai', 'meta-llama', 'tiiuae', 'coherelabs', 'cohereforai', 'xiaomimimo', 'nousresearch', 'togethercomputer', 'baidu', 'tencent', 'ai21labs', 'internlm', 'stepfun-ai', 'inclusionai', 'servicenow-ai', 'nex-agi']);
const makerOf = (m) => {
  const base = (m.tags || []).map((t) => t.match(/^base_model:(?:quantized:)?([^/]+)\//i)?.[1]).filter(Boolean);
  return (base[0] || m.id.split('/')[0]).toLowerCase();
};
// Quantizations below ~3 bits per weight lose too much for agent work.
const QUANT = /(?:^|[-_.])((?:UD-)?(?:IQ[1-4]_[A-Z]+|IQ4_NL|Q[2-8]_K(?:_[SMLX]+)?|Q[2-8]_[01]|Q8_0|MXFP4\w*|F16|BF16))/i;
const tooLossy = (q) => /^(?:UD-)?(IQ1|IQ2|Q2)/i.test(q);
// Not the model itself: vision projectors, and the small speculative-decoding helpers that ship next
// to it ("mtp-…", "dflash-…", "eagle3-…", "draft"); the first scout took a 4.6 GB helper for a 1021B model.
const notModel = /mmproj|imatrix|\.md$|draft|(^|\/)(mtp|dflash|eagle\d*|medusa)[-_/]|(^|\/)mtp\/|embed|reranker|tokenizer/i;

// ---- this PC ----
function detectVram() {
  if (opt('vram')) return Number(opt('vram')) * GB;
  if (process.platform !== 'win32') return 0;
  try {
    // Win32_VideoController's AdapterRAM stops at 4 GB; the driver's qwMemorySize is the real size.
    const out = execFileSync('powershell', ['-NoProfile', '-Command', "Get-ItemProperty 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Measure-Object -Maximum | ForEach-Object { $_.Maximum }"], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    return Number(out.trim()) || 0;
  } catch { return 0; }
}
const vram = detectVram();
const ram = opt('ram') ? Number(opt('ram')) * GB : os.totalmem();
// What has to stay free while a model runs: Windows, Agent Studio, the agents' browsers, the
// context cache. A 16.8 GB 35B model left too little on 32 GB (a comparison run was killed).
const reserve = Number(opt('reserve', 24)) * GB;
const gpuBudget = Math.max(0, vram - 1.5 * GB); // room for the context cache on the card
const splitBudget = Math.max(0, vram + ram - reserve);
const settings = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'settings.json'), 'utf8')); } catch { return {}; } })();
const current = String(opt('current', 'Qwen3.5-9B-IQ4_XS'));

// ---- Hugging Face ----
async function getJson(url) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { headers: { 'user-agent': 'agent-studio-model-scout' }, signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (r?.ok) return r.json();
    if (r && r.status !== 429 && r.status < 500) return null;
    await new Promise((res) => setTimeout(res, 2000 * (i + 1)));
  }
  return null;
}
const expand = ['gguf', 'createdAt', 'lastModified', 'downloads', 'likes', 'tags'].map((e) => `expand[]=${e}`).join('&');
async function candidates() {
  const lists = [];
  for (const author of PUBLISHERS) {
    for (const sort of ['createdAt', 'downloads']) lists.push(getJson(`${API}?author=${author}&filter=gguf&sort=${sort}&direction=-1&limit=40&${expand}`));
  }
  const seen = new Map();
  for (const list of await Promise.all(lists)) for (const m of list || []) if (!seen.has(m.id)) seen.set(m.id, m);
  return [...seen.values()];
}
async function files(id) {
  const tree = await getJson(`${API}/${id}/tree/main?recursive=true`);
  const ggufs = (tree || []).filter((f) => f.type === 'file' && /\.gguf$/i.test(f.path) && !notModel.test(f.path));
  // A model split into parts ("-00001-of-00003.gguf") is one quantization: add the parts up.
  const byQuant = new Map();
  for (const f of ggufs) {
    const base = f.path.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '');
    const q = (path.basename(base).match(QUANT)?.[1] || '').toUpperCase();
    if (!q) continue;
    const prev = byQuant.get(base) || { file: base, quant: q, size: 0, parts: 0 };
    prev.size += f.lfs?.size || f.size || 0;
    prev.parts++;
    byQuant.set(base, prev);
  }
  return [...byQuant.values()];
}

// ---- judging ----
const paramsOf = (m) => m.gguf?.total || Number((m.id.match(/(\d+(?:\.\d+)?)B(?![a-z])/i) || [])[1]) * 1e9 || 0;
const activeOf = (m) => Number((m.id.match(/[-_]A(\d+(?:\.\d+)?)B/i) || [])[1]) * 1e9 || 0; // MoE "35B-A3B"
const toolsIn = (t = '') => /tools|tool_call|function/i.test(t);
const familyOf = (id) => id.split('/')[1].replace(/-GGUF$/i, '').replace(/-(Instruct|it|Chat)$/i, '');

function judge(m, quants) {
  const params = paramsOf(m);
  const active = activeOf(m);
  const moe = active > 0 && active < params * 0.5;
  // A file holding fewer than ~2.5 bits per weight isn't this model (a helper or a fragment).
  const usable = quants.filter((q) => !tooLossy(q.quant) && (!params || q.size * 8 / params >= 2.5)).sort((a, b) => b.size - a.size);
  const onGpu = usable.find((q) => q.size <= gpuBudget);
  const split = moe ? usable.find((q) => q.size <= splitBudget) : null;
  // Dense models must fit on the card to be usable; MoE models may spill their experts into RAM.
  const pick = onGpu && (!split || split.size <= onGpu.size * 1.15) ? { ...onGpu, fit: 'GPU' } : split ? { ...split, fit: 'GPU+RAM (MoE)' } : null;
  const why = [];
  if (!quants.length) why.push('no GGUF files found');
  else if (!pick) why.push(`smallest usable file ${usable.length ? `${(usable.at(-1).size / GB).toFixed(1)} GB` : '(only ≤2-bit)'} doesn't fit${moe ? '' : ' (dense model: it must fit the card)'}`);
  if (m.gguf?.chat_template && !toolsIn(m.gguf.chat_template)) why.push('chat template has no tool calling');
  if (/base(?![a-z])|-pt\b|coder|math|vision-only|guard|ocr|tts|asr|embedding/i.test(m.id) && !/instruct/i.test(m.id)) why.push('not a general chat model');
  // Qwen-AgentWorld ranked 8th in October 2026: it simulates environments for training agents (predicts
  // the next state after an action), it isn't an assistant. diffusiongemma writes text by diffusion,
  // an experimental method llama.cpp's chat server doesn't run as a normal chat model.
  if (/agent-?world|world-?model|simulator|diffusion(?!.*instruct)|diffusiongemma/i.test(m.id)) why.push('not an assistant (an environment simulator or a diffusion text model)');
  if ((m.tags || []).some((t) => /^(text-to-image|image-to-image|text-to-speech|automatic-speech-recognition|text-to-video|feature-extraction)$/.test(t)) || /flux|stable-diffusion|sdxl|whisper|wan2/i.test(m.id)) why.push('not a chat model (images, audio or embeddings)');
  if (!args.includes('--any-maker') && !MAKERS.has(makerOf(m))) why.push(`made from ${makerOf(m)}'s model, not an established lab's`);
  return { id: m.id, family: familyOf(m.id), params, active, moe, created: m.createdAt, downloads: m.downloads || 0, likes: m.likes || 0, arch: m.gguf?.architecture || '', context: m.gguf?.context_length || 0, tools: m.gguf?.chat_template ? toolsIn(m.gguf.chat_template) : null, pick, why };
}

// A rough order, not a verdict: bigger effective size first (active parameters count more for MoE),
// then newer, then more used. Only the lesson suite says which is actually better here.
const strength = (c) => (c.moe ? Math.sqrt(c.params * c.active) : c.params) / 1e9;
const score = (c) => strength(c) * (c.pick?.fit === 'GPU' ? 1 : 0.8) + (Date.parse(c.created) - Date.now()) / (365 * 864e5) * 4 + Math.log10(c.downloads + 10) * 0.3;

const t0 = Date.now();
console.log(`This PC: ${(vram / GB).toFixed(1)} GB graphics memory${vram ? '' : ' (not detected: pass --vram)'}, ${(ram / GB).toFixed(0)} GB RAM. Fast on the card: files up to ${(gpuBudget / GB).toFixed(1)} GB; MoE split with RAM: up to ${(splitBudget / GB).toFixed(1)} GB (keeps ${(reserve / GB).toFixed(0)} GB free).`);
console.log(`In use: ${current}${settings.model ? ` (settings: ${settings.model})` : ''}\n`);
const models = await candidates();
const recent = models.filter((m) => Date.parse(m.createdAt) > Date.now() - 540 * 864e5); // the last 18 months
const judged = [];
for (let i = 0; i < recent.length; i += 8) {
  judged.push(...await Promise.all(recent.slice(i, i + 8).map(async (m) => judge(m, await files(m.id)))));
}
const prev = (() => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return null; } })();
const seenBefore = new Set(prev?.seen || []);
const ok = judged.filter((c) => c.pick && !c.why.length);
// One row per model family: the original maker's files and a quantizer's are the same model.
const best = new Map();
for (const c of ok.sort((a, b) => score(b) - score(a))) if (!best.has(c.family.toLowerCase())) best.set(c.family.toLowerCase(), c);
const rows = [...best.values()].slice(0, Number(opt('top', 15)));
const fmt = (c) => `${c.family}  ${(c.params / 1e9).toFixed(c.params < 1e10 ? 1 : 0)}B${c.moe ? ` (MoE, ${(c.active / 1e9).toFixed(1)}B active)` : ''}  ${c.pick.quant} ${(c.pick.size / GB).toFixed(1)} GB on ${c.pick.fit}${c.pick.fit !== 'GPU' && c.pick.size > splitBudget - 2 * GB ? ' (tight: little RAM left for browsers)' : ''}  · ${String(c.created).slice(0, 10)} · ${c.downloads.toLocaleString()} downloads${c.tools === false ? ' · NO tool calling' : c.tools === null ? ' · tool calling unknown' : ''}${prev && !seenBefore.has(c.id) ? '  ← NEW since last scout' : ''}\n     https://huggingface.co/${c.id}  (${c.pick.file})`;
console.log(`Best candidates (${ok.length} of ${judged.length} recent GGUF models fit and can call tools; one per family, roughly strongest first):`);
rows.forEach((c, i) => console.log(`${String(i + 1).padStart(2)}. ${fmt(c)}`));
// The model in use, found among the ones checked by its family name ("Qwen3.5-9B" for
// "Qwen3.5-9B-IQ4_XS"): candidates newer and at least as strong are worth a lesson run.
const isCurrent = (c) => current.toLowerCase().startsWith(c.family.toLowerCase());
const cur = judged.filter(isCurrent).sort((a, b) => Date.parse(a.created) - Date.parse(b.created))[0];
const newer = cur ? rows.filter((c) => !isCurrent(c) && Date.parse(c.created) > Date.parse(cur.created) && strength(c) >= strength(cur) * 0.9) : [];
if (args.includes('--all')) {
  console.log('\nLeft out:');
  for (const c of judged.filter((x) => !ok.includes(x)).sort((a, b) => b.downloads - a.downloads)) console.log(`  ${c.id}: ${c.why.join('; ') || 'no usable quantization'}`);
}
console.log(`\nTo try one: download its file into ${(settings.modelDirs || ['the models folder'])[0]} (with your OK: these are several GB), then run the lessons on it:
  node scripts/eval/run.mjs --set lessons --model <file name without .gguf> --label scout-<name>
and compare with the current model's last release run. Keep it only if it passes at least as many lessons and isn't much slower.${newer.length ? `\nNewer than the model in use: ${newer.map((c) => c.family).join(', ')}.` : ''}`);
fs.writeFileSync(STATE, JSON.stringify({ at: new Date().toISOString(), pc: { vram, ram, reserve }, seen: [...new Set([...seenBefore, ...judged.map((c) => c.id)])], shortlist: rows.map((c) => ({ id: c.id, file: c.pick.file, size: c.pick.size, fit: c.pick.fit })) }, null, 1));
console.log(`\n(${judged.length} models checked in ${Math.round((Date.now() - t0) / 1000)}s; saved to data/model-scout.json)`);
