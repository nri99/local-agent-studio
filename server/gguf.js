// Reads selected metadata keys from a GGUF file header without loading the model.
import fs from 'node:fs/promises';

const T = { U8: 0, I8: 1, U16: 2, I16: 3, U32: 4, I32: 5, F32: 6, BOOL: 7, STRING: 8, ARRAY: 9, U64: 10, I64: 11, F64: 12 };
const FIXED = { [T.U8]: 1, [T.I8]: 1, [T.U16]: 2, [T.I16]: 2, [T.U32]: 4, [T.I32]: 4, [T.F32]: 4, [T.BOOL]: 1, [T.U64]: 8, [T.I64]: 8, [T.F64]: 8 };

class Reader {
  constructor(fh) {
    this.fh = fh;
    this.buf = Buffer.alloc(0);
    this.bufStart = 0;
    this.pos = 0;
  }

  async ensure(n) {
    const end = this.pos + n;
    if (this.pos >= this.bufStart && end <= this.bufStart + this.buf.length) return;
    const size = Math.max(n, 4 * 1024 * 1024);
    const b = Buffer.alloc(size);
    const { bytesRead } = await this.fh.read(b, 0, size, this.pos);
    if (bytesRead < n) throw new Error('Unexpected end of GGUF file');
    this.buf = b.subarray(0, bytesRead);
    this.bufStart = this.pos;
  }

  async bytes(n) {
    await this.ensure(n);
    const off = this.pos - this.bufStart;
    this.pos += n;
    return this.buf.subarray(off, off + n);
  }

  async u32() { return (await this.bytes(4)).readUInt32LE(0); }
  async u64() { return Number((await this.bytes(8)).readBigUInt64LE(0)); }
  async str() { return (await this.bytes(await this.u64())).toString('utf8'); }

  async value(type, keep) {
    if (type === T.STRING) {
      if (keep) return this.str();
      const len = await this.u64(); // read first: `pos += await ...` would use the stale pos
      this.pos += len;
      return undefined;
    }
    if (type === T.ARRAY) {
      const itemType = await this.u32();
      const count = await this.u64();
      if (FIXED[itemType]) { this.pos += FIXED[itemType] * count; return undefined; }
      for (let i = 0; i < count; i++) await this.value(itemType, false);
      return undefined;
    }
    const b = await this.bytes(FIXED[type]);
    switch (type) {
      case T.U8: return b.readUInt8(0);
      case T.I8: return b.readInt8(0);
      case T.U16: return b.readUInt16LE(0);
      case T.I16: return b.readInt16LE(0);
      case T.U32: return b.readUInt32LE(0);
      case T.I32: return b.readInt32LE(0);
      case T.F32: return b.readFloatLE(0);
      case T.BOOL: return b.readUInt8(0) !== 0;
      case T.U64: return Number(b.readBigUInt64LE(0));
      case T.I64: return Number(b.readBigInt64LE(0));
      case T.F64: return b.readDoubleLE(0);
      default: throw new Error(`Unknown GGUF value type ${type}`);
    }
  }
}

const cache = new Map();

// Returns { architecture, name, contextLength, chatTemplate } (missing keys are undefined).
export async function readGgufInfo(file) {
  const st = await fs.stat(file);
  const cacheKey = `${file}:${st.size}:${st.mtimeMs}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const fh = await fs.open(file, 'r');
  try {
    const r = new Reader(fh);
    if ((await r.bytes(4)).toString('latin1') !== 'GGUF') throw new Error('Not a GGUF file');
    await r.u32(); // version
    await r.u64(); // tensor count
    const kvCount = await r.u64();
    const kv = {};
    for (let i = 0; i < kvCount; i++) {
      const key = await r.str();
      const type = await r.u32();
      const keep = key === 'general.architecture' || key === 'general.name' || key === 'tokenizer.chat_template'
        || /\.(context_length|block_count|expert_count|expert_used_count)$/.test(key);
      const v = await r.value(type, keep);
      if (keep) kv[key] = v;
    }
    const arch = kv['general.architecture'];
    const info = {
      architecture: arch,
      name: kv['general.name'],
      contextLength: kv[`${arch}.context_length`],
      blockCount: kv[`${arch}.block_count`],
      expertCount: kv[`${arch}.expert_count`] || 0, // > 0: mixture-of-experts model
      chatTemplate: kv['tokenizer.chat_template'],
    };
    cache.set(cacheKey, info);
    return info;
  } finally {
    await fh.close();
  }
}

// ggml tensor type -> [elements per block, bytes per block] (ggml.h type_traits).
const BLOCKS = { 0: [1, 4], 1: [1, 2], 2: [32, 18], 3: [32, 20], 6: [32, 22], 7: [32, 24], 8: [32, 34], 9: [32, 36], 10: [256, 84], 11: [256, 110], 12: [256, 144], 13: [256, 176], 14: [256, 210], 15: [256, 292], 16: [256, 66], 17: [256, 74], 18: [256, 98], 19: [256, 50], 20: [32, 18], 21: [256, 110], 22: [256, 82], 23: [256, 136], 24: [1, 1], 25: [1, 2], 26: [1, 4], 27: [1, 8], 28: [1, 8], 29: [256, 56], 30: [1, 2], 34: [256, 54], 35: [256, 66], 39: [32, 17], 40: [64, 36], 41: [128, 18], 42: [64, 18] };
export function tensorBytes(dims, type) {
  const b = BLOCKS[type];
  if (!b) return null;
  return (dims.reduce((x, y) => x * y, 1) / b[0]) * b[1];
}

// Every tensor in a GGUF file: [{ name, dims, type, bytes }] (bytes null for an unknown type).
export async function readGgufTensors(file) {
  const fh = await fs.open(file, 'r');
  try {
    const r = new Reader(fh);
    if ((await r.bytes(4)).toString('latin1') !== 'GGUF') throw new Error('Not a GGUF file');
    await r.u32();
    const tensorCount = await r.u64();
    const kvCount = await r.u64();
    for (let i = 0; i < kvCount; i++) { await r.str(); await r.value(await r.u32(), false); }
    const out = [];
    for (let i = 0; i < tensorCount; i++) {
      const name = await r.str();
      const nd = await r.u32();
      const dims = [];
      for (let d = 0; d < nd; d++) dims.push(await r.u64());
      const type = await r.u32();
      await r.u64(); // offset
      out.push({ name, dims, type, bytes: tensorBytes(dims, type) });
    }
    return out;
  } finally {
    await fh.close();
  }
}

// Infers what a model can do from its chat template.
export function templateCapabilities(template = '') {
  return {
    tools: /tools|tool_call/.test(template),
    thinking: /enable_thinking|<think>|reasoning_content/.test(template),
  };
}
