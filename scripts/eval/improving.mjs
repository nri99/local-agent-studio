// Whether the running Agent Studio is in an improvement round (its init message's `improving`), for run.mjs to wait
// on: a round holds the model engine (2026-11-17). Resolves false when the server can't be asked.
import WebSocket from 'ws';
export function improvingNow(base, cookie, port = 4777) {
  return new Promise((resolve) => {
    const ws = new WebSocket(base.replace('http', 'ws'), { origin: `http://localhost:${port}`, headers: { cookie } });
    const t = setTimeout(() => { ws.close(); resolve(false); }, 15000);
    ws.on('message', (raw) => { let m; try { m = JSON.parse(raw); } catch { return; } if (m.type === 'init') { clearTimeout(t); ws.close(); resolve(!!m.improving); } });
    ws.on('error', () => { clearTimeout(t); resolve(false); });
  });
}
