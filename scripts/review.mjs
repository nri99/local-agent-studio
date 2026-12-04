// The review queue: lessons agents proposed and playbook changes the improver queued. Nothing in it is
// used until approved. Usage (with Agent Studio running):
//   node scripts/review.mjs                          list everything waiting
//   node scripts/review.mjs approve lesson <id> ["corrected text"]
//   node scripts/review.mjs reject lesson <id>
//   node scripts/review.mjs approve playbook <id> ["corrected text"] | reject playbook <id>
//   node scripts/review.mjs approve recipe <id> ["Site: what the page shows"] | reject recipe <id>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'settings.json'), 'utf8'));
const BASE = `http://127.0.0.1:${settings.port || 4777}`;
const password = process.env.AGENT_STUDIO_PASSWORD || fs.readFileSync(path.join(ROOT, 'data', 'initial-password.txt'), 'utf8').split('\n')[1].trim();
const login = await fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
if (!login.ok) throw new Error(`Login failed: ${login.status}`);
const ws = new WebSocket(BASE.replace('http', 'ws'), { origin: `http://localhost:${settings.port || 4777}`, headers: { cookie: login.headers.get('set-cookie').split(';')[0] } });
const [cmd, kind, id, text] = process.argv.slice(2);
ws.on('message', (raw) => {
  const m = JSON.parse(raw);
  if (m.type === 'init') ws.send(JSON.stringify(cmd ? { type: 'review_decide', kind, id, decision: cmd, text } : { type: 'review_list' }));
  if (m.type === 'review') {
    console.log(`${m.lessons.length} candidate lessons:`);
    for (const l of m.lessons) console.log(`- lesson ${l.id} [${l.scope}] ${l.date}: ${l.text}\n    from: ${l.source}`);
    const recipes = m.queue.filter((q) => q.type === 'recipe');
    console.log(`\n${recipes.length} site recipes agents found (run node scripts/sitecheck.mjs to test them first):`);
    for (const q of recipes) console.log(`- recipe ${q.id} [${q.kind}] ${q.host} (${q.date})${q.personal ? ' PERSONAL WORDS IN TEMPLATE' : ''}\n    for: ${q.request}\n    template: ${q.template}\n    check: ${q.check ? `${q.check.ok ? 'works' : `fails: ${q.check.note}`} (${q.check.at})` : 'not run yet'}\n    text: ${q.text}`);
    m.queue = m.queue.filter((q) => q.type !== 'recipe');
    console.log(`\n${m.queue.length} queued playbook changes:`);
    for (const q of m.queue) console.log(`- playbook ${q.id} ${q.name} (${q.date})\n    for: ${q.request}\n    problems: ${(q.problems || []).join(' / ')}\n${q.text.split('\n').map((l) => `    | ${l}`).join('\n')}`);
    process.exit(0);
  }
  if (m.type === 'review_done') { console.log(m.error ? `Error: ${m.error}` : `${m.decision === 'approve' ? 'Approved' : 'Rejected'} ${m.kind} ${m.id}`); process.exit(m.error ? 1 : 0); }
});
setTimeout(() => { console.log('No reply from Agent Studio.'); process.exit(1); }, 15000);
