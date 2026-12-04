// Which interrupted tasks pick up again when Agent Studio starts (index.js, after a crash, restart or reboot).
// Not runs whose runner script lost its connection, since nobody reads or grades their result:
// - lesson runs (scripts/eval/run.mjs): a resumed one shared the GPU with the next release check (2026-10-23)
// - scripts/ask.mjs runs ("Claude: …", "practice: …"): a model test stopped by restarting the server came
//   back on its own and reloaded a 62 GB model, leaving 800 MB of RAM free (2026-11-12)
export function resumable(agent) {
  const name = String(agent?.name || '');
  const ws = String(agent?.workspace || '');
  if (/^eval /.test(name) || /[\\/]workspaces[\\/]eval[\\/]/i.test(ws)) return false;
  if (/^(?:Claude|practice): /.test(name) && /[\\/]workspaces[\\/](?:claude|practice)(?:[\\/]|$)/i.test(ws)) return false;
  return true;
}
