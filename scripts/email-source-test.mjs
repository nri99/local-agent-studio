// Email triage and subscriptions quote the user's real mail, so they back an answer's facts; a draft or a sent email
// is the agent's own writing and never does (2026-11-17 subscriptions run 5: the digest's $20.00 and Dec 15 were
// "not found in any source" and the agent marked Anthropic's correct charge unconfirmed).
import { evidenceRecords, assessGrounding } from '../server/grounding.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const digest = 'email {"action":"subscriptions","days":60}\nSubscriptions and recurring charges in the last 60 days.\n## ChatCo: next date in the emails: Dec 15, 2026\nChatCo amount: $20.00\n  [95] 2026-11-15 "Your Pro subscription is confirmed"\n    > The next charge will be on Dec 15, 2026.';
const kinds = (ev) => evidenceRecords(ev).map((r) => `${r.name}:${r.kind}`);
check('subscriptions is a source', kinds([digest]).join() === 'email:source', JSON.stringify(kinds([digest])));
check('triage is a source', kinds(['email {"action":"triage","days":14}\nBills: ChatCo receipt $20.00']).join() === 'email:source');
check('read and search stay sources', kinds(['email {"action":"read","id":"95"}\nFrom: ChatCo\nThe next charge will be on Dec 15, 2026.', 'email {"action":"search","query":"x"}\n- [95] 2026-11-15 · ChatCo · Your Pro subscription']).every((k) => k === 'email:source'));
check('a draft and a send are the agent\'s writing, not sources', kinds(['email {"action":"draft","to":"a@b.test","body":"Refund $15.00"}\nSaved to Drafts.', 'email {"action":"send","to":"a@b.test","body":"Refund $15.00"}\nSent.']).every((k) => k === 'email:artifact'));
const issues = assessGrounding('ChatCo Pro: $20.00 per month, next charge Dec 15, 2026.', [digest], { request: 'List my subscriptions from my email.' }).issues;
check('the answer\'s $20.00 and Dec 15 are backed by the digest', !issues.some((i) => /\$20\.00|Dec 15/.test(i.value)), JSON.stringify(issues.map((i) => `${i.kind}:${i.value}`)));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
