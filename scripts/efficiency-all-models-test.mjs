// All-model effectiveness and token-efficiency tests (items 1-7).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Agent, isDeterministicCleanTurn, taskPromptMessages } from '../server/agent.js';
import { fastModelFor, settings } from '../server/llm.js';
import { compactCommandOutput, maskSupersededTools } from '../server/modeltext.js';
import { markdown } from './eval/coder-index.mjs';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };

// 1. Frozen today & timeZone keep taskPromptMessages byte-identical across turns.
{
  const a = { role: 'coder', name: 'C', workspace: '/tmp/ws' };
  const ctx = { env: '- Computer: PC', today: 'Sat Nov 28 2026', timeZone: 'America/Chicago (CST, UTC-6)' };
  const m1 = taskPromptMessages(a, ['read_file', 'edit_file'], ctx);
  const m2 = taskPromptMessages(a, ['read_file', 'edit_file'], ctx);
  check('1. frozen today/timeZone keeps prompt prefix & task context byte-identical',
    m1[0].content === m2[0].content && m1[1].content === m2[1].content && m1[1].content.includes('Sat Nov 28 2026'));
}

// 2. Role-wide tool shortlisting for it / researcher / office (while leaving coder untouched).
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eff-shortlist-'));
  const hub = { broadcast() {}, save() {}, push() {}, agents: new Map() };
  try {
    for (const [role, req, mustKeep] of [
      ['it', 'Check my PC disk usage and running processes', 'pc_health'],
      ['researcher', 'Find peer-reviewed studies on battery chemistry', 'research'],
      ['office', 'Summarize report.docx and calculate totals', 'read_document'],
    ]) {
      const ag = new Agent(hub, { name: role, model: 'qwen', role, workspace: tmp });
      const fullCount = ag.activeTools({ full: true }).length;
      await ag.loadTaskContext(req);
      const shortNames = ag.activeTools().map(([n]) => n);
      check(`2. ${role} role shortlisted (${shortNames.length} of ${fullCount}) with ${mustKeep} and more_tools`,
        shortNames.length < fullCount * 0.65 && shortNames.includes(mustKeep) && shortNames.includes('more_tools'),
        `${shortNames.length}/${fullCount} => ${shortNames.join(',')}`);
    }
    const coder = new Agent(hub, { name: 'coder', model: 'qwen', role: 'coder', workspace: tmp });
    await coder.loadTaskContext('Fix bug in foo.js');
    check('2. coder keeps curated fixed list (no shortlist)', coder.toolShortlist === null);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// 3. Observation masking replaces superseded older reads & same-URL browser_reads while preserving different URLs.
{
  const oldBody = 'line of code\n'.repeat(40);
  const pageA = 'URL: https://store-a.test/item\n' + 'page a text\n'.repeat(35);
  const pageB = 'URL: https://store-b.test/item\n' + 'page b text\n'.repeat(35);
  const pageA2 = 'URL: https://store-a.test/item\n' + 'page a updated\n'.repeat(35);
  const msgs = [
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', function: { name: 'read_file', arguments: { path: 'app.js' } } }] },
    { role: 'tool', tool_call_id: 'c1', tool_name: 'read_file', content: oldBody },
    { role: 'assistant', content: '', tool_calls: [{ id: 'c2', function: { name: 'edit_file', arguments: { path: './app.js' } } }] },
    { role: 'tool', tool_call_id: 'c2', tool_name: 'edit_file', content: 'edited' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'b1', function: { name: 'browser_read', arguments: {} } }] },
    { role: 'tool', tool_call_id: 'b1', tool_name: 'browser_read', content: pageA },
    { role: 'assistant', content: '', tool_calls: [{ id: 'b2', function: { name: 'browser_read', arguments: {} } }] },
    { role: 'tool', tool_call_id: 'b2', tool_name: 'browser_read', content: pageB },
    { role: 'assistant', content: '', tool_calls: [{ id: 'b3', function: { name: 'browser_read', arguments: {} } }] },
    { role: 'tool', tool_call_id: 'b3', tool_name: 'browser_read', content: pageA2 },
    ...Array.from({ length: 6 }, (_, i) => [
      { role: 'assistant', content: '', tool_calls: [{ id: `n${i}`, function: { name: 'run_command', arguments: { command: `echo ${i}` } } }] },
      { role: 'tool', tool_call_id: `n${i}`, tool_name: 'run_command', content: `ok ${i}` },
    ]).flat(),
  ];
  const masked = maskSupersededTools(msgs, { keep: 6 });
  check('3. maskSupersededTools masks same-URL browser_read & read_file, keeps different-URL pageB unmasked',
    masked.size === 2 && /Superseded read_file \(app\.js\)/.test(masked.get(msgs[1])) && /Superseded browser_read/.test(masked.get(msgs[5])) && !masked.has(msgs[7]),
    `size=${masked.size}`);
}

// 4. Global compactCommandOutput strips ANSI escapes and collapses 4+ repeated identical lines.
{
  const raw = '\u001b[32mPASS\u001b[0m\n' + Array(12).fill('heartbeat ok').join('\n') + '\ndone';
  const out = compactCommandOutput(raw, 8000);
  check('4. compactCommandOutput strips ANSI and folds repeated identical lines',
    !out.includes('\u001b[32m') && out.includes('repeated 11 more times') && out.includes('PASS'),
    out);
}

// 5. Python runs stay reviewed by selfCheck (only money/dates/units skip review).
{
  check('5. isDeterministicCleanTurn keeps run_python under selfCheck while skipping clean money turns',
    isDeterministicCleanTurn([{ role: 'tool', tool_name: 'run_python', content: '[exit code 0]\n42.5' }], 'Total is 42.5.', 'Calculate 85 / 2') === false
    && isDeterministicCleanTurn([{ role: 'tool', tool_name: 'money', content: 'Net profit: $85.02' }], 'Net profit is $85.02.', 'What is net profit?') === true);
}

// 6. fastModelFor respects tiers.fast / local everyday and never routes a local model to cloud.
{
  const prior = settings.tiers;
  settings.tiers = { everyday: 'local-9b', coder: 'local-32b', fast: 'cloud:openai/gpt-5.5-mini' };
  const cloudToFast = fastModelFor('cloud:chatgpt/gpt-6.2-sol', 'coder');
  const localBlocksCloudFast = fastModelFor('local-32b', 'coder');
  settings.tiers = { everyday: 'local-9b', coder: 'local-32b' };
  const localToEveryday = fastModelFor('local-32b', 'coder');
  const cloudStays = fastModelFor('cloud:chatgpt/gpt-6.2-sol', 'coder');
  settings.tiers = prior;
  check('6. fastModelFor keeps local models local and routes cloud fast/local everyday safely',
    cloudToFast === 'cloud:openai/gpt-5.5-mini' && localBlocksCloudFast === 'local-9b' && localToEveryday === 'local-9b' && cloudStays === 'cloud:chatgpt/gpt-6.2-sol',
    JSON.stringify({ cloudToFast, localBlocksCloudFast, localToEveryday, cloudStays }));
}

// 7. coder-index.mjs markdown displays Cache % column.
{
  const md = markdown([{ model: 'm1', tasks: 2, errors: 0, index: 100, passed: 2, medianSeconds: 10, inPerTask: 500, outPerTask: 50, cacheRate: 85, costPerTask: 'plan' }]);
  check('7. coder-index markdown shows Cache column with percentage', /\| Cache \|/.test(md) && /\| 85% \|/.test(md), md);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
