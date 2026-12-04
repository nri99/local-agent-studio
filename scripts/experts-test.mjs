// The live expert view's reader (server/experts.js) against a log laid out exactly as the engine patch writes it
// (moe-route-log.inc: 64-byte header, counts[128][1024] u32, ring of u8 layer / u8 n / n x u16). Run: node scripts/experts-test.mjs
import { parseRoute } from '../server/experts.js';

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const L = 128, E = 1024, RING = 8 << 20, COUNTS = 64, RINGAT = COUNTS + L * E * 4;
const buf = Buffer.alloc(RINGAT + RING);
buf.writeUInt32LE(0x45544f52, 0); buf.writeUInt32LE(1, 4); buf.writeUInt32LE(L, 8); buf.writeUInt32LE(E, 12);
buf.writeUInt32LE(256, 16); buf.writeUInt32LE(8, 20); buf.writeUInt32LE(RING, 24);
// Two layers; layer 0 uses experts 0-7 for every token, layer 1 spreads over 0-63.
for (let e = 0; e < 8; e++) buf.writeUInt32LE(100, COUNTS + (0 * E + e) * 4);
for (let e = 0; e < 64; e++) buf.writeUInt32LE(10, COUNTS + (1 * E + e) * 4);
// Ring: 3 generated tokens x 2 layers; layer 0 repeats its experts exactly, layer 1 changes half of them.
let pos = 0;
const rec = (layer, ids) => { buf[RINGAT + pos] = layer; buf[RINGAT + pos + 1] = ids.length; ids.forEach((e, k) => buf.writeUInt16LE(e, RINGAT + pos + 2 + 2 * k)); pos += 2 + 2 * ids.length; };
const l1 = [[0, 1, 2, 3, 4, 5, 6, 7], [4, 5, 6, 7, 8, 9, 10, 11], [8, 9, 10, 11, 12, 13, 14, 15]];
for (let t = 0; t < 3; t++) { rec(0, [0, 1, 2, 3, 4, 5, 6, 7]); rec(1, l1[t]); }
buf.writeBigUInt64LE(BigInt(pos), 32); buf.writeBigUInt64LE(6n, 40); buf.writeBigUInt64LE(1000n, 48); buf.writeBigUInt64LE(10n, 56);

const r = parseRoute(buf);
check('reads the header (256 experts, 8 per token, 2 layers with data)', r && r.nExpert === 256 && r.nUsed === 8 && r.layers === 2);
check('generated tokens = layer records / layers', r.generatedTokens === 3);
check('next-token reuse: layer 0 100%, layer 1 50% -> 75%', Math.abs(r.nextTokenOverlap - 0.75) < 1e-9);
check('concentration: layer 0 all in its top quarter, layer 1 all within 64 of 256 -> 100%', Math.abs(r.concentration - 1) < 1e-9);
check('unused experts counted per layer (248 + 192)', r.unusedExperts === 440);
check('heat map rows are 256 experts wide', r.heat.length === 2 && r.heat[0].counts.length === 256);
check('not a log yet: null', parseRoute(Buffer.alloc(64)) === null && parseRoute(null) === null);
// The prompt-time counts (expertimatrix.js) from a real imatrix run (the full model over Agent Studio prompts, 2026-11-11).
const { imatrixCounts } = await import('../server/expertimatrix.js');
const real = 'A:/AgentStudioModels/qwen3.8-flash-next/expert-profile/imatrix-agent-studio.gguf';
if ((await import('node:fs')).existsSync(real)) {
  const c = imatrixCounts(real);
  check('real imatrix: 48 layers x 512 experts, 10 picks per token add up (102,400 in layer 0)', c && c.layers.length === 48 && c.layers[0].length === 512 && c.layers[0].reduce((a, b) => a + b, 0) === 102400);
}
check('not an imatrix: null', imatrixCounts('C:/no/such/file.gguf') === null);
// 2026-11-13 flights run: the idle pass started mid-task (the task's llama-server ran in scripts/ask.mjs's process).
const { idleEnough, QUIET_MS } = await import('../server/expertimatrix.js');
const now = 1_800_000_000_000;
check('idle pass waits while any llama-server runs', !idleEnough({ files: [`${now - 2 * QUIET_MS}.txt`], now, serverRunning: true }));
check('idle pass waits 10 min after the last big-model prompt', !idleEnough({ files: [`${now - 60_000}.txt`], now, serverRunning: false }));
check('idle pass runs when quiet and no server', idleEnough({ files: [`${now - 2 * QUIET_MS}.txt`], now, serverRunning: false }));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
