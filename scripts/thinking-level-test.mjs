// Thinking levels (2026-11-23, owner: "like Antigravity"): Low / Medium / High offered only where the provider documents
// it, and sent the way each provider expects; never sent to a model that doesn't offer it. Stand-in providers, temp files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'thinking-level-'));
process.env.AGENT_STUDIO_SETTINGS_FILE = path.join(tmp, 'settings.json');
process.env.AGENT_STUDIO_CLOUD_CONSENT_FILE = path.join(tmp, 'consent.json');
process.env.AGENT_STUDIO_CLOUD_KEYS_FILE = path.join(tmp, 'keys.dat');
process.env.AGENT_STUDIO_CHATGPT_AUTH_FILE = path.join(tmp, 'auth.dat');
process.env.AGENT_STUDIO_TRACE_DIR = path.join(tmp, 'traces');
process.env.AGENT_STUDIO_BILLING_FILE = path.join(tmp, 'billing.json');
fs.writeFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, JSON.stringify({ cloud: { enabled: true } }));
const c = await import('../server/cloud.js');
const { toResponsesRequest } = await import('../server/chatgpt.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const L = JSON.stringify(['low', 'medium', 'high']);
const lv = (n) => JSON.stringify(c.effortLevels(n));
check('ChatGPT models and Gemini thinking models offer Low / Medium / High', lv('cloud:chatgpt/gpt-6.2-sol') === L && lv('cloud:google/gemini-4-hydrogen') === L && lv('cloud:google/gemini-3.8-flash') === L);
check('Gemma, image and speech models, and Claude (thinking kept off) offer none', ['cloud:google/gemma-4-31b-it', 'cloud:google/gemini-nano-banana-2.1', 'cloud:google/gemini-3.5-transcribe', 'cloud:anthropic/claude-haiku-5-5', 'Qwen3.5-9B-IQ4_XS'].every((n) => lv(n) === '[]'));
check('gpt-oss offers levels on any provider; other Cloudflare models don\'t', lv('cloud:cloudflare/@cf/openai/gpt-oss-120b') === L && lv('cloud:cloudflare/@cf/meta/llama-3.3-70b-instruct-fp8-fast') === '[]');
check('ChatGPT: the level goes as reasoning.effort; none set, none sent', toResponsesRequest('gpt-6.2-sol', [{ role: 'user', content: 'hi' }], [], { effort: 'high' }).reasoning?.effort === 'high' && !('reasoning' in toResponsesRequest('gpt-6.2-sol', [{ role: 'user', content: 'hi' }], [])));
const bodies = [];
const fetchImpl = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n', { status: 200 }); };
const env = { K: 'test-key-0123456789abcdef' };
for (const [id, base, model] of [['google', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-4-hydrogen'], ['openrouter', 'https://openrouter.ai/api/v1', 'openai/gpt-oss-120b'], ['cloudflare', 'https://api.cloudflare.com/client/v4/accounts/abcdef0123456789abcdef0123456789/ai/v1', '@cf/meta/llama-3.3-70b-instruct-fp8-fast']]) {
  c.setProvider(id, { name: id, baseUrl: base, keyEnv: 'K', models: [model] });
  c.setConsent(id, true);
}
const send = (model, effort) => c.chatCloud({ model, messages: [{ role: 'user', content: 'x' }], effort }, { fetchImpl, env, waits: [1] }).then(() => bodies.at(-1));
check('Gemini: the level goes as reasoning_effort', (await send('cloud:google/gemini-4-hydrogen', 'low')).reasoning_effort === 'low');
check('OpenRouter: the level goes as reasoning.effort', (await send('cloud:openrouter/openai/gpt-oss-120b', 'medium')).reasoning?.effort === 'medium');
const none = await send('cloud:cloudflare/@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'high');
check('a model without levels gets nothing, even if the agent has one set', !('reasoning_effort' in none) && !('reasoning' in none), JSON.stringify(none));
check('a made-up level is never sent', !('reasoning_effort' in (await send('cloud:google/gemini-4-hydrogen', 'ultra'))));
check('the model list carries each model\'s levels', JSON.stringify(c.cloudModels({ env }).find((m) => m.name === 'cloud:google/gemini-4-hydrogen')?.efforts) === L);
// Proof the level is honored: the level sent and the provider's reasoning-token count are kept for each step.
const { readChatStream } = await import('../server/llamacpp.js');
const { readResponsesStream } = await import('../server/chatgpt.js');
const { buildTrace, thinkingSummary } = await import('../server/trace.js');
const bytes = (s) => [new TextEncoder().encode(s)];
const oa = await readChatStream(bytes('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":900,"completion_tokens_details":{"reasoning_tokens":850}}}\n\ndata: [DONE]\n\n'));
check('OpenAI-style replies: reasoning tokens are read from usage', oa.stats?.reasoningTokens === 850, JSON.stringify(oa.stats));
const rs = await readResponsesStream(bytes('data: {"type":"response.output_text.delta","delta":"hi"}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":100,"output_tokens":400,"output_tokens_details":{"reasoning_tokens":320}}}}\n\n'));
check('ChatGPT replies: reasoning tokens are read from usage', rs.stats?.reasoningTokens === 320, JSON.stringify(rs.stats));
const usageFetch = async (url, init) => { bodies.push(JSON.parse(init.body)); return new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":60,"completion_tokens_details":{"reasoning_tokens":50}}}\n\ndata: [DONE]\n\n', { status: 200 }); };
const withLv = await c.chatCloud({ model: 'cloud:google/gemini-4-hydrogen', messages: [{ role: 'user', content: 'x' }], effort: 'high' }, { fetchImpl: usageFetch, env, waits: [1] });
const noLv = await c.chatCloud({ model: 'cloud:cloudflare/@cf/meta/llama-3.3-70b-instruct-fp8-fast', messages: [{ role: 'user', content: 'x' }], effort: 'high' }, { fetchImpl: usageFetch, env, waits: [1] });
check('a step\'s stats say which level was sent (none when the model has no levels)', withLv.stats.effort === 'high' && withLv.stats.reasoningTokens === 50 && noLv.stats.effort === undefined, JSON.stringify([withLv.stats, noLv.stats]));
const tr = buildTrace({ agent: { id: 'a', name: 'n', model: 'cloud:google/gemini-4-hydrogen' }, startedAt: 0, endedAt: 1000, status: 'idle', events: [
  { id: '1', ts: 1, type: 'user', content: 'go' },
  { id: '2', ts: 2, type: 'assistant', content: '', stats: { promptTokens: 10, outputTokens: 300, reasoningTokens: 200, effort: 'low' } },
  { id: '3', ts: 3, type: 'assistant', content: '', stats: { promptTokens: 10, outputTokens: 3200, reasoningTokens: 3000, effort: 'high' } },
  { id: '4', ts: 4, type: 'assistant', content: 'done', stats: { promptTokens: 10, outputTokens: 20 } },
] });
const sum = thinkingSummary(tr);
check('Time and cost: reasoning tokens per level (Low 200, High 3,000; a step with no count isn\'t counted as 0)', sum.steps === 3 && sum.reported === 2 && sum.reasoning === 3200 && sum.levels.low.reasoning === 200 && sum.levels.high.reasoning === 3000 && sum.levels.default.steps === 1 && sum.levels.default.reasoning === null, JSON.stringify(sum));
// From the page to the agent and back (2026-11-23: the pick was dropped by the server's settings filter, never saved).
const { Agent, cleanAgentPatch } = await import('../server/agent.js');
check('the page\'s pick passes the settings filter; a made-up level becomes the default', cleanAgentPatch({ model: 'cloud:chatgpt/gpt-6.2-sol', effort: 'high' }).effort === 'high' && cleanAgentPatch({ effort: 'ultra' }).effort === '' && !('effort' in cleanAgentPatch({ model: 'x' })));
const hub = { broadcast() {}, save() {}, push() {}, agents: new Map() };
const ag = new Agent(hub, { name: 'Level test', model: 'cloud:chatgpt/gpt-6.2-sol', workspace: fs.mkdtempSync(path.join(tmp, 'ws-')) });
ag.update(cleanAgentPatch({ effort: 'high' }));
const saved = ag.serialize();
check('the agent keeps the level, sends it to the page and saves it', ag.effort === 'high' && ag.summary().effort === 'high' && saved.effort === 'high', JSON.stringify({ effort: ag.effort, saved: saved.effort }));
check('...and still has it after a restart (loaded from what was saved)', new Agent(hub, saved).effort === 'high');
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
