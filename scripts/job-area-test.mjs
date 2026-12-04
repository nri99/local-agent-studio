// jobs.js postingNeeds: a "(<place> only)" tag limits where you can live (2026-11-15: "Technical Support Engineer |
// D2B | Remote (Africa Only)" reached a US user's job list).
import { postingNeeds } from '../server/jobs.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('"(Africa Only)" in the title limits the area', postingNeeds('We are hiring.', 'Technical Support Engineer (Africa Only)').area === 'Africa');
check('"(Remote - EMEA only)" in the text limits the area', postingNeeds('Support (Remote - EMEA only)', 'Support Analyst').area === 'EMEA');
check('"(US Only)" and "(Remote Only)" do not', postingNeeds('Great role.', 'IT Support (US Only)').area === undefined && postingNeeds('Great role.', 'Help Desk (Remote Only)').area === undefined);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
