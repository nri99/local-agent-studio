// Cost, live progress and What's new on the server (2026-11-20): token counts from cloud streams (or an estimate),
// a task's cost from its trace, this month's spending and the cap that stops cloud calls, prices read off a pricing
// page's section, each tool's usual time, and the commits since a version. Temp folders; the owner's data untouched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cost-progress-'));
process.env.AGENT_STUDIO_SETTINGS_FILE = path.join(tmp, 'settings.json');
process.env.AGENT_STUDIO_CLOUD_CONSENT_FILE = path.join(tmp, 'consent.json');
process.env.AGENT_STUDIO_CLOUD_KEYS_FILE = path.join(tmp, 'keys.dat');
process.env.AGENT_STUDIO_CHATGPT_AUTH_FILE = path.join(tmp, 'auth.dat');
process.env.AGENT_STUDIO_TRACE_DIR = path.join(tmp, 'traces');
fs.writeFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, JSON.stringify({ cloud: { enabled: true } }));
const { readChatStream } = await import('../server/llamacpp.js');
const c = await import('../server/cloud.js');
const cost = await import('../server/cost.js');
const { toolTypical } = await import('../server/trace.js');
const { parseGitLog, whatsNew } = await import('../server/health.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const bytes = (s) => [new TextEncoder().encode(s)];

// Token counts.
const withUsage = await readChatStream(bytes('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":1200,"completion_tokens":80,"prompt_tokens_details":{"cached_tokens":1000}}}\n\ndata: [DONE]\n\n'));
check('a cloud stream\'s usage becomes token counts', withUsage.stats?.promptTokens === 1200 && withUsage.stats.outputTokens === 80 && withUsage.stats.cachedTokens === 1000, JSON.stringify(withUsage.stats));
c.setProvider('google', { name: 'Google AI Studio', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'TEST_KEY', models: 'gemini-4-hydrogen' });
c.setConsent('google', true);
const env = { TEST_KEY: 'test-key-1234567890' };
const bodies = [];
let reject = true;
const fetchImpl = async (url, init) => {
  const body = JSON.parse(init.body); bodies.push(body);
  if (body.stream_options && reject) return new Response('{"error":{"message":"Unknown name \\"stream_options\\": Cannot find field."}}', { status: 400 });
  return new Response('data: {"choices":[{"delta":{"content":"Four short words here"}}]}\n\ndata: [DONE]\n\n', { status: 200 });
};
const msgs = [{ role: 'user', content: 'x'.repeat(4000) }];
const r1 = await c.chatCloud({ model: 'cloud:google/gemini-4-hydrogen', messages: msgs }, { fetchImpl, env, waits: [1] });
check('token counts are asked for (stream_options.include_usage)', bodies[0].stream_options?.include_usage === true);
check('a provider rejecting that option is asked again without it', bodies.length === 2 && !bodies[1].stream_options && r1.content === 'Four short words here');
check('no counts sent: estimated at about 4 characters a token, marked as an estimate', r1.stats.estimated === true && r1.stats.promptTokens >= 1000 && r1.stats.promptTokens < 1100 && r1.stats.outputTokens >= 5, JSON.stringify(r1.stats));

// Gemini's thought signature on a tool call is kept and sent back (2026-11-20: 400 'Function call is missing a thought_signature').
const sig = await readChatStream(bytes('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"web_search","arguments":"{\\"query\\":\\"deals\\"}"},"extra_content":{"google":{"thought_signature":"SIG123"}}}]}}]}\n\ndata: [DONE]\n\n'));
const { toOpenAI } = await import('../server/llamacpp.js');
const back = toOpenAI([{ role: 'user', content: 'x' }, { role: 'assistant', content: '', tool_calls: sig.tool_calls }, { role: 'tool', content: 'r' }]);
check('Gemini: a tool call\'s thought signature is kept and sent back with it', sig.tool_calls[0]?.extra_content?.google?.thought_signature === 'SIG123' && back[1].tool_calls[0].extra_content?.google?.thought_signature === 'SIG123', JSON.stringify(back[1]));

// Cost of a task.
const trace = (model, steps, startedAt = '2026-11-15T10:00:00Z') => ({ model, startedAt, seconds: 60, toolCalls: 0, events: steps.map(([i, o, est]) => ({ type: 'assistant', tokens: { in: i, out: o, est: !!est } })) });
cost.setPrice('cloud:google/gemini-4-hydrogen', { in: 1.5, out: 7.5 });
const t1 = cost.taskCost(trace('cloud:google/gemini-4-hydrogen', [[200000, 4000], [200000, 6000]]));
check('cost: 400k tokens in at $1.50/M + 10k out at $7.50/M = $0.675', t1.usd === 0.675 && t1.inTokens === 400000 && t1.outTokens === 10000, JSON.stringify(t1));
check('cost text: "$0.68" (rounded to cents)', cost.costText(t1) === '$0.68', cost.costText(t1));
check('cost text: an estimate says "about"', cost.costText(cost.taskCost(trace('cloud:google/gemini-4-hydrogen', [[1000000, 0, true]]))) === 'about $1.50');
check('cost: a ChatGPT model is part of the plan', cost.costText(cost.taskCost(trace('cloud:chatgpt/gpt-6.2-sol', [[500000, 9000]]))) === 'included in your ChatGPT plan');
check('cost: a model without a price says so; a local model is free', cost.taskCost(trace('cloud:google/gemini-4-argon', [[1000, 10]])).usd === null && cost.costText(cost.taskCost(trace('Qwen3.5-9B-IQ4_XS', [[1000, 10]]))) === 'free (this PC)');
check('a bad price is refused', (() => { try { cost.setPrice('cloud:google/x', { in: -1, out: 2 }); return false; } catch { return true; } })() && (() => { try { cost.setPrice('Qwen3.5', { in: 1, out: 2 }); return false; } catch { return true; } })());

// This month's spending and the cap.
const dir = process.env.AGENT_STUDIO_TRACE_DIR;
const curNow = new Date();
const curMonth = curNow.toISOString().slice(0, 7);
const prevNow = new Date(Date.UTC(curNow.getUTCFullYear(), curNow.getUTCMonth() - 1, 15));
const prevMonth = prevNow.toISOString().slice(0, 7);
const save = (id, tr) => { fs.mkdirSync(path.join(dir, id.split('/')[0]), { recursive: true }); fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ name: 'Travel agent', agentId: 'a1', status: 'idle', toolCalls: 0, failed: 0, request: 'r', answer: '', ...tr })); };
save(`${curMonth}-01/100000-Travel_agent-a1`, trace('cloud:google/gemini-4-hydrogen', [[2000000, 100000]], `${curMonth}-01T10:00:00Z`)); // $3 + $0.75 = $3.75
save(`${curMonth}-02/100000-Travel_agent-a1`, trace('cloud:google/gemini-4-hydrogen', [[1000000, 0]], `${curMonth}-02T10:00:00Z`)); // $1.50
save(`${prevMonth}-20/100000-Travel_agent-a1`, trace('cloud:google/gemini-4-hydrogen', [[9000000, 0]], `${prevMonth}-20T10:00:00Z`)); // last month
check('this month\'s spending: $3.75 + $1.50 = $5.25 (last month not counted)', cost.monthSpend({ now: curNow }) === 5.25, String(cost.monthSpend({ now: curNow })));
cost.setMonthlyCap(5);
const blocked = c.cloudBlock('cloud:google/gemini-4-hydrogen', { env });
check('over the monthly cap: cloud calls stop, saying what was spent and the cap', /reached your cap \(\$5\.00\)/.test(blocked), blocked);
cost.setMonthlyCap(0);
check('no cap: allowed again', c.cloudBlock('cloud:google/gemini-4-hydrogen', { env }) === '');

// Prices read off a pricing page section.
const page = 'Gemini 4 Carbon\n\nOur most capable model.\nInput price | Not available | $2.00\nOutput price | Not available | $10.00\n\nGemini 4 Hydrogen\nlink\n\ngemini-4-hydrogen\n\nBrings cutting-edge intelligence to everyone with speed and efficiency for everyday agent work, featuring a long context window.\n\nFeature Input price; Free Tier Free of charge; Paid Tier, per 1M tokens in USD $1.50\nFeature Output price (including thinking tokens); Free Tier Free of charge; Paid Tier, per 1M tokens in USD $7.50\n\nGemini 3.8 Flash\nInput price | $0.30\nOutput price | $2.50\n';
check('model id -> its page heading', cost.modelHeading('cloud:google/gemini-4-hydrogen') === 'Gemini 4 Hydrogen');
check('prices come from the model\'s own section, not its neighbors\'', JSON.stringify(await cost.pricesFromPage(page, 'Gemini 4 Hydrogen')) === JSON.stringify({ in: 1.5, out: 7.5 }), JSON.stringify(await cost.pricesFromPage(page, 'Gemini 4 Hydrogen')));

// Each tool's usual time.
const tt = (secs) => ({ name: 'x', agentId: 'a1', status: 'idle', toolCalls: 1, failed: 0, request: 'r', answer: '', model: 'm', seconds: 10, startedAt: new Date(Date.now() - 86400000).toISOString(), events: secs.map(([name, s]) => ({ type: 'tool', name, secs: s })) });
save('2099-01-01/000001-x-a1', tt([['travel_agent', 186], ['web_search', 3]]));
save('2099-01-01/000002-x-a1', tt([['travel_agent', 291], ['web_search', 5]]));
save('2099-01-01/000003-x-a1', tt([['travel_agent', 249], ['web_search', 4], ['deal_search', 30]]));
const typ = toolTypical({ dir });
check('usual time: the median of the last 30 days (travel_agent 186/249/291 -> 249 s)', typ.travel_agent === 249 && typ.web_search === 4, JSON.stringify(typ));
check('usual time: a tool seen fewer than 3 times has none', typ.deal_search === undefined);

// What's new.
const log = 'd7d56d8\u001f2026-11-20\u001fAgent header: the model picker isn\'t rebuilt\n1f2fd87\u001f2026-11-20\u001fGoogle AI Studio in one click\nnot a line\n';
const parsed = parseGitLog(log);
check('git log lines -> commits (bad lines skipped)', parsed.length === 2 && parsed[0].hash === 'd7d56d8' && parsed[1].subject === 'Google AI Studio in one click', JSON.stringify(parsed));
const wn = await whatsNew({ since: 'not-a-hash; rm -rf /' });
check('What\'s new: a bad "since" is ignored (never passed to git), the newest commits come back', /^[0-9a-f]{7,}$/.test(wn.head) && wn.commits.length > 0, JSON.stringify(wn).slice(0, 200));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
