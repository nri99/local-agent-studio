// Offline unit + planted-bug tests for server/gguf.js (GGUF header parsing, tensor sizing, capabilities).
// Run: node scripts/gguf-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readGgufInfo, readGgufTensors, tensorBytes, templateCapabilities } from '../server/gguf.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

// Binary GGUF writer helpers
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return b; };
const i8 = (n) => { const b = Buffer.alloc(1); b.writeInt8(n, 0); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n, 0); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n, 0); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return b; };
const f32 = (n) => { const b = Buffer.alloc(4); b.writeFloatLE(n, 0); return b; };
const f64 = (n) => { const b = Buffer.alloc(8); b.writeDoubleLE(n, 0); return b; };
const str = (s) => { const raw = Buffer.from(s, 'utf8'); return Buffer.concat([u64(raw.length), raw]); };
const kv = (k, t, valBuf) => Buffer.concat([str(k), u32(t), valBuf]);

function buildGguf({ withMoE = true, contextLength = 32768 } = {}) {
  const kvs = [
    kv('general.architecture', 8, str('qwen2')),
    kv('general.name', 8, str('TestModel-9B')),
    // Skipped types covering 1B/2B/4B/8B fixed widths + arrays to exercise Reader.value() offset advancement
    kv('general.description', 8, str('skipped long string value')),
    kv('general.i8_skip', 1, i8(-5)), // I8 (1B)
    kv('general.u16_skip', 2, u16(512)), // U16 (2B)
    kv('general.i32_skip', 5, i32(-999)), // I32 (4B)
    kv('general.f64_skip', 12, f64(3.25)), // F64 (8B)
    kv('general.quantized', 7, Buffer.from([1])), // BOOL (1B)
    kv('general.scale', 6, f32(1.5)), // F32 (4B)
    kv('general.tokens', 10, u64(42)), // U64 (8B)
    kv('tokenizer.ggml.scores', 9, Buffer.concat([u32(4), u64(3), u32(10), u32(20), u32(30)])), // fixed ARRAY<U32>
    kv('tokenizer.ggml.tokens', 9, Buffer.concat([u32(8), u64(2), str('<a>'), str('<b>')])), // string ARRAY<STRING>
    kv('qwen2.context_length', 4, u32(contextLength)),
    kv('qwen2.block_count', 4, u32(36)),
    ...(withMoE ? [kv('qwen2.expert_count', 4, u32(8))] : []),
    kv('tokenizer.chat_template', 8, str('{% if tools %}<tool_call>{% endif %}{% if enable_thinking %}<think>{% endif %}')),
  ];
  const tensors = [
    Buffer.concat([str('blk.0.attn_q.weight'), u32(2), u64(256), u64(128), u32(12), u64(0)]), // Q4_K (type 12)
    Buffer.concat([str('blk.0.unknown.weight'), u32(1), u64(64), u32(999), u64(1024)]), // unknown type 999 -> bytes null
  ];
  return Buffer.concat([
    Buffer.from('GGUF', 'latin1'),
    u32(3),
    u64(tensors.length),
    u64(kvs.length),
    ...kvs,
    ...tensors,
  ]);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gguf-test-'));
try {
  const file1 = path.join(dir, 'moe.gguf');
  const file2 = path.join(dir, 'dense.gguf');
  const badMagic = path.join(dir, 'bad.gguf');
  const truncated = path.join(dir, 'short.gguf');
  fs.writeFileSync(file1, buildGguf({ withMoE: true }));
  fs.writeFileSync(file2, buildGguf({ withMoE: false }));
  fs.writeFileSync(badMagic, Buffer.from('NOTGGUF_HEADER_BYTES'));
  fs.writeFileSync(truncated, Buffer.from('GG'));

  const info = await readGgufInfo(file1);
  check('readGgufInfo extracts architecture, name, contextLength, blockCount, expertCount, chatTemplate',
    info.architecture === 'qwen2' && info.name === 'TestModel-9B' && info.contextLength === 32768
    && info.blockCount === 36 && info.expertCount === 8 && info.chatTemplate.includes('<tool_call>'),
    JSON.stringify(info));
  const cached = await readGgufInfo(file1);
  check('readGgufInfo returns cached metadata on repeat read', cached === info);
  // Rewrite with different contextLength + size so mtime/size cache key invalidates
  const bigger = buildGguf({ withMoE: false, contextLength: 65536 });
  fs.writeFileSync(file1, Buffer.concat([bigger, Buffer.from('\0')]));
  const updated = await readGgufInfo(file1);
  check('readGgufInfo invalidates cache when file size changes',
    updated !== info && updated.contextLength === 65536 && updated.expertCount === 0);

  const dense = await readGgufInfo(file2);
  check('readGgufInfo defaults missing expertCount to 0', dense.expertCount === 0 && dense.contextLength === 32768);

  check('readGgufInfo rejects non-GGUF magic',
    await readGgufInfo(badMagic).then(() => false, (e) => /Not a GGUF file/.test(e.message)));
  check('readGgufInfo rejects truncated file',
    await readGgufInfo(truncated).then(() => false, (e) => /Unexpected end/.test(e.message)));

  // Re-write clean moe.gguf for tensor test
  fs.writeFileSync(file1, buildGguf({ withMoE: true }));
  const tensors = await readGgufTensors(file1);
  // 256*128 = 32,768 weights / 256 weights per Q4_K block = 128 blocks * 144 bytes per block_q4_K = 18,432 bytes
  check('readGgufTensors reads tensor count, dims, type, and computes 18432 Q4_K bytes',
    tensors.length === 2
    && tensors[0].name === 'blk.0.attn_q.weight'
    && tensors[0].dims.join('x') === '256x128'
    && tensors[0].type === 12
    && tensors[0].bytes === 18432);
  check('readGgufTensors returns null bytes for unknown tensor type',
    tensors[1].name === 'blk.0.unknown.weight' && tensors[1].bytes === null);
  check('readGgufTensors rejects non-GGUF magic',
    await readGgufTensors(badMagic).then(() => false, (e) => /Not a GGUF file/.test(e.message)));

  // tensorBytes
  check('tensorBytes computes F32, F16, Q4_K and null for unknown type',
    tensorBytes([10, 20], 0) === 800
    && tensorBytes([10, 20], 1) === 400
    && tensorBytes([256, 4], 12) === 576
    && tensorBytes([16, 16], 999) === null);

  // templateCapabilities
  check('templateCapabilities detects tools and thinking combinations',
    templateCapabilities('<tool_call><think>').tools === true
    && templateCapabilities('<tool_call><think>').thinking === true
    && templateCapabilities('{% if tools %}x{% endif %}').tools === true
    && templateCapabilities('{% if tools %}x{% endif %}').thinking === false
    && templateCapabilities('reasoning_content').tools === false
    && templateCapabilities('reasoning_content').thinking === true
    && templateCapabilities().tools === false
    && templateCapabilities().thinking === false);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
