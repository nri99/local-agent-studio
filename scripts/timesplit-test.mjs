// A task's time split from its streamed events (2026-11-19: half of every real task's time was in no log): own model
// steps (wallSeconds, so loading counts), expert passes (the notice's timing), tools (start to done), and the rest.
import { TimeSplit, summarizeSplits } from '../server/timesplit.js';
import { timingParts } from '../server/expertcheck.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const sp = new TimeSplit();
const t0 = 1_000_000;
const add = (event, at) => sp.onMessage({ type: 'event_add', event }, t0 + at * 1000);
const upd = (event, at) => sp.onMessage({ type: 'event_update', event }, t0 + at * 1000);
upd({ id: 'a1', type: 'assistant', streaming: false, stats: { promptTokens: 6400, cachedTokens: 0, promptPerSec: 640, outputTokens: 200, tokensPerSec: 40, wallSeconds: 45 } }, 45);
add({ id: 't1', type: 'tool', status: 'running', name: 'web_search' }, 45);
upd({ id: 't1', type: 'tool', status: 'done', name: 'web_search' }, 53);
upd({ id: 't1', type: 'tool', status: 'done', name: 'web_search' }, 54); // repeated update: counted once
upd({ id: 'a2', type: 'assistant', streaming: false, stats: { promptTokens: 1280, promptPerSec: 640, outputTokens: 400, tokensPerSec: 40 } }, 70); // no wallSeconds: 2 + 10
upd({ id: 'a2', type: 'assistant', streaming: false, stats: { promptTokens: 1280, promptPerSec: 640, outputTokens: 400, tokensPerSec: 40 } }, 71);
add({ id: 'n1', type: 'notice', content: 'Expert review (...): reviewing…' }, 71);
upd({ id: 'n1', type: 'notice', content: 'Expert review passed (4m00s)', timing: { kind: 'review', seconds: 240, readSeconds: 60, writeSeconds: 30, otherSeconds: 150 } }, 311);
upd({ id: 'n1', type: 'notice', content: 'Expert review passed (4m00s)', timing: { kind: 'review', seconds: 240 } }, 312);
const r = sp.result(400);
check('own model: wallSeconds when given, else read + write', r.model === 57 && r.steps === 2, JSON.stringify(r));
check('tools: start to done, once', r.tools === 8, JSON.stringify(r));
check('expert: the notice\'s timing, once', r.expert === 240 && r.expertPasses === 1, JSON.stringify(r));
check('other: the rest of the wall time', r.other === 95 && r.wall === 400, JSON.stringify(r));
check('expert timing parts: seconds split into reading, writing and loading/waiting', JSON.stringify(timingParts(0, { promptTokens: 6000, promptPerSec: 100, outputTokens: 300, tokensPerSec: 10 }, 240000)) === JSON.stringify({ seconds: 240, readSeconds: 60, writeSeconds: 30, otherSeconds: 150 }));
const line = summarizeSplits([{ timing: r }, { timing: { wall: 600, model: 300, expert: 0, tools: 100, other: 200, expertPasses: 0 } }, { ended: 'old run without timing' }]);
check('the scorecard line: shares of all tasks\' time and the average expert pass', line === 'time split over 2 tasks: own model 36%, expert reviewer 24% (1 passes, avg 240 s), tools 11%, loading/other 30%', line);
check('no timed runs: no line', summarizeSplits([{}]) === '');
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
