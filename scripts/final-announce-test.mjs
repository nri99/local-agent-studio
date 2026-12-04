// A final reply that only announces a next step is recognized anywhere in its last sentence (2026-11-17 subscriptions
// run 4 ended on "I need to read the AppBlock emails (19559, 19274) and find the Costco auto-renewal email. Let me read
// those specific emails." and it was shown as the answer).
import { finalAnnounces } from '../server/agent.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('run 4\'s final reply is a next step, not an answer', finalAnnounces('I need to read the AppBlock emails (19559, 19274) and find the Costco auto-renewal email. Let me read those specific emails.'));
check('older forms still count ("Let me also get the hotel fresh:")', finalAnnounces('Let me also get the hotel fresh:') && finalAnnounces('Now I\'ll check the January 23 prices.'));
check('"I need to ..." alone counts', finalAnnounces('I need to verify the Costco renewal date first.'));
const answer = '## Subscriptions\n| Service | Amount |\n|---|---|\n| Anthropic | $20.00/month |\n\nCancel in the Claude billing settings.';
check('a real answer is not a next step', !finalAnnounces(answer));
check('an answer that mentions "let me know" at the end is not a next step', !finalAnnounces('Anthropic charges $20.00 on Dec 15. Let me know if you want help cancelling.'));
check('a long answer (600+ characters) is never treated as a next step', !finalAnnounces('x'.repeat(650) + ' Let me check more.'));
check('empty text is not a next step (the empty-reply path handles it)', !finalAnnounces(''));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
