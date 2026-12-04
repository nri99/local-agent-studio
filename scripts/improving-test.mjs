// scripts/eval/improving.mjs and improver.js improverRunning: the benchmark runner can tell an improvement round holds
// the engine (2026-11-17: a coder benchmark stalled under the nightly round). A local fake server sends the init message.
import { WebSocketServer } from 'ws';
import { improvingNow } from './eval/improving.mjs';
import { improverRunning } from '../server/improver.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('no round is running in a fresh process', improverRunning() === false);
const serve = (improving) => new Promise((resolve) => {
  const wss = new WebSocketServer({ port: 0 }, () => resolve(wss));
  wss.on('connection', (ws) => ws.send(JSON.stringify({ type: 'init', serverCode: 'x', improving })));
});
for (const state of [true, false]) {
  const wss = await serve(state);
  const port = wss.address().port;
  check(`a server that says improving: ${state} is read as ${state}`, (await improvingNow(`http://127.0.0.1:${port}`, 'c=1', port)) === state);
  await new Promise((r) => wss.close(r));
}
check('a server that cannot be reached counts as not improving', (await improvingNow('http://127.0.0.1:1', 'c=1', 1)) === false);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
