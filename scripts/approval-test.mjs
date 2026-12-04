// The approval check fails closed (server/agent.js runTool): a tool whose approval check throws asks the user
// with an Approve button, even with auto-approve on, and doesn't run until approved. Before (found in a code
// review, 2026-11-08) the error became "no approval needed" and the action ran. Run: node scripts/approval-test.mjs
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Agent } from '../server/agent.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-'));
const hub = { broadcast() {}, save() {}, push() {}, agents: new Map() };

for (const autoApprove of [false, true]) {
  const a = new Agent(hub, { name: 'Approval test', workspace: ws, autoApprove });
  let ran = 0;
  a.allTools = () => ({ boom: { schema: { type: 'function', function: { name: 'boom', parameters: { type: 'object', properties: {} } } }, approval: () => { throw new Error('lookup broke'); }, run: async () => { ran++; return 'did it'; } } });
  const call = a.runTool({ function: { name: 'boom', arguments: {} } }, new AbortController().signal);
  await new Promise((r) => setTimeout(r, 200));
  const ev = a.events.findLast((e) => e.type === 'tool');
  check(`a throwing approval check asks the user${autoApprove ? ' (auto-approve on)' : ''}`, ev?.status === 'awaiting_approval' && /couldn't check whether this needs your OK/.test(ev.approvalReason || '') && ran === 0, `${ev?.status} ${ran}`);
  const resolve = a.pending.get(ev.id);
  resolve?.({ decision: 'deny' });
  const out = await call;
  check(`denied, it never runs${autoApprove ? ' (auto-approve on)' : ''}`, ran === 0 && out.failed === true);
}
// What lets an answer say something was booked or sent (claimsDone): only an approved action that ran. An
// approved calculation, or an approved click that failed, used to count too (code review, 2026-11-08).
{
  const a = new Agent(hub, { name: 'Approval count test', workspace: ws });
  a.approvedThisTurn = 0;
  const tool = (out) => ({ schema: { type: 'function', function: { name: 'x', parameters: { type: 'object', properties: {} } } }, approval: () => 'needs your OK', run: async () => out });
  a.allTools = () => ({ run_python: tool('42'), browser_click: tool('Error: No element with ref 9'), email: tool('Sent to test@example.com'), fill_form: tool('Filled 9 fields. Nothing was submitted.') });
  const approve = async (name, args = {}) => {
    const call = a.runTool({ function: { name, arguments: args } }, new AbortController().signal);
    for (let i = 0; i < 20 && !a.events.findLast((e) => e.type === 'tool' && e.status === 'awaiting_approval'); i++) await new Promise((r) => setTimeout(r, 50));
    const ev = a.events.findLast((e) => e.type === 'tool' && e.status === 'awaiting_approval');
    a.pending.get(ev.id)({ decision: 'approve' });
    return call;
  };
  await approve('run_python');
  check('an approved calculation doesn\'t count as a done action', a.approvedThisTurn === 0, a.approvedThisTurn);
  await approve('browser_click');
  check('an approved click that failed doesn\'t count', a.approvedThisTurn === 0, a.approvedThisTurn);
  await approve('email');
  check('an approved send that ran counts', a.approvedThisTurn === 1, a.approvedThisTurn);
  await approve('fill_form', { submit: false });
  check('an approved fill that submitted nothing does not count (Codex #4)', a.approvedThisTurn === 1, a.approvedThisTurn);
}
// A call past its time limit is stopped (its signal aborts), not just abandoned, and output it writes after
// that isn't added to the step (code review, 2026-11-08).
{
  const a = new Agent(hub, { name: 'Timeout test', workspace: ws });
  let stopped = false;
  let late = null;
  a.allTools = () => ({ browser_slow: { limitS: 1, schema: { type: 'function', function: { name: 'browser_slow', parameters: { type: 'object', properties: {} } } }, run: (args, { signal, onOutput }) => new Promise((resolve) => {
    signal.addEventListener('abort', () => { stopped = true; });
    late = () => onOutput('LATE OUTPUT');
    setTimeout(() => resolve('finished late'), 3000);
  }) } });
  const out = await a.runTool({ function: { name: 'browser_slow', arguments: {} } }, new AbortController().signal);
  late?.();
  await new Promise((r) => setTimeout(r, 300));
  const ev = a.events.findLast((e) => e.type === 'tool');
  check('a call past its limit is stopped (its signal aborts) and reported', stopped && out.failed && /was stopped/.test(out.text), out.text.slice(0, 120));
  check('output after the stop isn\'t added to the step', !/LATE OUTPUT/.test(ev?.output || ''));
}
// A browser step waiting for the user's control that passes its limit never acts once control comes back
// (Codex's review #3, 2026-11-08), and the stale signal is cleared afterwards.
{
  const a = new Agent(hub, { name: 'Browser stop test', workspace: ws });
  let acted = false;
  a.browser.userUntil = Date.now() + 2500;
  a.allTools = () => ({ browser_click: { limitS: 1, schema: { type: 'function', function: { name: 'browser_click', parameters: { type: 'object', properties: {} } } }, run: async () => { await a.browser.waitForUser(); acted = true; return 'clicked'; } } });
  const out = await a.runTool({ function: { name: 'browser_click', arguments: {} } }, new AbortController().signal);
  await new Promise((r) => setTimeout(r, 3500));
  check('a browser step stopped while waiting for the user never acts later', out.failed && !acted, `${out.text.slice(0, 80)} acted=${acted}`);
  check('the stopped step\'s signal is cleared once it settles', a.browser.callSignal == null);
}
// 2026-11-09: booking-hotel progressed from 0% to 57%; progress is not a stuck scroll.
// Use exact coordinates as well: a 500-screen page can move repeatedly while still showing 0%.
{
  const url = 'https://www.booking.com/hotel/x.html';
  const setup = () => {
    const a = new Agent(hub, { name: 'Scroll test', workspace: ws });
    a.browserRepeats = new Map(); a.pageActions = new Map();
    let y = 0, delta = 800;
    const snapshot = () => `URL: ${url}\nTitle: X\nPosition: scrolled ${Math.round(y / 7992)}% (page is 1000 screens tall)\nScroll: y=${y} height=800000 viewport=800\n`;
    a.allTools = () => Object.fromEntries(['browser_open', 'browser_read', 'browser_type', 'browser_scroll'].map(name => [name, { schema: { type: 'function', function: { name, parameters: { type: 'object', properties: {} } } }, run: async () => { if (name === 'browser_scroll') y += delta; if (name === 'browser_type') y = 0; return snapshot(); } }]));
    return { a, delta: (n) => { delta = n; }, userScroll: (n) => { y += n; }, run: (name = 'browser_scroll') => a.runTool({ function: { name, arguments: { direction: 'down' } } }, new AbortController().signal) };
  };
  const x = setup(); await x.run('browser_open');
  let refused = 0;
  for (let i = 0; i < 6; i++) if ((await x.run()).failed) refused++;
  check('booking-hotel: six moving scrolls all run', refused === 0);
  x.delta(0); const stalls = [];
  for (let i = 0; i < 4; i++) stalls.push((await x.run()).failed);
  check('three exact stationary scrolls stop the fourth', stalls.join() === 'false,false,false,true', stalls.join());
  const long = setup(); long.delta(100); await long.run('browser_open');
  const moved = [];
  for (let i = 0; i < 5; i++) moved.push(await long.run());
  check('review-2 #6: exact movement at the same rounded 0% never stalls', moved.every(r => !r.failed && /Position: scrolled 0%/.test(r.text)));
  const reset = setup(); await reset.run('browser_open'); reset.delta(0);
  await reset.run(); await reset.run(); reset.delta(100); await reset.run();
  check('progress clears direction and aggregate page stalls', reset.a.pageActions.get(url) === 0 && !reset.a.browserRepeats.has(`browser_scroll:down@${url}`));
  reset.delta(0); const again = [];
  for (let i = 0; i < 4; i++) again.push((await reset.run()).failed);
  check('review-2 #7: progress starts a fresh consecutive-stall sequence', again.join() === 'false,false,false,true', again.join());
  const up = setup(); await up.run('browser_open'); up.a.pageActions.set(url, 11); up.a.browserRepeats.set(`browser_scroll:up@${url}`, 2); await up.run();
  check('progress clears stale scroll directions and the near-limit page counter', up.a.pageActions.get(url) === 0 && !up.a.browserRepeats.has(`browser_scroll:up@${url}`));
  // 2026-11-09: the guard itself offers Take control; reading the user's progress must unblock it.
  const handoff = setup(); await handoff.run('browser_open'); handoff.delta(0);
  for (let i = 0; i < 3; i++) await handoff.run();
  check('handoff starts with the expected stationary-scroll refusal', (await handoff.run()).failed);
  handoff.userScroll(800); await handoff.run('browser_read');
  check('a read of user-made progress clears scroll and page stall counts', handoff.a.pageActions.get(url) === 0 && !handoff.a.browserRepeats.has(`browser_scroll:down@${url}`));
  handoff.delta(800);
  check('a task can scroll again after the user moved the page and returned control', !(await handoff.run()).failed);
  const filter = setup(); filter.userScroll(800); await filter.run('browser_open'); filter.delta(0);
  for (let i = 0; i < 3; i++) await filter.run();
  await filter.run('browser_type'); // A same-URL search/filter resets its listing to the top.
  check('same-URL filter progress also clears the old scroll stalls', filter.a.pageActions.get(url) === 0 && !filter.a.browserRepeats.has(`browser_scroll:down@${url}`));
  filter.delta(800);
  check('a same-URL filter can be followed by another scroll', !(await filter.run()).failed);
}
fs.rmSync(ws, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
