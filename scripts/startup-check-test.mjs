// The startup self-check (startupcheck.js) and the page's elements, 2026-11-20: what a restart or a split can quietly
// break is reported, and a healthy setup reports nothing.
import fs from 'node:fs';
import { startupProblems } from '../server/startupcheck.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tool = (name, desc = 'Does a thing.') => ({ schema: { type: 'function', function: { name, description: desc, parameters: {} } }, run: () => '' });
const tools = { read_file: tool('read_file'), web_search: tool('web_search'), deal_search: tool('deal_search') };
const roles = { general: { name: 'General', tools: null }, research: { name: 'Researcher', tools: ['read_file', 'web_search'] } };
const models = [{ name: 'Qwen3.5-9B-Q4_K_M' }, { name: 'cloud:chatgpt/gpt-6.2-sol' }];
const agents = [{ name: 'Researcher', model: 'cloud:chatgpt/gpt-6.2-sol' }, { name: 'General', model: 'Qwen3.5-9B-Q4_K_M' }];
const healthy = startupProblems({ tools, roles, models, agents, chatgpt: { signedIn: true, models: [{ slug: 'gpt-6.2-sol' }] }, cloudOn: true });
check('a healthy setup has no problems', healthy.length === 0, JSON.stringify(healthy));
const p1 = startupProblems({ tools: { read_file: tools.read_file }, roles, models, agents });
check('a role listing a tool that is gone is reported by name', p1.some((p) => /Researcher lists tools that don't exist: web_search/.test(p.message)), JSON.stringify(p1));
// Linux leaves the Windows-only desktop tools out; a role listing them is not a problem there (seen on Debian).
const desk = { it: { name: 'IT', tools: ['read_file', 'desktop_read'] } };
check('a tool this OS leaves out on purpose is not reported', !startupProblems({ tools: { read_file: tools.read_file }, roles: desk, skip: new Set(['desktop_read']) }).some((p) => p.area === 'tools'));
check('...but without the skip it still is', startupProblems({ tools: { read_file: tools.read_file }, roles: desk }).some((p) => /IT lists tools that don't exist: desktop_read/.test(p.message)));
const p2 = startupProblems({ tools: { web_search: tool('websearch'), deal_search: tool('deal_search', '') }, roles: {}, models, agents });
check('a schema named differently from its tool is reported', p2.some((p) => /web_search's schema is named "websearch"/.test(p.message)));
check('a tool without a description is reported', p2.some((p) => /deal_search has no description/.test(p.message)));
check('a tool without run is reported', startupProblems({ tools: { x: { schema: { function: { name: 'x', description: 'd' } } } } }).some((p) => /x has no run/.test(p.message)));
const p3 = startupProblems({ tools, roles, models: [{ name: 'Qwen3.5-9B-Q4_K_M' }], agents, chatgpt: { signedIn: true, models: [{ slug: 'gpt-6.2-sol' }] }, cloudOn: true });
check('signed in with ChatGPT but no ChatGPT models listed (the restart bug) is reported', p3.some((p) => p.area === 'cloud' && /1 saved with the sign-in/.test(p.message)), JSON.stringify(p3));
check('...and the agent on the missing model too', p3.some((p) => p.area === 'models' && /uses cloud:chatgpt\/gpt-6\.2-sol, which isn't available: Researcher/.test(p.message)));
check('cloud off: no ChatGPT complaint', !startupProblems({ tools, roles, models: [{ name: 'Qwen3.5-9B-Q4_K_M' }], agents: [], chatgpt: { signedIn: true }, cloudOn: false }).some((p) => p.area === 'cloud'));
check('no model list at all (engine down): agents are not all flagged', !startupProblems({ tools, roles, models: [], agents }).some((p) => p.area === 'models'));
const many = startupProblems({ tools, roles, models, agents: Array.from({ length: 7 }, (_, i) => ({ name: `a${i}`, model: 'gone-model' })) });
check('agents on the same missing model are one line', many.filter((p) => p.area === 'models').length === 1 && /7 agents use gone-model/.test(many[0].message));
// The page: every element app.js looks up by id exists in index.html or is made by app.js itself.
const js = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const used = [...new Set([...js.matchAll(/\$\('#([\w-]+)'\)/g)].map((m) => m[1]))];
const missing = used.filter((i) => !ids.has(i) && !js.includes(`id="${i}"`) && !js.includes(`.id = '${i}'`));
check(`every element the page script uses exists (${used.length} checked)`, used.length > 100 && missing.length === 0, missing.join(', '));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
