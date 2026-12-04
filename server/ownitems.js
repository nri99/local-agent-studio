// 2026-11-09: inspect the user's saved items before answering from general knowledge.
export function ownListRequest(request) {
  const s=String(request||'');
  if(/\bmy (?:price watches|price alerts|watchlist)\b|\bdo I have (?:any )?(?:price watches|price alerts|watchlist)\b|\b(?:show|list|check|any|status|are)\b[^.?!]{0,25}\bmy watches\b/i.test(s)&&!/\bwatches\b[^.?!]{0,25}\b(?:batter|wrist|repair|straps?)\w*/i.test(s))return {name:'watch_price',args:{action:'list'}};
  if(/\bmy (?:reminders|schedules|scheduled tasks)\b/i.test(s))return {name:'schedule',args:{action:'list'}};
  if(/\bmy (?:job applications|applications tracker)\b/i.test(s))return {name:'job_applications',args:{action:'list'}};
  if(/\bmy (?:bills|policies|subscriptions|renewals|warranties)\b/i.test(s))return {name:'records',args:{action:'list'}};
  if(/\bmy (?:transactions|spending|charges)\b/i.test(s))return {name:'transactions',args:{action:'summary'}};
  return null;
}
export async function readOwnItems(agent,signal) {
  const own=ownListRequest(agent.currentRequest());
  if(!own||!agent.activeTools({full:true}).some(([name])=>name===own.name))return false;
  const call={function:{name:own.name,arguments:own.args}};
  agent.messages.push({role:'assistant',content:'',tool_calls:[call]});
  const out=await agent.runTool(call,signal);
  agent.messages.push({role:'tool',tool_name:own.name,content:out.text});
  return true;
}
