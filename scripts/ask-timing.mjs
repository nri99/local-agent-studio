// How long before scripts/ask.mjs's time limit the agent is asked for its final report.
// Three minutes for normal runs; a fifth of a longer limit, since a 40-minute run of a model reading
// ~60 tok/s (Qwen3.8-Flash-Next) ended with no answer three minutes after being asked (2026-11-12).
export function finalLeadMinutes(minutes) {
  const m = Number(minutes) || 0;
  return Math.max(3, Math.round(m / 5));
}
