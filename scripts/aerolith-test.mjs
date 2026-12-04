// server/aerolith.js: Aerolith as an optional page reader, with a fake Aerolith (no real browser). Off unless the
// setting and a token are present; any failure, short page or bot wall returns null so the built-in browser reads.
import { aerolithConfig, aerolithRead, resetAerolithHealth } from '../server/aerolith.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const token = 't'.repeat(40);
const env = { AEROLITH_AGENT_TOKEN: token };
const on = { browserEngine: 'aerolith' };
const article = 'Springfield sunrise and sunset times. '.repeat(20);
const fake = (pages, calls = []) => async (url, opts) => {
  const path = new URL(url).pathname;
  calls.push({ path, auth: opts.headers.authorization, host: new URL(url).host });
  const json = path === '/health' ? { success: true, data: { status: 'ok' } }
    : path === '/navigate' ? { success: true, data: { navigated: true } }
    : path === '/wait_for_idle' ? { success: true, data: {} }
    : path === '/markdown' ? { success: true, data: pages.markdown } : { success: false, error: 'unknown' };
  return { ok: true, status: 200, json: async () => json };
};

check('off by default', !aerolithConfig({}, env).on);
check('off without a token, even when chosen', !aerolithConfig(on, {}).on);
check('on with the setting and a token', aerolithConfig(on, env).on);

resetAerolithHealth();
const calls = [];
const page = await aerolithRead('https://example.org/sun', on, { env, fetchImpl: fake({ markdown: { url: 'https://example.org/sun', title: 'Sun times', markdown: article } }, calls) });
check('a page is read as url, title and text', page?.title === 'Sun times' && page.text.startsWith('Springfield sunrise'), JSON.stringify(page)?.slice(0, 120));
check('it only talks to Aerolith on 127.0.0.1 with the bearer token', calls.every((c) => c.host === '127.0.0.1:8765' && c.auth === `Bearer ${token}`));
check('it navigates, waits for the page, then reads markdown', calls.map((c) => c.path).filter((p) => p !== '/health').join(',') === '/navigate,/wait_for_idle,/markdown');

resetAerolithHealth();
check('a bot wall is handed back to the built-in browser', (await aerolithRead('https://x.org', on, { env, fetchImpl: fake({ markdown: { markdown: 'Verify you are human. Press and hold. ' + article } }) })) === null);
resetAerolithHealth();
check('a near-empty page is handed back', (await aerolithRead('https://x.org', on, { env, fetchImpl: fake({ markdown: { markdown: 'Loading…' } }) })) === null);
resetAerolithHealth();
check('Aerolith not running is handed back', (await aerolithRead('https://x.org', on, { env, fetchImpl: async () => { throw new Error('ECONNREFUSED'); } })) === null);
check('local pages are never sent to Aerolith', (await aerolithRead('http://127.0.0.1:5555/article', on, { env, fetchImpl: async () => { throw new Error('should not be called'); } })) === null);
check('turned off: Aerolith is never called', (await aerolithRead('https://x.org', {}, { env, fetchImpl: async () => { throw new Error('should not be called'); } })) === null);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
