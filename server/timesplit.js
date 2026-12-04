// Where a task's time went: the agent's own model steps, expert passes on the big reviewer model, tool calls, and the
// rest (model loading and swaps, history notes, checks between steps). About half of every real task's time was in no
// log (2026-11-19: 40 of 79 minutes in the 6 tasks with full logs), right after draft answers, where the expert review
// ran and the big model was swapped in and out. Fed the server's agent events as they stream (scripts/ask.mjs), it
// adds them up; summarizeSplits() averages saved runs for the scorecard (scripts/eval/intelligence.mjs).
function mergedIntervalSeconds(intervals) {
  if (!intervals.length) return 0;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let totalMs = 0;
  let [curStart, curEnd] = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const [s, e] = sorted[i];
    if (s <= curEnd) curEnd = Math.max(curEnd, e);
    else {
      totalMs += Math.max(0, curEnd - curStart);
      curStart = s;
      curEnd = e;
    }
  }
  return (totalMs + Math.max(0, curEnd - curStart)) / 1000;
}

export class TimeSplit {
  constructor() { this.model = 0; this.expert = 0; this.tools = 0; this.steps = 0; this.expertPasses = 0; this.toolStart = new Map(); this.toolIntervals = []; this.seen = new Set(); }
  // m: a server message ({ type: 'event_add' | 'event_update', event }); now: ms.
  onMessage(m, now = Date.now()) {
    const e = m?.event;
    if (!e || !e.id) return;
    if (e.type === 'tool') {
      if (!this.toolStart.has(e.id) && !['done', 'error'].includes(e.status)) this.toolStart.set(e.id, now);
      if (['done', 'error'].includes(e.status) && this.toolStart.has(e.id) && !this.seen.has(`t${e.id}`)) {
        this.seen.add(`t${e.id}`);
        const start = this.toolStart.get(e.id);
        this.toolIntervals.push([start, Math.max(start, now)]);
        this.tools = mergedIntervalSeconds(this.toolIntervals);
      }
      return;
    }
    if (e.type === 'assistant' && !e.streaming && e.stats && !this.seen.has(`a${e.id}`)) {
      this.seen.add(`a${e.id}`);
      const s = e.stats;
      const counted = (s.promptPerSec ? Math.max(0, (s.promptTokens || 0) - (s.cachedTokens || 0)) / s.promptPerSec : 0) + (s.tokensPerSec ? (s.outputTokens || 0) / s.tokensPerSec : 0);
      this.model += Number(s.wallSeconds) || counted;
      this.steps++;
      return;
    }
    if (e.type === 'notice' && e.timing?.seconds && !this.seen.has(`n${e.id}`)) {
      this.seen.add(`n${e.id}`);
      this.expert += Number(e.timing.seconds) || 0;
      this.expertPasses++;
    }
  }
  // The split for a run that took wallSeconds in all (seconds, rounded; other = the unexplained rest).
  result(wallSeconds) {
    const r = (n) => Math.round(n);
    return { wall: r(wallSeconds), model: r(this.model), expert: r(this.expert), tools: r(this.tools), other: r(Math.max(0, wallSeconds - this.model - this.expert - this.tools)), steps: this.steps, expertPasses: this.expertPasses };
  }
}
// Saved runs' splits -> one line for the scorecard: share of time per part, and the median expert pass.
export function summarizeSplits(runs) {
  const t = runs.map((r) => r.timing).filter((x) => x && x.wall > 0);
  if (!t.length) return '';
  const sum = (k) => t.reduce((n, x) => n + (x[k] || 0), 0);
  const wall = sum('wall');
  const pct = (k) => Math.round((100 * sum(k)) / wall);
  const passes = sum('expertPasses');
  return `time split over ${t.length} tasks: own model ${pct('model')}%, expert reviewer ${pct('expert')}%${passes ? ` (${passes} passes, avg ${Math.round(sum('expert') / passes)} s)` : ''}, tools ${pct('tools')}%, loading/other ${pct('other')}%`;
}
