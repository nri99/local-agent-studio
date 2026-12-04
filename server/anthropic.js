// Claude through Anthropic's official SDK (owner, 2026-11-22: "super cheap low tokens models", e.g. Claude Haiku 5.5). A
// cloud provider like the others: called only through cloud.js, so cloud on + the owner's permission + the key are all
// checked first. The agent's chat (OpenAI shape, from llamacpp.js toOpenAI) is turned into Claude's messages here, and
// Claude's reply back into the { content, tool_calls, stats } every other model returns.
import Anthropic from '@anthropic-ai/sdk';

export const isAnthropic = (prov) => /(^|\.)anthropic\.com$/i.test((() => { try { return new URL(prov?.baseUrl).hostname; } catch { return ''; } })());
// Only the key the owner pasted, to Anthropic's own address: the SDK would otherwise also read ANTHROPIC_AUTH_TOKEN and
// ANTHROPIC_BASE_URL from the environment (found 2026-11-22: it sent another program's token instead of the key).
const client = (apiKey, fetchImpl) => new Anthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com', maxRetries: 0, ...(fetchImpl ? { fetch: fetchImpl } : {}) }); // cloud.js retries busy errors itself

function parts(content) {
  if (!Array.isArray(content)) return String(content ?? '');
  return content.map((p) => {
    const m = p.type === 'image_url' && String(p.image_url?.url || '').match(/^data:(image\/[a-z]+);base64,(.+)$/);
    return m ? { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } } : { type: 'text', text: String(p.text ?? '') };
  }).filter((p) => p.type !== 'text' || p.text);
}

// OpenAI-shaped messages -> { system, messages } for Claude: tool results go back as user turns, turns of the same role merge.
export function toClaude(messages) {
  const system = [];
  const out = [];
  const push = (role, blocks) => {
    const last = out.at(-1);
    const list = typeof blocks === 'string' ? (blocks ? [{ type: 'text', text: blocks }] : []) : blocks;
    if (!list.length) return;
    if (last?.role === role) last.content.push(...list);
    else out.push({ role, content: list });
  };
  for (const m of messages || []) {
    if (m.role === 'system') system.push(typeof m.content === 'string' ? m.content : parts(m.content).map((p) => p.text || '').join('\n'));
    else if (m.role === 'tool') {
      const content = Array.isArray(m.content) ? parts(m.content) : (String(m.content ?? '') || '(no output)');
      push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: Array.isArray(content) && !content.length ? '(no output)' : content }]);
    }
    else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push(...(typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : parts(m.content)));
      for (const c of m.tool_calls || []) {
        let input = c.function?.arguments ?? {};
        if (typeof input === 'string') { try { input = JSON.parse(input || '{}'); } catch { input = {}; } } // a garbled earlier call: sent back empty
        blocks.push({ type: 'tool_use', id: c.id, name: c.function?.name, input });
      }
      push('assistant', blocks);
    } else push('user', typeof m.content === 'string' ? m.content : parts(m.content));
  }
  if (out[0]?.role !== 'user') out.unshift({ role: 'user', content: [{ type: 'text', text: '(start)' }] });
  return { system: system.filter(Boolean).join('\n\n'), messages: out };
}

export async function chatAnthropic({ model, messages, tools, signal, onContent, onActivity, maxTokens = 8192, apiKey, fetchImpl }) {
  const { system, messages: msgs } = toClaude(messages);
  const params = {
    model, max_tokens: maxTokens, messages: msgs,
    // Thinking off: cheapest, and no thinking blocks to replay on later turns.
    thinking: { type: 'disabled' },
    // The long system prompt and tool list are the same every step: cached, so later steps cost a tenth for them.
    ...(system ? { system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] } : {}),
    ...(tools?.length ? { tools: tools.map((t) => ({ name: t.function.name, description: t.function.description || '', input_schema: t.function.parameters || { type: 'object', properties: {} } })) } : {}),
  };
  const stream = client(apiKey, fetchImpl).messages.stream(params, { signal });
  stream.on('text', (t) => onContent?.(t));
  stream.on('inputJson', () => onActivity?.());
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw Object.assign(new Error('Claude declined this request.'), { status: 400 });
  const content = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const tool_calls = msg.stop_reason === 'max_tokens' ? [] : msg.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, function: { name: b.name, arguments: b.input || {} } })); // a cut-off call isn't run
  const u = msg.usage || {};
  return { content, tool_calls, stats: { promptTokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), cachedTokens: u.cache_read_input_tokens || 0, outputTokens: u.output_tokens || 0 } };
}

export async function listClaudeModels({ apiKey, fetchImpl }) {
  const ids = [];
  for await (const m of client(apiKey, fetchImpl).models.list()) ids.push(m.id);
  return ids;
}
