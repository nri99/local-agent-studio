// Old test-run agents move out of agents.json at startup (archive.js): only lesson, practice and ask.mjs runs that are
// idle and a day old; the owner's agents and anything still running stay. The archive only grows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { splitForArchive, appendArchive, isTestRun } from '../server/archive.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const now = Date.parse('2026-11-20T12:00:00Z');
const old = now - 3 * 86400000, recent = now - 3600000;
const list = [
  { id: '1', name: 'eval l1-tip', workspace: 'C:\\as\\workspaces\\eval\\run1\\l1-tip', updatedAt: old },
  { id: '2', name: 'Practice: groceries', workspace: 'C:\\as\\workspaces\\practice\\p1', updatedAt: old },
  { id: '3', name: 'Claude: What are the best-rated PC games on sale', workspace: 'C:\\as\\workspaces\\claude', updatedAt: old },
  { id: '4', name: 'Travel agent', workspace: 'C:\\as\\workspaces\\travel-agent', updatedAt: old },
  { id: '5', name: 'eval l2-loan', workspace: 'C:\\as\\workspaces\\eval\\run2\\l2-loan', updatedAt: recent },
  { id: '6', name: 'eval l3-bill', workspace: 'C:\\as\\workspaces\\eval\\run2\\l3-bill', updatedAt: old, activeRun: { startedAt: old } },
  { id: '7', name: 'Researcher', workspace: 'C:\\as\\workspaces\\eval-notes', updatedAt: old },
];
const { keep, archive } = splitForArchive(list, { now });
check('old idle lesson, practice and ask.mjs runs are archived', JSON.stringify(archive.map((a) => a.id)) === '["1","2","3"]', JSON.stringify(archive.map((a) => a.id)));
check('the owner\'s agents stay, even old ones and one whose folder starts with "eval"', keep.some((a) => a.id === '4') && keep.some((a) => a.id === '7'));
check('a test run from the last day, or one still running, stays', keep.some((a) => a.id === '5') && keep.some((a) => a.id === '6'));
check('isTestRun: by workspace or name, any case', isTestRun({ name: 'PRACTICE: x' }) && isTestRun({ workspace: '/home/u/as/workspaces/eval/x' }) && !isTestRun({ name: 'Evaluate my resume' }));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-'));
const file = path.join(tmp, 'agents-archive.jsonl');
appendArchive(archive.slice(0, 2), file);
appendArchive(archive.slice(2), file);
const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
check('the archive keeps every moved agent, appended (never overwritten)', lines.length === 3 && lines.map((a) => a.id).join() === '1,2,3');
check('nothing to move: nothing written', appendArchive([], path.join(tmp, 'none.jsonl')) === 0 && !fs.existsSync(path.join(tmp, 'none.jsonl')));

// Loading agents.json at startup (loadAgents): an unreadable file, or one bad agent, used to start the server with fewer
// agents, and its next save overwrote the file with them.
{
  const { loadAgents } = await import('../server/archive.js');
  const agentsFile = path.join(tmp, 'agents.json');
  const copies = () => fs.readdirSync(tmp).filter((f) => f.startsWith('agents.json.unreadable-'));
  const make = (d) => { if (d.broken) throw new Error('bad saved state'); return { id: d.id }; };

  const none = loadAgents(path.join(tmp, 'missing.json'), make);
  check('no agents.json yet (a fresh install): no agents, no problem', none.agents.length === 0 && !none.problem && !none.copy);

  fs.writeFileSync(agentsFile, '[{"id":"a1","name":"Travel agent"},{"id":"a2"'); // cut off
  const torn = loadAgents(agentsFile, make, { now });
  check('an unreadable agents.json is reported and copied aside before anything can overwrite it',
    torn.agents.length === 0 && /couldn't read the file/.test(torn.problem) && torn.copy && fs.readFileSync(torn.copy, 'utf8') === fs.readFileSync(agentsFile, 'utf8'), JSON.stringify(torn));
  fs.rmSync(torn.copy, { force: true });

  fs.writeFileSync(agentsFile, '{"id":"a1"}');
  const notList = loadAgents(agentsFile, make, { now });
  check('a file that is not a list is copied aside too', /not a list/.test(notList.problem) && !!notList.copy && copies().length === 1);
  for (const c of copies()) fs.rmSync(path.join(tmp, c));

  fs.writeFileSync(agentsFile, JSON.stringify([{ id: 'a1', name: 'Researcher', updatedAt: now }, { id: 'a2', name: 'Old one', broken: true, updatedAt: now }, { id: 'a3', name: 'Coder', updatedAt: now }]));
  const oneBad = loadAgents(agentsFile, make, { now });
  check('one agent that fails to load doesn\'t drop the ones after it', oneBad.agents.map((a) => a.id).join() === 'a1,a3', JSON.stringify(oneBad.agents));
  check('...it is named in the problem, and the file is copied aside', /1 saved agent couldn't be loaded \(Old one: bad saved state\)/.test(oneBad.problem) && copies().length === 1, oneBad.problem);
  for (const c of copies()) fs.rmSync(path.join(tmp, c));

  fs.writeFileSync(agentsFile, JSON.stringify([...list.slice(0, 1), { id: '9', name: 'Mine', updatedAt: now }]));
  const archiveFile = path.join(tmp, 'archive2.jsonl');
  const fine = loadAgents(agentsFile, make, { now, archiveFile });
  check('a good file: old test runs archived, the rest loaded, nothing copied', fine.archived === 1 && fine.agents.map((a) => a.id).join() === '9' && !fine.problem && copies().length === 0 && fs.readFileSync(archiveFile, 'utf8').includes('"id":"1"'));
  const noArchive = loadAgents(agentsFile, make, { now, archiveFile: path.join(tmp, 'no-such-dir', 'x.jsonl') });
  check('an archive that can\'t be written keeps those agents loaded (never dropped)', noArchive.archived === 0 && noArchive.agents.map((a) => a.id).sort().join() === '1,9');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
