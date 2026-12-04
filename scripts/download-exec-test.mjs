// download_file: a link that looks like a document but comes back as a program (by its download header or a redirect)
// is refused and nothing is saved; programs named in the link still ask first (2026-11-17). A stand-in browser is
// used: nothing is downloaded.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createTools, EXEC_FILE } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
try {
  let served = {};
  const browser = { page: null, download: async () => served, withCallSignal: (s, f) => f() };
  const t = createTools({ workspace: ws, messages: [], browser, currentRequest: () => 'Download the report.', recordFileChange: () => {} });
  const body = Buffer.from('MZ fake');
  served = { status: 200, contentType: 'application/octet-stream', disposition: 'attachment; filename="setup.exe"', url: 'https://files.example.test/report.pdf', body };
  let err = '';
  try { await t.download_file.run({ url: 'https://files.example.test/report.pdf' }); } catch (e) { err = e.message; }
  check('"report.pdf" served as setup.exe by its download header: refused', /^Not saved: .* sent a program or script \("setup\.exe"\)/.test(err), err);
  check('...and nothing was written', !fs.readdirSync(ws).some((f) => /setup|report/i.test(f)), fs.readdirSync(ws).join(','));
  served = { status: 200, contentType: 'application/octet-stream', disposition: '', url: 'https://cdn.example.test/dl/Invoice.pdf.exe', body };
  err = '';
  try { await t.download_file.run({ url: 'https://files.example.test/invoice' }); } catch (e) { err = e.message; }
  check('a redirect to "Invoice.pdf.exe": refused', /^Not saved/.test(err), err);
  served = { status: 200, contentType: 'application/pdf', disposition: 'attachment; filename="report.pdf"', url: 'https://files.example.test/report.pdf', body: Buffer.from('%PDF-1.4') };
  const out = await t.download_file.run({ url: 'https://files.example.test/report.pdf' });
  check('a real PDF is saved as before', fs.existsSync(path.join(ws, 'report.pdf')), String(out).slice(0, 120));
  // Since 2026-11-20 the injection guard makes it a critical ask (asked even with auto-approve on).
  const prog = t.download_file.approval({ url: 'https://example.test/tool-setup.msi' });
  check('a program named in the link asks first, even with auto-approve', /program or script/.test(typeof prog === 'object' ? prog?.reason : prog || '') && prog?.critical === true, JSON.stringify(prog));
  check('the newly listed Windows types count as programs', ['a.hta', 'b.cpl', 'c.msc', 'd.wsf', 'e.iso', 'f.vbe'].every((n) => EXEC_FILE.test(n)) && !EXEC_FILE.test('notes.pdf') && !EXEC_FILE.test('data.json'));
} finally { fs.rmSync(ws, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
