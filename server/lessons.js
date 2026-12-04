// Lessons learned across tasks. After a task, the model writes down what would help the next agent
// doing something similar (which sources worked or were blocked, URL patterns and commands that
// worked, pitfalls the self-check caught). New tasks get the most relevant lessons in their prompt.
// Without this every agent starts from zero: one rediscovered that usaa.com blocks bots but its
// static.usaa.com PDFs don't. Stored in data/lessons.json; viewable and deletable in the UI.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isPersonal } from './scope.js';
import { failed } from './log.js';

// AGENT_STUDIO_LESSONS_FILE: tests point the store at a temporary file instead of the user's lessons.
const FILE = process.env.AGENT_STUDIO_LESSONS_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'lessons.json');
// General lessons that ship with Agent Studio (curated, read-only here), next to this user's own in
// data/. Lessons learned from now on are marked general or personal (scope.js) as they are added.
const SHIPPED = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'knowledge', 'lessons.json');
const MAX_LESSONS = 300;
let shipped = null;
async function shippedLessons() {
  if (shipped) return shipped;
  try { shipped = JSON.parse(await fs.readFile(SHIPPED, 'utf8')).map((l) => ({ ...l, scope: 'general', shipped: true })); } catch { shipped = []; }
  return shipped;
}
const STOP = new Set(('the and for with that this from into your you are was were have has had not but all any can our out use using used how what when where which who why will would could should about after before then than them they their there these those its also just like more most some such only over very make made find found get got need want please help task tasks agent file files www com http https html').split(' '));

let cache = null;

// Lessons that newer tools made wrong advice (fee research on the web after a car search, job-board
// fallbacks that job_search replaced): removed when found.
const RETIRED = new Set(['b9ba51fe', 'f97cd893', 'b2fc3ef3', 'dd051cc8']);

// The file's modification time when the cache was loaded or saved: a change made outside this process (a review,
// a cleanup script) reloads the cache instead of being overwritten by the next save (2026-11-17: lessons rejected or
// corrected from outside came back after the server's next save of its stale copy).
let cacheMtime = 0;
const fileMtime = async () => { try { return (await fs.stat(FILE)).mtimeMs; } catch { return 0; } };

export async function listLessons() {
  if (cache && (await fileMtime()) === cacheMtime) return cache;
  try { cache = JSON.parse(await fs.readFile(FILE, 'utf8')); } catch { cache = []; }
  cacheMtime = await fileMtime();
  // Older lessons get their general/personal mark once.
  const before = cache.length;
  cache = cache.filter((l) => !RETIRED.has(l.id));
  const unmarked = cache.filter((l) => !l.scope);
  for (const l of unmarked) l.scope = isPersonal(`${l.text} ${(l.tags || []).join(' ')}`) ? 'personal' : 'general';
  if (unmarked.length || cache.length !== before) await save(cache).catch(failed('lessons:save'));
  return cache;
}

async function save(list) {
  cache = list;
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(`${FILE}.tmp`, JSON.stringify(list, null, 1));
  await fs.rename(`${FILE}.tmp`, FILE);
  cacheMtime = await fileMtime();
}

// Crude stemming so "conversions" matches "convert" and "temperatures" matches "temperature".
const stem = (w) => (w.length > 6 && /^[a-z]+$/.test(w) ? w.slice(0, 6) : w.replace(/(ies|es|s)$/, ''));

// Lowercase, stemmed content words plus web hosts (usaa.com), for matching lessons to tasks.
function terms(text) {
  const s = String(text || '').toLowerCase();
  const out = new Set((s.match(/[a-z0-9][a-z0-9+#.-]{2,}/g) || []).map((w) => w.replace(/[.-]+$/, '')).filter((w) => w.length > 2 && !STOP.has(w)).map(stem));
  for (const h of s.match(/\b[a-z0-9-]+\.(com|org|net|gov|edu|io|dev|ai)\b/g) || []) out.add(h.replace(/^www\./, ''));
  return out;
}

function similarity(a, b) {
  const A = terms(a);
  const B = terms(b);
  let both = 0;
  for (const t of A) if (B.has(t)) both++;
  return both / Math.max(1, Math.min(A.size, B.size));
}

// Ratings: 👍 on an answer marks the lessons it used (or produced) helpful, 👎 unhelpful.
const trusted = (l) => (l.helpful || 0) - (l.unhelpful || 0);

// The lessons most relevant to a task: { text (prompt lines, '' when none fit), ids }.
export async function lessonsFor(text, limit = 5) {
  const want = terms(text);
  if (!want.size) return { text: '', ids: [] };
  // Only approved lessons are used: the user's own first, then shipped ones that say something new.
  // Candidates (written by an agent's model after a task) wait for review: unchecked 9B lessons were
  // sometimes wrong ("research Turo's fee on the web") and agents followed them anyway.
  const own = (await listLessons()).filter((l) => l.status !== 'candidate');
  const pool = [...own, ...(await shippedLessons()).filter((s) => !own.some((l) => similarity(l.text, s.text) > 0.4))];
  const scored = pool.filter((l) => trusted(l) > -2).map((l) => {
    let score = 0;
    for (const t of l.tags || []) if (want.has(stem(String(t).toLowerCase()))) score += 2;
    for (const t of terms(l.text)) if (want.has(t)) score += 1;
    return { l, score: score >= 3 ? score + trusted(l) : 0 };
  }).filter((x) => x.score >= 3).sort((a, b) => b.score - a.score).slice(0, limit);
  if (!scored.length) return { text: '', ids: [] };
  const list = await listLessons();
  for (const { l } of scored) if (!l.shipped) { l.uses = (l.uses || 0) + 1; l.lastUsed = Date.now(); }
  save(list).catch(() => {});
  return {
    text: scored.map(({ l }) => `- ${l.text} (${l.date}${l.helpful ? `, confirmed helpful ${l.helpful}x` : ''})`).join('\n'),
    ids: scored.map(({ l }) => l.id),
  };
}

// Applies a rating. Lessons written from a task the user rated 👎 are removed outright; lessons that
// were merely used get a vote (two more 👎 than 👍 and they stop being used).
export async function rateLessons({ used = [], made = [] }, rating) {
  const list = await listLessons();
  let changed = false;
  for (const l of list) {
    if (!used.includes(l.id) && !made.includes(l.id)) continue;
    if (rating === 'up') l.helpful = (l.helpful || 0) + 1; else l.unhelpful = (l.unhelpful || 0) + 1;
    changed = true;
  }
  const keep = rating === 'down' ? list.filter((l) => !made.includes(l.id)) : list;
  if (changed || keep.length !== list.length) await save(keep);
}

// Adds lessons, skipping near-duplicates of existing ones. Returns the ids of the ones added.
// status: 'candidate' (default: not used until reviewed) or 'approved' (the user said it, or an exact
// graded check proved it).
// Lessons learn procedures, not facts read on pages (2026-11-17, learned from n8n's Nod: memory comes only from the
// owner's own words). An agent-written lesson kept "Budget's USAA waiver ending 12/31/2026" and "raw provider prices
// ($142–$149)" as if they were lasting facts. In lessons not written from the user's words, specific prices become
// [price] and calendar dates become [date]; text in backticks (URL patterns, code) is left as it is.
const MONEY = /\$\s?\d[\d,]*(?:\.\d+)?(?:\s*(?:–|-|to)\s*\$?\s?\d[\d,]*(?:\.\d+)?)?(?:\s*(?:\/|per)\s*(?:day|night|week|month|year|yr|mo|hr|hour|person|adult|ticket))?/gi;
const DATE = /\b(?:\d{1,2}\/\d{1,2}\/\d{2,4}|20\d\d-\d\d-\d\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d\d)\b/gi;
export function scrubPageFacts(text) {
  return String(text).split(/(`[^`]*`)/).map((part) => (part.startsWith('`') && part.endsWith('`') && part.length > 1 ? part : part.replace(MONEY, '[price]').replace(DATE, '[date]'))).join('');
}

export async function addLessons(items, source = '', status = 'candidate') {
  const list = await listLessons();
  const ids = [];
  let added = 0;
  for (const item of items) {
    const raw = String(item.text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    const text = item.fromUser ? raw : scrubPageFacts(raw);
    if (text.length < 25) continue;
    if (list.some((l) => similarity(l.text, text) > 0.7)) continue;
    const id = randomUUID().slice(0, 8);
    list.push({
      id,
      text,
      tags: [...new Set((item.tags || []).map((t) => String(t).toLowerCase().trim()).filter(Boolean))].slice(0, 8),
      // General lessons could help anyone; personal ones name this user's accounts, places or people.
      scope: isPersonal(`${text} ${(item.tags || []).join(' ')}`) ? 'personal' : 'general',
      status: item.fromUser ? 'approved' : status,
      source: String(source).slice(0, 120),
      date: new Date().toISOString().slice(0, 10),
      uses: 0,
      ...(item.fromUser ? { fromUser: true, helpful: 1 } : {}),
    });
    ids.push(id);
    added++;
  }
  // Over the cap: drop the least useful (distrusted, rarely used, oldest) first.
  if (list.length > MAX_LESSONS) {
    list.sort((a, b) => trusted(b) - trusted(a) || (b.uses || 0) - (a.uses || 0) || String(b.date).localeCompare(String(a.date)));
    list.length = MAX_LESSONS;
  }
  if (added) await save(list);
  return ids;
}

export async function deleteLesson(id) {
  const list = await listLessons();
  await save(list.filter((l) => l.id !== id));
}

export async function setLessonStatus(id, status) {
  const list = await listLessons();
  const l = list.find((x) => x.id === id);
  if (l) { l.status = status; await save(list); }
}

// Review: approve a candidate (optionally with corrected text), or reject (delete) it.
export async function reviewLesson(id, decision, text) {
  const list = await listLessons();
  const l = list.find((x) => x.id === id);
  if (!l) throw new Error(`No lesson ${id}`);
  if (decision === 'reject') return save(list.filter((x) => x.id !== id));
  l.status = 'approved';
  l.reviewed = new Date().toISOString().slice(0, 10);
  if (text) { l.text = String(text).replace(/\s+/g, ' ').trim().slice(0, 400); l.scope = isPersonal(l.text) ? 'personal' : 'general'; }
  return save(list);
}

// Parses the model's "LESSON: ... | TAGS: a, b" lines.
export function parseLessons(reply) {
  return String(reply).split('\n').map((line) => {
    const m = line.match(/^\s*[-*]?\s*LESSON:\s*(.+?)\s*(?:\|\s*TAGS:\s*(.+))?$/i);
    if (!m) return null;
    const raw = m[2] || '';
    // Models sometimes separate tags with spaces instead of commas.
    return { text: m[1], tags: (/[,;]/.test(raw) ? raw.split(/[,;]/) : raw.split(/\s+/)).map((t) => t.trim()).filter(Boolean) };
  }).filter(Boolean);
}
