// Offline unit + planted-bug tests for server/sameplace.js (multi-site hotel price normalization).
// Run: node scripts/sameplace-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'sameplace-'));
const prevData = process.env.AGENT_STUDIO_DATA;
process.env.AGENT_STUDIO_DATA = tmpData;

const { placeKey, hotelOffers, samePlaceNote } = await import('../server/sameplace.js');
const { googleHotels } = await import('../server/deals.js');

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

try {
  // placeKey
  check('placeKey normalizes & / and, removes "by Wyndham", "Hotel", "The", punctuation',
    placeKey('The Days Inn & Suites by Wyndham North Hotel!') === placeKey('Days Inn and Suites North'));

  // End-to-end integration with real server/deals.js googleHotels output ($38/night * 3 nights = $114 before taxes)
  const gText = await googleHotels(
    { extract: async () => ({ items: [{ name: 'Days Inn North', price: 38, star: 2, rating: '3.6 (412)' }] }) },
    { where: 'Denver', checkin: '2027-03-14', checkout: '2027-03-17', nights: 3 }
  );
  const realBooking = [
    'Hotels in Denver, 2027-03-14 to 2027-03-17 (3 nights), 2 adults, 1 room, cheapest first, read from Booking.com at 12:00 PM.',
    '1. $146 for 3 nights (about $49/night before tax) — Days Inn North: rated 6.9/10 (pleasant) from 412 reviews',
  ].join('\n');
  const combinedDeal = `${realBooking}\n\n${gText}`;
  const combinedOffers = hotelOffers('deal_search', combinedDeal);
  check('hotelOffers parses real deals.js Booking.com + googleHotels() formatting together',
    combinedOffers.length === 2
    && combinedOffers[0].site === 'Booking.com' && combinedOffers[0].total === 146 && combinedOffers[0].beforeTaxes === false && combinedOffers[0].rating === '6.9/10'
    && combinedOffers[1].site === 'Google Hotels' && combinedOffers[1].total === 114 && combinedOffers[1].beforeTaxes === true && combinedOffers[1].rating === '3.6/5',
    JSON.stringify(combinedOffers));
  const combinedNote = samePlaceNote([`deal_search {"kind":"hotel","where":"Denver"}\n${combinedDeal}`], new Set());
  check('samePlaceNote combines real deals.js googleHotels() output with Booking.com',
    combinedNote.includes('Cheapest total: $146 on Booking.com.') && combinedNote.includes('$114 on Google Hotels before taxes (rated 3.6/5 in that search)'),
    combinedNote);

  // hotelOffers parser details & Cheapest total line
  {
    const dealText = [
      'Results read from Booking.com:',
      '1. $146 for 3 nights, 2 adults (about $49/night) — Days Inn North: rated 6.9/10',
      'Cheapest total: $120 for 3 nights, 2 adults — La Quinta Inn:',
      'Google Hotels',
      '- $38/night (about $114 for 3 nights before taxes) — Days Inn North, 2-star, guest rating 3.6/5',
      '- $55/night (about $165 for 3 nights) — La Quinta Inn, 3-star, guest rating 4.1/5',
      'Results read from Booking.com:',
      '2. $200 for 3 nights — Hyatt Place: rated 8.4/10',
    ].join('\n');
    const offers = hotelOffers('deal_search', dealText);
    check('hotelOffers parses Booking.com and Google Hotels sections with beforeTaxes & ratings',
      offers.length === 5
      && offers[0].site === 'Booking.com' && offers[0].total === 146 && offers[0].rating === '6.9/10' && offers[0].beforeTaxes === false
      && offers[1].total === 120 && offers[1].name === 'La Quinta Inn' && offers[1].rating === ''
      && offers[2].site === 'Google Hotels' && offers[2].total === 114 && offers[2].beforeTaxes === true && offers[2].rating === '3.6/5'
      && offers[3].site === 'Google Hotels' && offers[3].total === 165 && offers[3].beforeTaxes === false
      && offers[4].site === 'Booking.com' && offers[4].total === 200 && offers[4].rating === '8.4/10',
      JSON.stringify(offers));
  }

  {
    const taText = [
      'Summary for hotels:',
      '  Days Inn & Suites by Wyndham Albuquerque North (7.1/10)',
      '  Days Inn & Suites by Wyndham Albuquerque North: $131 on Super.com',
      '  Flight + Hotel package: $500 on Expedia',
      '  Best so far: $131 on Super.com',
      '  Hyatt Regency: $1,250 on Hotels.com',
    ].join('\n');
    const offers = hotelOffers('travel_agent', taText);
    check('hotelOffers travel_agent extracts hotel offers with commas/ratings and skips flight/best-so-far lines',
      offers.length === 2
      && offers[0].name === 'Days Inn & Suites by Wyndham Albuquerque North' && offers[0].total === 131 && offers[0].site === 'Super.com' && offers[0].rating === '7.1/10'
      && offers[1].name === 'Hyatt Regency' && offers[1].total === 1250 && offers[1].site === 'Hotels.com');
  }

  // samePlaceNote rules & mutation boundaries
  {
    const evidence = [
      'deal_search {"kind":"flight","from":"SEA","to":"DEN"}\n1. $200 on United — Hotel Mock: $99 on Booking.com',
      'deal_search {"kind":"hotel","where":"Albuquerque"}\nResults read from Booking.com:\n1. $146 for 3 nights — Days Inn North: rated 6.9/10\n2. $155 for 3 nights — Days Inn North: rated 6.9/10\n3. $180 for 3 nights — Same Price Inn:\nGoogle Hotels\n- $38/night (about $114 for 3 nights before taxes) — Days Inn North, 2-star, guest rating 3.6/5',
      'travel_agent {"where":"Albuquerque"}\n  Days Inn North (7.4/10)\n  Days Inn North: $131 on Super.com\n  Days Inn North: $139 on Priceline.com\n  Same Price Inn: $180 on Expedia',
    ];
    const noted = new Set();
    const note = samePlaceNote(evidence, noted);
    check('samePlaceNote ignores non-hotel deal_search and identical-price pairs, picks cheapest total and keeps per-site ratings',
      /\[(Agent Studio|Ruvo)\]/.test(note)
      && note.includes('Cheapest total: $131 on Super.com.')
      && note.includes('$146 on Booking.com (rated 6.9/10 in that search)')
      && note.includes('$114 on Google Hotels before taxes (rated 3.6/5 in that search)')
      && !note.includes('$155 on Booking.com')
      && !note.includes('Same Price Inn')
      && !note.includes('Hotel Mock'),
      note);
    check('samePlaceNote skips hotels already marked in noted Set',
      samePlaceNote(evidence, noted) === '');
    check('samePlaceNote keeps one taxes-included + one before-taxes pair',
      samePlaceNote([
        'deal_search {"kind":"hotel"}\nResults read from Booking.com:\n1. $210 for 2 nights — Pine Lodge:\nGoogle Hotels\n- $90/night (about $180 for 2 nights before taxes) — Pine Lodge, 3-star',
      ], new Set()).includes('Cheapest total: $210 on Booking.com.'));
    check('samePlaceNote works for two taxes-included sites without any before-taxes offer',
      (() => {
        const noteTwo = samePlaceNote([
          'deal_search {"kind":"hotel"}\nResults read from Booking.com:\n1. $190 for 2 nights — Cedar Inn: rated 8.1/10\n2. $190 for 2 nights — Cedar Inn:',
          'travel_agent {"where":"Denver"}\n  Cedar Inn: $175 on Hotels.com',
        ], new Set());
        return noteTwo.includes('$190 on Booking.com (rated 8.1/10 in that search)') && noteTwo.includes('Cheapest total: $175 on Hotels.com.');
      })());
  }
} finally {
  if (prevData === undefined) delete process.env.AGENT_STUDIO_DATA;
  else process.env.AGENT_STUDIO_DATA = prevData;
  fs.rmSync(tmpData, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
