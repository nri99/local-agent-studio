// Tool tapes for fast self-improvement (2026-11-17, the owner: "there's got to be a faster better way" to self-improve).
// A live lesson spends most of its time waiting on the web. A tape records a lesson's lookups (searches, page reads,
// deal and job searches) once; later runs replay them, so a lesson that takes 5-20 minutes live replays in 1-2 and
// every rerun sees the same pages (a change's effect isn't hidden by the web changing). A lookup the tape doesn't
// have runs live and is added. Used only by `run.mjs --tape`: its results never count toward the release gate.
// An agent tapes only when its workspace holds .tape.json ({ "file": "<tape path>" }), written by run.mjs.
import fs from 'node:fs';
import path from 'node:path';

// Lookups that only read: same arguments, same answer for a while. Browser and desktop actions (stateful), file and
// command tools (local, already fast) and anything that sends, books or saves are never taped.
export const TAPED = new Set(['web_search', 'fetch_url', 'research', 'job_search', 'weather', 'lookup', 'security',
  'places', 'directions', 'deal_search', 'day_trip', 'travel_agent', 'read_document']);

const norm = (v) => {
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined && v[k] !== '').map((k) => [k, norm(v[k])]));
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase() : v;
};
export const tapeKey = (name, args) => `${name} ${JSON.stringify(norm(args || {}))}`;

export function tapeConfig(workspace) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(workspace, '.tape.json'), 'utf8'));
    return c && typeof c.file === 'string' ? c : null;
  } catch { return null; }
}

// Wrap the taped tools' run(); everything else is returned untouched. stats counts hits and misses for the report.
export function withTape(tools, workspace, { config = tapeConfig(workspace), now = () => Date.now() } = {}) {
  if (!config) return tools;
  const file = config.file;
  let tape = {};
  try { tape = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new tape */ }
  const stats = { hits: 0, misses: 0 };
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(tape)); };
  const out = { ...tools };
  for (const name of Object.keys(tools)) {
    if (!TAPED.has(name) || typeof tools[name]?.run !== 'function') continue;
    const tool = tools[name];
    out[name] = {
      ...tool,
      async run(args, ctx) {
        const key = tapeKey(name, args);
        const rec = tape[key];
        if (rec) {
          stats.hits++;
          if (rec.error) throw new Error(rec.error);
          return rec.result;
        }
        stats.misses++;
        try {
          const result = await tool.run(args, ctx);
          tape[key] = { result, at: now() };
          save();
          return result;
        } catch (e) {
          // A stopped call isn't a page's answer; anything else (a 404, a blocked site) is replayed as it happened.
          if (e?.name !== 'AbortError' && !ctx?.signal?.aborted) { tape[key] = { error: String(e?.message || e), at: now() }; save(); }
          throw e;
        }
      },
    };
  }
  Object.defineProperty(out, '__tape', { value: stats, enumerable: false });
  return out;
}
