// sources.js: pages read by the research tool count as sources (2026-11-14 real-statefarm: a research-only
// answer about adding a spouse to a State Farm policy got no Sources list and failed "cites a source link").
import { pagesRead, withSources } from '../server/sources.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const research = `research {"question":"add spouse to State Farm policy"}
Research: 2 searches (State Farm add spouse | State Farm bundling), 2 pages read.
COUNTS: SEARCHES WITHOUT RESULTS=0; FAILED PAGES=0

1. Auto Insurance FAQ - State Farm®
   https://www.statefarm.com/customer-care/faqs/auto-insurance
Page starts: FAQ
Best matching passage: You can add a driver online: log in, choose My Products, select Make a policy change, then Add driver.

2. Is Bundling Insurance Worth It? - State Farm® [9 months old: prices and dates in it may not be current]
   https://www.statefarm.com/simple-insights/auto-and-vehicles/bundle-insurance
Best matching passage: Bundling home and auto can save up to 20 percent on multiple policies in the same household.

3. Search results page
   https://www.bing.com/search?q=state+farm`;
const pages = pagesRead([research]);
check('research pages are read, search pages are not', pages.length === 2 && pages.every((p) => /statefarm\.com/.test(p.url)), JSON.stringify(pages.map((p) => p.url)));
check('the age note is not part of the title', pages[1]?.title === 'Is Bundling Insurance Worth It? - State Farm®', pages[1]?.title);
const answer = 'To add your wife, log in to your State Farm account, open My Products, choose Make a policy change and then Add driver. Bundling policies in the same household can save up to 20 percent on multiple policies.';
const out = withSources(answer, [research]) || '';
check('a research-only answer gets a Sources list with the pages it used', /\*\*Sources\*\*/.test(out) && /faqs\/auto-insurance/.test(out) && /bundle-insurance/.test(out), out);
check('fetch_url pages still count', pagesRead(['fetch_url {"url":"https://x.com/a"}\nURL: https://x.com/a\nTitle: A\nbody']).length === 1);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
