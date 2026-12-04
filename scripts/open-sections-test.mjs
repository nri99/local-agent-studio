// Reading a page by question opens collapsed sections whose label names a word of the question (FAQ accordions, a
// closed "Gas Station" hours box), never a link to another page and at most 4 (2026-11-19 tool tour). Real browser,
// local page.
import { createRequire } from 'module';
import { openMatchingSections, sectionWords } from '../server/browser.js';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('question words skip generic ones ("hours")', sectionWords('gas station hours').join() === 'gas,station', sectionWords('gas station hours').join());
check('only generic words: they are used', sectionWords('hours').join() === 'hours');
const html = `<!doctype html><body>
<details id="d1"><summary>Pharmacy hours</summary><p>Pharmacy: Mon-Fri 10-7</p></details>
<details id="d2"><summary>Returns</summary><p>Returns within 90 days</p></details>
<h3><button id="b1" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.getElementById('gas').hidden=false">Gas Station</button></h3>
<div id="gas" hidden>Gas: Mon-Fri 6:00 AM - 9:30 PM</div>
<a id="l1" href="https://example.invalid/gas" aria-expanded="false">Gas prices page</a>
</body>`;
const browser = await chromium.launch({ headless: true }).catch(() => null);
if (!browser) { console.log('skip: no browser'); process.exit(0); }
try {
  const tab = await browser.newPage();
  await tab.setContent(html);
  const n = await openMatchingSections(tab, 'pharmacy gas station hours');
  const state = await tab.evaluate(() => ({ d1: document.getElementById('d1').open, d2: document.getElementById('d2').open, gas: !document.getElementById('gas').hidden, text: document.body.innerText }));
  check('a closed <details> naming a question word is opened', state.d1 === true);
  check('an aria-expanded toggle naming a question word is clicked', state.gas === true && /6:00 AM - 9:30 PM/.test(state.text));
  check('a section the question doesn\'t name stays closed', state.d2 === false);
  check('a link to another page is not followed', tab.url() === 'about:blank', tab.url());
  check('it says how many it opened', n === 2, String(n));
  const none = await openMatchingSections(tab, 'parking');
  check('nothing matching: nothing opened', none === 0);
} finally { await browser.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
