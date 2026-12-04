// 2026-11-09: finalization performs no model/tool calls, including after abort/timeout/retry.
import {Agent} from '../server/agent.js';
import {UNCONFIRMED_MARK} from '../server/answerchecks.js';
let failed=0;const check=(name,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${name}`);if(!ok)failed++;};
const source='1. $38 total via Expedia — Chevrolet Trax (Compact SUV), rental company Thrifty ...';
const answer='$114 total (3 days × $38/day). Book at usaaperks.com ... $38/day';
for(const path of ['final report after time limit','wrap-up','explicit stop','empty retry','late abort']) {
 const a=Object.assign(Object.create(Agent.prototype),{events:[{id:'e11',type:'assistant',content:answer,streaming:path==='late abort'}],messages:[{role:'user',content:'Find a rental car for 3 days.'}],taskContext:{},workspace:'C:/workspace',files:[],evidence:[{name:'deal_search',args:{},result:source}],queue:[],pending:new Map(),abort:new AbortController(),factEventStart:10});
 a.updateEvent=(event,patch)=>Object.assign(event,patch);
 if(path==='late abort')a.abort.abort();
 const claims=a.factClaims(answer);
 check(path+': total/day conflict catches rate and multiplied total',claims.some(c=>/114/.test(c.value))&&claims.some(c=>/38/.test(c.value)));
 check(path+': an offer from another booking provider is not invented',claims.some(c=>c.value==='usaaperks.com'));
 const out=path==='explicit stop'?a.stop():a.finalizeFacts();a.finalizeFacts();
 check(path+': original text plus exactly one note',out.startsWith(answer+'\n\n'+UNCONFIRMED_MARK)&&a.events[0].content===out&&out.split(UNCONFIRMED_MARK).length===2);
}
{
 const a=Object.assign(Object.create(Agent.prototype),{events:[{id:'e9',type:'assistant',content:answer}],factEventStart:10});
 check('a new run never annotates an earlier answer',a.finalizeFacts()===null);
}
{
 const text='Thrifty: $38 total.\n\n**Sources** (pages read for this answer)\n- [Car rates from $38/day](https://example.test)';
 const a=Object.assign(Object.create(Agent.prototype),{events:[{id:'e1',type:'assistant',content:text}],messages:[{role:'user',content:'Car total?'}],taskContext:{},files:[],evidence:[{name:'deal_search',result:source}],updateEvent:(e,p)=>Object.assign(e,p)});
 check('automatic citation titles are not mistaken for new rate assertions',a.finalizeFacts(0)===text);
}
{
 const a=Object.assign(Object.create(Agent.prototype),{events:[{id:'e1',type:'assistant',content:'Partial report'}],factClaims:()=>{throw Error('bad source input');},updateEvent:(e,p)=>Object.assign(e,p)});
 check('an internal check failure does not prevent stopping or claim verification',a.finalizeFacts(0).includes('grounding could not complete'));
}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
