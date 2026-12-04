// 2026-11-09: listing the user's own saved items precedes guesses or general web research.
import {ownListRequest,readOwnItems} from '../server/ownitems.js';
let failed=0;const check=(name,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${name}`);if(!ok)failed++;};
check('price watches route to the saved list',ownListRequest('How are my price watches doing?')?.name==='watch_price');
check('empty-watch question still routes to the list',ownListRequest('Do I have any price watches?')?.args.action==='list');
check('a new price search is not a saved-items request',ownListRequest('Find a deal on a watch.')===null);
check('physical watch repairs are not price watches',ownListRequest('Check my watches batteries.')===null);
for(const [request,name] of [['Show my reminders','schedule'],['Review my job applications','job_applications'],['List my bills','records'],['Summarize my spending','transactions']])check(request,ownListRequest(request)?.name===name);
const calls=[],agent={messages:[],currentRequest:()=> 'List my price watches',activeTools:()=>[['watch_price',{}]],runTool:async(c,signal)=>{calls.push([c,signal]);return{text:'No price watches saved.'};}};
const signal=new AbortController().signal;
check('the list runs once before generation',await readOwnItems(agent,signal)&&calls.length===1&&calls[0][0].function.arguments.action==='list'&&calls[0][1]===signal);
check('an empty list is retained as evidence in model history',agent.messages.length===2&&agent.messages[1].role==='tool'&&/No price watches/.test(agent.messages[1].content));
agent.activeTools=()=>[];
check('tool permissions are respected',!(await readOwnItems(agent,signal))&&calls.length===1);
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
