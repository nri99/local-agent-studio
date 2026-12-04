// Models with expert layers in RAM start with GGML_OP_OFFLOAD_MIN_BATCH=512 (2026-11-19: short tool results read
// 2-3x faster on the coder, longer ones unchanged); other models and an owner-set value are left alone.
import { offloadEnv } from '../server/llamacpp.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const base = { PATH: 'x' };
check('experts in RAM: the threshold is 512', offloadEnv(base, true).GGML_OP_OFFLOAD_MIN_BATCH === '512' && offloadEnv(base, true).PATH === 'x');
check('a model fully on the GPU: environment unchanged', offloadEnv(base, false) === base && !('GGML_OP_OFFLOAD_MIN_BATCH' in offloadEnv(base, false)));
check('an owner-set value is kept', offloadEnv({ ...base, GGML_OP_OFFLOAD_MIN_BATCH: '128' }, true).GGML_OP_OFFLOAD_MIN_BATCH === '128');
check('the process environment is not modified', offloadEnv(base, true) !== base && !('GGML_OP_OFFLOAD_MIN_BATCH' in base));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
