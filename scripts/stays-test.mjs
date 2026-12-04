// Places to stay (server/stays.js), no network: reading Airbnb cards (kind "rental") and one verdict over hotels and Airbnb (kind "stay").
// Run: node scripts/stays-test.mjs
import { airbnbPlace, cautions, hotelPicks, parseCard, rentalPicks, stayVerdict } from '../server/stays.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail && !ok ? ` (${detail})` : ''}`); if (!ok) failed++; };

// Shaped like hotelDeals and rentalDeals output for the Rio Rancho trip (2026-10-24).
const hotels = `Hotels in Rio Rancho...
Each line leads with the whole stay's total with tax: from the hotel page for the cheapest and the cheapest well-rated stay, otherwise estimated at the 13.5% those pages showed.

1. $133 total with tax ($117 before tax, hotel page) for 3 nights (about $39/night before tax) — Days Inn & Suites by Wyndham Albuquerque North: rated 7.2/10 (good) from 1500 reviews
2. about $225 with tax, estimated at 13.5% ($198 before tax) for 3 nights (about $66/night before tax) — Days Inn by Wyndham Bernalillo: rated 8.4/10 (very good) from 1200 reviews`;
const rentals = `Airbnb stays for 2 adults, 2027-01-23 to 2027-01-26 (3 nights), cheapest total first:
- $140 for 3 nights (about $47/night) — Room in Albuquerque (a room in the host's home), rated 4.93/5 from 229 reviews — CAUTION: shared bathroom: https://www.airbnb.com/rooms/1
- $157 for 3 nights (about $52/night) — Room in Albuquerque (a room in the host's home), rated 4.93/5 from 100 reviews: https://www.airbnb.com/rooms/40152458
- $179 for 3 nights (about $60/night) — Guesthouse in Albuquerque, rated 4.91/5 from 464 reviews, guest favorite: https://www.airbnb.com/rooms/50552833`;

const hp = hotelPicks([hotels]);
check('hotel lines read with their all-in totals and the area tax', hp.tax === 13.5 && hp.hotels[0].total === 133 && hp.hotels[0].allIn && hp.hotels[1].total === 225 && hp.hotels[0].name.startsWith('Days Inn & Suites'), JSON.stringify(hp));
const rp = rentalPicks(rentals);
check('Airbnb lines: whole place vs room, cautions', rp.length === 3 && rp[2].whole && !rp[1].whole && rp[0].caution && rp[2].link.endsWith('50552833'), JSON.stringify(rp));
const v = stayVerdict([hotels], rentals);
check('Airbnb priced with tax', /Guesthouse in Albuquerque, \$179, about \$203 with tax/.test(v), v);
check('a room with a caution is skipped', /rooms\/40152458/.test(v) && !/rooms\/1\b/.test(v), v);
check('cheapest overall is the hotel at $133', /Cheapest overall: the hotel \(\$133\)/.test(v), v);
// Google Hotels found the Days Inn at $117 before tax while Booking.com had $150 (2026-10-24).
const google = `${hotels.replace('1. $133 total with tax ($117 before tax, hotel page)', '1. $158 total with tax ($137 before tax, hotel page)').replace('Days Inn & Suites by Wyndham Albuquerque North:', 'Red Roof Inn Midtown:')}\n\nGoogle Hotels:\n- $39/night (about $117 for 3 nights before taxes) — Days Inn & Suites by Wyndham Albuquerque North, 3-star, guest rating 3.6/5 (1.5K reviews)`;
check('a Google Hotels price counts, with tax added', /Cheapest hotel: Days Inn & Suites by Wyndham Albuquerque North \(Google Hotels price\), about \$133 with tax/.test(stayVerdict([google], '')), stayVerdict([google], ''));
check('nothing read: no verdict', stayVerdict(['No hotel results'], 'No Airbnb listings') === '');

// Airbnb cards (kind "rental").
check('place path', airbnbPlace('Rio Rancho, NM') === 'Rio-Rancho--NM');
const room = parseCard('Photo 1 of 6 Top guest favorite Guest favorite Room in Rio Rancho 5.0 out of 5 average rating, 89 reviews 5.0 (89) Cozy room $236 for 3 nights', 3);
check('a room: total, per night, rating, not a whole place', room.total === 236 && room.perNight === 79 && room.rating === 5 && room.reviews === 89 && room.whole === false && room.town === 'Rio Rancho');
const apt = parseCard('Photo 1 of 6 Apartment in Albuquerque 4.82 out of 5 average rating, 195 reviews 4.82 (195) $189 total', 3);
check('an apartment is a whole place', apt.total === 189 && apt.whole === true && apt.kind === 'Apartment');
check('a card with no price is skipped', parseCard('Photo 1 of 6 Home in Corrales 4.9 out of 5 average rating, 10 reviews', 3) === null);
check('a rating shown only as "4.82 (195)" is read', (() => { const p = parseCard('Guest suite in Austin 4.82 (195) $300 total', 3); return p.rating === 4.82 && p.reviews === 195; })());
check('a card with "for 3 nights" gives a per-night price', parseCard('Home in Austin $300 for 3 nights', 3).perNight === 100);
check('a new listing has no stars', parseCard('Apartment in Albuquerque New place to stay $260 for 3 nights', 3).rating === 'new');
const men = parseCard('Room in Albuquerque West Guest Room - Men Only 1 queen bed Shared bathroom 4.93 out of 5 average rating, 229 reviews $140 for 3 nights', 3);
check('men-only room with a shared bathroom is flagged', men.onlyFor === 'men' && men.sharedBath && cautions(men).join() === 'men only,shared bathroom');
check('a tent is flagged', cautions(parseCard('Tuktu Ranch - Tent Camping - Glamping Experience $150 for 3 nights', 3)).includes('tent or camping'));
check('an ordinary apartment has no cautions', cautions(parseCard('Apartment in Albuquerque 4.82 out of 5 average rating, 195 reviews $189 total', 3)).length === 0);

// The Airbnb search itself (rentalDeals) with a stand-in browser giving card text in Airbnb's format.
{
  const { rentalDeals, stayDeals } = await import('../server/stays.js');
  const pages = [];
  const cardsFor = {
    'Rio-Rancho--NM': [
      { link: 'https://www.airbnb.com/rooms/3', text: 'Home in Rio Rancho 4.97 out of 5 average rating, 133 reviews $281 for 3 nights' },
      { link: 'https://www.airbnb.com/rooms/1', text: 'Room in Rio Rancho Guest Room - Men Only Shared bathroom 4.9 out of 5 average rating, 20 reviews $120 for 3 nights' },
      { link: 'https://www.airbnb.com/rooms/2', text: 'Guesthouse in Albuquerque 4.91 out of 5 average rating, 464 reviews $179 for 3 nights' },
    ],
    'Corrales--NM': [
      { link: 'https://www.airbnb.com/rooms/2', text: 'Guesthouse in Albuquerque 4.91 out of 5 average rating, 464 reviews $179 for 3 nights' },
      { link: 'https://www.airbnb.com/rooms/4', text: 'Casita in Corrales New place to stay $240 for 3 nights' },
    ],
  };
  const browser = { extract: async (url) => { pages.push(url); return cardsFor[Object.keys(cardsFor).find((k) => url.includes(k))] || []; } };
  const out = await rentalDeals(browser, { where: 'Rio Rancho, NM; Corrales, NM', checkin: '2027-01-23', checkout: '2027-01-26', adults: 2, max_price: 100 });
  const rows = out.split('\n').filter((l) => /^- \$/.test(l));
  check('rentals: every town searched, each with the dates, guests and price limit', pages.length === 2 && pages.every((u) => /checkin=2027-01-23&checkout=2027-01-26&adults=2&price_max=100/.test(u)));
  check('rentals: cheapest first, each place once', rows.map((l) => l.match(/rooms\/(\d+)/)[1]).join() === '2,4,3');
  check('rentals: a men-only room is left out for two guests', !/rooms\/1\b/.test(out));
  check('rentals: a solo traveler still sees it, with its cautions', /rooms\/1[^0-9][\s\S]*CAUTION: men only, shared bathroom|CAUTION: men only, shared bathroom[^\n]*rooms\/1\b/.test(await rentalDeals(browser, { where: 'Rio Rancho, NM', checkin: '2027-01-23', checkout: '2027-01-26', adults: 1 })));
  check('rentals: per night, rating and new listings shown', /\$179 for 3 nights \(about \$60\/night\)/.test(out) && /rated 4\.91\/5 from 464 reviews/.test(out) && /new listing/.test(out));
  check('rentals: nothing found gives the search link', /No Airbnb listings/.test(await rentalDeals({ extract: async () => [] }, { where: 'Nowhere, NM', checkin: '2027-01-23', checkout: '2027-01-26' })));
  check('rentals: dates are required', await rentalDeals(browser, { where: 'Rio Rancho, NM' }).then(() => false, (e) => /checkin and checkout/.test(e.message)) && await rentalDeals(browser, { where: 'Rio Rancho, NM', checkin: '2027-01-23' }).then(() => false, () => true));
  check('stay: where and dates are required', await stayDeals({ where: 'Austin' }, async () => '').then(() => false, (e) => /needs where/.test(e.message)));
  // Both lists under their headings, a blank line between, and no verdict line when nothing compares.
  const both = await stayDeals({ where: 'Austin', checkin: '2027-01-23', checkout: '2027-01-26' }, async (kind) => (kind === 'hotel' ? 'No hotels found.' : 'No Airbnb places found.'));
  check('stay: nothing to compare, just the two lists with a blank line between', both === '\n##### Hotels #####\nNo hotels found.\n\n##### Airbnb #####\nNo Airbnb places found.', JSON.stringify(both));
  const failedSearch = await stayDeals({ where: 'Austin', checkin: '2027-01-23', checkout: '2027-01-26' }, async (kind) => { if (kind === 'rental') throw new Error('timed out'); return 'No hotels found.'; });
  check('stay: a search that fails says which', /Couldn't read Airbnb: timed out/.test(failedSearch));
}

// A search missing any one of place, check-in or check-out is refused before opening anything
// (mutate.mjs: || for && went unnoticed). The Rio Rancho trip's dates.
{
  const { rentalDeals } = await import('../server/stays.js');
  const refused = (args) => rentalDeals(null, args).then(() => false, (e) => /needs where/.test(e.message));
  check('a rental search with no check-out is refused', await refused({ where: 'Rio Rancho, NM', checkin: '2027-01-23' }));
  check('nor with no check-in, or no place', (await refused({ where: 'Rio Rancho, NM', checkout: '2027-01-26' })) && (await refused({ checkin: '2027-01-23', checkout: '2027-01-26' })));
}


// 2026-11-08: both complete searches start before either needs to finish.
{
  const { stayDeals } = await import('../server/stays.js');
  let finishHotel, bothStarted = false, serialWait = false;
  const hotelWait = new Promise((resolve) => { finishHotel = resolve; });
  const watchdog = setTimeout(() => { serialWait = true; finishHotel('No hotels found.'); }, 100);
  const result = await stayDeals({ where: 'Austin', checkin: '2027-01-23', checkout: '2027-01-26' }, async (kind) => {
    if (kind === 'hotel') return hotelWait;
    bothStarted = true; finishHotel('No hotels found.'); return 'No Airbnb places found.';
  });
  clearTimeout(watchdog);
  check('stay: independent hotel and Airbnb reads overlap', bothStarted && !serialWait);
  check('stay: both complete lists retain their order and headings', result === '\n##### Hotels #####\nNo hotels found.\n\n##### Airbnb #####\nNo Airbnb places found.');
  let otherCompleted = false;
  const partial = await stayDeals({ where: 'Austin', checkin: '2027-01-23', checkout: '2027-01-26' }, async (kind) => {
    if (kind === 'hotel') throw new Error('offline');
    await Promise.resolve(); otherCompleted = true; return 'Rental verified.';
  });
  check('stay: failure in one source still awaits and keeps the other', otherCompleted && partial.includes("Couldn't read hotels: offline") && partial.includes('Rental verified.'));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
