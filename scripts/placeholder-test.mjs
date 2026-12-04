// Emails with template placeholders aren't drafted or sent (2026-11-17: a refund request went out signed
// "[My Name] [Account Number]"). Nothing is sent: the refusal happens before the mail client is touched.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { placeholdersIn, createTools } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const letter = 'Dear Support,\nI was charged the $15 equipment fee twice. Please refund the extra $15.\nSincerely,\n[My Name]\n[Account Number]';
check('the real letter\'s two placeholders are found', placeholdersIn(letter).join(' | ') === '[My Name] | [Account Number]', JSON.stringify(placeholdersIn(letter)));
check('other common forms are found', ['[Your Name]', '[insert date]', '<your address>', '[Order #]', 'Account: XXXX'].every((p) => placeholdersIn(`Hi ${p} thanks`).length === 1), JSON.stringify(['[Your Name]', '[insert date]', '<your address>', '[Order #]', 'Account: XXXX'].map((p) => placeholdersIn(`Hi ${p} thanks`))));
check('ordinary brackets and filled letters pass', placeholdersIn('Sincerely,\nJordan Applicant\nAccount 8155 1234 [attached: bill.pdf] (see [1])').length === 0, JSON.stringify(placeholdersIn('Sincerely,\nJordan Applicant\nAccount 8155 1234 [attached: bill.pdf] (see [1])')));
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-'));
try {
  const t = createTools({ workspace: ws, messages: [], browser: { page: null }, currentRequest: () => '', recordFileChange: () => {} });
  for (const action of ['draft', 'send']) {
    let err = '';
    try { await t.email.run({ action, to: 'support@example.com', subject: 'Refund', body: letter }); } catch (e) { err = e.message; }
    check(`${action}: refused with the placeholders named`, /still has placeholders: \[My Name\], \[Account Number\]/.test(err), err);
  }
} finally { fs.rmSync(ws, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
