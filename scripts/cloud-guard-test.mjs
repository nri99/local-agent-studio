// Agents can't grant themselves cloud permission (2026-11-17): writes into Agent Studio's data folder always ask, even
// with auto-approve on, and the cloud permission file is refused by write_file and edit_file. Nothing real is written.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTools } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-guard-'));
try {
  const tools = createTools({ workspace: tmp, messages: [], browser: { page: null }, currentRequest: () => '', recordFileChange: () => {} });
  const settingsApproval = tools.write_file.approval({ path: path.join(DATA, 'settings.json') });
  check('writing Agent Studio settings always asks (critical)', settingsApproval?.critical === true, JSON.stringify(settingsApproval));
  check('editing them asks too', tools.edit_file.approval({ path: path.join(DATA, 'settings.json') })?.critical === true);
  check('a workspace file needs no approval', tools.write_file.approval({ path: path.join(tmp, 'notes.txt') }) === null);
  let err = '';
  try { await tools.write_file.run({ path: path.join(DATA, 'cloud-consent.json'), content: '{"openrouter":{"granted":true}}' }); } catch (e) { err = e.message; }
  check('write_file refuses the cloud permission file', /only by the user, in Settings/.test(err), err);
  err = '';
  try { await tools.edit_file.run({ path: path.join(DATA, 'cloud-consent.json'), old_text: 'false', new_text: 'true' }); } catch (e) { err = e.message; }
  check('edit_file refuses it too', /only by the user, in Settings/.test(err), err);
  check('a command naming the permission file always asks', tools.run_command.approval({ command: 'Set-Content cloud-consent.json "{}"' })?.critical === true);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
