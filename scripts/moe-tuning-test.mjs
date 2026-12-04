// llamacpp.js moeTuningFor: a measured expert placement and GPU expert cache per model from settings (2026-11-17:
// Qwen3.6-35B-A3B wrote 16.0 tok/s with 29 expert layers in RAM, 18.3 with 34 + a 2 GB --moe-cache-mib).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { moeTuningFor, isChatModelFile } from '../server/llamacpp.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moetune-'));
const file = path.join(tmp, 'settings.json');
try {
  fs.writeFileSync(file, JSON.stringify({ moeTuning: { 'Qwen3.6-35B-A3B-UD-IQ3_S': { cpuMoe: 34, cacheMib: 2048 }, 'Huge': { cpuMoe: 40, cacheMib: 99999 }, 'Bad': { cacheMib: 512 } } }));
  check('a tuned model gets its layers and cache', JSON.stringify(moeTuningFor('Qwen3.6-35B-A3B-UD-IQ3_S', file)) === JSON.stringify({ cpuMoe: 34, cacheMib: 2048, dflash: null }));
  check('an untuned model keeps the automatic split', moeTuningFor('Qwen3.5-9B-IQ4_XS', file) === null);
  check('a cache bigger than the card is capped', moeTuningFor('Huge', file).cacheMib === 6144);
  check('an entry without cpuMoe is ignored', moeTuningFor('Bad', file) === null);
  // DFlash: used only when the draft file exists; draft length clamped.
  const draft = path.join(tmp, 'draft.gguf'); fs.writeFileSync(draft, 'GGUF');
  fs.writeFileSync(file, JSON.stringify({ moeTuning: { A: { cpuMoe: 34, cacheMib: 1536, dflash: { draft, nMax: 4 } }, B: { cpuMoe: 34, dflash: { draft: path.join(tmp, 'missing.gguf') } }, C: { cpuMoe: 34, dflash: { draft, nMax: 99 } } } }));
  check('a DFlash draft that exists is used with its draft length', moeTuningFor('A', file).dflash?.draft === draft && moeTuningFor('A', file).dflash.nMax === 4);
  check('a missing draft file turns DFlash off', moeTuningFor('B', file).dflash === null);
  check('a draft length is capped at 16', moeTuningFor('C', file).dflash.nMax === 16);
  // Draft and projector files are not chat models (the DFlash drafts appeared in the model list, 2026-11-17).
  check('DFlash drafts are not chat models', !isChatModelFile('qwen36-35b-a3b-dflash-Q8_0.gguf') && !isChatModelFile('Qwen3.5-9B-DFlash-Q5_K_M.gguf'));
  check('MTP heads, EAGLE drafts and projectors are not either', !isChatModelFile('Qwen3.5-9B-MTP-ONLY-Q4_K_M.gguf') && !isChatModelFile('Qwen3-8B-eagle3-Q8_0.gguf') && !isChatModelFile('mmproj-Qwen3.5-9B-F16.gguf'));
  check('real models are', isChatModelFile('Qwen3.5-9B-IQ4_XS.gguf') && isChatModelFile('Qwen3.6-35B-A3B-UD-IQ3_S.gguf') && isChatModelFile('OpenJev-Q4_K_M.gguf'));
  check('no settings file means no tuning', moeTuningFor('Qwen3.6-35B-A3B-UD-IQ3_S', path.join(tmp, 'none.json')) === null);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
