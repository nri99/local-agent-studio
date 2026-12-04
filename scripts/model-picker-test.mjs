// The model pickers say where each model runs (public/modellist.js), 2026-11-20: a task was started on the local 9B
// while the owner thought it was on ChatGPT.
import { modelOptionsHtml, modelHint, modelLabel, modelShortName, isCloud } from '../public/modellist.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const models = [
  { name: 'Qwen3.5-9B-IQ4_XS', size: 5.2e9, tools: true, thinking: true, contextLength: 262144, source: 'file' },
  { name: 'old-model', tools: false, source: 'file' },
  { name: 'cloud:chatgpt/gpt-6.2-sol', tools: true, source: 'cloud', provider: 'ChatGPT', label: 'GPT-6.2-Sol' },
  { name: 'cloud:openrouter/x/y:free', tools: true, source: 'cloud', provider: 'Openrouter', blocked: 'You haven\'t given "Openrouter" permission to receive your data.' },
];
const html = modelOptionsHtml(models, 'cloud:chatgpt/gpt-6.2-sol');
const groups = [...html.matchAll(/<optgroup label="([^"]+)">([\s\S]*?)<\/optgroup>/g)].map((m) => [m[1], m[2]]);
check('two groups: This PC, then Cloud', groups.map((g) => g[0].split(' ')[0]).join(',') === 'This,Cloud', JSON.stringify(groups.map((g) => g[0])));
check('local models are under This PC only', /Qwen3\.5-9B/.test(groups[0][1]) && !/gpt-6\.2/.test(groups[0][1]));
check('cloud models are under Cloud, named with their provider', /GPT-6\.2-Sol \(cloud: ChatGPT\)/.test(groups[1][1]) && !/Qwen/.test(groups[1][1]));
check('the chosen model is the selected one', /value="cloud:chatgpt\/gpt-6\.2-sol" selected/.test(html) && (html.match(/ selected/g) || []).length === 1);
check('a model without tools stays listed but disabled', /value="old-model" disabled/.test(html));
check('a chosen model that is not listed now stays visible, marked', /value="cloud:chatgpt\/gone" selected>gone \(cloud\) \(not available now\)/.test(modelOptionsHtml(models, 'cloud:chatgpt/gone')));
check('names are escaped', !/<b>/.test(modelOptionsHtml([{ name: '<b>x', tools: true }], '')));
check('hint: a cloud model says where the task goes', /^Cloud: ChatGPT\. Your task and what the agent reads are sent to ChatGPT\.$/.test(modelHint(models[2])));
check('hint: a blocked cloud model says why it can\'t be used', /Not usable yet: You haven't given "Openrouter" permission/.test(modelHint(models[3])));
check('hint: a local model says it runs on this PC', /^Runs on this PC · supports thinking · trained for 256K context$/.test(modelHint(models[0])), modelHint(models[0]));
check('the created-agent message names the model', modelShortName('cloud:chatgpt/gpt-6.2-sol', models) === 'GPT-6.2-Sol (cloud: ChatGPT)' && modelShortName('Qwen3.5-9B-IQ4_XS', models) === 'Qwen3.5-9B-IQ4_XS' && modelShortName('cloud:chatgpt/gpt-7', []) === 'gpt-7 (cloud)');
check('isCloud by source or name', isCloud(models[2]) && isCloud('cloud:x/y') && !isCloud(models[0]) && modelLabel(models[0]) === '[Free] Qwen3.5-9B-IQ4_XS · 5.2 GB');
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
