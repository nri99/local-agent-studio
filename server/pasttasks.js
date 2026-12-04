// Past tasks: every finished task, kept in a local SQLite database (data/past-tasks.db) with the tools it
// used, in order. A new task like an old one is shown how that one was done, so the agent repeats what
// worked instead of rediscovering it. Lessons (lessons.js) are advice an agent wrote afterwards; this is
// the record itself (the user asked for it, 2026-10-29, after zero-browser's episodic memory).
// Answers rated 👎 aren't shown again. Lessons and helpers don't record or recall (the lesson suite must
// measure the agent, not answers it saw before). Nothing leaves the PC.
import fs from 'node:fs';
import {rejectedAnswers,rejectedText,unverifiedAnswer} from './provenance.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_FILE = path.join(ROOT, 'data', 'past-tasks.db');
const STOP = new Set('the and for with from that this what which when where who how can could would should will you your yours me my mine our please find give tell show make get need want help about into near some any all are was were has have had does did not but its it\'s than then them they there here just also very more most best good cheap cheapest one two three'.split(' '));

let db = null;
let dbFile = null;
async function open(file = dbFile || DEFAULT_FILE) {
  if (db && dbFile === file) return db;
  // node:sqlite is built in (Node 22.5+); without it, past tasks are simply off.
  const { DatabaseSync } = await import('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  dbFile = file;
  db.exec(`CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, at TEXT, task TEXT, answer TEXT, tools TEXT, seconds INTEGER, rating TEXT, agent TEXT, event TEXT);
    CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(task, content='tasks', content_rowid='id');
    CREATE TRIGGER IF NOT EXISTS tasks_ai AFTER INSERT ON tasks BEGIN INSERT INTO tasks_fts(rowid, task) VALUES (new.id, new.task); END;
    CREATE TRIGGER IF NOT EXISTS tasks_ad AFTER DELETE ON tasks BEGIN INSERT INTO tasks_fts(tasks_fts, rowid, task) VALUES ('delete', old.id, old.task); END;`);
  return db;
}
// Tests use their own database.
export async function usePastTasksFile(file) { db?.close(); db = null; await open(file); }

export const words = (text) => [...new Set(String(text).toLowerCase().match(/[a-z0-9]+/g) || [])].filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));

// One finished task. tools: [{ name, args }] in the order they ran (failed calls left out by the caller).
// rating 'verified': an answer Claude checked against its sources (scripts/ask.mjs --review right).
export async function recordTask({ task, answer, tools = [], seconds = 0, agent = '', event = '', at = new Date(), rating = null }) {
  if (!String(task || '').trim() || !String(answer || '').trim() || !tools.length || unverifiedAnswer(answer)) return null;
  const d = await open();
  const r = d.prepare('INSERT INTO tasks (at, task, answer, tools, seconds, agent, event, rating) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(at.toISOString(), String(task).slice(0, 2000), String(answer).slice(0, 4000), JSON.stringify(tools.slice(0, 40)), Math.round(seconds), agent, event, rating);
  return Number(r.lastInsertRowid);
}

// Removes the examples recorded for one run (a review changed from right to partial or wrong).
export async function forgetEvent(agent, event) {
  const d = await open();
  d.prepare('DELETE FROM tasks WHERE agent = ? AND event = ?').run(agent, event);
}

// 👍 / 👎 on the answer a task ended with.
export async function rateTask({ agent, event }, rating) {
  const d = await open();
  d.prepare('UPDATE tasks SET rating = ? WHERE agent = ? AND event = ?').run(rating, agent, event);
}

// The past tasks most like this one: they share at least half of its meaningful words (or 3), newest
// first among equals, never one rated 👎.
export async function similarTasks(task, { limit = 2, rejected = rejectedAnswers() } = {}) {
  const q = words(task);
  if (q.length < 2) return [];
  const d = await open();
  const rows = d.prepare(`SELECT t.* FROM tasks_fts f JOIN tasks t ON t.id = f.rowid WHERE tasks_fts MATCH ? AND (t.rating IS NULL OR t.rating != 'down') ORDER BY bm25(tasks_fts) LIMIT 20`)
    .all(q.map((w) => `"${w}"`).join(' OR '));
  return rows
    .map((r) => { const shared = words(r.task).filter((w) => q.includes(w)).length; return { ...r, tools: JSON.parse(r.tools || '[]'), shared }; })
    .filter((r) => r.shared >= Math.min(3, Math.ceil(q.length / 2)) && !rejectedText(r.answer, rejected) && !rejected.some(x => x.task && x.task === r.task && x.answer === r.answer))
    .sort((a, b) => b.shared - a.shared || trust(b) - trust(a) || b.at.localeCompare(a.at))
    .slice(0, limit);
}

// Among equally similar tasks: checked against sources, then rated 👍 by the user, then the rest.
const trust = (r) => (r.rating === 'verified' ? 2 : r.rating === 'up' ? 1 : 0);
const brief = (args) => Object.entries(args || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}: ${typeof v === 'string' ? v.slice(0, 60) : JSON.stringify(v).slice(0, 60)}`).join(', ');

// For the system prompt.
export async function pastTasksFor(task) {
  const rows = await similarTasks(task);
  if (!rows.length) return '';
  return rows.map((r) => `- ${r.at.slice(0, 10)}${r.rating === 'up' ? ' (the user rated it 👍)' : r.rating === 'verified' ? ' (answer checked against its sources)' : ''}: "${r.task.slice(0, 200)}"\n  Tools, in order: ${r.tools.map((t) => `${t.name}(${brief(t.args)})`).join(' → ').slice(0, 700)}\n  Its answer began: ${r.answer.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
}
