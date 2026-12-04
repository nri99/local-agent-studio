// The agent header on a phone (2026-11-20, the owner: does the delete and the model picker in chat work?): the real
// page with a stand-in server. The controls are behind the agent's Settings button; picking a model sends it; status
// updates while an agent works don't rebuild the picker (that can close it on a phone; the old code rebuilt it 4 times
// in 0.6 s); Delete takes two taps and removes the agent.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const { chromium, devices } = createRequire(import.meta.url)('playwright');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
{
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  await ctx.route('https://agent.example.test/**', (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/vendor/marked.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: 'export const marked = { parse: (s) => String(s), use() {}, setOptions() {} };' });
    if (p === '/vendor/purify.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: 'export default { sanitize: (s) => String(s), addHook() {} };' });
    const file = path.join(PUB, p === '/' ? 'index.html' : p);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
  });
  await ctx.addInitScript(() => {
    window.__sent = [];
    const models = [{ name: 'Qwen3.5-9B-IQ4_XS', tools: true, thinking: true, source: 'file' }, { name: 'cloud:chatgpt/gpt-6.2-sol', tools: true, source: 'cloud', provider: 'ChatGPT', label: 'GPT-6.2-Sol' }];
    const agent = { updatedAt: Date.now(), createdAt: Date.now(), id: 'a1', name: 'Travel Deal Agent', model: 'Qwen3.5-9B-IQ4_XS', role: 'general', status: 'running', workspace: 'C:\\ws', events: [], plan: [], files: [] };
    window.__agent = agent;
    class FakeWS {
      constructor() { window.__ws = this; this.readyState = 1; setTimeout(() => { this.onopen?.({}); this._recv({ type: 'init', agents: [agent], models, roles: [{ id: 'general', name: 'General' }], settings: {} }); this._recv({ type: 'agent_full', agent }); }, 50); }
      _recv(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
      send(raw) {
        const m = JSON.parse(raw); window.__sent.push(m);
        if (m.type === 'update_agent') { Object.assign(agent, m.patch); setTimeout(() => this._recv({ type: 'agent_summary', agent: { ...agent } }), 30); }
        if (m.type === 'delete_agent') setTimeout(() => this._recv({ type: 'agent_removed', id: m.id }), 30);
        if (m.type === 'get_agent' || m.type === 'select') setTimeout(() => this._recv({ type: 'agent_full', agent }), 10);
      }
      close() {}
    }
    window.WebSocket = FakeWS;
    window.fetch = async () => ({ status: 200, headers: { get: () => 'v1' }, json: async () => ({}) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://agent.example.test/', { waitUntil: 'load' });
  await page.waitForTimeout(600);
  await page.click('.agent-item');
  await page.waitForTimeout(400);
  const out = {};
  out.headerVisible = { model: await page.isVisible('#agent-model'), del: await page.isVisible('#agent-delete'), clear: await page.isVisible('#agent-clear') };
  out.modelBefore = await page.inputValue('#agent-model').catch((e) => e.message);
  await page.click('#m-settings');
  await page.waitForTimeout(300);
  out.afterSettingsTap = { model: await page.isVisible('#agent-model'), del: await page.isVisible('#agent-delete'), clear: await page.isVisible('#agent-clear') };
  // 1) Plain pick.
  await page.selectOption('#agent-model', 'cloud:chatgpt/gpt-6.2-sol').catch((e) => (out.pickError = e.message));
  await page.waitForTimeout(200);
  out.sentAfterPick = await page.evaluate(() => window.__sent.filter((m) => m.type === 'update_agent').map((m) => m.patch));
  out.modelAfterPick = await page.inputValue('#agent-model');
  // 2) Status updates every 150 ms while the picker is focused (a phone's open picker): does the choice survive?
  await page.selectOption('#agent-model', 'Qwen3.5-9B-IQ4_XS');
  await page.waitForTimeout(100);
  await page.evaluate(() => { window.__spam = setInterval(() => window.__ws._recv({ type: 'agent_summary', agent: { ...window.__agent, activity: `step ${Date.now()}` } }), 150); });
  await page.focus('#agent-model');
  await page.waitForTimeout(400);
  out.focusedAfterUpdates = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  out.rebuildsDuringUpdates = await page.evaluate(() => new Promise((res) => { let n = 0; const o = new MutationObserver((m) => { n += m.length; }); o.observe(document.getElementById('agent-model'), { childList: true }); setTimeout(() => { o.disconnect(); res(n); }, 600); }));
  await page.evaluate(() => clearInterval(window.__spam));
  // 3) Delete: first tap arms, second deletes.
  await page.click('#agent-delete');
  out.deleteText1 = await page.textContent('#agent-delete');
  await page.click('#agent-delete');
  await page.waitForTimeout(200);
  out.deleteSent = await page.evaluate(() => window.__sent.filter((m) => m.type === 'delete_agent'));
  out.agentStillListed = await page.evaluate(() => !!document.querySelector('.agent-item'));
  out.errors = errors;
  await browser.close();
  check('on a phone the model picker, Clear and Delete are behind Settings', !out.headerVisible.model && out.afterSettingsTap.model && out.afterSettingsTap.del && out.afterSettingsTap.clear, JSON.stringify(out.afterSettingsTap));
  check('picking a model sends it and the picker shows it', JSON.stringify(out.sentAfterPick) === JSON.stringify([{ model: 'cloud:chatgpt/gpt-6.2-sol' }]) && out.modelAfterPick === 'cloud:chatgpt/gpt-6.2-sol', JSON.stringify(out));
  check('status updates while working do not rebuild the picker, and it keeps focus', out.rebuildsDuringUpdates === 0 && out.focusedAfterUpdates === 'agent-model', `rebuilds ${out.rebuildsDuringUpdates}`);
  check('Delete: the first tap asks again, the second deletes and the agent leaves the list', out.deleteText1 === 'Click again to delete' && out.deleteSent.length === 1 && !out.agentStillListed);
  check('no page errors', !out.errors.length, out.errors.join('; '));
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
