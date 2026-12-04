// search_my_files ranks a file by a whole word of its name, and newer files a little higher (2026-11-19 tool tour:
// "resume" listed a music library's "audiooutput_method_resumenotes.html" and "testing will resume" pages above every
// résumé, because any name hit counted only +3).
import { searchFiles, withPassages } from '../server/fileindex.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const NOW = Date.parse('2026-11-19T12:00:00Z');
const day = 86400000;
const file = (text, ageDays) => ({ text, mtime: NOW - ageDays * day, size: text.length });
const verb = 'resume '.repeat(1) + 'Call resumeNotes() to resume note processing after pauseNotes(); resume resumes resume. ';
const index = withPassages({ files: {
  'C:/docs/minim/audiooutput_method_resumenotes.html': file(verb.repeat(6), 400),
  'C:/docs/exam-instructions.pdf': file('Testing will resume after the break. Resume testing at the signal. Resume.', 900),
  'C:/drive/resume.pdf': file('Alex_Doe. Security+ certified. Experience: help desk technician, 2024-2026.', 700),
  'C:/Downloads/Alex_Doe Resume 2026.docx': file('Alex_Doe. Security+ certified. Experience: SOC intern, help desk technician.', 20),
  'C:/docs/Lease.pdf': file('The tenant may keep one pet with a $300 pet deposit.', 200),
} });
const order = (q) => searchFiles(q, 5, { index, now: NOW }).split('\n').filter((l) => /^\d+\. /.test(l)).map((l) => l.replace(/^\d+\. /, ''));
const r = order('resume');
check('files named for the word come before pages that only use it', r.slice(0, 2).every((f) => /Resume 2026|\/resume\.pdf/.test(f)), r.join(' | '));
check('this year\'s résumé comes before an older one', r[0].endsWith('Alex_Doe Resume 2026.docx'), r.join(' | '));
check('part of a longer name word ("resumenotes") is not a name match', r.indexOf('C:/docs/minim/audiooutput_method_resumenotes.html') > 1, r.join(' | '));
const accent = withPassages({ files: { 'C:/x/Résumé final.pdf': file('Alex_Doe', 10), 'C:/x/notes.txt': file('resume resume resume resume', 10) } });
check('an accented name ("Résumé") matches "resume"', searchFiles('resume', 2, { index: accent, now: NOW }).split('\n')[0].includes('Résumé final.pdf'));
check('content search still works ("pet deposit" finds the lease)', order('pet deposit')[0] === 'C:/docs/Lease.pdf', order('pet deposit').join(' | '));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
