// server/tape.js: a lesson's lookups are recorded once and replayed after, so reruns are fast and see the same pages.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { withTape, tapeKey, tapeConfig } from '../server/tape.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'tape-'));
try {
  let live = 0, writes = 0;
  const tools = {
    fetch_url: { schema: {}, run: async ({ url }) => { live++; if (url.includes('404')) throw new Error('HTTP 404'); return `page ${url} #${live}`; } },
    write_file: { schema: {}, run: async () => { writes++; return 'written'; } },
    browser_click: { schema: {}, run: async () => { live++; return 'clicked'; } },
  };
  check('no .tape.json: tools are returned unchanged', withTape(tools, ws) === tools && tapeConfig(ws) === null);
  const file = path.join(ws, 'tapes', 'l1.json');
  fs.writeFileSync(path.join(ws, '.tape.json'), JSON.stringify({ file }));
  const a = withTape(tools, ws);
  const r1 = await a.fetch_url.run({ url: 'https://x.test/a' });
  const r2 = await a.fetch_url.run({ url: 'https://x.test/a' });
  check('first lookup runs live, the repeat is replayed', r1 === 'page https://x.test/a #1' && r2 === r1 && live === 1, `${r1} | ${r2} | live=${live}`);
  const b = withTape(tools, ws);
  const r3 = await b.fetch_url.run({ url: '  https://X.test/a ' });
  check('a new run replays from the saved tape (spacing and case ignored)', r3 === r1 && live === 1, `${r3} live=${live}`);
  check('hits and misses are counted', b.__tape.hits === 1 && b.__tape.misses === 0 && a.__tape.misses === 1);
  check('the counter is not listed as a tool', !Object.keys(b).includes('__tape') && Object.keys(b).length === Object.keys(tools).length);
  let e1 = '', e2 = '';
  try { await b.fetch_url.run({ url: 'https://x.test/404' }); } catch (e) { e1 = e.message; }
  try { await withTape(tools, ws).fetch_url.run({ url: 'https://x.test/404' }); } catch (e) { e2 = e.message; }
  check('a failed lookup is replayed as the same failure', e1 === 'HTTP 404' && e2 === 'HTTP 404' && live === 2, `live=${live}`);
  const ac = new AbortController(); ac.abort();
  const stop = { fetch_url: { schema: {}, run: async () => { throw Object.assign(new Error('Stopped'), { name: 'AbortError' }); } } };
  try { await withTape(stop, ws).fetch_url.run({ url: 'https://x.test/stopped' }, { signal: ac.signal }); } catch {}
  check('a stopped call is not recorded', !Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))).includes(tapeKey('fetch_url', { url: 'https://x.test/stopped' })));
  await b.browser_click.run({}); await b.browser_click.run({}); await b.write_file.run({});
  check('browser actions and file writes are never taped', live === 4 && writes === 1, `live=${live}`);
  check('different arguments are different entries', tapeKey('fetch_url', { url: 'a', find: 'x' }) !== tapeKey('fetch_url', { url: 'a' }) && tapeKey('fetch_url', { find: 'x', url: 'a' }) === tapeKey('fetch_url', { url: 'a', find: 'x' }));
} finally { fs.rmSync(ws, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
