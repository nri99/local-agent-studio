// Past tasks (server/pasttasks.js): finished tasks are recalled for similar new ones. Run: node scripts/pasttasks-test.mjs
// The tasks are real ones: Agent Studio's practice tasks and lessons.
import { pastTasksFor, rateTask, recordTask, similarTasks, usePastTasksFile } from '../server/pasttasks.js';
import { PRACTICE_TASKS } from './eval/practice-tasks.mjs';
import { LESSON_TASKS } from './eval/lesson-tasks.mjs';
import { Agent } from '../server/agent.js';

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
// A database of its own in a new temporary folder; the real one (data/past-tasks.db) is never touched.
const fs = await import('node:fs');
const os = await import('node:os');
const path = await import('node:path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pasttasks-'));
const dbFile = path.join(tmp, 'new folder', 'past.db');
await usePastTasksFile(dbFile);

// Every practice task and lesson, as if each had been done once.
const all = [...PRACTICE_TASKS, ...LESSON_TASKS];
for (const [i, t] of all.entries()) await recordTask({ task: t.task, answer: `answer to ${t.id}`, tools: [{ name: 'web_search', args: { query: t.id } }], agent: `a${i}`, event: `e${i}`, at: new Date(Date.UTC(2026, 9, 1, 0, i)) });
const chores = LESSON_TASKS.find((t) => t.id === 'l8-chores');

const same = await similarTasks('Split the weekly chores between my 2 kids so each gets the same time: dishes 30 minutes, laundry 45, trash 10');
check('a reworded chore split finds the chore lesson first', same[0]?.task === chores.task);
check('a task with nothing in common finds nothing', (await similarTasks('What is the boiling point of mercury in kelvin?')).length === 0);
check('one shared word is not enough', (await similarTasks('chores')).length === 0);
const { DatabaseSync } = await import('node:sqlite');
const inspectionDb = new DatabaseSync(dbFile);
check('records go to the chosen database (in a folder it made)', inspectionDb.prepare('SELECT COUNT(*) n FROM tasks').get().n === all.length);
inspectionDb.close();
check('two words are enough to search with', (await similarTasks('kids chores'))[0]?.task === chores.task);
// 4 meaningful words: sharing half of them (2) is enough.
check('sharing exactly half of the words is a match', (await similarTasks('chores kids zebra quantum'))[0]?.task === chores.task);
// Every recorded task finds itself first (or one sharing as many words): recall is not random.
let self = 0;
for (const t of all) { const top = await similarTasks(t.task, { limit: 1 }); if (top[0]?.task === t.task) self++; }
check(`every task finds itself (${self} of ${all.length})`, self === all.length);

// The prompt text: date, the task, the tools in order with their arguments, how the answer began.
await recordTask({ task: 'Split chores between 3 kids evenly and save chores.csv', answer: 'Kid 1: dishes and trash (155 minutes)...', tools: [{ name: 'money', args: { action: 'share', people: 3 } }, { name: 'write_file', args: { path: 'chores.csv' } }], agent: 'x', event: 'y', at: new Date('2026-10-29T12:00:00Z') });
const text = await pastTasksFor('Divide chores between my 3 kids evenly');
check('the prompt shows the tools in order with their arguments', /2026-10-29: "Split chores between 3 kids[\s\S]*money\(action: share, people: 3\) → write_file\(path: chores\.csv\)/.test(text));
check('and how its answer began', /Its answer began: Kid 1: dishes and trash/.test(text));

// 👎 hides a past task; 👍 puts it ahead of an equal match.
await rateTask({ agent: 'x', event: 'y' }, 'down');
check('a task rated 👎 is not shown again', !/Split chores between 3 kids evenly/.test(await pastTasksFor('Divide chores between my 3 kids evenly')));
await rateTask({ agent: 'x', event: 'y' }, 'up');
check('a task rated 👍 is said to be', /the user rated it 👍/.test(await pastTasksFor('Divide chores between my 3 kids evenly')));

// Two equal matches: the 👍 one first even though it's older.
await recordTask({ task: 'Plan a cheap weekend trip to Nashville by car', answer: 'older', tools: [{ name: 'a' }], agent: 'n', event: '1', at: new Date('2026-01-01') });
await recordTask({ task: 'Plan a cheap weekend trip to Nashville by car', answer: 'newer', tools: [{ name: 'a' }], agent: 'n', event: '2', at: new Date('2026-06-01') });
const nash = () => similarTasks('weekend trip to Nashville by car');
check('equal matches: the newest first', (await nash())[0]?.answer === 'newer');
await rateTask({ agent: 'n', event: '1' }, 'up');
check('equal matches: a 👍 one first, even older', (await nash())[0]?.answer === 'older');

// Nothing is kept without a task, an answer and a tool that worked.
check('no answer or no tools: not kept', (await recordTask({ task: 'x y z', answer: '', tools: [{ name: 'a' }] })) === null && (await recordTask({ task: 'x y z', answer: 'a', tools: [] })) === null);

check('unverified answers are not recorded for recall', await recordTask({task:'January typical weather',answer:'**Not confirmed by a source:** 52°F',tools:[{name:'fetch_url'}]}) === null);
check('a review can exclude an otherwise positively rated answer', !(await similarTasks('weekend trip to Nashville by car',{rejected:[{answer:'older'}]})).some(r=>r.answer==='older'));

// Whose tasks count: the user's, not lessons, practice, helpers or Claude's test asks.
const keeps = (props) => Agent.prototype.keepsPastTasks.call(props);
check('the user\'s own task is kept', keeps({ name: 'Research', workspace: 'C:/Users/me/Documents' }));
check('lessons, practice, helpers and test asks are not', !keeps({ name: 'eval: l8-chores', workspace: 'C:/a/workspaces/eval/x' }) && !keeps({ name: 'practice: p-tv', workspace: 'C:/a/workspaces/practice' })
  && !keeps({ name: 'Helper', parentId: 'p1', workspace: 'C:/x' }) && !keeps({ name: 'Claude: jobs', workspace: 'C:\\a\\workspaces\\claude' }));

// 2026-11-12: runs Claude reviewed as right become verified examples (scripts/ask.mjs teach()).
{
  const { forgetEvent } = await import('../server/pasttasks.js');
  const steam = 'What are the best-rated PC games on sale on Steam right now for under $10? List 5 with sale price and normal price.';
  await recordTask({ task: steam, answer: 'Unchecked answer from another day.', tools: [{ name: 'fetch_url', args: { url: 'https://store.steampowered.com/search' } }], agent: 'x', event: 'plain', at: new Date(Date.UTC(2026, 10, 12)) });
  await recordTask({ task: steam, answer: 'Euro Truck Simulator 2: $4.99 (normally $19.99) ...', tools: [{ name: 'fetch_url', args: { url: 'https://steam250.com/price/5-10' } }], agent: 'ask-review', event: 'run.json', rating: 'verified', at: new Date(Date.UTC(2026, 10, 10)) });
  const shown = await pastTasksFor('Best rated Steam games on sale under $10 right now?');
  check('a verified example ranks above an equally similar unchecked one, even an older one', /steam250\.com/.test(shown.split('\n- ')[0]));
  check('it is labelled as checked against its sources, not as the user\'s 👍', /answer checked against its sources/.test(shown) && !/user rated it/.test(shown.split('\n- ')[0]));
  await forgetEvent('ask-review', 'run.json');
  check('a review changed away from right removes the example', !/steam250\.com/.test(await pastTasksFor('Best rated Steam games on sale under $10 right now?')));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
await usePastTasksFile(':memory:');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
