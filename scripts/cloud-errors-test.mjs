// Cloud errors (2026-11-20): a travel agent died in 3-4 s on four cloud models in a row. Busy providers are now
// retried before any reply starts; the rest fail at once with what to do. The error texts are the real ones from
// those runs' traces. Stand-in provider, temp files, short waits.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-errors-'));
process.env.AGENT_STUDIO_SETTINGS_FILE = path.join(tmp, 'settings.json');
process.env.AGENT_STUDIO_CLOUD_CONSENT_FILE = path.join(tmp, 'consent.json');
process.env.AGENT_STUDIO_CLOUD_KEYS_FILE = path.join(tmp, 'keys.dat');
process.env.AGENT_STUDIO_CHATGPT_AUTH_FILE = path.join(tmp, 'auth.dat');
fs.writeFileSync(process.env.AGENT_STUDIO_SETTINGS_FILE, JSON.stringify({ cloud: { enabled: true } }));
const c = await import('../server/cloud.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
c.setProvider('google', { name: 'Google AI Studio', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'TEST_KEY', models: 'gemini-4-hydrogen' });
c.setConsent('google', true);
const env = { TEST_KEY: 'test-key-1234567890' };
const OK = 'data: {"choices":[{"delta":{"content":"Here are the deals"}}]}\n\ndata: [DONE]\n\n';
const GOOGLE_503 = '[{ "error": { "code": 503, "message": "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.", "status": "UNAVAILABLE" } }]';
const GOOGLE_429 = '[{ "error": { "code": 429, "message": "You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.", "status": "RESOURCE_EXHAUSTED" } }]';
const run = async (replies, opts = {}) => {
  let n = 0; const statuses = []; let text = '';
  const fetchImpl = async () => { const r = replies[Math.min(n, replies.length - 1)]; n++; return typeof r === 'function' ? r() : new Response(r.body, { status: r.status, headers: r.headers || {} }); };
  let err = '';
  try { await c.chatCloud({ model: 'cloud:google/gemini-4-hydrogen', messages: [{ role: 'user', content: 'deals' }], onContent: (t) => { text += t; }, onStatus: (s) => statuses.push(s), signal: opts.signal }, { fetchImpl, env, waits: opts.waits || [5, 5, 5] }); } catch (e) { err = e.message; }
  return { calls: n, statuses, text, err };
};
// Kinds, worked out from what each provider said.
check('kind: Google 503 "high demand" is busy', c.cloudErrorKind(503, GOOGLE_503) === 'busy');
check('kind: Google 429 "exceeded your current quota" is quota, not busy', c.cloudErrorKind(429, GOOGLE_429) === 'quota');
check('kind: ChatGPT\'s plan usage limit is quota', c.cloudErrorKind(0, 'ChatGPT: The ChatGPT user has reached their Subscription Sharing usage limit. Ask the user to try again after their usage limit resets or use an API key instead') === 'quota');
check('kind: usage_limit_reached and plan-limit phrasing are quota, not busy',
  c.cloudErrorKind(429, '{"error":{"code":"usage_limit_reached","message":"The usage limit has been reached"}}') === 'quota'
  && c.cloudErrorKind(429, 'Your ChatGPT plan limit for Ruvo is reached') === 'quota');
// A bare "Not Found" was a wrong base URL (https://openrouter.ai/api/v1/responses), not a dropped model (2026-11-20).
check('kind: a bare 404 "Not Found" is a wrong address; one that names the model or its endpoints is gone', c.cloudErrorKind(404, '{"error":{"message":"Not Found","code":404}}') === 'address' && c.cloudErrorKind(404, '{"error":{"message":"No endpoints found for x/y."}}') === 'gone');
check('kind: Cloudflare 520 in front of OpenRouter is busy (retried)', c.cloudErrorKind(520, 'error code: 520') === 'busy');
const CF_NEURONS = '{"errors":[{"code":4006,"message":"You have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare Workers Paid plan to keep using this service."}]}';
check('kind: Cloudflare daily free allocation of 10,000 neurons is quota', c.cloudErrorKind(429, CF_NEURONS) === 'quota' && c.cloudErrorKind(400, CF_NEURONS) === 'quota');
check('kind: 401 is a bad key; a plain 429 rate limit is busy', c.cloudErrorKind(401, 'API key not valid') === 'auth' && c.cloudErrorKind(429, 'Rate limit exceeded, slow down') === 'busy');
// Behavior.
let r = await run([{ status: 503, body: GOOGLE_503 }, { status: 200, body: OK }]);
check('busy, then fine: retried and the task gets its reply', r.calls === 2 && r.text === 'Here are the deals' && !r.err, JSON.stringify(r));
check('...and the agent shows that it is retrying', /Google AI Studio is busy \(503\); retrying in \d+s \(1\/3\)/.test(r.statuses[0] || ''), JSON.stringify(r.statuses));
r = await run([{ status: 503, body: GOOGLE_503 }]);
check('busy every time: 1 try + 3 retries, then a message saying to try later or switch', r.calls === 4 && /overloaded right now and still failed after retrying/.test(r.err) && /high demand/.test(r.err), JSON.stringify(r));
r = await run([{ status: 429, body: GOOGLE_429 }]);
check('quota: no retry, says what happened and what to do', r.calls === 1 && /usage limit or quota/.test(r.err) && /Switch this agent to another model/.test(r.err) && /exceeded your current quota/.test(r.err), r.err);
r = await run([{ status: 429, body: CF_NEURONS }]);
check('quota: Cloudflare 10,000 neurons fails without retrying and shows Cloudflare text', r.calls === 1 && /usage limit or quota/.test(r.err) && /10,000 neurons/.test(r.err), r.err);
r = await run([{ status: 404, body: '{"error":{"message":"No endpoints found for gemini-4-hydrogen.","code":404}}' }]);
check('gone: no retry, says to refresh the models and pick another', r.calls === 1 && /doesn't offer this model any more/.test(r.err), r.err);
r = await run([{ status: 404, body: '{"error":{"message":"Not Found","code":404}}' }]);
check('wrong address: no retry, says the base URL is probably wrong', r.calls === 1 && /base URL in Settings/.test(r.err), r.err);
r = await run([{ status: 429, body: '{"error":{"message":"Provider returned error","code":429,"metadata":{"raw":"inclusionai/ling-3.2-flash:free is temporarily rate-limited upstream. Please retry shortly","provider_name":"Ant Digital"}}}' }]);
check('OpenRouter\'s real reason (metadata.raw) is shown, not its generic wrapper', /temporarily rate-limited upstream/.test(r.err) && r.calls === 4, r.err);
c.setProvider('or2', { name: 'OR', baseUrl: 'https://openrouter.ai/api/v1/responses', keyEnv: 'TEST_KEY', models: 'x' });
check('a pasted endpoint path is dropped from the base URL when saving', c.cloudConfig().providers.or2.baseUrl === 'https://openrouter.ai/api/v1');
r = await run([{ status: 401, body: '{"error":{"message":"API key not valid. Please pass a valid API key."}}' }]);
check('bad key: says to replace it in Settings', r.calls === 1 && /refused the API key/.test(r.err), r.err);
r = await run([{ status: 503, body: GOOGLE_503, headers: { 'retry-after': '1' } }, { status: 200, body: OK }], { waits: [5] });
check('Retry-After is honored (waits at least what the provider asks)', /retrying in 1s/.test(r.statuses[0] || '') && r.text === 'Here are the deals', JSON.stringify(r.statuses));
// A reply that fails after it started streaming isn't retried (it would show twice).
const midStream = () => new Response(new ReadableStream({ start(ctl) { ctl.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Partial "}}]}\n\n')); setTimeout(() => ctl.error(new Error('socket hang up')), 5); } }), { status: 200 });
r = await run([midStream, { status: 200, body: OK }]);
check('a reply that breaks mid-stream isn\'t retried (no repeated text)', r.calls === 1 && !/Here are the deals/.test(r.text), JSON.stringify(r));
// Stopping during a wait stops at once.
const ac = new AbortController();
setTimeout(() => ac.abort(), 30);
const t0 = Date.now();
r = await run([{ status: 503, body: GOOGLE_503 }], { waits: [5000], signal: ac.signal });
check('stopping the agent during a retry wait stops right away', Date.now() - t0 < 2000 && /Stopped/.test(r.err), JSON.stringify(r));
// Slow OpenAI-compatible tool_calls SSE stream (4 chunks spaced 45ms apart, total > 135ms with timeoutMs: 100, zero content/thinking) succeeds via onActivity.
const slowToolStream = () => new Response(new ReadableStream({
  start(ctl) {
    const enc = new TextEncoder();
    const parts = [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"write_file","arguments":"{\\"path\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"out.html\\","}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"content\\":\\"<html>\\"}"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{}}]}\n\ndata: [DONE]\n\n',
    ];
    parts.forEach((p, idx) => setTimeout(() => { ctl.enqueue(enc.encode(p)); if (idx === parts.length - 1) ctl.close(); }, (idx + 1) * 45));
  },
}), { status: 200 });
let slowToolRes = null, slowToolErr = '';
try {
  slowToolRes = await c.chatCloud({ model: 'cloud:google/gemini-4-hydrogen', messages: [{ role: 'user', content: 'write' }] }, { fetchImpl: slowToolStream, env, waits: [5, 5, 5], timeoutMs: 100 });
} catch (e) { slowToolErr = e.message; }
check('slow OpenAI tool_calls stream succeeds via onActivity instead of timing out',
  !slowToolErr && slowToolRes?.tool_calls?.[0]?.function?.name === 'write_file' && slowToolRes?.tool_calls?.[0]?.function?.arguments?.path === 'out.html',
  slowToolErr || JSON.stringify(slowToolRes));
// readResponsesStream triggers onActivity for tool-argument deltas and output_item.done even without text/thinking deltas.
const { readResponsesStream } = await import('../server/chatgpt.js');
const respStream = new ReadableStream({
  start(ctl) {
    const enc = new TextEncoder();
    ctl.enqueue(enc.encode('data: {"type":"response.function_call_arguments.delta","delta":"{\\"a\\":1}"}\n\n'));
    ctl.enqueue(enc.encode('data: {"type":"response.output_item.done","item":{"type":"function_call","name":"recall","arguments":"{\\"query\\":\\"abq\\"}"}}\n\n'));
    ctl.enqueue(enc.encode('data: {"type":"response.completed","response":{"usage":{"input_tokens":10,"output_tokens":5}}}\n\n'));
    ctl.close();
  },
});
let respActs = 0, respTexts = 0;
const respParsed = await readResponsesStream(respStream, { onActivity: () => { respActs++; }, onContent: () => { respTexts++; }, onThinking: () => { respTexts++; } });
check('readResponsesStream invokes onActivity on function_call events without text/thinking deltas',
  respActs === 3 && respTexts === 0 && respParsed?.tool_calls?.[0]?.function?.name === 'recall' && respParsed?.tool_calls?.[0]?.function?.arguments?.query === 'abq',
  JSON.stringify({ respActs, respTexts, respParsed }));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
