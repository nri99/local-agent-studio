// Model list (server/llamacpp.js listLlamaModels), on this PC's real model files. Run: node scripts/llamacpp-test.mjs
import { argPairs, listLlamaModels, readChatStream, requestJson, runawayArgs, salvageArgs, manifestName, deviceMiB, fitsVram, toOpenAI } from '../server/llamacpp.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };

// Start-up: every saved agent asks at once. One scan must serve them all (2026-10-29: 201 agents each
// scanned every model and the server didn't start for 30+ minutes).
const t0 = Date.now();
const lists = await Promise.all(Array.from({ length: 200 }, () => listLlamaModels({ refresh: true })));
const ms = Date.now() - t0;
check('200 callers at once share one scan (the same list)', lists.every((l) => l === lists[0]), `${lists[0].length} models, ${ms} ms`);
const again = await listLlamaModels();
check('afterwards the list is remembered', again === lists[0]);
const fresh = await listLlamaModels({ refresh: true });
check('a refresh after the scan finished scans again', fresh !== lists[0] && fresh.length === lists[0].length);

// A looping tool call, as the model wrote it in l9-young-booked (2026-10-29: 13,000 characters, four times).
const looped = '{"command":"stay","car":true,"flight_lands":"4:20 PM","flight_leaves":"8:40 AM","flight_leaves":"8:40 AM","flight_lands":"4:20 PM","flight_leaves":"8:40 AM","flight_lands":"4:20 PM","flight_leaves":"8:40 AM","flight_lands":"4:20 PM","flight_leaves":"8:40 AM","flight_lands":"4:20 PM","flight_leaves":';
check('a looping call is caught', runawayArgs(looped));
const saved = salvageArgs(looped);
check('its first values are kept', JSON.stringify(saved) === JSON.stringify({ command: 'stay', car: true, flight_lands: '4:20 PM', flight_leaves: '8:40 AM' }), JSON.stringify(saved));
check('caught on the third copy, not the second', !runawayArgs('{"a":1,"b":2,"a":1,"b":2') && runawayArgs('{"a":1,"b":2,"a":1,"b":2,"a":1,'));
// Never a normal call: nested lists repeat their keys (money share items), and strings may hold commas, braces and quotes.
const share = JSON.stringify({ action: 'share', items: Array.from({ length: 30 }, (_, i) => ({ name: `chore ${i}`, amount: i })), people: 3 });
check('a long normal call with repeated nested keys is not a loop', !runawayArgs(share) && argPairs(share).length === 3);
const tricky = '{"text":"a, b} \\"c\\", [d]","n":2}';
check('commas, braces and quotes inside strings are part of the value', JSON.stringify(salvageArgs(tricky)) === JSON.stringify({ text: 'a, b} "c", [d]', n: 2 }), JSON.stringify(salvageArgs(tricky)));
check('a value cut off mid-way is left out', JSON.stringify(salvageArgs('{"a":"x","b":"unfinish')) === '{"a":"x"}');
check('nothing usable gives null', salvageArgs('{"a":') === null && salvageArgs('not json') === null);

// The stream reader, fed llama-server's event lines a few tokens at a time; it counts the chunks it was given.
const enc = new TextEncoder();
const sse = (deltas, timings) => [...deltas.map((d) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`),
  ...(timings ? [`data: ${JSON.stringify({ choices: [{ delta: {} }], timings })}\n\n`] : []), 'data: [DONE]\n\n'];
async function* feed(lines, used) { const text = lines.join(''); for (let i = 0; i < text.length; i += 40) { used.n++; yield enc.encode(text.slice(i, i + 40)); } }
const argDeltas = (args) => [{ tool_calls: [{ index: 0, function: { name: 'travel_agent', arguments: '' } }] }, ...(args.match(/.{1,12}/gs) || []).map((a) => ({ tool_calls: [{ index: 0, function: { arguments: a } }] }))];
const loopArgs = looped + Array(400).fill('"8:40 AM","flight_lands":"4:20 PM","flight_leaves":').join('');
let used = { n: 0 };
const all = sse(argDeltas(loopArgs));
const stopped = await readChatStream(feed(all, used));
const total = Math.ceil(all.join('').length / 40);
check('a looping tool call stops the reply early', used.n < total / 10, `read ${used.n} of ${total} chunks`);
check('and is run with its first values', JSON.stringify(stopped.tool_calls[0]?.function.arguments) === JSON.stringify({ command: 'stay', car: true, flight_lands: '4:20 PM', flight_leaves: '8:40 AM' }), JSON.stringify(stopped.tool_calls[0]?.function.arguments).slice(0, 120));
used = { n: 0 };
const normal = await readChatStream(feed(sse([{ content: 'Splitting.' }, ...argDeltas(share)], { prompt_n: 10, predicted_n: 5, predicted_per_second: 30 }), used), { onContent: () => {} });
check('a long normal tool call is read to the end', JSON.stringify(normal.tool_calls[0]?.function.arguments) === share && normal.content === 'Splitting.' && normal.stats?.outputTokens === 5);
const broken = await readChatStream(feed(sse(argDeltas('{"a":1,"b":')), { n: 0 }));
check('a broken call that is not looping stays broken (the agent asks again)', broken.tool_calls[0]?.function.arguments._raw === '{"a":1,"b":');

// The real eBay home page text, cut mid-emoji, that made llama-server refuse the request (browse-hard-2).
const { readFileSync } = await import('node:fs');
const cut = JSON.parse(readFileSync(new URL('./fixtures/result-ebay-home-cut.json', import.meta.url), 'utf8')).result;
const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const sent = requestJson({ messages: [{ role: 'tool', content: cut }] });
check('the saved page text really ends in half an emoji', lone.test(cut));
check('the request sent has no half emoji left and keeps the text', !/\\ud[89ab]/i.test(sent) && JSON.parse(sent).messages[0].content.startsWith(cut.slice(0, -1)));

// Naming, GPU size and the VRAM fit rule, without starting llama-server (planted bugs here went
// unnoticed, mutate.mjs 2026-11-01).
check('names: an Ollama library model drops the prefix', manifestName(['registry.ollama.ai', 'library', 'qwen3.5', '9b']) === 'qwen3.5:9b');
check('names: another namespace keeps it, another host keeps the host', manifestName(['registry.ollama.ai', 'huihui', 'qwen', 'q4']) === 'huihui/qwen:q4' && manifestName(['hf.co', 'unsloth', 'Qwen3-GGUF', 'Q4_K_M']) === 'hf.co/unsloth/Qwen3-GGUF:Q4_K_M');
check('GPU size: read from --list-devices, else null', deviceMiB('Available devices:\n  CUDA0: NVIDIA GeForce RTX 4070 SUPER (12281 MiB, 11234 MiB free)') === 12281 && deviceMiB('no devices') === null);
check('VRAM: fits with the 650 MiB margin left, not with less; unknown readings fit', fitsVram(11631, 12281) && !fitsVram(11632, 12281) && fitsVram(null, 12281) && fitsVram(9000, null));

// Agent Studio's own notes go as a <tool_response>, so Qwen's template keeps the earlier reasoning and
// the prompt only grows (checked against llama-server's /apply-template, 2026-11-01); the user's
// own follow-up stays a query, and a note before any query is left alone.
{
  const hist = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'Find the weather.' },
    { role: 'assistant', content: 'It is 70F.', thinking: 'Done.' },
    { role: 'user', content: '[Agent Studio] Your reply tells the user to click the next step themselves.' },
    { role: 'user', content: '[Agent Studio fact check] These values...' },
    { role: 'user', content: 'And tomorrow?' },
  ];
  const out = toOpenAI(hist);
  check('notes: Agent Studio notes go as tool responses', out[3].content === '<tool_response>\n[Agent Studio] Your reply tells the user to click the next step themselves.\n</tool_response>' && out[4].content.startsWith('<tool_response>\n[Agent Studio fact check]') && out[3].role === 'user');
  check('notes: the user\'s follow-up and the reasoning stay as they are', out[5].content === 'And tomorrow?' && out[2].reasoning_content === 'Done.');
  check('notes: a note before any user query stays plain', toOpenAI([{ role: 'user', content: '[Agent Studio] hi' }])[0].content === '[Agent Studio] hi');
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
