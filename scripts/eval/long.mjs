// Replays long, open-ended tasks modeled on real sessions and reports how the agent coped:
// steps, tool errors, repeated calls, compactions, wall time and the final answer.
// Usage: node scripts/eval/long.mjs [--only id,id] [--label text]
// Needs data/initial-password.txt (or AGENT_STUDIO_PASSWORD) to sign in. Agents are kept for review.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const MODEL = opt('model', 'Qwen3.5-9B-IQ4_XS');
const ONLY = opt('only', '') ? opt('only').split(',') : null;
const LABEL = opt('label', 'long');
const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'settings.json'), 'utf8'));
const BASE = `http://127.0.0.1:${settings.port || 4777}`;
const TIMEOUT_MS = 75 * 60 * 1000;

// `baseline` is what the same request cost in the original session (before these improvements).
const TASKS = [
  {
    id: 'usaa-joint',
    role: 'general',
    messages: ["research how to make our two separate USAA accounts (mine and my wife's) into one joint account. Tell me the steps, what's required, and any limits, with sources."],
    baseline: 'Agent 5: 64 steps, 47 tool errors, 37 repeated calls, 17 compactions (usaa.com retried until blocked); user then had to say "try a different site" (71 more steps)',
  },
  {
    id: 'abq-car',
    role: 'researcher',
    workBudget: 30,
    messages: ["open a browser and click around until you find a cheap car rental at the Albuquerque airport (ABQ). Pick up Jan 23 at 4:20 PM, return Jan 26 at 8:40 AM. I'm 23, so include young-driver fees. Compare total prices and tell me the cheapest options with links."],
    baseline: 'Researcher: 80 steps (hit the limit), 9 tool errors, 40 repeated calls, 27 compactions, 34 min, no final answer; "keep pursuing the goal" added 80 more steps',
  },
  {
    id: 'coder-browser',
    role: 'coder',
    messages: ['find the latest AI model rumors on the web', 'use the browser to look at their websites specifically'],
    baseline: 'Coder: role had no browser tools; 55 steps, 40 compactions, 11 min for the second message',
  },
  {
    id: 'travel-deals',
    role: 'general',
    workBudget: 15,
    messages: ['figure out how to find the best travel deals all the time. anytime. they have to be steals'],
    baseline: 'Agent 7: stopped after 18 steps; the user typed "keep going" 3 times (nothing more happened)',
  },
  // Site recipes, lessons, search and desktop control (run with --only abq-car-2,flight,cve,desktop-read).
  {
    id: 'abq-car-2',
    role: 'researcher',
    learn: true, // in a normal workspace, so the agent saves lessons afterwards
    messages: ["Find the cheapest car rental at the Albuquerque airport (ABQ). Pick up Jan 23 at 4:20 PM, return Jan 26 at 8:40 AM. I'm 23, so include young-driver fees. Give me the 3 cheapest options with total price and links."],
    baseline: 'Same request before site recipes and lessons: 150 steps (limit), 70 min, prices only as a $34-44/day range',
  },
  {
    id: 'flight',
    role: 'general',
    messages: ['What is the cheapest round-trip flight from Springfield to Albuquerque, leaving Jan 23 and returning Jan 26? Give airline, times and price.'],
    baseline: '(new task)',
  },
  {
    id: 'cve',
    role: 'it',
    messages: ['Which versions of xz are affected by CVE-2024-3094, how severe is it, and what should I do? Cite official sources.'],
    baseline: '(new task; before SearXNG, this search came back as Wikipedia-only fallback results)',
  },
  {
    id: 'desktop-read',
    role: 'it',
    messages: ['Look at the File Explorer window that is open on my screen and tell me which files it shows, with their sizes.'],
    baseline: '(new capability: agents could not see Windows apps before)',
  },
  // File search, questions, saved tools and the fact check (run with --only my-lease,ask,save-tool,use-tool,prices).
  {
    id: 'my-lease',
    role: 'general',
    messages: ['What does my apartment lease say about pets or animals? Quote the relevant part and tell me which file it is in.'],
    baseline: '(new capability: agents could not search the user\'s own documents)',
  },
  {
    id: 'ask',
    role: 'office',
    answer: 'It is for an IT support technician job at a hospital in Springfield. Keep it to one page.',
    messages: ['Write a cover letter for the job I am applying to and save it as a Word document.'],
    baseline: '(new capability: agents guessed instead of asking)',
  },
  {
    id: 'save-tool',
    role: 'coder',
    messages: ['Write Python code that converts a list of Fahrenheit temperatures to Celsius (rounded to 1 decimal), test it, and save it as a reusable tool named f_to_c so other agents can use it.'],
    baseline: '(new capability)',
  },
  {
    id: 'use-tool',
    role: 'office',
    messages: ['Convert 98.6, 212, 32 and -40 degrees Fahrenheit to Celsius.'],
    baseline: '(should use the saved my_f_to_c tool)',
  },
  {
    id: 'prices',
    role: 'researcher',
    messages: ['What does a Raspberry Pi 5 with 8GB cost right now at the official Raspberry Pi site and at two US retailers? Give prices and links.'],
    baseline: '(fact check: every price and link must come from a page the agent read)',
  },
];

const password = process.env.AGENT_STUDIO_PASSWORD
  || fs.readFileSync(path.join(ROOT, 'data', 'initial-password.txt'), 'utf8').split('\n')[1].trim();
const login = await fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
if (!login.ok) throw new Error(`Login failed: ${login.status}`);
const cookie = login.headers.get('set-cookie').split(';')[0];

function runTask(task, workspace) {
  return new Promise((resolve) => {
    const ws = new WebSocket(BASE.replace('http', 'ws'), { origin: `http://localhost:${settings.port || 4777}`, headers: { cookie } });
    let id;
    let next = 0;
    let ran = false; // the agent started running since the last message was sent
    const t0 = Date.now();
    const sendNext = () => { ran = false; ws.send(JSON.stringify({ type: 'send', id, text: task.messages[next++] })); };
    const timer = setTimeout(() => { ws.send(JSON.stringify({ type: 'stop', id })); setTimeout(() => ws.send(JSON.stringify({ type: 'get_agent', id })), 3000); }, TIMEOUT_MS);
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.type === 'init') ws.send(JSON.stringify({ type: 'create_agent', role: task.role, name: `long ${task.id}`, model: MODEL, workspace, think: 'auto', autoApprove: true, vision: false }));
      if (m.type === 'agent_created' && !id) {
        id = m.id;
        if (task.workBudget) ws.send(JSON.stringify({ type: 'update_agent', id, patch: { workBudget: task.workBudget } }));
        setTimeout(sendNext, 500);
      }
      if (m.type === 'event_update' && m.agentId === id && m.event.type === 'tool' && m.event.status === 'awaiting_approval') {
        ws.send(JSON.stringify({ type: 'approve', id, eventId: m.event.id, decision: 'approve' }));
      }
      // ask_user questions get the task's scripted answer right away.
      if (m.type === 'event_add' && m.agentId === id && m.event.type === 'question') {
        ws.send(JSON.stringify({ type: 'answer_question', id, eventId: m.event.id, text: task.answer || 'Use your best judgment.' }));
      }
      if (m.type === 'agent_summary' && m.agent.id === id && m.agent.status === 'running') ran = true;
      if (m.type === 'agent_summary' && m.agent.id === id && ['idle', 'error'].includes(m.agent.status) && ran && !m.agent.pendingApprovals) {
        ran = false;
        if (next < task.messages.length) setTimeout(sendNext, 1000);
        // Finished unless it starts again (an answered question restarts it).
        else setTimeout(() => { if (!ran) ws.send(JSON.stringify({ type: 'get_agent', id })); }, 5000);
      }
      if (m.type === 'agent_full' && m.agent.id === id) {
        clearTimeout(timer);
        ws.close();
        resolve({ agent: m.agent, minutes: (Date.now() - t0) / 60000 });
      }
    });
  });
}

function metrics(agent) {
  const segs = [];
  let seg = null;
  for (const e of agent.events) {
    if (e.type === 'user') { seg = { task: e.content, steps: 0, tools: 0, errors: 0, sigs: {}, compactions: 0, notes: 0, notices: [], answer: '' }; segs.push(seg); continue; }
    if (!seg) continue;
    if (e.type === 'assistant') { seg.steps++; if (e.content?.trim()) seg.answer = e.content; }
    if (e.type === 'tool') {
      seg.tools++;
      if (e.status === 'error') seg.errors++;
      const k = `${e.name}${JSON.stringify(e.args)}`;
      seg.sigs[k] = (seg.sigs[k] || 0) + 1;
    }
    if (e.type === 'notice') {
      if (/^Compacted/.test(e.content)) { seg.compactions++; if (/progress notes/.test(e.content)) seg.notes++; } else seg.notices.push(e.content);
    }
    if (e.type === 'error') seg.notices.push(`ERROR: ${e.content}`);
  }
  return segs.map(({ sigs, ...s }) => ({ ...s, repeats: Object.values(sigs).reduce((n, c) => n + c - 1, 0) }));
}

const report = [];
for (const task of TASKS.filter((t) => !ONLY || ONLY.includes(t.id))) {
  const workspace = path.join(ROOT, 'workspaces', task.learn ? 'lesson-test' : 'eval', LABEL, task.id);
  fs.rmSync(workspace, { recursive: true, force: true });
  fs.mkdirSync(workspace, { recursive: true });
  const { agent, minutes } = await runTask(task, workspace);
  const segs = metrics(agent);
  report.push({ id: task.id, agentId: agent.id, minutes, baseline: task.baseline, segments: segs, files: fs.readdirSync(workspace) });
  console.log(`\n== ${task.id} (${minutes.toFixed(1)} min${task.workBudget ? `, work budget ${task.workBudget} min` : ''})`);
  console.log(`   before: ${task.baseline}`);
  for (const s of segs) {
    console.log(`   > ${s.task.slice(0, 70)}`);
    console.log(`     steps ${s.steps}  tools ${s.tools}  tool errors ${s.errors}  repeated calls ${s.repeats}  compactions ${s.compactions} (${s.notes} with notes)`);
    for (const n of s.notices.filter((x) => !/^Self-check: reviewing/.test(x))) console.log(`     notice: ${n.slice(0, 200)}`);
    console.log(`     answer: ${s.answer.replace(/\s+/g, ' ').slice(0, 600)}`);
  }
  if (report.at(-1).files.length) console.log(`   files: ${report.at(-1).files.join(', ')}`);
}
fs.mkdirSync(path.join(ROOT, 'data', 'eval'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data', 'eval', `${LABEL}-${Date.now()}.json`), JSON.stringify({ model: MODEL, report }, null, 2));
process.exit(0);
