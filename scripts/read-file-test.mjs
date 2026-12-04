// read_file never claims a whole file it didn't return: long files come back in whole lines that fit
// what the agent sees (under 10,000 characters), with the exact start_line to continue from.
// Run: node scripts/read-file-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTools, csvShapeNote } from '../server/tools.js';

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-'));
const lines = Array.from({ length: 300 }, (_, i) => `- Job ${i + 1} | Company ${i + 1} | Remote | https://example.com/jobs/${i + 1} | asks for 1-2 years`);
fs.writeFileSync(path.join(ws, 'job-hunt.md'), lines.join('\n'));
fs.writeFileSync(path.join(ws, 'short.txt'), 'one\ntwo\nthree');
const tools = createTools({ workspace: ws, messages: [], currentRequest: () => '', browser: { page: null } });
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };

const first = await tools.read_file.run({ path: 'job-hunt.md' });
const m = first.match(/\(lines 1-(\d+) of 300\)/);
const shown = m ? Number(m[1]) : 0;
check('a long file: under 10,000 characters', first.length < 10000, `${first.length}`);
check('a long file: the line count says what was returned', shown > 0 && shown < 300 && first.includes(`Job ${shown} |`) && !first.includes(`Job ${shown + 1} |`), `lines 1-${shown}`);
check('a long file: says where to continue', first.includes(`use start_line=${shown + 1}`));
const next = await tools.read_file.run({ path: 'job-hunt.md', start_line: shown + 1 });
check('continuing picks up the next line', next.includes(`Job ${shown + 1} |`));
const all = [first, next, await tools.read_file.run({ path: 'job-hunt.md', start_line: shown * 2 + 1 })].join('\n');
check('three reads cover the whole file', all.includes('Job 300 |'));
const short = await tools.read_file.run({ path: 'short.txt' });
check('a short file: whole, no continue note', /\(lines 1-3 of 3\)/.test(short) && !/start_line=/.test(short));
// A file that isn't there: the folder's files are listed, 25 at most with a count of the rest (a planted
// off-by-one went unnoticed, mutate.mjs 2026-10-31).
const err = async (p) => tools.read_file.run({ path: p }).then(() => '', (e) => e.message);
fs.mkdirSync(path.join(ws, 'many'));
for (let i = 1; i <= 25; i++) fs.writeFileSync(path.join(ws, 'many', `f${String(i).padStart(2, '0')}.txt`), 'x');
const missing25 = await err('many/nope.txt');
check('missing file: 25 files are all listed, with no "more"', /Files in .*f01\.txt.*f25\.txt\./.test(missing25) && !/more/.test(missing25.split('Tool results')[0]), missing25.slice(0, 160));
fs.writeFileSync(path.join(ws, 'many', 'f26.txt'), 'x');
check('missing file: 26 shows 25 and "1 more"', /and 1 more\./.test(await err('many/nope.txt')));
check('missing file: no folder either says so', /The folder .* doesn't exist either/.test(await err('nofolder/nope.txt')));

// write_file on a .csv: a value with an unquoted comma splits a row (goal-5's real groceries.csv).
{
  const real = 'item,store,price,link\nGreat Value 1% Low-Fat Milk, 1-Gallon,Walmart,2.78,https://www.walmart.com/ip/10450116\nWonder Bread Classic White Sandwich Bread, 20 oz,Walmart,2.47,https://www.walmart.com/ip/37858875\n';
  check('csv: goal-5\'s unquoted commas are caught, by line', /header has 4 columns but line 2 has 5, line 3 has 5/.test(csvShapeNote(real)), csvShapeNote(real));
  const quoted = 'item,store,price,link\n"Great Value 1% Low-Fat Milk, 1-Gallon",Walmart,2.78,https://www.walmart.com/ip/10450116\n';
  check('csv: the same values quoted pass', csvShapeNote(quoted) === '');
}

fs.rmSync(ws, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
