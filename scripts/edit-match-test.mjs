// edit_file's looser matching (tools.js fuzzyReplace). 2026-11-14: 30 of 59 saved edit_file calls failed
// "old_text was not found": dropped blank lines and long paragraphs retyped with small slips.
import { fuzzyReplace } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const letter = 'Dear Hiring Manager,\n\nI am writing to express my interest in the IT Help Desk Technician position.\n\nSincerely,\nAlex';
let r = fuzzyReplace(letter, 'Dear Hiring Manager,\nI am writing to express my interest in the IT Help Desk Technician position.', 'Dear Ms. Lee,\n\nI am applying for the IT Help Desk Technician role.');
check('a dropped blank line still matches (real cover-letter failure)', r.after === 'Dear Ms. Lee,\n\nI am applying for the IT Help Desk Technician role.\n\nSincerely,\nAlex', JSON.stringify(r));
r = fuzzyReplace('a\nfunction f() {\n    return  1;\n}\nb', 'function f() {\n  return 1;\n}', 'function f() {\n  return 2;\n}');
check('extra spaces inside a line still match', r.after?.includes('return 2') && r.after.startsWith('a\n') && r.after.endsWith('\nb'), JSON.stringify(r));
const doc = 'Intro\n## Skills\n- Networking: configured switches and VLANs for a 40-person office\n- Help desk: resolved about 30 tickets a week in a healthcare setting\n- Security: CompTIA Security+ certified\n## Education\nEnd';
r = fuzzyReplace(doc, '## Skills\n- Networking: configured switches and VLANs for a 40 person office\n- Help desk: resolved around 30 tickets a week in a healthcare setting\n- Security: CompTIA Security+ certified', '## Skills\n- Security: CompTIA Security+ certified');
check('a block with small slips between exact first and last lines matches', r.after === 'Intro\n## Skills\n- Security: CompTIA Security+ certified\n## Education\nEnd' && /check the result/.test(r.note), JSON.stringify(r));
r = fuzzyReplace(doc, '## Skills\n- Cooking: made pasta for a family of four every night\n- Gardening: grew tomatoes and peppers\n- Security: CompTIA Security+ certified', 'X');
check('a block whose middle is different text is not replaced', !r.after, JSON.stringify(r));
r = fuzzyReplace('x = 1\n\ny = 2\nx = 1\n\ny = 2', 'x = 1\ny = 2', 'z');
check('two places that match ignoring blank lines: refused', !r.after && /2 places/.test(r.hint), JSON.stringify(r));
r = fuzzyReplace('  a\n  b\n', 'a\nb', 'c\nd');
check('the earlier indentation fallback still works', r.after === '  c\n  d\n', JSON.stringify(r));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
