// 2026-11-09: stopped browser calls must not act after an awaited lookup or in a fallback.
// Synthetic locators/queues only: no real sites, model, credentials or user data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AgentBrowser } from '../server/browser.js';
import { Agent } from '../server/agent.js';
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` (${detail})` : ''}`); if (!ok) failed++; };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const stopped = async fn => { try { await fn(); return false; } catch (e) { return /stopped|abort/i.test(e.message); } };
const make = () => {
  const b = new AgentBrowser({ isolated: true });
  const c = new AbortController(); let actions = 0;
  const act = async () => { actions++; };
  const loc = { click: act, fill: act, press: act, selectOption: act, setInputFiles: act, scrollIntoViewIfNeeded: act, evaluate: async () => false };
  const page = { url: () => 'https://example.test/search', goto: act, goBack: act, evaluate: act, waitForTimeout: async () => {}, locator: () => ({ count: async () => 1, nth: () => loc }), keyboard: { press: act, type: act } };
  b.page = page; b.getPage = async () => page; b.resolveRef = async () => ({ loc });
  b.trackData = () => {}; b.settle = async () => {}; b.snapshot = async () => 'snapshot'; b.switchTo = async () => true;
  return { b, c, loc, page, actions: () => actions, run: fn => b.withCallSignal(c.signal, fn) };
};
for (const [name, fn] of [
  ['click', b => b.click(1)], ['type', b => b.type(1, 'hello', false)],
  ['upload', b => b.upload('synthetic.txt')], ['scroll', b => b.scroll('down')],
  ['back', b => b.back()], ['open', b => b.open('https://example.test/')],
]) {
  const x = make(); x.b.getPage = async () => { x.c.abort(); return x.page; };
  check(`${name}: abort during getPage prevents the action`, await stopped(() => x.run(() => fn(x.b))) && x.actions() === 0);
}
{
  const x = make(); x.b.resolveRef = async () => { x.c.abort(); return { loc: x.loc }; };
  check('click: abort during reference resolution prevents action and fallbacks', await stopped(() => x.run(() => x.b.click(1))) && x.actions() === 0);
}
{
  const x = make(); let reads = 0;
  x.loc.evaluate = async () => ++reads === 1 ? true : (x.c.abort(), [{ label: 'Yes', value: 'yes' }]);
  check('select: abort while finding the option prevents selectOption', await stopped(() => x.run(() => x.b.type(1, 'Yes', false))) && x.actions() === 0);
}
{
  const x = make(); let attempts = 0;
  x.loc.click = async () => { attempts++; x.c.abort(); throw new Error('covered'); };
  check('click: abort on a failed first click prevents consent and forced/script fallback', await stopped(() => x.run(() => x.b.click(1))) && attempts === 1 && x.actions() === 0);
}
{
  const x = make(); let attempts = 0;
  x.loc.fill = async () => { attempts++; x.c.abort(); throw new Error('read only'); };
  check('type: abort on failed fill prevents click and keyboard fallback', await stopped(() => x.run(() => x.b.type(1, 'hello', false))) && attempts === 1 && x.actions() === 0);
}
{
  const x = make(); let enters = 0, fallback = 0;
  x.loc.fill = async () => {};
  x.b.pickSuggestion = async () => '';
  x.loc.press = async () => { enters++; };
  x.b.settle = async () => { x.c.abort(); };
  x.loc.evaluate = async fn => { if (String(fn).includes('const form =')) fallback++; return false; };
  check('search: abort after Enter prevents the own-search-button fallback', await stopped(() => x.run(() => x.b.type(1, 'hello', true))) && enters === 1 && fallback === 0);
}
for (const [name, fn] of [['calendar', x => x.b.pickDate(x.loc, new Date(2027, 0, 23))], ['stepper', x => x.b.setStepper(x.loc, 2)]]) {
  const x = make(); x.c.abort();
  check(`${name}: an already stopped helper never acts`, await stopped(() => x.run(() => fn(x))) && x.actions() === 0);
}
{
  const x = make(); const gate = deferred(); const newer = new AbortController(); let olderSignal;
  const older = x.run(async () => { await gate.promise; olderSignal = x.b.callSignal; return stopped(() => x.b.click(1)); });
  x.c.abort();
  await x.b.withCallSignal(newer.signal, async () => { check('a newer async scope sees its own signal', x.b.callSignal === newer.signal); });
  gate.resolve();
  check('an older suspended scope retains its original aborted signal', await older && olderSignal === x.c.signal && x.actions() === 0);
  check('outside calls, the browser panel sees no stale task signal', x.b.callSignal == null);
}
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-stop-'));
const hub = { broadcast() {}, save() {}, push() {}, agents: new Map() };
const tool = (name, run) => ({ schema: { type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }, run });
const call = (a, name, signal = new AbortController().signal) => a.runTool({ function: { name, arguments: {} } }, signal);
try {
  {
    const a = new Agent(hub, { name: 'Queue test', workspace: ws }); const old = deferred(); let ran = 0;
    a.browserCall = old.promise;
    a.allTools = () => ({ browser_next: tool('browser_next', async () => { ran++; return 'done'; }) });
    const timer = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...args) => timer(fn, ms === 30000 ? 1 : ms, ...args);
    let out;
    try { out = await call(a, 'browser_next'); } finally { globalThis.setTimeout = timer; }
    let settled = false; a.browserCall.then(() => { settled = true; }); await Promise.resolve();
    check('an unsettled predecessor refuses the next call instead of the 30 s escape', out.failed && /previous browser call has not settled/.test(out.text) && ran === 0);
    check('a refused queue entry cannot release its still-running predecessor', !settled);
    old.resolve(); await a.browserCall;
    check('a new action may run once the old browser call has settled', !(await call(a, 'browser_next')).failed && ran === 1);
  }
  {
    const a = new Agent(hub, { name: 'Concurrent queue test', workspace: ws }); const first = deferred(); const old = deferred(); const order = [];
    a.browserCall = old.promise;
    a.allTools = () => ({ browser_one: tool('browser_one', async () => { order.push('one'); await first.promise; return 'one'; }), browser_two: tool('browser_two', async () => { order.push('two'); return 'two'; }) });
    const one = call(a, 'browser_one'), two = call(a, 'browser_two'); old.resolve();
    for (let i = 0; i < 20 && !order.length; i++) await new Promise(r => setTimeout(r, 5));
    check('simultaneous waiters reserve their order before awaiting the predecessor', order.join() === 'one');
    first.resolve(); await Promise.all([one, two]);
    check('the second waiter runs only after the first settles', order.join() === 'one,two');
  }
} finally { fs.rmSync(ws, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
