// The reviewer's reading rule (2026-11-19): it checks the request's most plausible meaning, but writes the "misread
// request" line ONLY when the answer used a different reading. Without "only if", the reviewer model wrote "[missing]
// misread request: ... this is met", and every [missing] line sends the agent back.
import { REVIEW_READING_RULE } from '../server/agent.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('a misspelling means the everyday word it resembles', /misspelled word means the everyday word it resembles, not a rare acronym/.test(REVIEW_READING_RULE));
check('the misread line is written only when the answer used another reading', /Only if the answer is built on a different, less likely reading/.test(REVIEW_READING_RULE) && /if the reading is right, write nothing about it/.test(REVIEW_READING_RULE));
check('self-contradictions and unstated assumptions about the user are flagged', /contradicts itself/.test(REVIEW_READING_RULE) && /assumption about the user/.test(REVIEW_READING_RULE));
check('the rule ends with a space so the next instruction stays a separate sentence', REVIEW_READING_RULE.endsWith('. '));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
