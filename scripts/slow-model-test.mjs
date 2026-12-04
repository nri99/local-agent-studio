// A model bigger than RAM (caps.slow, llm.js) skips the agent's optional model calls and sees shorter tool
// results. 2026-11-12: Qwen3.8-Flash-Next (256 experts) read ~60 tok/s at 8K+ context; a Steam task used
// its whole 40 minutes, much of it on progress notes, the self-check packet and re-reading after them.
// No model, server or browser is started. Run: node scripts/slow-model-test.mjs
import fs from 'node:fs';
import { Agent, resultLimit } from '../server/agent.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` (${detail})` : ''}`); if (!ok) failed++; };

check('tool results: 6,000 characters for a slow model, 10,000 otherwise', resultLimit({ slow: true }) === 6000 && resultLimit({ slow: false }) === 10000 && resultLimit(undefined) === 10000);

// Compaction: a slow model's progress notes are a plain log, written without a model call.
const fake = (slow) => {
  const a = Object.create(Agent.prototype);
  Object.assign(a, { caps: { slow }, charsPerToken: 4, events: [], findings: '' });
  a.messages = [{ role: 'user', content: 'Find 5 cheap games' }, ...Array.from({ length: 12 }, (_, i) => [
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'fetch_url', arguments: { url: `https://store.test/${i}` } } }] },
    { role: 'tool', tool_name: 'fetch_url', content: `page ${i} `.padEnd(9000, 'x') }]).flat()];
  a.modelCalls = 0;
  a.summarizeNotes = async () => { a.modelCalls++; return 'model notes'; };
  a.setActivity = () => {}; a.addEvent = (e) => a.events.push(e); a.emitSummary = () => {}; a.insertNotes = () => {};
  return a;
};
const ctx = 8192, overhead = 8000; // small enough that older turns must be dropped, not only shortened
const slow = fake(true);
await slow.compact(ctx, overhead, undefined);
check('slow model: compaction writes notes without a model call', slow.modelCalls === 0 && slow.findings.length > 0 && slow.events.some((e) => /plain log: slow model/.test(e.content || '')), JSON.stringify(slow.events.at(-1)));
const normal = fake(false);
await normal.compact(ctx, overhead, undefined);
check('control: other models still write model notes', normal.modelCalls === 1 && normal.findings === 'model notes');

// The self-check and the after-task learners are skipped for a slow model (source guards, since running
// them needs the whole agent loop).
const src = fs.readFileSync(new URL('../server/agent.js', import.meta.url), 'utf8');
check('self-check: skipped for a slow model', /this\.selfCheck !== false && !this\.caps\?\.slow && !checked/.test(src));
check('after-task learning: skipped for a slow model', /if \(!this\.caps\?\.slow\) this\.learn\(from, last\)/.test(src));

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
