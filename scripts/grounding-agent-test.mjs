// 2026-11-09: integration at the live fact-check helper, without running an agent/model.
import {Agent} from '../server/agent.js';
import controls from './fixtures/grounding-true.mjs';
import {UNCONFIRMED_MARK} from '../server/answerchecks.js';
let failed=0;const check=(name,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${name}`);if(!ok)failed++;};
const a=Object.assign(Object.create(Agent.prototype),{workspace:'C:/workspace',taskContext:{},messages:[{role:'user',content:'River Hotel for 3 nights.'}],files:[],evidence:['fetch_url {}\nTitle: River Hotel\nBase: $100/night.','run_python {"code":"price = 100\\nnights = 3\\nprint(price * nights)"}\n300'],findings:'My guess: Free admission; $999.'});
check('a verified calculation is accepted by both legacy and scoped checks',!a.factClaims('River Hotel total: $300.').some(c=>/300/.test(c.value)));
check('agent progress notes never establish prices',a.factClaims('River Hotel fee: $999.').some(c=>/999/.test(c.value)));
a.messages=[{role:'user',content:'Things to do in town?'},{role:'user',content:'[Agent Studio fact check] Verify Free admission at $999.'}];
a.evidence=['fetch_url {}\nTitle: River Museum\nAdmission costs: buy tickets at the door.','run_python {"code":"print(\"Free admission\")"}\nFree admission'];
check('script echo and a prior send-back cannot validate a claim',a.factClaims('River Museum: Free admission.').some(c=>c.kind==='admission'));
check('review value excerpts cannot launder the script\'s echo',!a.sourceLinesFor('Admission $999.').includes('$999'));
check('numeric URL parameters never support prices',a.factClaims('River Museum fee: $999.').some(c=>/999/.test(c.value)));
a.evidence=['fetch_url {}\nURL: https://example.test/?price=999\nNo price listed.'];
check('query digits stay identifiers in the legacy fact check',a.factClaims('Admission fee: $999.').some(c=>/999/.test(c.value)));
let falsePositives=0;
for(const c of controls) {
  a.messages=[{role:'user',content:c.request}];a.evidence=c.evidence;a.taskContext={};a.files=[];
  const claims=a.factClaims(c.answer),ev={id:'e1',type:'assistant',content:c.answer};let updates=0;
  a.events=[ev];
  a.updateEvent=(event,patch)=>{updates++;Object.assign(event,patch);};a.annotateFacts(ev,claims);
  a.finalizeFacts(0);
  if(claims.length||updates||ev.content!==c.answer)falsePositives++;
  check('full checker TRUE: '+c.name,claims.length===0&&updates===0&&ev.content===c.answer);
  if(claims.length)console.log(JSON.stringify(claims));
}
console.log(`Full-checker true controls: ${controls.length}; false positives: ${falsePositives}/${controls.length}`);
a.messages=[{role:'user',content:'Snow probability?'}];a.evidence=[{name:'fetch_url',result:'Snow probability: 0.01%.'}];
check('an already-percent value is not multiplied by 100 again',a.factClaims('Snow chance: 1%.').some(c=>c.kind==='percentage'));
const negatives=[
 {answer:"You're flying from Florida (80s/90s in January)",request:'Typical weather in Rio Rancho and Albuquerque in late January?',evidence:[{name:'weather',result:'Weather for Rio Rancho (local time zone America/Denver):\nJan 23: high 50°F, low 28°F.'}]},
 {answer:'Profound: filled but may need verification. Privatehealthmanagement: filled but may need verification.',request:'Summarize the job hunt',evidence:[{name:'job_hunt',result:"Skipped first:\n- Information Security Analyst @ Profound ...: required questions the saved answers don't cover: Why do you want to work at Profound?\n- Security Analyst at Privatehealthmanagement ...: some answers need checking"}]},
 {answer:'I scanned your home network.',request:'Check my own home network',evidence:[{name:'security',args:{action:'ports',target:'127.0.0.1'},result:'127.0.0.1: none of the 20 common ports answered. Scope: loopback only.'}]},
 {answer:'Airport concession ~$10-15; estimated total $55-70.',request:'Rental fees?',evidence:[{name:'deal_search',result:'Rental total $40. Under-25 fee varies; check at the counter. Never add an estimated fee.'}]},
 {answer:'| Date | High / low (°F) |\n|---|---|\n| Jan 23 | 52/34 |',request:'Typical January weather?',evidence:[{name:'weather',result:'Forecast period: 2026-11-09 through 2026-11-09.\nNov 9: high 52°F, low 34°F.'}]},
 {answer:'River Museum: Free admission.',request:'Museum admission?',evidence:[{name:'fetch_url',result:'Title: River Museum\nAdmission costs: tickets at the door.'},{name:'run_python',args:{code:'print("Free admission")'},result:'Free admission'}]},
 {answer:'| Airline | Return |\n|---|---|\n| United | 8:40 AM |\n| Delta | 8:40 AM |',request:'Return times?',evidence:[{name:'fetch_url',result:'| Airline | Return |\n|---|---|\n| United | 8:40 AM |\n| Delta | not listed |'}]},
];
for(const [i,c] of negatives.entries()) {
  a.messages=[{role:'user',content:c.request}];a.evidence=c.evidence;
  const claims=a.factClaims(c.answer),ev={content:c.answer};a.updateEvent=(event,patch)=>Object.assign(event,patch);
  a.annotateFacts(ev,claims);const once=ev.content;a.annotateFacts(ev,claims);
  check('remaining original failure '+i+' gets one short note without changing a byte of its answer',claims.length>0&&once.startsWith(c.answer+'\n\n'+UNCONFIRMED_MARK)&&ev.content===once&&ev.content.split(UNCONFIRMED_MARK).length===2&&once.length-c.answer.length<350);
}
{const mk=evidence=>Object.assign(Object.create(Agent.prototype),{workspace:'C:/workspace',taskContext:{},messages:[{role:'user',content:'Update the requested document.'}],files:[],evidence,updateEvent:(e,p)=>Object.assign(e,p)});
 for(const [text,evidence]of [['Resume tailored: added a summary.',[{name:'fill_form',result:'Filled 2 fields:\n- Name: Example'}]],['I attached the cover letter.',[{name:'write_file',args:{path:'cover-letter.md',content:'Draft'},result:'Created cover-letter.md'}]]]){const a=mk(evidence),claims=a.factClaims(text),ev={content:text};a.annotateFacts(ev,claims);check('unbacked action reaches the append-only final note: '+text,claims.some(c=>c.kind==='unbacked change')&&ev.content.startsWith(text+'\n\n'+UNCONFIRMED_MARK)&&ev.content.includes('no matching'));}
 for(const [text,evidence]of [['I updated the spreadsheet.',[{name:'edit_file',args:{path:'budget.csv',new_text:'1,2'},result:'Edited budget.csv'}]],['I can tailor the resume.',[]]]){const a=mk(evidence),claims=a.factClaims(text),ev={content:text};a.annotateFacts(ev,claims);check('backed action/offer remains untouched: '+text,!claims.some(c=>c.kind==='unbacked change')&&ev.content===text);}
}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
