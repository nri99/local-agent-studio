// No model, benchmark, site or user data: only synthetic timings and scratch result/cache files.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {forecast,formatForecast} from './eval/forecast.mjs';
import {savedResults} from './eval/attempts.mjs';
let failed=0;const check=(name,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${name}`);if(!ok)failed++;};
const now=Date.UTC(2026,10,9),day=86400000;
const entry=(id,seconds,pass=true,age=1)=>({at:now-age*day,result:{id,seconds,pass}});
const a=[entry('a',10,false,2),entry('a',10,true,4),entry('a',10,true,6)];
const b=[entry('b',20)],c=[entry('c',99,true,8)];
const valid=new Map([['a',a],['b',b],['c',c]]);
const f=forecast({sets:{set:[{id:'a'},{id:'b'},{id:'c'}]},valid,history:[...a,...b,...c],now});
check('failed valid attempts are kept, never turned into a rerun target',f.rows[0].entries[0].valid===3&&f.rows[0].entries[0].missing===0&&f.rows[0].entries[0].passed===2);
check('unknown task duration uses the set median, not zero',f.rows[0].entries[2].seconds===20);
check('remaining and reset costs include every missing attempt',f.remainingSeconds===100&&f.resetSeconds===150&&f.earnedSecondsAtRisk===50);
check('expired attempts do not count and the earliest real expiry is reported',f.rows[0].entries[2].valid===0&&f.firstExpiry===now+day);
check('latest failure is identified for diagnosis',f.rows[0].failedLatest.join()==='a');
check('format is explicit about estimates and never suggests luck reruns',formatForecast(f).includes('task-time estimates')&&formatForecast(f).includes('Do not rerun them for luck'));
const cold=forecast({sets:{new:[{id:'new'}]},valid:new Map(),now});
check('no history still has a conservative nonzero forecast',cold.remainingSeconds===1080&&cold.firstExpiry===Infinity);
const contended=entry('b',999);contended.result.contended=true;
check('contention is excluded from duration estimates',forecast({sets:{s:[{id:'b'}]},valid:new Map(),history:[entry('b',20),contended],now}).rows[0].entries[0].seconds===20);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'forecast-'));
try{
 const dir=path.join(temp,'eval');fs.mkdirSync(dir);const cachePath=path.join(temp,'cache.json');fs.writeFileSync(cachePath,'{}');
 fs.writeFileSync(path.join(dir,'browse-1794225600000.json'),JSON.stringify({impact:{core:'unknown',checks:'unknown',version:0},results:[{id:'b-imdb',pass:false,seconds:10}]}));
 const s=savedResults({dir,cachePath,writeCache:false});
 check('read-only backfill returns the attempt and leaves cache bytes unchanged',s.length===1&&s[0].result.pass===false&&fs.readFileSync(cachePath,'utf8')==='{}');
 savedResults({dir,cachePath});
 check('ordinary callers retain the existing cache-writing behavior',Object.keys(JSON.parse(fs.readFileSync(cachePath,'utf8'))).length===1);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
