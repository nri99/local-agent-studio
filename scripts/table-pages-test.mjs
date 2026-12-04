import {chromium} from 'playwright';
import {AgentBrowser,collectTablePages,tableTotals,formatTablePages} from '../server/browser.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
const header=['Item','Cost'],table=rows=>[header,...rows];
const fixture=[{url:'https://example.test/list?page=1',tables:[table([['A','$0.10'],['B','$0.20']])],next:['?page=2']},{url:'https://example.test/list?page=2',tables:[table([['C','$12.50'],['C','$12.50']])],next:[]}];
let index=0,opens=[];
const run=async(opts={})=>{index=0;opens=[];return collectTablePages(async()=>fixture[index],async url=>{opens.push(url);index++;},opts);};
const r=await run({sum_columns:['Cost']});
check('collects all pages with exact decimal sum',r.complete&&r.pages.length===2&&r.totals[0].total==='25.30');
check('identical data rows are legitimate and are not deduplicated',r.rows.length===4);
check('ordinary next links resolve against the current URL',opens[0]==='https://example.test/list?page=2');
check('output separates data preview from all-row totals',formatTablePages(r).includes('Total Cost: $25.30')&&formatTablePages(r).includes('totals used every collected row'));
check('large tables keep a bounded explicit preview',formatTablePages({complete:true,pages:['https://example.test'],headers:Array(100).fill('Column'),rows:Array.from({length:20},()=>Array(100).fill('x'.repeat(120))),totals:[]}).length<8000&&formatTablePages({complete:true,pages:[],headers:[],rows:Array.from({length:20},()=>Array(100).fill('x'.repeat(120))),totals:[]}).includes('Preview cut'));
check('wide rows omitted by the character budget are counted as outside preview',formatTablePages({complete:true,pages:[],headers:Array(100).fill('Column'),rows:Array.from({length:20},()=>Array(100).fill('x'.repeat(120))),totals:[]}).includes('ROWS OUTSIDE PREVIEW=20'));
const cap=await run({max_pages:1,sum_columns:['Cost']});check('page cap is PARTIAL and its sum only a subtotal',!cap.complete&&cap.reason.includes('page limit')&&formatTablePages(cap).includes('Subtotal of collected pages only'));
for(const next of [['https://other.test/next'],['?action=delete'],['?action=book'],['?action=archive'],['?page=2','?page=3']]) {
 let acted=false;const blocked=await collectTablePages(async()=>({...fixture[0],next}),async()=>{acted=true;});
 check('external/committing/ambiguous next link is never followed',!acted&&!blocked.complete);
}
let reads=0;const repeated=await collectTablePages(async()=>({...fixture[0],url:'https://example.test/list?p='+reads++,next:['?p=2']}),async()=>{});
check('same data under a new URL is not counted twice',!repeated.complete&&repeated.rows.length===2&&repeated.reason.includes('identical table'));
let changedIndex=0;const changed=await collectTablePages(async()=>changedIndex?{...fixture[1],tables:[[['Name','Cost'],['C','2']]]}:fixture[0],async()=>{changedIndex++;});
check('changed column schema never mixes two tables',!changed.complete&&changed.rows.length===2&&changed.reason.includes('headers changed'));
const interrupted=new AbortController();let lateOpen=false;const late=await collectTablePages(async()=>{interrupted.abort();return fixture[0];},async()=>{lateOpen=true;},{signal:interrupted.signal});
check('stop during page read prevents the next navigation',!late.complete&&!lateOpen);
const aborted=new AbortController();aborted.abort();let acted=false;
check('pre-aborted collection never navigates',!(await collectTablePages(async()=>fixture[0],async()=>{acted=true;},{signal:aborted.signal})).complete&&!acted);
const manual=await collectTablePages(async()=>({...fixture[0],next:[],unhandled:true}),async()=>{throw Error('must not navigate');});
check('button-only pagination is PARTIAL, not claimed exhausted',!manual.complete&&manual.reason.includes('manual'));
check('currency parentheses and grouping are parsed',tableTotals(header,[['A','($1,200.50)'],['B','$200.25']],['Cost'])[0].total==='-1000.25');
for(const rows of [[['A','1,23']],[['A','$1'],['B','€2']],[['A','—']],[['Total','20'],['A','10']]])check('ambiguous/missing/summary cells do not produce a fake total',tableTotals(header,rows,['Cost'])[0].total===null);
check('unknown columns are refused',tableTotals(header,[['A','2']],['Price'])[0].total===null);
// Actual DOM fixture: no live site, no Agent task. The normal browser control methods are stubbed
// only for navigation, leaving table/pagination extraction on a real headless browser page.
const browser=await chromium.launch();
try {
 const page=await browser.newPage();await page.route('https://tables.test/**',route=>route.fulfill({contentType:'text/html',body:`<table><thead><tr><th>Item</th><th>Cost</th></tr></thead><tbody><tr><td>A</td><td>$0.10</td></tr></tbody><tfoot><tr><td>Total</td><td>$0.10</td></tr></tfoot></table><nav class="pagination"><a rel="next" href="?page=2">Next</a></nav>`}));await page.goto('https://tables.test/list');
 const a=Object.assign(Object.create(AgentBrowser.prototype),{page,waitForUser:async()=>{},getPage:async()=>page,checkAction:()=>{},open:async()=>{await page.setContent('<table><tr><th>Item</th><th>Cost</th></tr><tr><td>B</td><td>$0.20</td></tr></table><button disabled>Next</button>');}});
 const dom=await a.collectTables({sum_columns:['Cost']});
 // URL stays the same under setContent: the URL-cycle guard must stop rather than double-count it.
 check('DOM extractor skips footer rows before aggregation',dom.rows.length===1&&dom.rows[0][0]==='A');
 check('a navigation that did not change URL remains PARTIAL',!dom.complete&&dom.reason.includes('URL repeated'));
 await page.unroute('https://tables.test/**');
 await page.route('https://tables.test/**',route=>route.fulfill({contentType:'text/html',body:new URL(route.request().url()).searchParams.has('page')?'<table><tr><th>Item</th><th>Cost</th></tr><tr><td>B</td><td>$0.20</td></tr></table>':'<table><tr><th>Item</th><th>Cost</th></tr><tr><td>A</td><td>$0.10</td></tr></table><nav class="pagination"><a href="?page=2" rel="next">Next</a></nav>'}));
 await page.goto('https://tables.test/list');a.open=async url=>{await page.goto(url);};
 const all=await a.collectTables({sum_columns:['Cost']});
 check('actual DOM and navigation collect both pages with 0.30 exact total',all.complete&&all.pages.length===2&&all.totals[0].total==='0.30');
 await page.setContent('<table><tr><th>Item</th><th>Cost</th></tr><tr><td>A</td><td>2</td></tr></table><button>Next page</button>');
 const button=await a.collectTables({sum_columns:['Cost']});check('DOM identifies unsupported Next buttons without clicking',!button.complete&&button.reason.includes('manual'));
 await page.setContent('<table><tr><th>Item</th><th>Cost</th></tr><tr><td>A</td><td>2</td></tr></table><nav class="pagination"><a href="?page=1">1</a><li class="disabled"><a rel="next" href="?page=3">Next</a></li></nav>');
 const done=await a.collectTables({sum_columns:['Cost']});
 check('disabled Next parent ends the chain despite previous-page numbers',done.complete&&done.rows.length===1);
 await page.close();
}finally{await browser.close();}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
