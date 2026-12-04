// Ad/tracker blocking in agent browsers (browser.js withStealth): a real Chromium page loads a local page that
// asks for a tracker script and a normal script; the tracker must be blocked, the normal one must load.
import http from 'node:http';
import { chromium } from 'playwright';
import { withStealth, AD_DOMAINS } from '../server/browser.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const server = http.createServer((req, res) => {
  if (req.url === '/ok.js') return res.end('window.okLoaded = true;');
  res.setHeader('content-type', 'text/html');
  res.end('<script src="https://www.google-analytics.com/analytics.js"></script><script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script><script src="/ok.js"></script><p>hello</p>');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await chromium.launch({ headless: true });
try {
  const ctx = await withStealth(await browser.newContext());
  const page = await ctx.newPage();
  const blocked = [];
  page.on('requestfailed', (r) => { if (/BLOCKED_BY_CLIENT/.test(r.failure()?.errorText || '')) blocked.push(new URL(r.url()).hostname); });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.waitForTimeout(300);
  check('a tracker (google-analytics.com) is blocked', blocked.includes('www.google-analytics.com'), JSON.stringify(blocked));
  check('a subdomain of an ad network (securepubads.g.doubleclick.net) is blocked', blocked.includes('securepubads.g.doubleclick.net'), JSON.stringify(blocked));
  check('the page and its own script still load', (await page.evaluate(() => window.okLoaded)) === true && (await page.textContent('p')) === 'hello');
  const popup = await ctx.newPage();
  const popBlocked = [];
  popup.on('requestfailed', (r) => { if (/BLOCKED_BY_CLIENT/.test(r.failure()?.errorText || '')) popBlocked.push(r.url()); });
  await popup.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  check('pages opened later get it too', popBlocked.length >= 2, JSON.stringify(popBlocked));
  check('app-link redirectors and fraud checks are not blocked', !AD_DOMAINS.some((d) => /branch\.io|adjust\.com|appsflyer|fpjs|fingerprint/.test(d)));
} finally { await browser.close(); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
