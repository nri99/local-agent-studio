// notfound.js: pages that say they don't exist get a warning (2026-11-15: timeanddate's "Unknown address" page, and the
// agent still quoted a sunrise time from it).
import { notFoundNote } from '../server/notfound.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tad = 'URL: https://www.timeanddate.com/sun/us/fl/springfield\nTitle: timeanddate.com\nUnknown address us/fl/springfield – Please try to search below\nSearch for a city';
check('timeanddate "Unknown address" page is flagged', /says the page doesn't exist/.test(notFoundNote(tad)) && /timeanddate\.com\/sun\/us\/fl\/springfield/.test(notFoundNote(tad)));
check('a "Page Not Found" title is flagged', notFoundNote('URL: https://x.com/a\nTitle: Page Not Found | Example\nSorry.') !== '');
check('a normal page is not', notFoundNote('URL: https://www.timeanddate.com/sun/usa/springfield\nTitle: Sunrise and sunset times in Springfield\nSunrise today: 6:21 am') === '');
check('a page that mentions 404 deep in the text is not', notFoundNote(`URL: https://x.com\nTitle: HTTP status codes explained\n${'Intro text. '.repeat(60)} A 404 means not found.`) === '');
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
