// fetch_url reads a named heading's whole section (search.js sectionUnderHeading, used by browser.js focusedRead),
// 2026-11-20: asked for "Gemini 4 Hydrogen" on a pricing page, the best passage stopped before the model's price table.
// General, not one site: pricing tables, a laptop spec page, phone plans; a question on an article keeps the usual window.
import { sectionUnderHeading, bestPassages } from '../server/search.js';
import { focusedRead } from '../server/browser.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const blurb = (s) => `${s} `.repeat(14).trim();
const read = (page, find) => focusedRead('https://example.test/page', 'Page', page, find);
const leadOf = (out) => out.split('Best matching passage with neighboring text')[1]?.split('Other selected passages')[0] || '';

// 1. An AI pricing page: each model's heading, its id, a long blurb, then the price table.
const model = (name, id, inP, outP) => `${name}\nlink\n\n${id}\n\nTry it in the studio\n\n${blurb(`${name} is fast and capable for everyday agent work.`)}\n\nStandard\nBatch\n\nFeature | Free | Paid per 1M tokens\nInput price | Not available | ${inP}\nOutput price | Not available | ${outP}\n\n`;
const pricing = `Pricing\n\n${model('Gemini 4 Carbon', 'gemini-4-carbon', '$2.00', '$10.00')}${model('Gemini 4 Hydrogen', 'gemini-4-hydrogen', '$1.50', '$7.50')}${model('Gemini 3.8 Flash', 'gemini-3.8-flash', '$0.30', '$2.50')}`;
const lead1 = leadOf(read(pricing, 'Gemini 4 Hydrogen'));
check('pricing page: the named model\'s section includes its price table', /Input price \| Not available \| \$1\.50/.test(lead1) && /\$7\.50/.test(lead1), lead1.slice(0, 300));
check('...and stops at the next model (no other model\'s prices)', !/\$2\.00|\$0\.30|Gemini 3\.8 Flash/.test(lead1), lead1.slice(-300));
check('...its id line right under the heading doesn\'t end the section', /gemini-4-hydrogen/.test(lead1));

// 2. A laptop spec page: a short intro per model, then spec rows.
const laptop = (name, weight, battery) => `${name}\n\n${blurb(`The ${name} has a stunning display and all-day battery life for work and play.`)}\n\nWeight\n${weight}\nBattery\n${battery}\nPorts\nTwo Thunderbolt ports\n\n`;
const specs = `Compare models\n\n${laptop('MacBook Air 13-inch', '1.24 kg', 'Up to 18 hours')}${laptop('MacBook Air 15-inch', '1.51 kg', 'Up to 18 hours')}${laptop('MacBook Pro 14-inch', '1.55 kg', 'Up to 22 hours')}`;
const lead2 = leadOf(read(specs, 'MacBook Air 15-inch weight'));
check('spec page: the 15-inch section has its weight', /1\.51 kg/.test(lead2), lead2.slice(0, 300));
check('...not the 13-inch\'s or the 14-inch Pro\'s', !/1\.24 kg|1\.55 kg/.test(lead2), lead2);

// 3. Phone plans: a plan heading, a long description, then the price.
const plan = (name, price) => `${name}\n\n${blurb(`${name} includes unlimited talk, text and data with hotspot.`)}\n\nMonthly price\n${price}/mo with AutoPay\n\n`;
const plans = `${plan('Unlimited Starter', '$50')}${plan('Unlimited Plus', '$65')}${plan('Unlimited Premium', '$80')}`;
const lead3 = leadOf(read(plans, 'Unlimited Plus price'));
check('plans page: the plan\'s section has its price, not the others\'', /\$65\/mo/.test(lead3) && !/\$50\/mo|\$80\/mo/.test(lead3), lead3.slice(-200));

// 4. An ordinary question on an article: no heading named, the usual window around the best passage.
const article = `History of Springfield\n\n${blurb('Springfield grew as a port and naval base during the nineteenth century.')}\n\n${blurb('The telegraph reached Springfield in 1858, connecting the city to Mobile and New Orleans.')}\n\n${blurb('Rail lines followed after the Civil War and the timber trade boomed.')}`;
const best = bestPassages(article, 'When did the telegraph come to Springfield?').sort((a, b) => b.score - a.score)[0];
check('a question with no heading named keeps the usual window', sectionUnderHeading(article, best, 'When did the telegraph come to Springfield?') === null);
check('...and still finds the answer', /1858/.test(leadOf(read(article, 'When did the telegraph come to Springfield?'))));

// 4b. An encyclopedia page: the heading also sits in the contents list at the top, has its [edit] link glued on
// ("Climateedit"), and the reference list says the word far more often than the section does.
const encyclopedia = `Contents\nHistory\nGeography\nClimate\nDemographics\n\nHistoryedit\n\n${blurb('The city was founded in 1559 and changed hands several times.')}\n\nClimateedit\n\n${blurb('The city has a humid subtropical climate with hot summers; January averages 53.2 °F.')}\n\nDemographicsedit\n\n${blurb('The 2020 census counted 54,312 residents in the city.')}\n\nReferences\n${'Climate normals, climate classification and climate data archive entry. '.repeat(12)}`;
const lead4 = leadOf(read(encyclopedia, 'Climate'));
check('encyclopedia: a heading named exactly is read, not the reference list that repeats the word', /53\.2 °F/.test(lead4) && !/archive entry/.test(lead4.slice(0, 400)), lead4.slice(0, 300));
check('...the contents-list copy of the heading loses to the real section', !/^\s*\[at \d+\]:\nClimate\nDemographics/.test(lead4) && /Climateedit/.test(lead4));
// 4c. A product page where the heading sits at the very end of the usual window, with its list after it.
const product = `${blurb('Our newest computer is ideal for work, leisure and more.')}\n\nAccessories\n\n${blurb('A clip-together case with a built-in fan for heavy loads.')}\n\nSpecification\n\nQuad-core 2.4GHz CPU with 2MB shared cache\nDual 4Kp60 HDMI display output with HDR\n2 × USB 3.0 ports and Gigabit Ethernet\n5V/5A DC power via USB-C\n\nYour questions answered\n${blurb('Older software may not support it.')}`;
const lead5 = leadOf(read(product, 'Specification'));
check('product page: the spec list under its heading is read whole', /Quad-core 2\.4GHz/.test(lead5) && /5V\/5A DC power/.test(lead5), lead5.slice(0, 300));

// 5. A very long section is capped.
const long = `Widget Pro\n\n${'Widget Pro details and measurements for every use case. '.repeat(120)}\n\nWidget Max\n\nOther`;
const s5 = sectionUnderHeading(long, bestPassages(long, 'Widget Pro')[0], 'Widget Pro');
check('a long section is capped at 3,000 characters', s5 && s5.to - s5.from <= 3000, JSON.stringify(s5));
check('a sentence that only mentions the name isn\'t taken as its heading', sectionUnderHeading('Intro\n\nWe compared the Widget Pro with older models and liked it.\n\nMore text here about other things.', { at: 7, text: 'We compared the Widget Pro with older models and liked it.' }, 'Widget Pro') === null);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
