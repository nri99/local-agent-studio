// What the owner flags in the app, for whoever improves Agent Studio next (2026-11-20, the owner: "is there anything you
// can improve about the UI that would make it easier for you to improve agent studio"). Each entry is one JSON line in
// data/feedback.jsonl: what kind of problem (picked from a few, plus a note), the agent, model, request, the start of
// the answer and the task's trace id (trace.js), so the cause can be read step by step. Wrong memory removed with its
// ✕ and a model switched after an error are recorded too. Read with the task_trace tool (command "feedback"); the most
// reported kind is worked on first.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
export const FEEDBACK_FILE = () => process.env.AGENT_STUDIO_FEEDBACK_FILE || path.join(DATA, 'feedback.jsonl');
export const KINDS = {
  facts: 'Wrong facts',
  place: 'Wrong place or dates',
  slow: 'Too slow',
  missed: 'Didn\'t do what I asked',
  broke: 'Broke or errored',
  memory: 'Wrong memory (removed)',
  model_switch: 'Switched model after an error',
  compare: 'Compared two models',
  regression: 'An update broke something',
  other: 'Something else',
};
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function addFeedback({ kind, note = '', agentId = '', agentName = '', model = '', eventId = '', request = '', answer = '', trace = '', extra = null }, { now = new Date() } = {}) {
  const k = KINDS[kind] ? kind : 'other';
  const entry = { id: crypto.randomUUID().slice(0, 8), ts: now.toISOString(), kind: k, label: KINDS[k], note: clip(note, 500), agentId: clip(agentId, 40), agentName: clip(agentName, 60), model: clip(model, 120), eventId: clip(eventId, 20), request: clip(request, 400), answer: clip(answer, 600), trace: clip(trace, 120), ...(extra && typeof extra === 'object' ? { extra } : {}) };
  fs.mkdirSync(path.dirname(FEEDBACK_FILE()), { recursive: true });
  fs.appendFileSync(FEEDBACK_FILE(), `${JSON.stringify(entry)}\n`);
  return entry;
}

export function listFeedback({ limit = 30, days = 0, now = new Date() } = {}) {
  let text = '';
  try { text = fs.readFileSync(FEEDBACK_FILE(), 'utf8'); } catch { return []; }
  const since = days ? now.getTime() - days * 86400000 : 0;
  const all = text.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((e) => e && (!since || Date.parse(e.ts) >= since));
  return all.slice(-Math.max(1, limit));
}

// Counts by kind over the last `days`, most reported first: what to work on next.
export function feedbackSummary({ days = 14, now = new Date() } = {}) {
  const counts = {};
  for (const e of listFeedback({ limit: 100000, days, now })) counts[e.kind] = (counts[e.kind] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([kind, n]) => ({ kind, label: KINDS[kind] || kind, n }));
}

// For the task_trace tool: the summary, then the newest entries.
export function formatFeedback({ limit = 20, now = new Date() } = {}) {
  const sum = feedbackSummary({ now });
  const rows = listFeedback({ limit, now }).reverse();
  if (!rows.length) return 'No feedback yet.';
  return [`Last 14 days: ${sum.map((s) => `${s.label} ${s.n}`).join(', ') || 'none'}.`, '', ...rows.map((e) => `${e.ts} ${e.label}${e.note ? `: "${e.note}"` : ''} | ${e.agentName} (${e.model})${e.request ? ` | asked: ${e.request.slice(0, 120)}` : ''}${e.trace ? ` | trace ${e.trace}` : ''}${e.extra ? ` | ${JSON.stringify(e.extra).slice(0, 160)}` : ''}`)].join('\n');
}
