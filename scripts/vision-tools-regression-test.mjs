// Regression tests for cloud model capabilities (thinking + vision), multimodal tool results
// in ChatGPT/Anthropic adapters, honest expandTools() feedback, short seconds-level wait(), and
// toolpicker timing matching. Never calls process.exit(0) (Windows libuv assertion safety).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent } from '../server/agent.js';
import { capabilities } from '../server/llm.js';
import { toResponsesRequest } from '../server/chatgpt.js';
import { toClaude } from '../server/anthropic.js';
import { toOpenAI } from '../server/llamacpp.js';
import { createTools } from '../server/tools.js';
import { shortlist, expand } from '../server/toolpicker.js';

let failed = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`);
  if (!ok) failed++;
};

// 1. capabilities() reflects real cloud thinking & vision instead of hardcoding false.
{
  const sol = await capabilities('cloud:chatgpt/gpt-6.2-sol');
  check('capabilities: ChatGPT cloud model reports thinking:true, vision:true, tools:true',
    sol.thinking === true && sol.vision === true && sol.tools === true && sol.cloud === true, JSON.stringify(sol));

  const nonVis = await capabilities('cloud:cloudflare/@cf/qwen/qwen3.8-27b');
  check('capabilities: non-vision Cloudflare model keeps vision:false',
    nonVis.vision === false && nonVis.tools === true && nonVis.cloud === true, JSON.stringify(nonVis));

  const auto = await capabilities('auto:best');
  check('capabilities: auto:best keeps thinking:false, vision:false',
    auto.thinking === false && auto.vision === false && auto.tools === true && auto.cloud === true, JSON.stringify(auto));
}

// 2. toResponsesRequest preserves tool images via toOpenAI while keeping plain text tool output as string.
{
  const openAiMsgs = toOpenAI([
    { role: 'user', content: 'Look at the video frame' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'c0', function: { name: 'browser_look', arguments: {} } }, { id: 'c1', function: { name: 'browser_read', arguments: {} } }] },
    { role: 'tool', content: 'Screenshot attached', images: ['AAAA'] },
    { role: 'tool', content: 'Plain text output' },
  ]);
  const req = toResponsesRequest('gpt-6.2-sol', openAiMsgs);
  const imgOut = req.input.find((i) => i.type === 'function_call_output' && i.call_id === 'call_1_0');
  const txtOut = req.input.find((i) => i.type === 'function_call_output' && i.call_id === 'call_1_1');
  check('toResponsesRequest: multimodal tool result preserves input_text and input_image',
    Array.isArray(imgOut?.output)
    && imgOut.output[0]?.type === 'input_text' && imgOut.output[0]?.text === 'Screenshot attached'
    && imgOut.output[1]?.type === 'input_image' && /^data:image\/jpeg;base64,AAAA$/.test(imgOut.output[1]?.image_url || ''),
    JSON.stringify(imgOut));
  check('toResponsesRequest: plain-text tool result stays string for backward compatibility',
    txtOut?.output === 'Plain text output', JSON.stringify(txtOut));
}

// 3. toClaude converts multimodal tool results to Anthropic text + image blocks (no [object Object]).
{
  const openAiMsgs = toOpenAI([
    { role: 'user', content: 'Look at page' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'c0', function: { name: 'browser_look', arguments: {} } }, { id: 'c1', function: { name: 'browser_read', arguments: {} } }] },
    { role: 'tool', content: 'Frame 1', images: ['BBBB'] },
    { role: 'tool', content: 'Plain text' },
  ]);
  const claude = toClaude(openAiMsgs);
  const toolBlocks = claude.messages.find((m) => m.role === 'user' && Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result'))?.content || [];
  const imgResult = toolBlocks.find((b) => b.tool_use_id === 'call_1_0');
  const txtResult = toolBlocks.find((b) => b.tool_use_id === 'call_1_1');
  check('toClaude: multimodal tool_result has text + image blocks',
    Array.isArray(imgResult?.content)
    && imgResult.content[0]?.type === 'text' && imgResult.content[0]?.text === 'Frame 1'
    && imgResult.content[1]?.type === 'image' && imgResult.content[1]?.source?.data === 'BBBB',
    JSON.stringify(imgResult));
  check('toClaude: plain text tool_result remains string',
    txtResult?.content === 'Plain text', JSON.stringify(txtResult));
}

// 4. Agent vision defaults & honest expandTools() diagnostics.
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vision-reg-'));
  const hub = { broadcast() {}, save() {}, push() {}, agents: new Map() };
  try {
    const cloudAgent = new Agent(hub, { name: 'cloud-vis', model: 'cloud:chatgpt/gpt-6.2-sol', role: 'general', workspace: tmp });
    check('Agent: new cloud agent defaults vision:true', cloudAgent.vision === true);

    const cloudOff = new Agent(hub, { name: 'cloud-off', model: 'cloud:chatgpt/gpt-6.2-sol', role: 'general', workspace: tmp, vision: false });
    await cloudOff.refreshCaps();
    cloudOff.toolShortlist = new Set(['browser_open', 'browser_read', 'more_tools']);
    const msgOff = cloudOff.expandTools('browser_look to inspect screenshot');
    check('Agent: explicit vision:false is honored and expandTools reports Vision disabled reason',
      cloudOff.vision === false && /Unavailable for this agent:.*browser_look.*Vision is turned off/i.test(msgOff),
      msgOff);

    const noVisCap = new Agent(hub, { name: 'no-vis-cap', model: 'cloud:cloudflare/@cf/qwen/qwen3.8-27b', role: 'general', workspace: tmp });
    await noVisCap.refreshCaps();
    noVisCap.toolShortlist = null;
    const msgNoCap = noVisCap.expandTools('Need browser_look screenshot');
    check('expandTools: reports model does not support vision when caps.vision is false',
      /Unavailable for this agent:.*browser_look.*does not support vision/i.test(msgNoCap), msgNoCap);

    const sandboxAgent = new Agent(hub, { name: 'sbx', model: 'cloud:chatgpt/gpt-6.2-sol', role: 'general', workspace: tmp, sandbox: true, parentId: 'p1' });
    await sandboxAgent.refreshCaps();
    const msgSbx = sandboxAgent.expandTools('wait 5 seconds and ask_user');
    check('expandTools: reports wait unavailable in sandbox and ask_user unavailable for helper',
      /wait \(unavailable: not available in sandbox mode\)/i.test(msgSbx) && /ask_user \(unavailable: not available for helper agents\)/i.test(msgSbx),
      msgSbx);

    const localAgent = new Agent(hub, { name: 'local', model: 'Qwen3.5-9B-IQ4_XS', role: 'general', workspace: tmp });
    check('Agent: local model keeps vision:false default', localAgent.vision === false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// 5. wait tool supports seconds (1-30) in normal chats, rejects minutes without workBudget, respects abort, and validates inputs.
{
  const activities = [];
  const toolsNormal = createTools({ workspace: process.cwd(), messages: [], currentRequest: () => '', workBudget: 0, sandbox: false, browser: null, setActivity: (a) => activities.push(a), extraTools: [], hub: { broadcast() {} }, recordFileChange: () => {}, askUser: async () => '' });
  check('wait tool is available in normal non-sandbox chat', toolsNormal.wait.available() === true);
  const wRes = await toolsNormal.wait.run({ seconds: 1, reason: 'check frame' }, {});
  check('wait tool runs 1s in normal chat and returns Waited 1 seconds',
    wRes === 'Waited 1 seconds. Now: check frame' && activities.some((a) => /Waiting 1s/.test(String(a))) && activities.at(-1) === null, wRes);

  const minNoBudget = await toolsNormal.wait.run({ minutes: 2 }, {});
  check('wait tool rejects minute wait when workBudget === 0',
    /require long-running goal mode/i.test(minNoBudget), minNoBudget);

  const emptyErr = await toolsNormal.wait.run({}, {}).then(() => '', (e) => e.message);
  check('wait tool rejects empty args', /Specify seconds/i.test(emptyErr), emptyErr);

  const ac = new AbortController();
  setTimeout(() => ac.abort(), 30);
  const abortErr = await toolsNormal.wait.run({ seconds: 10 }, { signal: ac.signal }).then(() => '', (e) => e.message);
  check('wait tool stops promptly on AbortSignal', /Stopped\./.test(abortErr), abortErr);

  const toolsSbx = createTools({ workspace: process.cwd(), messages: [], currentRequest: () => '', workBudget: 0, sandbox: true, browser: null, setActivity: () => {}, extraTools: [], hub: { broadcast() {} }, recordFileChange: () => {}, askUser: async () => '' });
  check('wait tool remains unavailable in sandbox mode', toolsSbx.wait.available() === false);
}

// 6. toolpicker includes wait for video/timing tasks, keeps it out of unrelated shopping queries.
{
  const avail = Object.keys(createTools({ workspace: process.cwd(), messages: [], currentRequest: () => '', browser: { page: null } }));
  const vidShort = shortlist('Open YouTube video trailer, wait 6 seconds during playback, and inspect', avail)?.names || [];
  const ebayShort = shortlist('On ebay.com, search for "mechanical keyboard", sort by lowest price', avail)?.names || [];
  check('toolpicker includes wait for video/wait tasks', vidShort.includes('wait') && expand('wait 6 seconds', avail).includes('wait'), vidShort.join(','));
  check('toolpicker excludes wait from unrelated shopping queries', !ebayShort.includes('wait'), ebayShort.join(','));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
