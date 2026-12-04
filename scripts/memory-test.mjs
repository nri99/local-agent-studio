// Memory paging (server/memory.js): what of a long note reaches an agent's prompt. Run: node scripts/memory-test.mjs
import { fitNote } from '../server/memory.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

// A long "About me": 60 older facts, then a fact about the car, then the newest fact at the bottom.
const note = ['## Basics', ...Array.from({ length: 60 }, (_, i) => `- Old fact number ${i} about gardening and weekend hobbies (2026-01-${String(i % 28 + 1).padStart(2, '0')})`),
  '- Drives a 2019 Honda Civic, oil changes at 5,000 miles (2026-09-01)', '- Moved to Columbus, Ohio (2026-10-28)'].join('\n');
const cap = 800;
const fit = fitNote(note, 'when is my car due for an oil change', cap, 'About me');
check('the result fits the cap (plus its one-line note)', fit.split('\n').slice(0, -1).join('\n').length <= cap);
check('the fact the task is about is kept', /Honda Civic/.test(fit));
check('the newest fact is kept, not cut first', /Moved to Columbus/.test(fit));
check('headings are kept', /^## Basics/.test(fit));
check('the oldest facts are what drop, and it says how many to recall', !/Old fact number 0 /.test(fit) && /\[\d+ older or unrelated lines not shown: recall "About me"/.test(fit));
const order = ['Old fact number 59', 'Honda Civic', 'Moved to Columbus'].map((s) => fit.indexOf(s));
check('kept lines stay in their original order', order.every((p, i) => p >= 0 && (!i || p > order[i - 1])));
check('a short note is untouched', fitNote('## A\n- one\n- two', 'x', 500, 'A') === '## A\n- one\n- two');
check('lines that fill the cap exactly all fit', fitNote('- ab\n- cd', 'x', 10, 'A') === '- ab\n- cd');

// Choosing notes for a task, recall and remember, in a scratch folder (never the user's notes; the notes
// here are made up to test the rules). Planted bugs in these rules went unnoticed (mutate.mjs, 2026-10-31).
{
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-'));
  process.env.AGENT_STUDIO_MEMORY_DIR = dir;
  const { writeNote, readNote, listNotes, memoryForPrompt, recallNotes, rememberFact, memoryDir } = await import('../server/memory.js');
  check('memory: the scratch folder is used', memoryDir() === path.resolve(dir));
  writeNote('About me', '# About me\n\n- Lives in Springfield');
  writeNote('People/Alex', '# Alex\n\n- Alex is my brother, birthday in March');
  writeNote('Car', '# Car\n\n- Honda Civic, oil change due at 60,000 miles\n- Tires rotated in June');
  writeNote('Garden', '# Garden\n\n- Tomatoes in the back bed');
  check('memory: a note in a subfolder is written and listed', readNote('People/Alex').includes('brother') && listNotes().some((n) => n.name === 'People/Alex'));
  const car = memoryForPrompt('when is the oil change due on my car');
  check('memory: About me always goes in', /## About me/.test(car));
  check('memory: the note the task is about goes in, an unrelated one doesn\'t', /## Car/.test(car) && !/## Garden/.test(car));
  // Score 2 exactly (two body words, no title word) is enough; one word isn't.
  writeNote('Trip', '# Trip\n\n- Flight to Denver in January, hotel near the airport');
  check('memory: two matching words in a note bring it in', /## Trip/.test(memoryForPrompt('Denver airport parking')));
  check('memory: one matching word doesn\'t', !/## Trip/.test(memoryForPrompt('Denver weather')));
  check('memory: it says how many notes were left out', /\(\d+ more memory notes? not shown: search them with recall\.\)/.test(car));
  // The budget: notes stop once 6000 characters are used, but the first one always goes in.
  for (let i = 0; i < 4; i++) writeNote(`Big ${i}`, `# Big ${i}\n\n${'- budget words budget words budget words\n'.repeat(60)}`);
  const big = memoryForPrompt('budget words');
  check('memory: notes stop at the size budget', (big.match(/^## Big/gm) || []).length < 4 && big.length < 9000, `${big.length}`);
  check('memory: a task with no words still works', typeof memoryForPrompt('?!') === 'string' && /No memory notes match/.test(recallNotes('?!')));
  check('memory: recall finds a note by its words', /## Car/.test(recallNotes('oil change')));
  check('memory: a fact of 300 characters is kept, 301 refused', /Remembered|Added|Saved|note/i.test(rememberFact('x'.repeat(300))) && /under 300/.test((() => { try { rememberFact('y'.repeat(301)); return ''; } catch (e) { return e.message; } })()));
  check('memory: the same fact twice is kept once', /Already/.test(rememberFact('x'.repeat(300))));
  // Notes that fill the 6000-character budget exactly all go in; one character over leaves the last out
  // (a planted >= went unnoticed, mutate.mjs 2026-11-01).
  for (const e of fs.readdirSync(dir)) fs.rmSync(path.join(dir, e), { recursive: true, force: true });
  const filler = (n) => `- budget words ${'x'.repeat(n - 15)}`;
  const fill = (last) => { writeNote('About me', '# About me\n\n- Lives in Springfield'); writeNote('N1', `# N1\n\n${filler(2500)}`); writeNote('N2', `# N2\n\n${filler(2500)}`); writeNote('N3', `# N3\n\n${filler(last)}`); };
  fill(6000 - 2500 * 2 - '- Lives in Springfield'.length);
  check('memory: notes that fill the budget exactly all go in', (memoryForPrompt('budget words').match(/^## /gm) || []).length === 4);
  fill(6000 - 2500 * 2 - '- Lives in Springfield'.length + 1);
  check('memory: one character over leaves the last note out', (memoryForPrompt('budget words').match(/^## /gm) || []).length === 3);
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
