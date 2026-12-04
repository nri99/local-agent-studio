// A page read that comes back as the previous read's page on another site is reported as not loaded, instead of
// handing over another store's page (2026-11-17: Publix's weekly ad came back as Winn-Dixie's).
import { stalePage, landedUrl } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const wd = 'URL: https://www.winndixie.com/weeklyad\nTitle: Shop Winn-Dixie\'s Weekly Ad';
check('the landed address is read from the first line', landedUrl(wd) === 'https://www.winndixie.com/weeklyad');
check('Publix asked, Winn-Dixie (the previous page) returned: stale', /didn't load/.test(stalePage('https://www.publix.com/savings/weekly-ad', wd, 'https://www.winndixie.com/weeklyad')));
check('the same page read twice on its own site is fine', stalePage('https://www.winndixie.com/weeklyad', wd, 'https://www.winndixie.com/weeklyad') === '');
check('a real cross-site redirect to a new page is fine', stalePage('https://bit.ly/abc', 'URL: https://www.publix.com/savings\nTitle: x', 'https://www.winndixie.com/weeklyad') === '');
check('a redirect within the site (aldi.us product to store page) is fine', stalePage('https://www.aldi.us/product/x', 'URL: https://www.aldi.us/store/aldi/products/1\nT', 'https://www.aldi.us/store/aldi/products/1') === '');
check('the first read of a task is never stale', stalePage('https://www.publix.com/', wd, undefined) === '');
check('a URL without https:// is compared by its site', /didn't load/.test(stalePage('publix.com/savings/weekly-ad', wd, 'https://www.winndixie.com/weeklyad')));
// 2026-11-20: a site that redirects elsewhere lands there again on a second read (ai.google.dev -> aistudio.google.com).
const gp = 'URL: https://aistudio.google.com/docs/pricing\nTitle: Gemini Developer API pricing';
check('reading a redirecting page again is not stale once its redirect is known', stalePage('https://ai.google.dev/gemini-api/docs/pricing', gp, 'https://aistudio.google.com/docs/pricing', new Map([['google.dev', 'google.com']])) === '');
check('...but another site that shows the same page still is', /didn't load/.test(stalePage('https://www.publix.com/', gp, 'https://aistudio.google.com/docs/pricing', new Map([['google.dev', 'google.com']]))));
check('...and without a known redirect it still is', /didn't load/.test(stalePage('https://ai.google.dev/gemini-api/docs/pricing', gp, 'https://aistudio.google.com/docs/pricing', new Map())));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
