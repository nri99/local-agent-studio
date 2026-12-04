// llm.js samplingFor: the default stays as it was; "qwen-current" uses the Qwen3.5/3.6 model cards' values (2026-11-17).
// Expected values are copied from the official model cards, not from the code.
import { samplingFor } from '../server/llm.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const coder = 'Qwen3.6-35B-A3B-UD-IQ3_S', everyday = 'Qwen3.5-9B-IQ4_XS';
check('default thinking is unchanged', same(samplingFor(everyday, true, undefined, coder), { temperature: 0.6, top_p: 0.95, top_k: 20, min_p: 0 }));
check('default non-thinking is unchanged', same(samplingFor(everyday, false, undefined, coder), { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 0.5 }));
const g = samplingFor(everyday, true, 'qwen-current', coder);
check('qwen-current, thinking, general: temperature 1.0, top_p 0.95, top_k 20, presence 1.5', g.temperature === 1.0 && g.top_p === 0.95 && g.top_k === 20 && g.presence_penalty === 1.5, JSON.stringify(g));
const c = samplingFor(coder, true, 'qwen-current', coder);
check('qwen-current, thinking, coder tier: temperature 0.6, presence 0', c.temperature === 0.6 && c.presence_penalty === 0, JSON.stringify(c));
const n = samplingFor(everyday, false, 'qwen-current', coder);
check('qwen-current, non-thinking: temperature 0.7, top_p 0.8, presence 1.5', n.temperature === 0.7 && n.top_p === 0.8 && n.presence_penalty === 1.5, JSON.stringify(n));
check('other model families keep their default', same(samplingFor('gemma-4-12b', false, 'qwen-current', coder), { temperature: 0.6, top_p: 0.9 }));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
