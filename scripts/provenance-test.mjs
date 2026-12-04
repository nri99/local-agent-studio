// 2026-11-09: synthetic reviewed answers and generated files, never personal data.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {rejectedAnswers,rejectedText,safeRecall,safePastMessages,fileSearchResult,markAuthored,authoredFile,recalledFile} from '../server/provenance.js';
import {pastTasksFor,recordTask,usePastTasksFile} from '../server/pasttasks.js';
import {memoryForPrompt,recallNotes,writeNote} from '../server/memory.js';
import {factEvidence} from '../server/grounding.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'provenance-'));
process.env.AGENT_STUDIO_DATA=tmp;process.env.AGENT_STUDIO_MEMORY_DIR=path.join(tmp,'memory');
const sourceQuote=()=> 'Daily high temperatures increase from 47°F to 52°F.';
const wrong='| Date | High / low (°F) |\n|---|---|\n| Jan 23 | 52/34 |\n| Jan 24 | 47/30 |\n| Jan 25 | 39/25 |\n| Jan 26 | 41/24 |';
try {
 fs.mkdirSync(path.join(tmp,'ask-runs'));
 const reviews={};
 for(const [f,verdict,answer] of [['wrong.json','wrong',wrong],['partial.json','partial','Partial answer: price $999; details missing.'],['right.json','right','Verified answer: price $42.']]) {
  fs.writeFileSync(path.join(tmp,'ask-runs',f),JSON.stringify({task:'Typical weather in January',answer}));reviews[f]={verdict};
 }
 fs.writeFileSync(path.join(tmp,'ask-review.json'),JSON.stringify(reviews));
 const rejected=rejectedAnswers();
 check('wrong and partial reviews resolve only their matching saved answers',rejected.length===2&&rejectedText(wrong,rejected)&&rejectedText('Partial answer: price $999; details missing.',rejected));
 check('right reviewed answers are retained',!rejectedText('Verified answer: price $42.',rejected));
 check('unverified answers are excluded even without a review',rejectedText('Answer\n\n**Not confirmed by a source:** $999.',[]));
 check('a remembered table row is not fed back',!safeRecall('## Weather\n'+wrong,rejected).includes('52/34'));
 check('a reviewed topic does not erase a different memory topic',safeRecall('## Weather\n'+wrong+'\n## About me\nI prefer morning pickups.',rejected)==='## About me\nI prefer morning pickups.');
 check('review paths cannot traverse outside ask-runs',rejectedAnswers({read:(f,def)=>f.endsWith('ask-review.json')?{'../secret.json':{verdict:'wrong'}}:def}).length===0);
 await usePastTasksFile(path.join(tmp,'past.db'));
 const tools=[{name:'fetch_url',args:{url:'https://example.test'}}];
 await recordTask({task:'Typical weather in January',answer:wrong,tools});
 await recordTask({task:'Typical weather in January',answer:'Verified answer: price $42.',tools});
 check('pasttasks does not recall reviewed wrong answers',!(await pastTasksFor('Typical weather in January')).includes('52/34'));
 check('pasttasks still recalls an accepted answer',(await pastTasksFor('Typical weather in January')).includes('price $42'));
 check('new unverified outputs are not recorded',await recordTask({task:'weather in January',answer:'**Not confirmed by a source:** 52°F',tools})===null);
 writeNote('January weather',wrong);writeNote('About me','I prefer morning pickups.');
 check('memory prompt excludes reviewed answer text',!memoryForPrompt('January weather').includes('52/34'));
 check('recall excludes reviewed answer text',!recallNotes('January weather').includes('52/34'));
 check('memory retains user preferences',memoryForPrompt('January weather').includes('morning pickups'));
 const history=[{role:'user',content:'Old request'},{role:'assistant',content:wrong,modelContent:wrong,thinking:wrong},{role:'assistant',content:'',tool_calls:[{function:{name:'write_file',arguments:JSON.stringify({path:'weather.txt',content:wrong})}}]},{role:'user',notes:true,content:'[Agent Studio] '+wrong},{role:'tool',tool_name:'read_file',content:wrong},{role:'tool',tool_name:'fetch_url',content:sourceQuote()},{role:'user',content:'Please verify January weather'}];
 const safe=safePastMessages(history,rejected);
 check('old reviewed answers and modelContent/thinking are withheld',!JSON.stringify(safe.slice(1,5)).includes('52/34'));
 check('fresh user input and independent source history are preserved',safe.at(-1)===history.at(-1)&&safe[5]===history[5]);
 check('display-only unverified metadata also blocks past replay',!JSON.stringify(safePastMessages([{role:'assistant',content:wrong,groundingUnverified:true},{role:'user',content:'Next task'}],[])).includes('52/34'));
 check('normal history is byte-identical',JSON.stringify(safePastMessages([{role:'assistant',content:'Accepted answer'},{role:'user',content:'Next task'}],rejected))===JSON.stringify([{role:'assistant',content:'Accepted answer'},{role:'user',content:'Next task'}]));
 const file=path.join(tmp,'agent','weather_response.txt');fs.mkdirSync(path.dirname(file));fs.writeFileSync(file,wrong);
 markAuthored(file);
 check('authored provenance persists independently of agent history',authoredFile(file)&&JSON.parse(fs.readFileSync(path.join(tmp,'authored-files.json')))[file.replace(/\\/g,'/').toLowerCase()]);
 check('another agent cannot use a marked file as evidence',!factEvidence([{name:'read_file',args:{path:file},result:wrong}]).includes('52/34'));
 check('filesystem search cannot launder an authored file',!fileSearchResult('search_files',path.dirname(file)+'\n'+wrong.split('\n').map((l,i)=>'weather_response.txt:'+(i+1)+': '+l).join('\n'),{workspace:tmp}).includes('Jan 23'));
 check('indexed search cannot launder an authored file',!fileSearchResult('search_my_files','1. '+file+'\n   modified today\n   '+wrong,{workspace:tmp}).includes('Jan 23'));
 check('reviewed file content is withheld from the prompt',!recalledFile(wrong,file).includes('52/34')&&/withheld/i.test(recalledFile(wrong,file)));
 const legacy=new URL('../workspaces/old-agent/weather_response.txt',import.meta.url).pathname.replace(/^\/([A-Z]:)/i,'$1');
 check('legacy internal workspace files default to work products',authoredFile(legacy));
 const downloaded=path.join(tmp,'downloaded.txt');fs.writeFileSync(downloaded,'External quoted input: $42');markAuthored(downloaded,{download:true});
 check('an unchanged downloaded source is not agent-authored',!authoredFile(downloaded)&&factEvidence([{name:'read_file',args:{path:downloaded},result:'External quoted input: $42'}]).includes('$42'));
 fs.writeFileSync(downloaded,'Agent changed this: $999');
 check('editing a downloaded source invalidates its source provenance',authoredFile(downloaded));
 check('ordinary user input outside generated workspaces remains a source',factEvidence([{name:'read_file',args:{path:path.join(tmp,'user.csv')},result:'User data: $42'}]).includes('$42'));
 check('recall and agent-authored echoes never become evidence',!factEvidence([{name:'recall',result:wrong},{name:'run_python',args:{code:'print("Free admission")'},result:'Free admission'}]).includes('Free admission'));
 // 2026-11-09: a new file in a workspace that nobody marked (an upload, a test's input file) is a source,
 // and the agent's own searches still show the files it wrote.
 const wsDir=new URL('../workspaces/eval/_provenance-test',import.meta.url).pathname.replace(/^\/([A-Z]:)/i,'$1');
 fs.mkdirSync(wsDir,{recursive:true});
 try {
  const input=path.join(wsDir,'orders.csv');fs.writeFileSync(input,'total,$42');
  check('a new unmarked file in a workspace is a source, not a work product',!authoredFile(input)&&factEvidence([{name:'read_file',args:{path:input},result:'total,$42'}]).includes('$42'));
  markAuthored(input);
  check('once the agent writes it, the same file is a work product',authoredFile(input));
 } finally {fs.rmSync(wsDir,{recursive:true,force:true});}
 check('the search tool still shows a file the agent wrote',fileSearchResult('search_files',path.dirname(file)+'\nweather_response.txt:1: function total() {',{workspace:tmp,showAuthored:true}).includes('function total'));
 check('the search tool still withholds a reviewed-wrong answer',!fileSearchResult('search_files',path.dirname(file)+'\n'+wrong.split('\n').map((l,i)=>'weather_response.txt:'+(i+1)+': '+l).join('\n'),{workspace:tmp,showAuthored:true}).includes('Jan 23'));
} finally {await usePastTasksFile(':memory:');fs.rmSync(tmp,{recursive:true,force:true});}
// 2026-11-16: agent.js implements the unverified-note marker, so it was withheld whole and the coder couldn't read it.
{const marked='Total: $40\n**Not confirmed by a source:** the $40 total.\n';
check('a code file containing the unverified marker is readable',!recalledFile(`const NOTE = ${JSON.stringify(marked)};\n`,'C:/x/server/agent.js').startsWith('Content withheld:'));
check('a prose answer with the marker is still withheld',recalledFile(marked,'C:/x/answer.md').startsWith('Content withheld:'));}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
