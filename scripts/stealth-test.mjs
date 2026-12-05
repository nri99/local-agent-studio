// Stealth (server/browser.js withStealth): the windowless Chrome the agents use shows a page what an
// everyday Chrome does. Real Chrome, a local page, no internet. Run: node scripts/stealth-test.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { withStealth } from '../server/browser.js';

const cwdLog = path.join(process.cwd(), 'debug.log');
const hadCwdLog = fs.existsSync(cwdLog);

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };

// Bot checks stealth can't pass go to the user (agent.js botCheckHandoff). The errors are real ones
// from lesson runs (2026-10-29).
{
  const { Agent } = await import('../server/agent.js');
  const YELP = 'www.yelp.com: the page is nearly empty (likely a bot check or a page that needs a real browser). From fetch_url: open it with browser_open instead.';
  const OPENTABLE = 'www.opentable.com: the site shows a bot check ("Access Denied"). This site blocks automated access. The page stays open in your browser.';
  const asked = [];
  const agent = (props = {}) => Object.assign(Object.create(Agent.prototype), { name: 'Research', workspace: 'C:/Users/me/Documents', events: [], askUser(q, o, extra) { asked.push({ q, ...extra }); this.pendingQuestion = 'q1'; } }, props);
  const a = agent();
  const note = a.botCheckHandoff('browser_open', { url: 'https://www.opentable.com/s?term=italian' }, OPENTABLE);
  check('a bot check: the user is asked, with the site, what it showed and the page to open', asked.length === 1 && asked[0].check && asked[0].signIn === 'opentable.com' && /\("Access Denied"\)/.test(asked[0].q) && asked[0].signInUrl === 'https://www.opentable.com/s?term=italian' && /user was asked/.test(note));
  check('not again while that question waits', a.botCheckHandoff('fetch_url', { url: 'https://www.yelp.com/search' }, YELP) === '' && asked.length === 1);
  a.pendingQuestion = null;
  check('the same site isn\'t asked about twice in a task', a.botCheckHandoff('browser_open', { url: 'https://www.opentable.com/r/x' }, OPENTABLE) === '' && asked.length === 1);
  a.botCheckHandoff('fetch_url', { url: 'https://www.yelp.com/search' }, YELP); a.pendingQuestion = null;
  check('a nearly empty page from fetch_url counts; at most two a task', asked.length === 2 && asked[1].signIn === 'yelp.com' && a.botCheckHandoff('fetch_url', { url: 'https://www.indeed.com/jobs' }, YELP.replace('yelp', 'indeed')) === '' && asked.length === 2);
  check('other errors, other tools: no question', agent().botCheckHandoff('browser_open', { url: 'https://x.com' }, 'net::ERR_NAME_NOT_RESOLVED') === '' && agent().botCheckHandoff('web_search', { url: 'https://x.com' }, YELP) === '' && asked.length === 2);
  check('nobody to ask (lessons, practice, helpers): no question', agent({ name: 'eval: l21', workspace: 'C:/a/workspaces/eval/x' }).botCheckHandoff('browser_open', { url: 'https://www.yelp.com/' }, YELP) === ''
    && agent({ parentId: 'p' }).botCheckHandoff('browser_open', { url: 'https://www.yelp.com/' }, YELP) === '' && asked.length === 2);
}

// The headers each request arrives with, as a site sees them.
let headers = {};
const server = http.createServer((req, res) => { headers = req.headers; res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>t</title><p>hi</p>'); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

// What bot checks look at (the same tells sannysoft.com and creepjs list).
const tells = () => (async () => {
  const gl = document.createElement('canvas').getContext('webgl');
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const perm = await navigator.permissions.query({ name: 'notifications' });
  return {
    webdriver: navigator.webdriver,
    brands: (navigator.userAgentData?.brands || []).map((b) => b.brand).join(', '),
    fullBrands: ((await navigator.userAgentData?.getHighEntropyValues(['fullVersionList']))?.fullVersionList || []).map((b) => b.brand).join(', '),
    chrome: !!window.chrome,
    languages: navigator.languages.join(','),
    permsAgree: !(Notification.permission === 'denied' && perm.state === 'prompt'),
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '',
    ua: navigator.userAgent,
  };
})();

let browser;
try {
  // Playwright's bundled browser, as the agents' "shell" kind launches it: the most tells to hide.
  browser = await chromium.launch({ headless: true });
  const probe = await browser.newPage();
  const userAgent = (await probe.evaluate(() => navigator.userAgent)).replace('HeadlessChrome', 'Chrome');
  await probe.goto(url);
  const before = await probe.evaluate(tells);
  const beforeHeader = String(headers['sec-ch-ua'] || '');
  await probe.close();
  // Proves the test can see the tells at all: without the fixes, headless Chrome gives itself away.
  check('without stealth, headless Chrome gives itself away', /Headless/.test(`${before.brands} ${beforeHeader} ${before.ua}`) || /SwiftShader/i.test(before.renderer) || !before.chrome, `${before.brands}; ${before.renderer}`);

  const ctx = await withStealth(await browser.newContext({ userAgent, locale: 'en-US' }), userAgent);
  const page = await ctx.newPage();
  await page.goto(url);
  const after = await page.evaluate(tells);
  check('navigator.webdriver is false', after.webdriver === false);
  check('no "HeadlessChrome" brand in the page', !/Headless/.test(after.brands) && !/Headless/.test(after.fullBrands), after.brands);
  check('no "HeadlessChrome" in the user agent or the sec-ch-ua header', !/Headless/.test(after.ua) && !/Headless/.test(String(headers['sec-ch-ua'] || '')) && !/Headless/.test(String(headers['user-agent'])), String(headers['sec-ch-ua']));
  check('window.chrome is there', after.chrome);
  check('languages are set', /^en-US/.test(after.languages), after.languages);
  check('the notifications permission agrees with itself', after.permsAgree);
  check('the graphics renderer is not the software one', !/SwiftShader/i.test(after.renderer), after.renderer);
  // The page still works: the fixes must not break what the agent reads.
  check('the page still reads normally', (await page.textContent('p')) === 'hi' && (await page.title()) === 't');
} finally {
  await browser?.close();
  server.close();
}

// The Agent profile browser started for real (startRealBrowser) and the warm-up retry (warmUp), against a
// local site that scores behavior the way Akamai and DataDome do: its page shows "Access Denied" unless the
// visitor came by the home page and moved the mouse there (a cookie its script sets).
// Bot checks told apart from working pages, on real text: NHTSA's recall lookup (saved 2026-10-30) carries
// Google's "protected by reCAPTCHA" notice and was counted as blocked 13 times; DuckDuckGo's real challenge
// page wasn't counted at all; the block messages are the ones the stealth benchmark recorded that day.
{
  const { detectBlock } = await import('../server/browser.js');
  const fs = await import('node:fs');
  const [title, ...lines] = fs.readFileSync(new URL('./fixtures/text-nhtsa-recalls.txt', import.meta.url), 'utf8').split('\n');
  check('a working page with a "protected by reCAPTCHA" notice is not a block', detectBlock(title, lines.join('\n')) === null && /protected by reCAPTCHA/.test(lines.join('\n')));
  const ddg = fs.readFileSync(new URL('./fixtures/ddg-captcha.html', import.meta.url), 'utf8').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  check('DuckDuckGo\'s real challenge page is a block', !!detectBlock('DuckDuckGo', ddg));
  check('the recorded blocks still are: Access Denied, Just a moment..., Press & Hold', ['Access Denied', 'Just a moment...', 'Press & Hold'].every((t) => detectBlock(t, 'x'.repeat(200))));
  // The block memory (sites.js knownBlock), with NHTSA's real entry from that day: seen with the old rules,
  // so it's tried again; the same block seen with today's rules is trusted for a day.
  const { knownBlock, BLOCK_RULES } = await import('../server/sites.js');
  const seen = { at: Date.now() - 2 * 3600000, reason: 'www.nhtsa.gov: the site shows a bot check ("CAPTCHA"). This site blocks automated access. The page stays open in your browser: if a person c' };
  check('a block remembered from older rules is tried again', knownBlock('nhtsa.gov', { 'nhtsa.gov': seen }) === null);
  check('one seen with the current rules is trusted, for a day', !!knownBlock('nhtsa.gov', { 'nhtsa.gov': { ...seen, rules: BLOCK_RULES } }) && knownBlock('nhtsa.gov', { 'nhtsa.gov': { ...seen, at: Date.now() - 25 * 3600000, rules: BLOCK_RULES } }) === null);
}

{
  const { detectBlock, startRealBrowser, warmUp } = await import('../server/browser.js');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const site = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    if (req.url === '/') return res.end('<!doctype html><title>Home</title><p>home</p><script>addEventListener("mousemove", () => { document.cookie = "human=1; path=/"; }, { once: true });</script>');
    if (!/human=1/.test(req.headers.cookie || '')) return res.end('<!doctype html><title>Access Denied</title><p>Access Denied. Reference #18.</p>');
    res.end('<!doctype html><title>Results</title><p>12 results for plumbers</p>');
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${site.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'real-browser-test-'));
  const browserSrc = fs.readFileSync(new URL('../server/browser.js', import.meta.url), 'utf8');
  check('browser.js redirects CHROME_LOG_FILE to temp/profile instead of repo root',
    /process\.env\.CHROME_LOG_FILE\s*\|\|=/.test(browserSrc)
    && /cwd:\s*dir[\s\S]{0,120}CHROME_LOG_FILE:\s*path\.join\(dir,\s*'chrome-debug\.log'\)/.test(browserSrc));
  let ctx;
  const exitListeners = process.listenerCount('exit');
  try {
    ctx = await startRealBrowser(chromium.executablePath(), dir, ['--window-position=-2400,-2400', '--window-size=1280,880', '--no-first-run', '--no-default-browser-check']);
    check('a running browser is ended with the server (one exit listener)', process.listenerCount('exit') === exitListeners + 1);
    const page = await ctx.newPage();
    await page.goto(`${base}/`);
    check('started for real: navigator.webdriver is off in the browser itself (no stealth script added)', (await page.evaluate(() => navigator.webdriver)) === false);
    await page.goto(`${base}/search`);
    check('the behavior-scored page blocks a direct visit', !!detectBlock(await page.title(), await page.textContent('body')));
    check('the warm-up try gets in', await warmUp(page, `${base}/search`) && (await page.textContent('p')) === '12 results for plumbers');
    check('only once per site', (await warmUp(page, `${base}/other`)) === false);
    const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
    await ctx.close();
    ctx = null;
    check('closing it removes its exit listener (they piled up, one per start)', process.listenerCount('exit') === exitListeners);
    await new Promise((r) => setTimeout(r, 1500));
    check('closing it ends the browser', !(await fetch(`http://127.0.0.1:${port}/json/version`).then(() => true, () => false)));
    check('browser tests do not create debug.log in process.cwd()', hadCwdLog || !fs.existsSync(cwdLog));
  } finally {
    await ctx?.close();
    site.close();
    setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 500);
  }
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
