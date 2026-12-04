// How fetch_url turns page tables into text. Run: node scripts/page-text-test.mjs
import { tableText, usefulLinks, focusedRead, AgentBrowser } from '../server/browser.js';
import { formatPassages } from '../server/search.js';

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };

// The Sandia Peak price table (2026-10-22): read flat, a 23-year-old was priced at the 13-20 rate.
const tram = tableText([
  [' ', ' ', 'ADULT\n21-61 Years', 'CHILD\n2-12 (Under 2 FREE)', 'YOUNG ADULT\n13-20', 'SENIOR\n62 & Over', 'MILITARY*\nW/ valid ID', ' '],
  [' ', 'Round-Trip\nTram Ride', '$35', '$25', '$30', '$30', '$30', ' '],
  [' ', 'One-Way', '$24', '$24', '$24', '$24', '$24', ' '],
]);
check('each price is named by its column', tram.includes('Round-Trip Tram Ride: ADULT 21-61 Years $35; CHILD 2-12 (Under 2 FREE) $25; YOUNG ADULT 13-20 $30;'));
check('the age range stays with its label', /YOUNG ADULT 13-20 \$30/.test(tram) && !/21-61 Years CHILD/.test(tram));
check('one line per row', tram.split('\n').length === 3);
// The live page: a footnote row of one cell, and a phone layout with ages down the side.
const live = tableText([
  ['', '', 'ADULT 21-61 Years', 'CHILD 2-12', 'YOUNG ADULT 13-20', ''],
  ['', 'Round-Trip Tram Ride', '$35', '$25', '$30', ''],
  ['*Rates do NOT include gross receipts tax.'],
]);
check('a footnote row doesn\'t undo the header', live.includes('Round-Trip Tram Ride: ADULT 21-61 Years $35; CHILD 2-12 $25; YOUNG ADULT 13-20 $30') && live.endsWith('*Rates do NOT include gross receipts tax.'));
const phone = tableText([['', 'Round-Trip Tram Ride', 'One-Way'], ['ADULT 21 & Over', '$35', '$24'], ['YOUNG ADULT 13-20', '$30', '$24'], ['Active Duty and Retired Military with a valid ID']]);
check('ages down the side: each row says which ticket', phone.includes('ADULT 21 & Over: Round-Trip Tram Ride $35; One-Way $24') && phone.includes('YOUNG ADULT 13-20: Round-Trip Tram Ride $30'));
check('a table with no header row: cells joined', tableText([['Mon', '9-5'], ['Tue', '9-5']]) === 'Mon | 9-5\nTue | 9-5');
check('rows of different lengths: cells joined, nothing lost', tableText([['Hours'], ['Mon', '9 AM', '5 PM']]) === 'Hours\nMon | 9 AM | 5 PM');
check('a numbers-only first row is not a header', tableText([['2024', '2025'], ['$10', '$12']]) === '2024 | 2025\n$10 | $12');
check('an empty table: nothing', tableText([[' ', '']]) === '');

// The page's own links to go further (l17: the tram home page's ticket link was lost, 2026-10-23).
const tramLinks = usefulLinks([{ text: 'Tickets', href: 'https://sandiapeak.com/aerial-tram-tickets' }, { text: 'Buy Tram Tickets', href: 'https://sandiapeak.com/aerial-tram-tickets/' }, { text: 'Hours & Directions', href: 'https://sandiapeak.com/get-here/' }, { text: 'Privacy', href: 'https://sandiapeak.com/privacy' }, { text: 'Facebook', href: 'https://facebook.com/x' }]);
check('ticket and hours links are listed once each', tramLinks.includes('- Tickets: https://sandiapeak.com/aerial-tram-tickets') && (tramLinks.match(/aerial-tram-tickets/g) || []).length === 1 && tramLinks.includes('Hours & Directions'));
check('other links are left out', !/Privacy|Facebook/.test(tramLinks) && usefulLinks([{ text: 'About us', href: 'https://x.com/a' }]) === '');

// A matching name/role late in a page must survive research's 1,800-character prefix per source.
{
  const navigation = Array.from({ length: 18 }, (_, i) => `Season ${i + 1} episode guide. The series cast and characters appear below. ${'navigation '.repeat(40)}`).join('\n\n');
  const text = `${navigation}\n\nAmelia Park\nMara Ellison\nGuest performer in the series.\n\nOther cast and characters. ${'details '.repeat(150)}`;
  const question = 'What character did Amelia Park play in the series?';
  const shown = focusedRead('https://example.org/cast', 'Series cast', text, question);
  check('focused reading: the best name/role evidence survives a research prefix cut', /Amelia Park\nMara Ellison/.test(shown.slice(0, 1800)) && !/Mara Ellison/.test(formatPassages('u', 't', text, question).slice(0, 1800)));
  check('focused reading: URL, offsets and the full selected passages remain available', /^URL: https:\/\/example.org\/cast\nTitle: Series cast/.test(shown) && /Best matching passage.*\[at \d+\]/.test(shown) && /Other selected passages in page order/.test(shown));
  check('focused reading: it is wired into browser text reads', AgentBrowser.prototype.formatRead.call({}, 'u', 't', text, 0, 5000, '', question).includes('Best matching passage'));
  check('focused reading: offset reads retain their exact slice', AgentBrowser.prototype.formatRead.call({}, 'u', 't', text, 40, 25, '', question).includes(text.slice(40, 65)));
  check('focused reading: no match still reports no match', /Nothing on this page/.test(focusedRead('u', 't', 'A short unrelated paragraph.', 'quantum zebras')));
  const dataset = 'A factuality benchmark. Question | gold answer | original source URL. Example entries follow.';
  let refused = false;
  try { focusedRead('https://huggingface.co/datasets/example/factual-qa', 'Factual QA', dataset, 'Who invented the first widget?'); } catch (e) { refused = /not an independent source/.test(e.message); }
  check('focused reading: QA benchmark rows are refused as evidence for a factual question', refused);
  check('focused reading: explicit benchmark research is allowed', focusedRead('https://huggingface.co/datasets/example/factual-qa', 'Factual QA', dataset, 'Describe this factuality benchmark dataset').includes('factuality benchmark'));
  check('focused reading: a question naming the dataset itself is allowed', focusedRead('https://huggingface.co/datasets/example/WidgetQA-verified', 'WidgetQA', dataset, 'What license does WidgetQA use?').includes('factuality benchmark'));
  check('focused reading: ordinary source pages are not blocked by the word answer', focusedRead('https://example.org/article', 'Article', dataset, 'Who invented the first widget?').includes('Nothing on this page'));
  const publicationLinks = usefulLinks([{ text: 'Publisher', href: 'https://publisher.example/articles/paper' }, { text: 'DOI', href: 'https://doi.org/10.1234/example' }, { text: 'Full text', href: 'https://library.example/paper.pdf' }, { text: 'Privacy', href: 'https://library.example/privacy' }]);
  check('reading links: publisher, DOI and full text destinations are preserved', /https:\/\/publisher.example\/articles\/paper/.test(publicationLinks) && /https:\/\/doi.org\/10.1234\/example/.test(publicationLinks) && /https:\/\/library.example\/paper.pdf/.test(publicationLinks) && !/privacy/i.test(publicationLinks));
  const publication = `Paper title\nPublication date: April 2008\n${'Unrelated references and citations. '.repeat(150)}${publicationLinks}`;
  const publicationRead = focusedRead('https://library.example/record', 'Paper record', publication, 'When was Paper title published?').slice(0, 1800);
  check('reading links: publisher follow-up survives the research source prefix', /Reading links listed by this page/.test(publicationRead) && /https:\/\/publisher.example\/articles\/paper/.test(publicationRead) && /not yet read/.test(publicationRead));
  check('reading links: a monthly record is not changed into a fabricated day', /Publication date: April 2008/.test(publicationRead) && !/April 1,? 2008/.test(publicationRead));
  const scan = usefulLinks([{ text: 'Annual observations of a historical instrument and its properties', href: 'https://library.example/scan.pdf?download=1' }]);
  check('reading links: a named primary PDF is retained even without a Download label', scan.includes('https://library.example/scan.pdf?download=1'));
  const castLinks = usefulLinks([{ text: 'Full cast & crew', href: 'https://screen.example/title/film/fullcredits/' }]);
  check('reading links: full cast and crew destinations survive in a focused read', focusedRead('https://screen.example/title/film', 'Film', `${text}${castLinks}`, question).slice(0, 1800).includes('https://screen.example/title/film/fullcredits'));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
