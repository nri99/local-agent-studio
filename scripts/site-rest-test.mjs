// When a site is rested after failing (tools.js guardSite): empty pages alone take three, other failures two.
// MDN's search (built by scripts) read empty twice, and its front page and every article were then refused
// for 20 minutes (b-mdn, browse-n1, 2026-11-06). Run: node scripts/site-rest-test.mjs
import { createTools } from '../server/tools.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` (${detail})` : ''}`); if (!ok) failed++; };

const opened = [];
const browser = { page: null, open: async (url) => { opened.push(url); throw new Error(`${new URL(url).hostname}: the page is nearly empty (likely a bot check or a page that needs a real browser). This site blocks automated access.`); } };
const tools = createTools({ workspace: process.cwd(), messages: [], currentRequest: () => 'Open developer.mozilla.org and find Array.prototype.flat', browser, recordFileChange: () => {}, setPlan: () => {} });
const open = (url) => tools.browser_open.run({ url }).then((r) => `OK ${r}`, (e) => `ERR ${e.message}`);
const r1 = await open('https://developer.mozilla.org/en-US/search?q=Array+flat');
const r2 = await open('https://developer.mozilla.org/en-US/search?q=flat');
const r3 = await open('https://developer.mozilla.org/en-US/');
check('two empty pages: the site is still tried (its front page opens)', opened.length === 3 && !/has failed 2 times/.test(r3), `${opened.length} opened; ${r3.slice(0, 120)}`);
const r4 = await open('https://developer.mozilla.org/en-US/docs/Web');
check('after three empty pages it rests', opened.length === 3 && /failed/.test(r4), `${opened.length} opened; ${r4.slice(0, 120)}`);

// Two failures that aren't empty pages still rest a site at once.
const opened2 = [];
const b2 = { page: null, open: async (url) => { opened2.push(url); throw new Error('net::ERR_CONNECTION_RESET at ' + url); } };
const t2 = createTools({ workspace: process.cwd(), messages: [], currentRequest: () => 'Open example.org', browser: b2, recordFileChange: () => {}, setPlan: () => {} });
const o2 = (url) => t2.browser_open.run({ url }).then((r) => `OK ${r}`, (e) => `ERR ${e.message}`);
await o2('https://broken.example.org/a'); await o2('https://broken.example.org/b');
const r5 = await o2('https://broken.example.org/c');
check('two other failures rest the site', opened2.length === 2 && /failed/.test(r5), `${opened2.length} opened; ${r5.slice(0, 120)}`);
console.log(r1.slice(0, 0) + r2.slice(0, 0) + (failed ? `\n${failed} check(s) failed` : '\nall checks passed'));
process.exit(failed ? 1 : 0);
