// deal_search's page readers (server/deals.js: Kayak cars, Booking.com results and a hotel's own page),
// run in a real headless browser on pages written in each site's own markup (the labels the readers
// look for), offline. Price history and site health go to a scratch folder, never the user's.
// Run: node scripts/deal-pages-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deal-pages-'));
process.env.AGENT_STUDIO_DATA = dir;
const { carDeals, hotelDeals } = await import('../server/deals.js');

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${String(info).slice(0, 1500)})` : ''}`); if (!ok) failed++; };

// Kayak's car results: one card per offer, the car and agency in image alt texts, the deal in an
// aria-label, other sites' prices as name/price line pairs. The second card has no vehicle image.
const KAYAK = `<main>
<div class="js-result"><img alt="Vehicle type: Economy - Mitsubishi Mirage or similar"><img alt="Car agency: Sixt">
  <div aria-label="View deal for Mitsubishi Mirage by Priceline from $148"></div>
  <div>ABQ: Albuquerque Intl Sunport</div><div>Shuttle to counter</div><div>Free cancellation</div>
  <div>Priceline</div><div>$148</div><div>Expedia</div><div>$152</div></div>
<div class="js-result"><img alt="Car agency: Hertz">
  <div aria-label="View deal for Toyota Corolla by Hertz from $171"></div>
  <div>ABQ: Albuquerque Intl Sunport</div><div>In terminal</div></div>
</main>`;
// Booking.com's results (property cards with data-testid fields) and the hotels' own pages, which say
// what tax the results leave out.
const card = (name, slug, rate, score, distance) => `<div data-testid="property-card"><a data-testid="title-link" href="https://www.booking.com/hotel/us/${slug}.html?aid=304142&ucfs=1"><div data-testid="title">${name}</div></a>
  <div data-testid="review-score">Scored ${score} ${score} Good 1,203 reviews</div><div data-testid="distance">${distance}</div>
  <div data-testid="price-for-x-nights">3 nights, 2 adults</div><div data-testid="availability-rate-information">${rate}</div></div>`;
const BOOKING = `<div>${card('Travelodge by Wyndham Albuquerque West', 'travelodge-albuquerque-west', 'Price $137', '6.4', '5.1 miles from downtown')}${card('Hyatt Place Albuquerque Airport', 'hyatt-place-albuquerque-airport', 'Price $389', '8.6', '3.9 miles from downtown')}</div>`;
const pageFor = (url) => (/kayak\.com\/cars/.test(url) ? KAYAK
  : /booking\.com\/searchresults/.test(url) ? BOOKING
    : /travelodge-albuquerque-west/.test(url) ? '<div>Your booking<br>Excluded: 15.63 % TAX<br>Excluded: US$ 2.50 City tax per night</div>'
      : /hyatt-place-albuquerque-airport/.test(url) ? '<div>Total<br>US$389<br>+US$52.10 taxes and fees</div>'
        : '<p>No results</p>'); // Turo, Google Hotels

const browser = await chromium.launch();
const ctx = await browser.newContext();
const asked = [];
const stub = {
  extract: async (url, fn, arg) => {
    asked.push(url);
    const page = await ctx.newPage();
    try { await page.setContent(pageFor(url)); return await page.evaluate(fn, arg); } finally { await page.close(); }
  },
};

try {
  const cars = await carDeals(stub, { where: 'ABQ', pickup: '2027-01-23 10:00', dropoff: '2027-01-26 10:00' });
  check('cars: the Kayak search is for the place, dates and hours, cheapest first', asked.includes('https://www.kayak.com/cars/ABQ/2027-01-23-10h/2027-01-26-10h?sort=price_a'));
  check('cars: each offer with its car, class, rental company, place, cancellation and other sites\' prices', /^1\. \$148 total via Priceline — Mitsubishi Mirage \(Economy\), rental company Sixt, ABQ: Albuquerque Intl Sunport, Shuttle to counter, Free cancellation; also Expedia \$152$/m.test(cars), cars);
  check('cars: an offer with no vehicle picture is named from its deal label', /^2\. \$171 total via Hertz — Toyota Corolla, rental company Hertz, ABQ: Albuquerque Intl Sunport, In terminal$/m.test(cars), cars);
  check('cars: 3 rental days, and the link to book', /\(3 rental days\)/.test(cars) && /Book or see all results: https:\/\/www\.kayak\.com\/cars\/ABQ/.test(cars), cars);

  asked.length = 0;
  const hotels = await hotelDeals(stub, { where: 'Albuquerque, NM', checkin: '2027-01-23', checkout: '2027-01-26' });
  check('hotels: the cheapest stay\'s total with the tax from its own page (137 x 1.1563 = 158)', /^1\. \$158 total with tax \(\$137 before tax, hotel page\) for 3 nights, 2 adults .*— Travelodge by Wyndham Albuquerque West: rated 6\.4\/10 \(pleasant\) from 1,203 reviews, 5\.1 miles from downtown, plus \$2\.50 City tax per night/m.test(hotels), hotels);
  check('hotels: a hotel page giving taxes as an amount adds it (389 + 52.10 = 441)', /^2\. \$441 total with tax \(\$389 before tax, hotel page\) .*— Hyatt Place Albuquerque Airport: rated 8\.6\/10 \(very good\)/m.test(hotels), hotels);
  check('hotels: the hotel pages are opened for the stay\'s dates', asked.some((u) => u.startsWith('https://www.booking.com/hotel/us/travelodge-albuquerque-west.html?checkin=2027-01-23&checkout=2027-01-26&group_adults=2')));
  check('hotels: the cheapest rated 7/10 or better is named', /Cheapest rated 7\/10 or better \(Booking\.com's "good"\): \$441 total with tax/.test(hotels), hotels);
} finally {
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
