// llm.js transientEngineError: which llama.cpp failures get retried before any output streamed (2026-11-16: a
// "Compute error" ended a coding task after 104 s).
import { transientEngineError } from '../server/llm.js';
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
check('llama-server compute error is retried', transientEngineError(new Error('llama-server: Compute error.')));
check('a dropped connection is retried', transientEngineError(new Error('fetch failed', { cause: new Error('other side closed') })));
check('a context overflow is not', !transientEngineError(new Error('the request exceeds the available context size')));
check('a missing model is not', !transientEngineError(new Error('model not found')));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
