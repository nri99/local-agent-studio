// Local intercepted forms and generated answers only; no live hunt or application is run.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {chromium} from 'playwright';
import {AgentBrowser} from '../server/browser.js';
import {createTools,fillBestJob} from '../server/tools.js';
import {unverifiedJobClaims,skippedJobsClaims} from '../server/jobstatus.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
const ws=fs.mkdtempSync(path.join(os.tmpdir(),'hunt-fill-'));
const saved={first_name:'Taylor',last_name:'Example',email:'taylor@example.test',answers:[]};
fs.writeFileSync(path.join(ws,'profile.json'),JSON.stringify(saved));
const chrome=await chromium.launch();const ctx=await chrome.newContext();let submissions=0;
await ctx.route('https://forms.example/**',route=>route.fulfill({contentType:'text/html',body:route.request().url().includes('gone')?'<title>Jobs at Example</title><form><label>Search<input name="q"></label><label>Department<select name="d"><option>All departments</option></select></label><label>Office<input name="o"></label></form>':`<title>Analyst at Example</title><form onsubmit="event.preventDefault();document.body.dataset.sent='yes'">
<label>First Name<input name="first" required></label><label>Last Name<input name="last" required></label><label>Email<input name="email" required></label>
${route.request().url().includes('complete')?'':'<label>LinkedIn URL<input name="linkedin" required></label><label>Why this company?<textarea name="essay" required></textarea></label>'}<button type="submit">Submit</button></form>`}));
const b=new AgentBrowser({id:'unit-partial-fill',busy:()=>false});b.context=ctx;b.page=await ctx.newPage();
b.getPage=async()=>b.page;b.waitForUser=async()=>{};b.open=async url=>{await b.page.goto(url);return 'opened';};b.openOnce=async url=>{b.checkAction();await b.page.goto(url);return 'opened';};
const agent={workspace:ws,messages:[{role:'user',content:'Fill up to three applications with my saved answers. Do not submit.'}],currentRequest:()=> 'Fill up to three applications with my saved answers. Do not submit.',browser:b};
const tools=createTools(agent);agent.allTools=()=>tools;let calls=[];
const original=tools.fill_form.run;tools.fill_form.run=async args=>{calls.push(args);return original(args);};
const job=(i,open=['LinkedIn URL','Why this company?'])=>({title:'Analyst '+i,company:'Employer '+i,app:{ats:'greenhouse',apply:'https://forms.example/'+i},open});
try {
 const needs=[job('a'),job('b'),job('c'),{...job('stretch'),entryReview:'ABOVE ENTRY LEVEL: asks for 2+ years'}];
 const result=await fillBestJob(agent,async(u,fn)=>fn(),{ready:[],needs,unknown:[{...job('a'),title:'Duplicate title'},{...job('unseen'),open:null}]},{profile_file:'profile.json'});
 check('no READY still fills three covered-field forms, not one unknown',calls.length===3&&ctx.pages().slice(0,3).every(p=>/[abc]$/.test(p.url())));
 check('nested fill calls explicitly never submit',calls.every(a=>a.submit===false&&a.profile_file==='profile.json'));
 check('every opened form keeps all saved fields, including earlier tabs',(await Promise.all(ctx.pages().map(p=>p.locator('[name=first]').inputValue()))).every(v=>v==='Taylor'));
 check('uncovered LinkedIn/essay questions stay empty',(await Promise.all(ctx.pages().map(async p=>(await p.locator('[name=linkedin]').inputValue())===''&&(await p.locator('[name=essay]').inputValue())===''))).every(Boolean));
 check('outcome counts partial forms and identifies open questions',result.text.includes('FILLED=0; FORMS LEFT PARTLY FILLED=3; APPLICATIONS SKIPPED=0; SENT=0')&&result.text.includes('PARTLY FILLED (NOT READY; NOT SENT)')&&result.text.includes('LinkedIn URL')&&result.text.includes('Why this company?')&&result.text.includes('subset of the hunt'));
 check('full report retains entered field labels and every per-job report',result.full.includes('- First Name')&&['a','b','c'].every(i=>result.full.includes('Analyst '+i)));
 check('entry-risk forms are ordered after true entry candidates',!ctx.pages().some(p=>/stretch/.test(p.url())));
 check('same apply link under a second title is never filled again',ctx.pages().filter(p=>p.url()==='https://forms.example/a').length===1);
 check('none were sent',(await Promise.all(ctx.pages().map(p=>p.evaluate(()=>document.body.dataset.sent||'')))).every(v=>!v)&&submissions===0);
 check('saved profile stays byte-identical',fs.readFileSync(path.join(ws,'profile.json'),'utf8')===JSON.stringify(saved));
 const rec=[{name:'job_hunt',kind:'source',text:result.full}];
 check('honest partly-filled report passes status checks',unverifiedJobClaims('Employer a: partly filled. LinkedIn and essay still open.',rec).length===0&&skippedJobsClaims('Employer a: partly filled; missing LinkedIn.',rec).length===0);
 check('partial forms cannot be promoted to filled',skippedJobsClaims('Analyst a at Employer a was filled.',rec).length===1);
 const done=await fillBestJob(agent,async(u,fn)=>fn(),{ready:[job('complete',[])],needs,unknown:[]},{profile_file:'profile.json'});
 check('first completed form stops further attempts and reports FILLED',done.text.includes('FILLED, NOT SENT: Analyst complete')&&calls.length===4);
 check('a later hunt preserves earlier partial forms too',ctx.pages().length===4&&(await ctx.pages()[0].locator('[name=first]').inputValue())==='Taylor');
 const closed=await fillBestJob(agent,async()=>{throw Error('site unavailable');},{ready:[],needs:[job('down')],unknown:[]},{profile_file:'profile.json'});
 check('an inaccessible form stays SKIPPED, not partly filled',closed.text.includes('FORMS LEFT PARTLY FILLED=0; APPLICATIONS SKIPPED=1')&&closed.text.includes("form didn't open"));
 // 2026-11-10, real hunt: a closed posting's link showed the company's job list (search and filters only).
 const gone=await fillBestJob(agent,async(u,fn)=>fn(),{ready:[],needs:[],unknown:[{...job('gone'),open:null},{...job('d'),open:null}]},{profile_file:'profile.json'});
 check('a job list behind a closed posting is skipped as not the application form',/Analyst gone at Employer gone \(https:\/\/forms\.example\/gone\): this link did not open the job's application form; the page has no name, email or résumé field, so the posting is probably closed/.test(gone.text)&&gone.text.includes('APPLICATIONS SKIPPED=1'));
 check('its search filters are not reported as a form that can be sent',!/can be sent without them|- Search|- Department/.test(gone.full));
 check('control: the real form after it is still filled and reported',gone.text.includes('FORMS LEFT PARTLY FILLED=1')&&/Analyst d at Employer d[^\n]*: 3 fields entered; NOT READY/.test(gone.text)&&gone.full.includes('- First Name'));
 const ctrl=new AbortController();ctrl.abort();const pages=ctx.pages().length;
 const stopped=await b.withCallSignal(ctrl.signal,()=>b.openFormTab('https://forms.example/stopped')).catch(e=>e.message);
 check('stopped new-form tab never creates or navigates a page',ctx.pages().length===pages&&/stopped|time limit/i.test(stopped));
}finally{await chrome.close();fs.rmSync(ws,{recursive:true,force:true});}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exitCode=failed?1:0;
