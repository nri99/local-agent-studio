// 2026-11-08: prompt-prefix and compaction regressions; no model/server/browser is started.
import { Agent } from '../server/agent.js';
import { settings } from '../server/llm.js';
const priorEngine = settings.engine;
settings.engine = 'llamacpp';
import { modelCorrection, toOpenAI } from '../server/llamacpp.js';
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const history = [
  { role: 'system', content: 'system' },
  { role: 'user', content: 'Compare prices. Only a table.' },
  { role: 'assistant', content: 'Let me summarize.\n\n| Item | Price |\n| A | $10 |', thinking: 'Evidence checked.', modelContent: 'Let me summarize.\n\n| Item | Price |\n| A | $10 |' },
];
const before = toOpenAI(history);
const clean = structuredClone(history);
clean[2].content = '| Item | Price |\n| A | $10 |';
const after = toOpenAI(clean);
check('a display correction keeps the earlier wire messages byte-for-byte', JSON.stringify(after.slice(0, before.length)) === JSON.stringify(before));
check('the corrected answer is appended in full, without becoming a new query', after.length === before.length + 1 && after[3].role === 'user' && after[3].content.startsWith('<tool_response>\n[Agent Studio]') && after[3].content.endsWith('</tool_response>') && after[3].content.includes(clean[2].content));
check('reasoning is preserved alongside the original generated answer', after[2].reasoning_content === 'Evidence checked.' && after[2].content === history[2].content);
check('conversion does not mutate the saved/display history', clean[2].content.startsWith('| Item') && clean[2].modelContent.startsWith('Let me'));
check('no duplicate correction is added when the answer was not changed', modelCorrection(history[2]) === '' && before.length === history.length);
check('old saved messages without raw content keep their prior format', toOpenAI([{role:'assistant', content:'old'}])[0].content === 'old' && modelCorrection({role:'assistant',content:'old'}) === '');
check('a saved/reloaded correction keeps the same wire prefix', JSON.stringify(toOpenAI(JSON.parse(JSON.stringify(clean)))) === JSON.stringify(after));
clean.push({role:'user',content:'[Agent Studio self-check] Verify one price.'});
clean.push({role:'assistant',content:'',tool_calls:[{function:{name:'fetch_url',arguments:{url:'https://store.test/product'}}}]});
clean.push({role:'tool',tool_name:'fetch_url',content:'Confirmed $10.'});
const next = toOpenAI(clean);
check('a later self-check and tool turn only append to the corrected history', JSON.stringify(next.slice(0, after.length)) === JSON.stringify(after));
check('inserting a correction does not break tool-call/result ids', next.at(-2).tool_calls[0].id === 'call_4_0' && next.at(-1).tool_call_id === 'call_4_0');
const fake = (messages) => Object.assign(Object.create(Agent.prototype), { messages, charsPerToken: 4 });
const kept = fake([{role:'user',content:'task'}, {role:'assistant',content:'answer',thinking:'r'.repeat(1000)}, {role:'user',content:'[Agent Studio self-check] check'}, {role:'user',content:'<tool_response>fact check</tool_response>'}]);
check('context accounting includes reasoning before harness/tool-response notes', kept.historyChars() === kept.messages.reduce((n,m)=>n+kept.msgChars(m,true),0));
kept.messages.push({role:'user',content:'A real follow-up.'});
check('a real user follow-up stops counting earlier reasoning, as Qwen renders it', kept.historyChars() === kept.messages.reduce((n,m)=>n+kept.msgChars(m,false),0));
check('both raw answer and correction count toward the context', fake([clean[2]]).historyChars() === clean[2].modelContent.length + modelCorrection(clean[2]).length + clean[2].thinking.length);
// Exercise the safety pass itself: the old tests covered only shrink(), missing this second pass.
const make = (fraction) => {
  const a = fake([{role:'user',content:'task'}, {role:'assistant',content:'x'.repeat(Math.floor((10000-3000)*4*fraction))}]);
  a.insertNotes=()=>{};a.compactNotice=()=>{a.noticed=true;};return a;
};
const final = make(0.9), untouched=JSON.stringify(final.messages);
final.compactNow(10000,0,1);
check('final-report safety pass leaves history that already fits unchanged', !final.noticed && JSON.stringify(final.messages) === untouched);
const work = make(0.9); work.compactNow(10000,0);
check('working safety pass still compacts at its normal threshold', work.noticed);
const overflow = make(1.1);overflow.compactNow(10000,0,1);
check('a final-report prompt that exceeds the real context still compacts', overflow.noticed);
settings.engine = 'ollama';
const other = fake([{role:'user',content:'task'}, {role:'assistant',content:'answer',thinking:'r'.repeat(1000)}, {role:'user',content:'[Agent Studio] plain note'}]);
check('Ollama keeps its original last-user reasoning accounting', other.historyChars() === other.messages.reduce((n,m)=>n+other.msgChars(m,false),0));
check('Ollama context accounting uses the ordinary corrected message only', fake([clean[2]]).historyChars() === clean[2].content.length + clean[2].thinking.length);
// 2026-11-09: two tasks with the same role/tools share the complete rendered system message.
{
  const { systemPrompt, systemPromptParts, taskPromptMessages } = await import('../server/agent.js');
  const tools = ['run_command', 'fetch_url', 'web_search', 'playbook', 'records', 'browser_click'];
  const a = { role: 'general', name: 'Task A', workspace: 'C:/scratch/task-a' };
  const b = { role: 'general', name: 'Task B', workspace: 'C:/scratch/task-b' };
  const ctx = tag => ({ env: '- Computer: PC-'+tag+'\n- Python packages: PKG-'+tag, memory: 'MEM-'+tag, records: 'REC-'+tag, statements: 'STMT-'+tag, given: true, recipes: 'WEB-'+tag, lessons: 'LESSON-'+tag, past: 'PAST-'+tag, facts: 'FACT-'+tag, clock: 'CLOCK-'+tag, playbooks: [{name:'PLAY-'+tag,description:'DESC-'+tag}], matchedPlaybook:{name:'PLAY-'+tag,text:'when: example\nPROCEDURE-'+tag} });
  const ma = taskPromptMessages(a, tools, ctx('A')), mb = taskPromptMessages(b, tools, ctx('B'));
  check('rendered system prefix is byte-identical across different tasks with the same tools', Buffer.from(ma[0].content).equals(Buffer.from(mb[0].content)) && ma[0].role === 'system');
  check('the stable first-message boundary excludes all task-specific data', !/Task A|scratch|MEM-A|CLOCK-A|PLAY-A/.test(ma[0].content) && ma[1].role === 'user' && ma[1].content.startsWith('[Agent Studio task context]'));
  check('all dynamic context, identity, playbook and permission-relevant instructions survive', ['PC-A','PKG-A','MEM-A','REC-A','STMT-A','WEB-A','LESSON-A','PAST-A','FACT-A','CLOCK-A','PLAY-A','DESC-A','PROCEDURE-A','Task A','C:/scratch/task-a'].every(v=>ma[1].content.includes(v)) && /user.s own and newer/.test(ma[1].content) && /Approve button/.test(ma[0].content) && /Never type their personal or payment details/.test(ma[0].content));
  const parts = systemPromptParts(a, tools, ctx('A'));
  check('the complete prior prompt text is preserved across the boundary', parts.prefix + parts.context === systemPrompt(a, tools, ctx('A')) && ma[1].content.endsWith(parts.context));
  const wa = toOpenAI([...ma, {role:'user',content:'Find one thing.'}]), wb = toOpenAI([...mb, {role:'user',content:'Find another thing.'}]);
  check('the actual engine message prefix remains byte-identical after conversion', JSON.stringify(wa.slice(0,1)) === JSON.stringify(wb.slice(0,1)) && wa[1].content === ma[1].content && wa[2].content === 'Find one thing.');
  check('task context is additive and the real request is retained verbatim', wa.length === 3 && wa[2].role === 'user' && ma[1].content !== mb[1].content);
  check('different tool permissions still change the system prompt', systemPromptParts(a, [], ctx('A')).prefix !== parts.prefix);
}
settings.engine = priorEngine;
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
