// evidencePacket keeps the source lines that hold the answer's exact values, with a table cell's label line, so the
// reviewer and the final check see them (2026-11-19: "Pandora Premium" / "$10.99/mo" and "$13 at Spotify" were left
// out and the answer's correct $10.99 and $13 were called unsourced).
import { evidencePacket } from '../server/grounding.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
// A comparison page: wordy prose lines that share many words with the answer, and a table whose cells hold the prices.
const prose = Array.from({ length: 8 }, (_, i) => `Music streaming services like Spotify, Apple Music, YouTube Music and Amazon Music keep raising prices for premium plans, student plans and family plans (paragraph ${i + 1}).`).join('\n');
const page = `fetch_url {"url":"https://example.test/cheapest-music"}\nURL: https://example.test/cheapest-music\nTitle: Cheapest music streaming\n${prose}\nSituation\nCheapest Option\nCost\nIndividual Premium\nRadioCo Premium\n$10.99/mo\nSmaller catalog\nStudents\nHiFiCo Student\n$4.99/mth\nAfter that, more prose about music streaming premium plans and student discounts and family plans.`;
const review = `fetch_url {"url":"https://example.test/review"}\nURL: https://example.test/review\nTitle: Best music services\n${prose}\nOur picks\nBest overall\nStreamCo\n$13 at StreamCo\nBottom line 8.4`;
const answer = 'Cheapest ad-free plans: HiFiCo Student $4.99/month if you are a student; otherwise RadioCo Premium $10.99/month. StreamCo Premium is $13/month.';
const out = evidencePacket([page, review], answer);
check('the price cell $10.99/mo is included', out.includes('$10.99/mo'), out.slice(0, 400));
check('...with its label line just above it', /RadioCo Premium\n\$10\.99\/mo/.test(out));
check('the $4.99 student cell and its label are included', /HiFiCo Student\n\$4\.99\/mth/.test(out));
check('"$13 at StreamCo" is included from the second page', out.includes('$13 at StreamCo'));
const none = evidencePacket([page], 'Nothing about prices here, just music streaming services and premium plans.');
check('without values in the answer, price cells are not forced in', !none.includes('$10.99/mo'));
check('the packet stays within its size budget', out.length <= 5600, String(out.length));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
