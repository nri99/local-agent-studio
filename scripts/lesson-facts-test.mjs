// lessons.js scrubPageFacts: agent-written lessons keep the procedure, not prices and dates read on pages (2026-11-17,
// learned from n8n's Nod). The first two inputs are real stored lessons.
import { scrubPageFacts } from '../server/lessons.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const waiver = scrubPageFacts("Always verify specific policy expiration dates (e.g., Budget's USAA waiver ending 12/31/2026) using direct URL fetches before assuming a fee is waived");
check('a policy end date read on a page is removed, the procedure stays', !/12\/31\/2026/.test(waiver) && /\[date\]/.test(waiver) && /verify specific policy expiration dates/.test(waiver), waiver);
const kayak = scrubPageFacts('Directly fetching the KAYAK URL with correctly formatted date parameters (e.g., `/2027-01-23-17h/2027-01-26-6h`) reveals raw provider prices ($142–$149) not shown in snippets.');
check('a price range from one search is removed', !/142/.test(kayak) && /\[price\]/.test(kayak), kayak);
check('a URL pattern in backticks is kept as it is', /`\/2027-01-23-17h\/2027-01-26-6h`/.test(kayak), kayak);
check('per-day prices and long dates are removed', scrubPageFacts('Hertz quoted $35/day until January 31, 2027.') === 'Hertz quoted [price] until [date].', scrubPageFacts('Hertz quoted $35/day until January 31, 2027.'));
check('a lesson with no prices or dates is unchanged', scrubPageFacts('Use the find parameter with fetch_url to pull the fees section first.') === 'Use the find parameter with fetch_url to pull the fees section first.');
check('years and counts alone are kept (a year is not a page fact by itself)', scrubPageFacts('Search for January 2027 deals and read 5 sources.') === 'Search for January 2027 deals and read 5 sources.');
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
