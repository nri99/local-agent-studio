// Reading by question shows each passage once (the best one with its neighbors is not listed again), and research gets
// a keyword query when the agent gave none (2026-11-19 tool tour: a Facebook post and a census paragraph each printed
// twice; the Costco-hours question was searched only as one long sentence).
import { formatPassages, questionKeywords } from '../server/search.js';
import { AgentBrowser } from '../server/browser.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const filler = (n) => Array.from({ length: n }, (_, i) => `Unrelated paragraph ${i} about parking, menus, and the weather in town.`).join('\n\n');
const text = `${filler(6)}\n\nThe gas station hours are 6 AM to 10 PM on weekdays and 7 AM to 7 PM on Sunday.\n\n${filler(12)}\n\nOn holidays the gas station closes early; Sunday hours may change.\n\n${filler(4)}`;
const shown = AgentBrowser.prototype.formatRead.call({}, 'https://example.test/costco', 'Costco gas', text, 0, 5000, '', 'gas station hours Sunday');
const count = (s, needle) => s.split(needle).length - 1;
check('the best passage appears once', count(shown, '7 AM to 7 PM on Sunday') === 1, String(count(shown, '7 AM to 7 PM on Sunday')));
check('another matching passage is still listed', count(shown, 'closes early') === 1 && /Other selected passages in page order/.test(shown));
const only = AgentBrowser.prototype.formatRead.call({}, 'u', 't', `${filler(3)}\n\nSunday gas station hours: 7 AM to 7 PM.\n\n${filler(3)}`, 0, 5000, '', 'gas station hours Sunday');
check('with nothing else to list, no empty "Other selected passages" heading', !/Other selected passages/.test(only) && count(only, '7 AM to 7 PM') === 1, only.slice(0, 400));
check('without a lead the plain list is unchanged', /^URL: u\nTitle: t\n/.test(formatPassages('u', 't', text, 'gas station hours')) && /\[at \d+\] /.test(formatPassages('u', 't', text, 'gas station hours')));
const twice = `${filler(2)}\n\nPay the renewal fee: $48 + $15 late fee (if applicable).\n\n${filler(8)}\n\nPay the renewal fee: $48 + $15 late fee (if applicable).\n\n${filler(2)}`;
check('the same text twice on a page is shown once', count(formatPassages('u', 't', twice, 'renewal fee'), 'Pay the renewal fee') === 1, formatPassages('u', 't', twice, 'renewal fee'));
const fees = `${filler(3)}\n\nMark your calendar for these entrance fee-free dates: Presidents Day, Memorial Day, Veterans Day. Entrance fee free days are great.\n\n${filler(5)}\n\nEntrance passes: Private Vehicle Pass $25, Motorcycle $20, Bicycle $15, Annual Pass $45.\n\n${filler(3)}`;
const firstFee = AgentBrowser.prototype.formatRead.call({}, 'u', 't', fees, 0, 5000, '', 'entrance fee');
check('a price question ranks the passage with the amounts first', firstFee.indexOf('$25') < firstFee.indexOf('fee-free'), firstFee.slice(0, 500));
check('question keywords drop filler words', questionKeywords('What time does the Springfield Costco gas station open on Sunday?') === 'time Springfield Costco gas station open Sunday', questionKeywords('What time does the Springfield Costco gas station open on Sunday?'));
check('a keyword-only query gives no duplicate', questionKeywords('Springfield Costco gas hours') === '');
check('too few words left gives none', questionKeywords('What is it?') === '');
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
