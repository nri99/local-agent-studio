// An approval that shortens what will be sent says how much isn't shown, so text past the preview can't go out
// unseen (2026-11-17: email send showed 1500 characters of a body that was sent whole).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { previewOf, createTools } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('short text is shown whole, with no note', previewOf('Hi Sam, see you at 6.', 1500) === 'Hi Sam, see you at 6.');
const long = 'Thanks for the update.\n' + 'x'.repeat(2000) + 'SECRET-TAIL';
const p = previewOf(long, 1500);
check('long text says how much is hidden and that all of it is sent', /\[534 more characters not shown here; the whole text will be sent/.test(p) && !p.includes('SECRET-TAIL'), p.slice(-160));
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'appr-'));
try {
  const t = createTools({ workspace: ws, messages: [], browser: { page: null }, currentRequest: () => '', recordFileChange: () => {} });
  const ap = t.email.approval({ action: 'send', to: 'someone@example.com', subject: 'Notes', body: long });
  check('email send: the prompt warns that more will be sent than it shows', ap.critical === true && /more characters not shown/.test(ap.reason), ap.reason.slice(-200));
  check('email send: a short email is shown in full', !/not shown/.test(t.email.approval({ action: 'send', to: 'a@example.com', subject: 's', body: 'short' }).reason));
} finally { fs.rmSync(ws, { recursive: true, force: true }); }
// MCP: the same rule for a call's arguments.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'appr-mcp-'));
process.env.AGENT_STUDIO_MCP_FILE = path.join(tmp, 'mcp.json');
try {
  const m = await import('../server/mcp.js');
  m.setServer('s1', { name: 'S1', command: process.execPath, args: ['x.js'] });
  m.setServer('s1', { allowed: true });
  const big = m.callApproval({ action: 'call', server: 's1', tool: 'post', arguments: { text: 'y'.repeat(3000) } });
  check('MCP call: the prompt warns when arguments are longer than it shows', /more characters not shown here; all of it will be sent/.test(big.reason));
  check('MCP call: small arguments are shown whole', !/not shown/.test(m.callApproval({ action: 'call', server: 's1', tool: 'post', arguments: { q: 'hi' } }).reason));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
