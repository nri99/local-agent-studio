// Offline qualification cost/expiry forecast. It never runs tasks, changes grades, or drops failures.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const median = (xs) => xs.length ? [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)] : 0;
export function forecast({sets,valid,history=[],now=Date.now(),days=7,required=3}) {
  const rows=[];
  for(const [set,tasks] of Object.entries(sets)) {
    const samples=new Map();
    for(const task of tasks) {
      const recent=history.filter(a=>a.result.id===task.id && now-a.at<=days*86400000 && a.result.seconds>0 && !a.result.offline && !a.result.hot && !a.result.contended).sort((a,b)=>b.at-a.at).slice(0,3);
      samples.set(task.id,median(recent.map(a=>a.result.seconds)));
    }
    const fallback=median([...samples.values()].filter(Boolean))||360;
    const entries=tasks.map(task=>{
      const attempts=(valid.get(task.id)||[]).filter(a=>now-a.at<=days*86400000).sort((a,b)=>b.at-a.at).slice(0,required);
      const seconds=samples.get(task.id)||fallback;
      return {id:task.id,valid:attempts.length,passed:attempts.filter(a=>a.result.pass).length,missing:required-attempts.length,seconds,remainingSeconds:(required-attempts.length)*seconds,resetSeconds:required*seconds,expires:attempts.map(a=>a.at+days*86400000),latestFailed:!!attempts.length&&!attempts[0].result.pass};
    });
    rows.push({set,tasks:tasks.length,required,valid:entries.reduce((n,r)=>n+r.valid,0),missing:entries.reduce((n,r)=>n+r.missing,0),remainingSeconds:entries.reduce((n,r)=>n+r.remainingSeconds,0),resetSeconds:entries.reduce((n,r)=>n+r.resetSeconds,0),firstExpiry:Math.min(...entries.flatMap(r=>r.expires)),failedLatest:entries.filter(r=>r.latestFailed).map(r=>r.id),entries});
  }
  const remainingSeconds=rows.reduce((n,r)=>n+r.remainingSeconds,0),resetSeconds=rows.reduce((n,r)=>n+r.resetSeconds,0);
  return {at:now,rows,remainingSeconds,resetSeconds,earnedSecondsAtRisk:resetSeconds-remainingSeconds,firstExpiry:Math.min(...rows.map(r=>r.firstExpiry))};
}
export function formatForecast(f) {
  const hours=s=>(s/3600).toFixed(2),expiry=t=>Number.isFinite(t)?new Date(t).toISOString():'none';
  return ['Benchmark forecast only: task-time estimates, not a Summit verdict or wall-clock guarantee.',
    ...f.rows.map(r=>`${r.set}: ${r.valid}/${r.tasks*r.required} attempts; missing ${r.missing}; remaining ${hours(r.remainingSeconds)}h; full reset ${hours(r.resetSeconds)}h; first expiry ${expiry(r.firstExpiry)}${r.failedLatest.length?'; latest failures need diagnosis: '+r.failedLatest.join(', '):''}`),
    `Total: remaining ${hours(f.remainingSeconds)}h; after reset ${hours(f.resetSeconds)}h; earned time at risk ${hours(f.earnedSecondsAtRisk)}h.`,
    `Oldest retained attempt expires: ${expiry(f.firstExpiry)}. Account for unit tests, waits, cleanup and repairs separately.`,
    'Failures count as attempts. Do not rerun them for luck; repair the cause before qualification.',
    'Real-task reviews, tool-bench and mutation status are intentionally not read by this tool.'].join('\n');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const {SETS,savedResults,validAttempts,SUMMIT_DAYS,ATTEMPTS}=await import('./attempts.mjs');
  const history=savedResults({writeCache:false});
  console.log(formatForecast(forecast({sets:SETS,valid:validAttempts(history,Date.now(),SUMMIT_DAYS),history,days:SUMMIT_DAYS,required:ATTEMPTS})));
}
