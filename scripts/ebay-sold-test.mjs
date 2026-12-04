// eBay sold-price hint (requestcheck.js ebaySoldHint, 2026-11-15 flip task: 8 eBay searches, never the sold filter).
import { checkSearchUrl, ebaySoldHint } from '../server/requestcheck.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const req = 'Find items on Craigslist that typically resell for more on eBay: what similar items actually sold for';
const hint = ebaySoldHint('https://www.ebay.com/sch/i.html?_nkw=HP+61XL+ink+cartridge&_sacat=0&_sop=12', req);
check('a resale request on an eBay search gets the sold-listings address', /LH_Sold=1&LH_Complete=1/.test(hint) && /_nkw=HP\+61XL\+ink\+cartridge/.test(hint), hint);
check('already on sold listings: no hint', ebaySoldHint('https://www.ebay.com/sch/i.html?_nkw=x&LH_Sold=1&LH_Complete=1', req) === '');
check('a shopping request (what to buy) gets no hint', ebaySoldHint('https://www.ebay.com/sch/i.html?_nkw=x', 'cheapest HP ink to buy') === '');
check('other sites get no hint', ebaySoldHint('https://www.amazon.com/s?k=x', req) === '');
check('travel links are still checked for wrong dates', /doesn't match the request/.test(checkSearchUrl('https://www.kayak.com/cars/ABQ/2027-02-01-10h/2027-02-03-10h', 'car in ABQ Jan 23-26')));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
