// Live view of which experts the big MoE model uses (2026-11-13, the user: "monitor which experts are being used
// and show that in Agent Studio always"). The engine's CPU backend (engine/llama.cpp-big, patched
// ggml-cpu-haswell.dll: moe-route-log.inc) writes data/expert-route.bin while GGML_MOE_ROUTE_LOG names it:
//   header (64 bytes): magic "ROTE", version, max_layers, max_experts, n_expert, n_used, ring_bytes, pad,
//                      ring_pos, layer_records, prompt_tokens, updates (u64 each)
//   counts[max_layers][max_experts] u32: tokens that used each expert in each layer (prompt and generated)
//   ring (ring_bytes): for generated tokens, records of u8 layer, u8 n, n x u16 expert
// Read-only here: nothing in the model's path waits on this.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { maybeRun, promptCounts } from './expertimatrix.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROUTE_FILE = path.join(ROOT, 'data', 'expert-route.bin');
const MAGIC = 0x45544f52;

/** Parses the log (a Buffer) into stats for the page. null when it isn't a log yet. */
export function parseRoute(buf) {
  if (!buf || buf.length < 64 || buf.readUInt32LE(0) !== MAGIC) return null;
  const maxLayers = buf.readUInt32LE(8), maxExperts = buf.readUInt32LE(12);
  const nExpert = buf.readUInt32LE(16), nUsed = buf.readUInt32LE(20), ringBytes = buf.readUInt32LE(24);
  const ringPos = Number(buf.readBigUInt64LE(32)), layerRecords = Number(buf.readBigUInt64LE(40));
  const promptTokens = Number(buf.readBigUInt64LE(48)), updates = Number(buf.readBigUInt64LE(56));
  const countsAt = 64, ringAt = countsAt + maxLayers * maxExperts * 4;
  const width = Math.min(nExpert || maxExperts, maxExperts);
  const layers = [];
  for (let l = 0; l < maxLayers; l++) {
    const row = new Array(width);
    let total = 0;
    for (let e = 0; e < width; e++) { row[e] = buf.readUInt32LE(countsAt + (l * maxExperts + e) * 4); total += row[e]; }
    if (total) layers.push({ layer: l, counts: row, total });
  }
  // How concentrated use is: the share of picks that go to the busiest quarter of experts, and experts never picked.
  for (const L of layers) {
    const sorted = [...L.counts].sort((a, b) => b - a);
    L.top25 = sorted.slice(0, Math.ceil(width / 4)).reduce((a, b) => a + b, 0) / L.total;
    L.unused = L.counts.filter((c) => c === 0).length;
  }
  // From the ring of generated tokens: how often a layer's experts repeat on the next token (the cache-friendliness
  // that predicts whether prefetching could help).
  let overlapSum = 0, overlapN = 0;
  if (buf.length >= ringAt + ringBytes && ringPos > 0) {
    const have = Math.min(ringPos, ringBytes);
    const ring = Buffer.alloc(have);
    for (let i = 0; i < have; i++) ring[i] = buf[ringAt + ((ringPos - have + i) % ringBytes)];
    // After the ring wraps, the oldest record is cut: start at the first offset from which 20 records chain cleanly.
    const chains = (s) => { let j = s; for (let c = 0; c < 20; c++) { const n = ring[j + 1]; if (j + 2 > ring.length || ring[j] >= maxLayers || !n || n > 32) return false; j += 2 + 2 * n; } return true; };
    let i = 0;
    if (ringPos > ringBytes) { while (i < 66 && !chains(i)) i++; if (i >= 66) i = ring.length; }
    const prev = new Map();
    while (i + 2 <= ring.length) {
      const layer = ring[i], n = ring[i + 1];
      if (n === 0 || n > 32 || i + 2 + 2 * n > ring.length) break;
      const ids = new Set();
      for (let k = 0; k < n; k++) ids.add(ring.readUInt16LE(i + 2 + 2 * k));
      const before = prev.get(layer);
      if (before) {
        let same = 0;
        for (const e of ids) if (before.has(e)) same++;
        overlapSum += same / n; overlapN++;
      }
      prev.set(layer, ids);
      i += 2 + 2 * n;
    }
  }
  return {
    nExpert, nUsed, layers: layers.length, promptTokens, generatedTokens: layers.length ? Math.round(layerRecords / layers.length) : 0, updates,
    nextTokenOverlap: overlapN ? overlapSum / overlapN : null,
    concentration: layers.length ? layers.reduce((a, L) => a + L.top25, 0) / layers.length : null,
    unusedExperts: layers.reduce((a, L) => a + L.unused, 0),
    heat: layers.map((L) => ({ layer: L.layer, counts: L.counts })),
  };
}

export function readRoute(file = ROUTE_FILE) {
  let live = null;
  try { live = parseRoute(fs.readFileSync(file)); } catch { /* no log yet */ }
  const prompt = promptCounts();
  return live || prompt ? { ...(live || {}), prompt } : null;
}

// Every 5 minutes: if no model is loaded and new review prompts were saved, count their experts (expertimatrix.js).
if (!process.env.AGENT_STUDIO_NO_EXPERT_PASS && !/[\/]scripts[\/]/.test(process.argv[1] || '')) {
  setInterval(async () => {
    try {
      const { llamaServer, listLlamaModels } = await import('./llamacpp.js');
      const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'settings.json'), 'utf8'));
      // Opt-in (2026-11-15): the pass held 19.8 GB of RAM while the PC was otherwise idle, left 2.7 GB free, and
      // Claude Code's memory guard stopped work. Settings "expertPass": true turns it back on.
      if (s.expertPass !== true) return;
      const name = s.reviewModel;
      const m = name && (await listLlamaModels()).find((x) => x.name === name);
      maybeRun({ status: llamaServer.status(), modelPath: m?.path });
    } catch { /* optional */ }
  }, 5 * 60 * 1000).unref();
}
