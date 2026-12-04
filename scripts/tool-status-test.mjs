// A tool's counted status reaches the answer (server/toolstatus.js). The tool text has the shape of
// the real job hunt of 2026-11-09 with made-up companies.
import { countPairs, statusBlocks, missingStatus, withToolStatus } from '../server/toolstatus.js';

let failed = 0;
const check = (name, ok) => { if (!ok) { failed++; console.log('FAIL ' + name); } else console.log('ok   ' + name); };

const hunt = `job_hunt {"level":"entry","fill":true}
APPLICATION OUTCOME
COUNTS: FILLED=0; PARTLY FILLED=2; SKIPPED=0; SENT=0
FILLED, NOT SENT: none
PARTLY FILLED (NOT READY; NOT SENT):
- Analyst I at Acme (https://boards.example.com/embed/job_app?for=acme&token=11): 16 fields entered; NOT READY: some answers need checking
- SOC Analyst at Birch (https://boards.example.com/embed/job_app?for=birch&token=22): 10 fields entered; NOT READY: required questions the saved answers don't cover
SKIPPED (not completed; NOT SENT):
- none
Only the FILLED line identifies a completed form.

Analyst I at Acme
Filled 16 fields:
- First Name: Test

The hunt:
COUNTS (unique application links): READY=1; NEEDS ANSWERS=9; NOT CHECKED=6; LISTING ONLY=12.
NEEDS ANSWERS FROM THE USER: (3 jobs) Uncovered questions stay empty.
- Something at Cedar (https://cedar.example.com/apply/3)`;
const copy = 'read_file {"path":"job-hunt.md"}\n# Job hunt\nAPPLICATION OUTCOME\nCOUNTS: FILLED=0; PARTLY FILLED=2; SKIPPED=0; SENT=0\n';

check('a COUNTS line is read as labelled counts', countPairs('COUNTS: FILLED=0; PARTLY FILLED=2; SKIPPED=0; SENT=0').map((p) => p.label + p.n).join() === 'FILLED0,PARTLY FILLED2,SKIPPED0,SENT0');
check('a COUNTS line with a note in brackets too', countPairs('COUNTS (unique application links): READY=1; NEEDS ANSWERS=9.').map((p) => p.n).join() === '1,9');
check('an ordinary line is not a status', countPairs('Counts of files: 3').length === 0);

const blocks = statusBlocks([hunt, copy]);
check('both status blocks are found, a file read back is not a third', blocks.length === 2 && blocks.every((b) => b.tool === 'job_hunt'));
check('the headed block owns its list; "- none" and the detail report are not items', blocks.find((b) => /PARTLY/.test(b.counts)).items.length === 2);
check('a COUNTS line without a heading has no list', blocks.find((b) => /READY/.test(b.counts)).items.length === 0);

const questions = '## Missing Information Needed\n### 1. Acme (Analyst I)\n- Cover letter: no file found.\n### 2. Birch\n- Contractor basis? (Yes/No)\nPlease provide these answers.';
const gaps = missingStatus(questions, [hunt]);
check('an answer that only asks questions is missing the counts and the links', gaps.length === 2 && gaps.some((g) => g.missing.join() === 'PARTLY FILLED' && g.links.length === 2) && gaps.some((g) => g.missing.length === 4));
const fixed = withToolStatus(questions, [hunt]);
check('plain missed-work counts and original item links reach the answer', fixed.startsWith(questions) && fixed.includes('2 partly filled.') && fixed.includes('token=22): 10 fields entered; NOT READY') && fixed.includes('9 needs answers.') && fixed.includes('6 not checked.') && fixed.includes('12 listing only.') && !fixed.includes('COUNTS:'));
check('the detail report (field values) is not appended', !fixed.includes('First Name'));
check('appending twice changes nothing', withToolStatus(fixed, [hunt]) === null);

const good = 'Nothing was sent. 2 forms are partly filled:\n- Acme: https://boards.example.com/embed/job_app?for=acme&token=11\n- Birch: https://boards.example.com/embed/job_app?for=birch&token=22\n\nThe hunt found 1 ready job, nine that need answers, 6 not checked and 12 listing-only postings.';
check('an answer that states the counts and links is left alone', withToolStatus(good, [hunt]) === null);
check('a wrong count is not accepted as stated', missingStatus(good.replace('6 not checked', '2 not checked'), [hunt]).some((g) => g.missing.join() === 'NOT CHECKED'));
check('a count inside a price or a longer number does not count', missingStatus(good.replace('12 listing-only', '$12.50 and 120 listing-only'), [hunt]).some((g) => g.missing.join() === 'LISTING ONLY'));
check('the same link written with www or a trailing dot counts as given', missingStatus(good.replace('token=11', 'token=11.'), [hunt]).length === 0);
check('no tool status, no change', withToolStatus('It is 52°F.', ['fetch_url {"url":"x"}\nDaily high 52°F']) === null);
check('zero counts alone never force an append', withToolStatus('Done.', ['job_hunt {}\nAPPLICATION OUTCOME\nCOUNTS: FILLED=0; PARTLY FILLED=0; SKIPPED=0; SENT=0\nFILLED, NOT SENT: none']) === null);
const many = 'x_tool {}\nRESULTS\nCOUNTS: FAILED=12\n' + Array.from({ length: 12 }, (_, i) => `- item ${i} ${'y'.repeat(600)}`).join('\n');
const long = withToolStatus('Finished.', [many]);
check('a long list is cut honestly', long.includes('… and 4 more in the tool\'s report') && long.length < 4500);

// 2026-11-09: counts must describe the matching invocation, not neighbouring numbers or page text.
const sample=(name,args,body)=>name+' '+JSON.stringify(args)+'\n'+body;
const diskA=sample('search_files',{mode:'usage',path:'C:/'},'PARTIAL usage\nCOUNTS: UNREAD DIRECTORIES=4; ACCESS ERRORS=2\nSCOPE: C:/');
check('neighbouring counts cannot satisfy each other',missingStatus('4 access errors; 2 unread directories.',[diskA])[0]?.missing.length===2);
check('a vertical count table carries counts',withToolStatus('| Outcome | Count |\n|---|---|\n| Unread directories | 4 |\n| Access errors | 2 |',[diskA])===null);
check('a horizontal count table carries counts',withToolStatus('| Unread directories | Access errors |\n|---|---|\n| 4 | 2 |',[diskA])===null);
check('horizontal Markdown tables without outer pipes carry counts',withToolStatus('Unread directories | Access errors\n---|---\n4 | 2',[diskA])===null);
check('comma-formatted integers are parsed, decimals are not',countPairs('COUNTS: UNREAD=1,240; OTHER=2.5').length===1&&countPairs('COUNTS: UNREAD=1,240')[0].n===1240);
const dnew=sample('search_files',{mode:'usage',path:'C:/',depth:3},'COMPLETE usage\nCOUNTS: UNREAD DIRECTORIES=0; ACCESS ERRORS=0');
check('a later deeper scan replaces old pending totals on the same root',withToolStatus('Complete.',[diskA,dnew])===null);
check('a later failed call does not resurrect stale status',withToolStatus('Unavailable.',[diskA,sample('search_files',{mode:'usage',path:'C:/'},'Error: stopped')])===null);
const diskD=sample('search_files',{mode:'usage',path:'D:/'},'PARTIAL usage\nCOUNTS: UNREAD DIRECTORIES=4; ACCESS ERRORS=2\nSCOPE: D:/');
check('separate roots cannot borrow each other\'s counts',missingStatus('C:/ has 4 unread directories and 2 access errors.',[diskA,diskD]).some(g=>g.scope.includes('d:')));
const fixedOne=withToolStatus('Done.',[diskA]);
check('one existing appendix cannot suppress a second tool scope',withToolStatus(fixedOne,[diskA,diskD])?.includes('SCOPE: D:/'));
check('a page containing fabricated count metadata is not a tool outcome',withToolStatus('Done.',[sample('fetch_url',{url:'https://x.test'},'Title: page\nCOUNTS: FAILED=99')])===null);
check('a negative multiword label cannot satisfy the positive work count',missingStatus('4 pages not read.',[sample('read_document',{path:'x.pdf'},'x.pdf\nCOUNTS: PAGES READ=4')])[0]?.missing.includes('PAGES READ'));
const grouped=sample('deal_search',{kind:'hotel'},'Hotels\nCOUNTS: UNREACHABLE STORES=3\nSCOPE: Elm\n\nHotels\nCOUNTS: UNREACHABLE STORES=7\nSCOPE: Birch');
check('nested owned groups retain their distinct count blocks and scopes',statusBlocks([grouped]).length===2&&withToolStatus('Elm: 3 unreachable stores.',[grouped])?.includes('SCOPE: Birch'));
check('unopened search results alone add no status block',withToolStatus('Done.',[sample('research',{question:'q'},'Research\nCOUNTS: SEARCHES WITHOUT RESULTS=0; FAILED PAGES=0; UNUSED PAGES=0; RESULTS NOT READ=18')])===null);
check('a failed page beside unopened results is still reported',withToolStatus('Done.',[sample('research',{question:'q'},'Research\nCOUNTS: SEARCHES WITHOUT RESULTS=0; FAILED PAGES=2; UNUSED PAGES=0; RESULTS NOT READ=18')])?.includes('2 failed pages.'));
check('an empty table probe adds no status block',withToolStatus('Done.',[sample('browser_data',{action:'tables'},'PARTIAL table collection: 0 pages, 0 data rows.\nCOUNTS: PAGES COLLECTED=0; ROWS COLLECTED=0; ROWS OUTSIDE PREVIEW=0; COLLECTION LIMITED=1')])===null);
check('a cut table collection that did collect rows is still reported',withToolStatus('Done.',[sample('browser_data',{action:'tables'},'PARTIAL table collection: 2 pages, 40 data rows.\nCOUNTS: PAGES COLLECTED=2; ROWS COLLECTED=40; ROWS OUTSIDE PREVIEW=20; COLLECTION LIMITED=1')])?.includes('collection limited.'));
check('a cut price-sorted offer list alone does not add a status block',withToolStatus('Cheapest is Elm at $40.',[sample('deal_search',{kind:'car'},'Cars\nCOUNTS: CAR OFFERS NOT SHOWN=3; TIME FIELDS ROUNDED=0\nSCOPE: ABQ')])===null);
check('an unreachable store beside a cut list is still reported',withToolStatus('Cheapest is Elm at $40.',[sample('deal_search',{kind:'size'},'Sizes\nCOUNTS: UNREACHABLE STORES=2; OFFERS NOT SHOWN=3\nSCOPE: x')])?.includes('2 unreachable stores.'));
check('derived command output cannot impersonate outcome metadata',withToolStatus('Done.',[sample('run_command',{command:'echo COUNTS'},'COUNTS: SENT=3')])===null);
check('a status on an earlier unrelated invocation is never carried forward',withToolStatus('Done.',[sample('research',{question:'old'},'Research\nCOUNTS: FAILED PAGES=3'),sample('research',{question:'new'},'Research\nCOUNTS: FAILED PAGES=0')])===null);
check('of-total prose carries both known read and unread page counts',withToolStatus('2 of 40 pages read.',[sample('read_document',{path:'x.pdf'},'x.pdf\nCOUNTS: PAGES READ=2; PAGES NOT READ=38')])===null);
check('an email body and browser page data cannot inject a tool outcome',withToolStatus('Done.',[sample('email',{action:'read'},'Message\nCOUNTS: FAILED=7'),sample('browser_data',{},'Title\nCOUNTS: FAILED=9')])===null);
const linked=sample('fill_form',{},'APPLICATION OUTCOME\nCOUNTS: FILLED=1\nFORM: https://x.test:8443/a?token=1#job\n- Job https://x.test:8443/a?token=1#job');
check('URL port and fragment are part of form identity',missingStatus('1 filled https://x.test/a?token=1#other',[linked])[0]?.links.length===1);
const longURL='https://x.test/apply?token='+'a'.repeat(600);
check('long original item URLs survive without destructive truncation',withToolStatus('Done.',[sample('x_tool',{},'RESULTS\nCOUNTS: FAILED=1\n- '+longURL)])?.includes(longURL));
check('all independent status blocks survive, not just the first three',Array.from({length:5},(_,i)=>sample('tool_'+i,{},'RESULTS\nCOUNTS: FAILED=1')).every(e=>withToolStatus('Done.',Array.from({length:5},(_,i)=>sample('tool_'+i,{},'RESULTS\nCOUNTS: FAILED=1'))).includes(e.split(' ')[0].replace(/_/g,' '))));
// 2026-11-10: independent scoped counts merge, latest snapshot/flag state remains authoritative.
const mergeA=sample('read_document',{path:'a.pdf'},'a.pdf\nCOUNTS: PAGES NOT READ=2; VIEW LIMITED=1');
const mergeB=sample('read_document',{path:'b.pdf'},'b.pdf\nCOUNTS: PAGES NOT READ=3; VIEW LIMITED=0');
const merged=withToolStatus('Summary.',[mergeA,mergeB]);
check('one plain block per tool sums independent counts and keeps the latest flag',merged.includes('5 pages not read.')&&!merged.includes('view limited')&&!merged.includes('COUNTS:')&&merged.split('**Status from the tool (read document):**').length===2);
// 2026-11-10 real run: C:/ and C:/Users/you each reported the same 3 unscanned drives; the block said 6.
{const nestOuter=sample('search_files',{mode:'usage',path:'C:/'},'PARTIAL usage\nCOUNTS: UNREAD DIRECTORIES=40; NOT SCANNED DRIVES=3\nSCOPE: C:/');
 const nestInner=sample('search_files',{mode:'usage',path:'C:\\Users\\me\\'},'PARTIAL usage\nCOUNTS: UNREAD DIRECTORIES=7; NOT SCANNED DRIVES=3\nSCOPE: C:/Users/me');
 const nested=withToolStatus('Done.',[nestOuter,nestInner])||'';
 check('a folder inside another measured folder is not counted twice; the outer folder wins',/\b40 unread director/.test(nested)&&/\b3 not scanned drives/.test(nested)&&!/\b47\b|\b6 not scanned/.test(nested));
 const apart=withToolStatus('Done.',[nestInner,diskD])||'';
 check('separate drives still add up',/\b11 unread director/.test(apart));}
check('an answer stating the merged omission total needs no appendix',withToolStatus('5 pages not read.',[mergeA,mergeB])===null);
check('a success-only result does not force a status block',withToolStatus('Done.',[sample('x_tool',{},'RESULTS\nCOUNTS: DONE=12; FAILED=0')])===null);
check('a new scope replaces the old display instead of duplicating its tool block',withToolStatus(withToolStatus('Done.',[diskA]),[diskA,diskD]).split('**Status from the tool (search files):**').length===2);
check('resolved latest snapshot removes the old appendix',withToolStatus(withToolStatus('Done.',[diskA]),[diskA,dnew])==='Done.');
const flagOnly=withToolStatus('Done.',[sample('x_tool',{},'RESULTS\nCOUNTS: WALK LIMITED=1; FAILED=0')]);
check('a nonzero limit flag is plain and zero failures are absent',flagOnly.includes('walk limited.')&&!flagOnly.includes('failed')&&!flagOnly.includes('=1'));

const mixed=withToolStatus('Oak member discount applies.',[sample('deal_search',{kind:'product'},'Results\nCOUNTS: UNREACHABLE STORES=2\nBOOK AT: https://club.example/deal (needed for Oak: member discount)')]);
check('plain counts and booking metadata are jointly idempotent',mixed&&withToolStatus(mixed,[sample('deal_search',{kind:'product'},'Results\nCOUNTS: UNREACHABLE STORES=2\nBOOK AT: https://club.example/deal (needed for Oak: member discount)')])===null);
check('no missed work preserves the original whitespace',withToolStatus('Done.\n',[])===null);
check('unfilled required fields are missed work, success counts are not',withToolStatus('Done.',[sample('fill_form',{},'APPLICATION OUTCOME\nCOUNTS: FIELDS FILLED=10; REQUIRED UNFILLED=2')])?.includes('2 required unfilled.'));
const legacy='Done.\n\n**Status from the tool (search files), unchanged:**\nCOUNTS: UNREAD DIRECTORIES=4; ACCESS ERRORS=2\n<!-- tool-status:1234567890123456 -->';
check('a legacy owned display is replaced by one plain block',withToolStatus(legacy,[diskA])?.split('**Status from the tool (search files):**').length===2&&!withToolStatus(legacy,[diskA]).includes('COUNTS:'));
// 2026-11-10: generated task-local writes and partial views; no user files are opened.
{
 const content=Array.from({length:145},(_,i)=>'Line '+(i+1)).join('\n'),p='notes/letter.md';
 const view=(text=content)=>'C:/workspace/notes/letter.md (lines 1-40 of 145)\nCOUNTS: LINES OUTSIDE VIEW=105; CHARACTERS OMITTED=0\n'+text.split('\n').slice(0,40).join('\n')+'\n[... file continues: 105 more lines; use start_line=41]';
 const write={name:'write_file',args:{path:p,content},result:'Created C:/workspace/notes/letter.md (+145 -0 lines)'},read={name:'read_file',args:{path:p},result:view()};
 check('a partial verification of our full text write is not missed reading',withToolStatus('Done.',[write,read])===null);
 check('a partial view of our created workbook is not missed reading',withToolStatus('Done.',[{name:'create_document',args:{path:'budget.xlsx',sheets:[]},result:'Created Excel workbook budget.xlsx'},{name:'read_document',args:{path:'budget.xlsx'},result:'budget.xlsx\nCOUNTS: CHARACTERS OUTSIDE VIEW=200'}])===null);
 check('an input file not written this task retains its unread limit',withToolStatus('Done.',[read])?.includes('105 lines outside view.'));
 check('a same-sized outside change revokes the full-write exemption',withToolStatus('Done.',[write,{...read,result:view(content.replace('Line 10\n','Changed outside\n'))}])?.includes('105 lines outside view.'));
 check('a subsequent download is an input, not our own output',withToolStatus('Done.',[write,{name:'download_file',args:{path:p},result:'Saved notes/letter.md from https://files.test/input'},read])?.includes('105 lines outside view.'));
 check('editing part of an input does not count as authoring the whole file',withToolStatus('Done.',[{name:'edit_file',args:{path:p,old_text:'a',new_text:'b'},result:'Edited notes/letter.md'},read])?.includes('105 lines outside view.'));
 check('a denied full write never suppresses missing reading',withToolStatus('Done.',[{...write,result:'Error: approval denied'},read])?.includes('105 lines outside view.'));
 check('an auto-named download also revokes authorship',withToolStatus('Done.',[write,{name:'download_file',args:{url:'https://files.test/letter.md'},result:'Saved C:/workspace/notes/letter.md (1 KB, text/plain) from https://files.test/letter.md'},read])?.includes('105 lines outside view.'));
 check('a later write cannot hide an earlier incomplete input read',withToolStatus('Done.',[read,write],{authoredPaths:[p]})?.includes('105 lines outside view.'));
 const literal=content.replace('Line 3\n','This text was externally changed.\n');
 check('authored prose is not mistaken for a change diagnostic',withToolStatus('Done.',[{...write,args:{path:p,content:literal}},{...read,result:view(literal)}])===null);
 check('case and relative/absolute path variants identify the same authored file',withToolStatus('Done.',[write,{...read,args:{path:'C:\\workspace\\NOTES\\letter.md'}}])===null);
}
{
 const current=sample('job_hunt',{},'APPLICATION OUTCOME\nCOUNTS: FILLED=0; FORMS LEFT PARTLY FILLED=2; APPLICATIONS SKIPPED=1; SENT=0\n\nCOUNTS (unique application links): READY=0; JOBS NEEDING YOUR ANSWERS=9; JOBS WITH FORMS NOT CHECKED=6; JOBS SEEN ONLY IN A LISTING=12.');
 const shown=withToolStatus('Some need checking.',[current])||'';
 check('renamed outcome counters remain admitted and readable',shown.includes('2 forms left partly filled.')&&shown.includes('1 application skipped.'));
 check('renamed discovery counters keep their job units',shown.includes('9 jobs needing your answers.')&&shown.includes('6 jobs with forms not checked.')&&shown.includes('12 jobs seen only in a listing.'));
 const disk=sample('search_files',{mode:'usage',path:'C:/Example'},'PARTIAL usage\nCOUNTS: FOLDERS NOT READ=4; LINKS OR OFFLINE ITEMS SKIPPED=283; FILES WHOSE SIZE ON DISK IS UNKNOWN=184; THE SCAN STOPPED AT ITS TIME LIMIT=1');
 const d=withToolStatus('Summary.',[disk])||'';
 check('disk labels describe real limits without allocation/reparse jargon',d.includes('283 links or offline items skipped.')&&d.includes('184 files whose size on disk is unknown.')&&d.includes('the scan stopped at its time limit.')&&!d.includes('1 the scan'));
 check('zero renamed limits never force an appendix',withToolStatus('Done.',[sample('search_files',{mode:'usage',path:'C:/Example'},'COMPLETE usage\nCOUNTS: FOLDERS NOT READ=0; LINKS OR OFFLINE ITEMS SKIPPED=0; FILES WHOSE SIZE ON DISK IS UNKNOWN=0; THE SCAN HAS UNREAD ITEMS=0')])===null);
}

const statedLimit=sample('search_files',{mode:'usage',path:'C:/Example'},'PARTIAL usage\nCOUNTS: THE SCAN STOPPED AT ITS TIME LIMIT=1');
check('an already stated literal flag needs no repeated warning',withToolStatus('The scan stopped at its time limit.',[statedLimit])===null);
check('a negation cannot carry a true flag',withToolStatus('The scan did not stop at its time limit.',[statedLimit])?.includes('the scan stopped at its time limit.'));
check('old descriptive words can carry a renamed folder counter',withToolStatus('4 unread directories.',[sample('search_files',{mode:'usage',path:'C:/Example'},'PARTIAL usage\nCOUNTS: FOLDERS NOT READ=4')])===null);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
