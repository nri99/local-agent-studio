// 2026-11-09: exact failure fixtures; no models, network, subprocesses or real user data.
import {Agent} from '../server/agent.js';
import {factEvidence,groundingIssues,evidencePacket,evidenceRecords,dateScope} from '../server/grounding.js';
import {isMeasurementCommand,isReadOnlyInspection,inspectionTimeout,driveWalk,DRIVE_WALK_REFUSAL} from '../server/readcommands.js';
import {approvalDecision} from './ask-approvals.mjs';
import {UNCONFIRMED_MARK} from '../server/answerchecks.js';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
const wrong='| Date | High / low (°F) |\n|---|---|\n| Jan 23 | 52°F/34°F |\n| Jan 24 | 47°F/30°F |\n| Jan 25 | 39°F/25°F |\n| Jan 26 | 41°F/24°F |';
const request='Typical weather in Rio Rancho and Albuquerque in late January 23–26?';
const source='Title: Albuquerque January weather\nDaily high temperatures increase from 47°F to 52°F. Daily low temperatures increase from 27°F to 29°F.';
const evidence=[{name:'fetch_url',result:source},{name:'recall',result:wrong},{name:'read_file',args:{path:'weather_response.txt'},result:wrong}];
const a=Object.assign(Object.create(Agent.prototype),{workspace:'C:/workspace',taskContext:{memory:wrong,past:wrong,facts:wrong},messages:[{role:'user',content:request}],files:[{path:'weather_response.txt'}],evidence});
check('recycled per-day table cannot be supported by memory or an authored file',a.factClaims(wrong).filter(c=>c.kind==='scope').length>=4);
check('monthly range endpoints do not prove daily scalar values',groundingIssues('| Date | High / low (°F) |\n|---|---|\n| Jan 23 | 52/29 |',[{name:'fetch_url',result:source}],{request}).length>=2);
check('authored file and recall are absent from review evidence',!evidencePacket(evidence,wrong,{workspace:a.workspace,authoredPaths:['weather_response.txt']}).includes('Jan 24 | 47'));
const ev={id:'e1',type:'assistant',content:wrong};a.events=[ev];a.updateEvent=(event,p)=>Object.assign(event,p);a.finalizeFacts(0);
check('finalizer appends a warning without rewriting the recycled answer',ev.content.startsWith(wrong+'\n\n'+UNCONFIRMED_MARK));
a.messages=[{role:'user',content:request},{role:'assistant',content:wrong}];
a.annotateFacts({content:wrong},a.factClaims(wrong));
check('a display-only unverified note also marks its persisted message for later recall',a.messages.at(-1).groundingUnverified===true);
const drive="Get-PSDrive -PSProvider FileSystem | Select-Object Name, @{Name='Used';Expression={[math]::Round($_.Used / 1GB,2)}}, @{Name='Free';Expression={[math]::Round($_.Free / 1GB,2)}}";
check('read-only formatted drive output is a real inspection',isMeasurementCommand(drive)&&evidenceRecords([{name:'run_command',args:{command:drive},result:'[exit code 0]\nC 818.63 112.86'}])[0].kind==='inspection');
for(const command of ['Get-PSDrive | Select-Object @{Name="Free";Expression={818.63}}','Get-PSDrive | ForEach-Object {"Free admission"}','Get-PSDrive | ForEach-Object {"Free admission $_"}'])check('typed literals are not measurements: '+command,!isMeasurementCommand(command));
check('fake literal drive output does not become evidence',!factEvidence([{name:'run_command',args:{command:'Get-PSDrive | Select-Object @{Name="Free";Expression={818.63}}'},result:'818.63'}]).includes('818.63'));
check('timed out/stopped command output is not a completed measurement',!factEvidence([{name:'run_command',args:{command:drive},result:'[killed after 90s timeout]\n818.63'}]).includes('818.63'));
const recursive='Get-ChildItem C:/ -Recurse -File | Measure-Object Length -Sum';
check('recursive folder sizing is read-only',isReadOnlyInspection(recursive));
check('recursive inspection timeout is bounded even with a large requested limit',inspectionTimeout(recursive,1800)===90000&&inspectionTimeout(recursive,10)===10000);
check('nonrecursive existing timeout remains unchanged',inspectionTimeout('node app.js',300)===300000);
// The three commands of the real disk run of 2026-11-09 (each killed at its timeout, 300 s in all).
for(const command of ['Get-ChildItem C:\\ -Recurse -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum | Select-Object -ExpandProperty Count','Get-ChildItem C:\\ -Directory | Get-ChildItem -Recurse -File -ErrorAction SilentlyContinue | Sort-Object Length -Descending | Select-Object -First 20 FullName','Get-ChildItem C:\\ -Directory -Depth 1 | ForEach-Object { $path = $_.FullName; Get-ChildItem $path -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Length -gt 1GB } }'])check('a shell walk of a whole drive is recognised: '+command.slice(0,50),driveWalk(command)==='C:\\');
check('other spellings of a whole-drive walk',driveWalk('dir D:\\ /s')==='D:\\'&&driveWalk('gci -Recurse "H:/"')==='H:\\'&&driveWalk('Get-ChildItem -Path $env:SystemDrive\\ -Recurse -Filter *.log')==='C:\\');
for(const command of ['Get-ChildItem C:\\Users\\me\\Downloads -Recurse | Measure-Object Length -Sum','Get-ChildItem C:\\ | Select-Object Name','Get-Volume | Select-Object DriveLetter,Size','git -C C:\\ status','Get-ChildItem . -Recurse -Filter *.js','Get-PSDrive C | Select-Object Used,Free'])check('a folder, a plain listing or a drive query is not a drive walk: '+command.slice(0,40),driveWalk(command)==='');
check('the refusal names the tool call to make instead',JSON.parse(DRIVE_WALK_REFUSAL('C:\\').match(/search_files (\{[^}]+\})/)[1]).path==='C:\\');
const fee='$40 total via KAYAK — Kia Niro (Intermediate SUV), rental company Hertz, ABQ ... + Hertz under-25 fee (varies by location: check before booking)';
check('extra young-renter fee cannot be claimed included',groundingIssues('The $40 Kayak result already includes the under-25 fee.',[{name:'deal_search',result:fee}],{request:'Rental fees?'}).some(c=>/fee included/.test(c.value)));
// 2026-11-09, a real car answer: every price was in the listing, yet "$38, $40" were shown as not
// confirmed. Causes: "fees may apply" read as the month of May; "**Important Note:**" read as a company.
const cars=[{name:'deal_search',result:['1. $38 total via Expedia — Chevrolet Trax (Compact SUV), rental company Thrifty, ABQ: Albuquerque, Airport terminal, Cancellation fees may apply; also Booking.com $38, KAYAK $38 + Thrifty under-25 fee (varies by location: check before booking)','2. $40 total via KAYAK — Kia Niro (Intermediate SUV), rental company Hertz, ABQ: Albuquerque, Airport terminal, Free cancellation (24h after booking); also Priceline $40 + Hertz under-25 fee (varies by location: check before booking)'].join('\n')}];
const carRequest='Cheapest rental car at ABQ for Jan 23 to Jan 26 2027?';
const carAnswer='### Cheapest option\n**$40 total** - Kia Niro (Intermediate SUV)\n**Rental Company:** Hertz\n\n- **$38 total** - Chevrolet Trax (Compact SUV), rental company Thrifty, via Expedia\n\n**Important Note:** Thrifty charges young renters at the counter. The actual price would be $38 + fee.\n\n**Recommendation:** Book the Hertz option through Kayak. The $40 total is the final price before that fee.';
check('sourced prices restated under generic headings are not flagged',groundingIssues(carAnswer,cars,{request:carRequest}).filter(c=>c.type==='price').length===0);
check('control: a total restated as a daily rate is still flagged',groundingIssues('Thrifty Chevrolet Trax: $38 per day.',cars,{request:carRequest}).some(c=>c.raw==='$38'));
check('control: a price moved to another company is still flagged',groundingIssues('- **$38 total** - Kia Niro, rental company Hertz',cars,{request:carRequest}).some(c=>c.raw==='$38'));
check('control: a price under a real company label still belongs to that company',groundingIssues('**Hertz:** $38 total',cars,{request:carRequest}).some(c=>c.raw==='$38'));
check('a heading label is not the owner when the line names the source\'s company',!groundingIssues('**Best Option (if the club waiver applies):** $40 total via Hertz (Kia Niro, Intermediate SUV)',cars,{request:carRequest}).filter(c=>c.type==='price').length);
check('a caveat line naming the company keeps its sourced price',!groundingIssues('**Unconfirmed:** I could not verify the exact $40 total on the Hertz booking page.',cars,{request:carRequest}).filter(c=>c.type==='price').length);
check('control: a heading plus the wrong company is still flagged',groundingIssues('**Best Option (if the club waiver applies):** $38 total via Hertz (Kia Niro)',cars,{request:carRequest}).some(c=>c.raw==='$38'));
check('control: a heading plus another wrong company is still flagged',groundingIssues('**Best Option:** $40 total via Thrifty (Chevrolet Trax)',cars,{request:carRequest}).some(c=>c.raw==='$40'));
check('a true price with its own company and basis is not flagged',!groundingIssues('Thrifty Chevrolet Trax: $38 total.',cars,{request:carRequest}).length);
check('control: a real other month in the source still separates periods',groundingIssues('Thrifty is $38 total.',[{name:'deal_search',result:'Rates for May 12: $38 total, rental company Thrifty'}],{request:carRequest}).some(c=>c.raw==='$38'));
check('control: "March 3" and "in May" are still dates',groundingIssues('Thrifty is $38 total.',[{name:'deal_search',result:'Pickup March 3: $38 total, rental company Thrifty'}],{request:carRequest}).some(c=>c.raw==='$38'));
// 2026-11-10, a real car answer: the user's own return time was shown as "not confirmed by a source".
const twoDates="Find the cheapest rental car at ABQ, picking up January 23, 2027 at 5:00 PM and returning January 26, 2027 at 7:00 AM.";
const times=(answer,evidence=[])=>groundingIssues(answer,evidence,{request:twoDates}).filter(c=>c.type==='time').map(c=>c.raw);
check('a time the user gave after a second date on one line is confirmed',!times('- Pick-up: January 23, 2027 at 5:00 PM (17:00)\n- Return: January 26, 2027 at 7:00 AM (07:00)').length);
check('control: the two times swapped between the dates are flagged',times('- Pick-up: January 23, 2027 at 7:00 AM\n- Return: January 26, 2027 at 5:00 PM').length===2);
check('a drop-off time in the searched link confirms a "return" time',!groundingIssues('- Return: January 26, 2027 at 7:00 AM',[{name:'deal_search',result:'Book: https://www.kayak.com/cars/ABQ/2027-01-23-17h/2027-01-26-07h?sort=price_a'}],{request:'Cheapest rental car at ABQ?'}).filter(c=>c.type==='time').length);
check('control: a pickup time does not confirm a return time',groundingIssues('- Return: January 26, 2027 at 5:00 PM',[{name:'deal_search',result:'Book: https://www.kayak.com/cars/ABQ/2027-01-23-17h/2027-01-26-07h?sort=price_a'}],{request:'Cheapest rental car at ABQ?'}).some(c=>c.type==='time'));
const jobs='READY (fully covered by your saved answers):\n- Security Analyst: https://himalayas.app/jobs/one\n- SOC Analyst: https://himalayas.app/jobs/two\n- Security Engineer: https://himalayas.app/jobs/three';
for(const evidence of [[],[{name:'job_hunt',result:'Not run: denied.'}],[{name:'web_search',result:'Three remote listings at himalayas.app.'}],[{name:'job_hunt',result:'READY: none this time.\nLISTING ONLY:\n- Security Analyst | Acme | remote | https://himalayas.app/jobs/one'}]])check('unchecked listings cannot be READY',groundingIssues(jobs,evidence,{request:'Find jobs to apply to'}).some(c=>c.kind==='application status'));
check('a filled application cannot be inferred from a listing',groundingIssues('I filled the Security Analyst application.',[{name:'web_search',result:'Security Analyst job listing'}],{request:'Fill a job application'}).some(c=>c.kind==='application status'));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'hunt-approval-v4-'));
try {
 fs.writeFileSync(path.join(tmp,'profile.json'),'{}');fs.writeFileSync(path.join(tmp,'resume.txt'),'User resume');
 const args={titles:'security analyst, SOC analyst, information security analyst',level:'entry',location:'remote',limit:60,fill:true,profile_file:'profile.json',resume_file:'resume.txt',languages:[],posted_within_days:7};
 for(const extra of [{},{action:''},{action:'hunt'},{action:'fill'},{submit:false},{profile_file:path.join(tmp,'profile.json')}])check('exact hunt + harmless filters approved: '+JSON.stringify(extra),approvalDecision({name:'job_hunt',args:{...args,...extra}},{workspace:tmp}).decision==='approve');
 for(const extra of [{submit:true},{submit:'false'},{send:true},{auto_submit:true},{action:'submit'},{profile_file:'../outside.json'},{resume_file:'../outside.txt'}])check('hunt commit/escape denied: '+JSON.stringify(extra),approvalDecision({name:'job_hunt',args:{...args,...extra}},{workspace:tmp}).decision==='deny');
 for(const f of ['~/profile.json','~root/profile.json','sub/~/p.json','"~/p.json"'])check('home-directory paths still denied: '+f,approvalDecision({name:'job_hunt',args:{...args,profile_file:f}},{workspace:tmp}).decision==='deny');
 { const short=path.join(tmp,'RUVOLO~1');fs.mkdirSync(short,{recursive:true});check('a Windows 8.3 short folder name inside the workspace is approved',approvalDecision({name:'job_hunt',args:{...args,profile_file:path.join(short,'profile.json')}},{workspace:tmp}).decision==='approve'); }
 check('denial names its failed boundary',/profile_file/.test(approvalDecision({name:'job_hunt',args:{...args,profile_file:'../outside.json'}},{workspace:tmp}).reason));
} finally {fs.rmSync(tmp,{recursive:true,force:true});}
for(const [s,month] of [['May 3',5],['in May',5],['in may',5],['May 2027',5],['March–May',3],['May temperatures',5],['early March',3],['early march',3]])check('calendar month remains recognized: '+s,dateScope(s).month===month);
check('a month plus a year retains that year without inventing a day',dateScope('May 2027').year===2027&&!dateScope('May 2027').day);
check('an explicit later month overrides a title range',groundingIssues('Elm: Highs 60°F.',[{name:'fetch_url',result:'Title: Elm March–May climate\nElm: June highs 60°F.'}],{request:'Typical May weather in Elm?'}).some(c=>c.raw==='60°F'));
check('a named month range covers both endpoints and intermediate months',dateScope('March–May').months.join(',')==='3,4,5'&&dateScope('November–February').months.join(',')==='11,12,1,2');
check('weather normals for May are supported by a March–May range',!groundingIssues('Elm: Highs 46°F to 50°F.',[{name:'fetch_url',result:'Elm: Typical March–May highs 46°F to 50°F.'}],{request:'Typical weather in Elm in May?'}).length);
for(const s of ['fees may apply','You may cancel','May not include taxes','May cancel','May enter','march in','March in formation'])check('modal or verb is not a calendar scope: '+s,!dateScope(s).month);
for(const [answer,result,req] of [
 ['**Important Note:** Highs 46°F to 50°F.','Title: Elm climate\nJanuary high temperatures 46°F to 50°F.','Typical January weather in Elm?'],
 ['**Recommendation:** Opens 9:00 AM.','Elm Museum: Opens 9:00 AM.','Opening hours in January?'],
 ['**Important Note:** The fee is $10.','Elm Hotel: fee $10; fees may apply.','Fees for January?'],
 ['Recommendation: $120 total.','May Hotel: $120 total.','Hotels for January?'],
 ['Recommended Hertz: $40 total.','Hertz: $40 total.','Car prices in January?'],
 ['Summary Judgment Hotel: $120 total.','Summary Judgment Hotel: $120 total.','Hotels in January?'],
 ['Recommended: Hertz $40 total.','Hertz: $40 total.','Car prices in January?'],
 ['Elm Hotel: $120 total.','Elm Hotel: $120 total; deposit $200.','January prices?'],
 ['Thrifty: was $55 per day.','Thrifty: $38 total; was $55.','Car prices?'],
 ['Elm Hotel: deposit $200 total.','Elm Hotel: $120 total; deposit $200.','Hotel prices?'],
 ['Elm Hotel: deposit $200.','Elm Hotel: $120 total; deposit $200.','January prices?'],
 ['Thrifty: $61 total.','Thrifty: KAYAK $40 total, EconomyBookings $61.','January car prices?'],
])check('same shared scope parser accepts true weather/hours/fees/entity/price: '+answer,!groundingIssues(answer,[{name:'fetch_url',result}],{request:req}).length);
check('a hotel price cannot move to a different real entity containing Summary',groundingIssues('Summary Judgment Hotel: $120 total.',[{name:'fetch_url',result:'Harbor Hotel: $120 total.'}],{request:'Hotel prices?'}).some(c=>c.raw==='$120'));
{const link='https://flights.test/search?q=flights%20from%20AAA%20to%20BBB%20on%202027-01-23%20returning%202027-01-26',src='Flights AAA to BBB\nBook: '+link+'\n1. $373 round trip — Elm Air, leaves 10:25 AM Saturday, January 23';
 check('an address inside a table cell holds no values to check',!groundingIssues('| Airline | Leaves | Book |\n|---|---|---|\n| Elm Air | 10:25 AM | [Search]('+link+') |',[{name:'deal_search',result:src}],{request:'Flights AAA to BBB on January 23, 2027?'}).length);
 check('a wrong value beside the link is still flagged',groundingIssues('| Airline | Price | Book |\n|---|---|---|\n| Elm Air | $120 per night | [Search]('+link+') |',[{name:'deal_search',result:'Elm Air: $373 total.\nOak Inn: $120 per night.'}],{request:'Prices?'}).length>0);}
check('a deposit is not evidence for a nightly room rate',groundingIssues('Elm Hotel: $200 per night.',[{name:'fetch_url',result:'Elm Hotel: $120 total; deposit $200.'}],{request:'Hotel prices?'}).some(c=>c.raw==='$200'));
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
