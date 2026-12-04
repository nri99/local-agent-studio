// Tool schemas valid for strict APIs (2026-11-23): create_document's rows were an array of arrays without items, and
// ChatGPT answered every step with a bare '400 Bad Request' once that tool was in an agent's list.
const { createTools } = await import('../server/tools.js');
const t = createTools({ id: 't', name: 't', role: 'general', workspace: '.', messages: [], extraTools: [], currentRequest: () => '', recordFileChange() {}, setActivity() {}, askUser: async () => '', hub: { broadcast() {} } });
const bad = [];
const walk = (tool, path, s) => {
  if (!s || typeof s !== 'object') return;
  if (s.type === 'array' && !s.items) bad.push(`${tool} ${path}: array without items`);
  if (!s.type && !s.enum && !s.anyOf && !s.oneOf) bad.push(`${tool} ${path}: no type`);
  if (Array.isArray(s.enum) && !s.enum.length) bad.push(`${tool} ${path}: empty enum`);
  if (Array.isArray(s.required)) for (const r of s.required) if (!s.properties?.[r]) bad.push(`${tool} ${path}: required "${r}" not in properties`);
  for (const [k, v] of Object.entries(s.properties || {})) walk(tool, `${path}.${k}`, v);
  if (s.items) walk(tool, `${path}[]`, s.items);
};
for (const [n, x] of Object.entries(t)) { const f = x.schema?.function; if (!f) { bad.push(`${n}: no schema`); continue; } if (!/^[a-zA-Z0-9_-]{1,64}$/.test(f.name)) bad.push(`${n}: bad name`); walk(n, 'params', f.parameters); }
console.log(bad.length ? 'FAIL ' + bad.join('\nFAIL ') + '\n\n' + bad.length + ' check(s) failed' : 'ok   every tool schema is valid for OpenAI-style APIs (arrays have items, required fields exist)\n\nall checks passed');
process.exitCode = bad.length ? 1 : 0;

// ChatGPT: every description sent fits 1,024 characters (email and money are longer).
{
  const { toResponsesRequest } = await import('../server/chatgpt.js');
  const req = toResponsesRequest('gpt-6.2-sol', [{ role: 'user', content: 'x' }], Object.values(t).map((x) => x.schema));
  const fns = req.tools?.[0]?.tools || [];
  const long = fns.filter((f) => f.description.length > 1024).map((f) => f.name);
  console.log(long.length ? `FAIL descriptions over 1024 sent to ChatGPT: ${long.join(', ')}` : 'ok   every description sent to ChatGPT fits 1,024 characters');
  if (long.length || !fns.length) process.exitCode = 1;
}

// Half an emoji in a tool result never reaches a provider (it made ChatGPT reject every step of a job agent).
{
  const { toOpenAI } = await import('../server/llamacpp.js');
  const broken = 'Pay $31.25 \uD83D'; // half of an emoji, as left by a cut page
  const out = toOpenAI([{ role: 'user', content: 'x' }, { role: 'assistant', content: '', tool_calls: [{ function: { name: 'research', arguments: { q: 'a \uDE00' } } }] }, { role: 'tool', content: broken }, { role: 'assistant', content: 'Whole emoji stay: 😀' }]);
  const text = JSON.stringify(out);
  const ok = !/\\ud8[0-9a-f]{2}(?!\\udc|\\udd|\\ude|\\udf)/i.test(text) && out[2].content === 'Pay $31.25 �' && out[3].content.endsWith('😀') && out[1].tool_calls[0].function.arguments.includes('�');
  console.log(ok ? 'ok   broken half-emoji characters are replaced before sending; whole emoji stay' : `FAIL half-emoji not fixed: ${text.slice(0, 300)}`);
  if (!ok) process.exitCode = 1;
}
