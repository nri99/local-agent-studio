// read_file line numbers for code in coding tasks, and edit_file removing copied "N| " prefixes (2026-11-16).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createTools, stripLineNumbers } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'linenums-'));
try {
  const base = { workspace: tmp, messages: [], browser: { page: null }, currentRequest: () => '', recordFileChange: () => {} };
  const coder = createTools({ ...base, role: 'coder' }), general = createTools({ ...base, role: 'general' });
  fs.writeFileSync(path.join(tmp, 'a.js'), 'const x = 1;\nconst y = 2;\n');
  fs.writeFileSync(path.join(tmp, 'notes.txt'), 'buy milk\n');
  const view = await coder.read_file.run({ path: 'a.js' });
  check('a code file read in a coding task shows line numbers', /^1\| const x = 1;$/m.test(view) && /^2\| const y = 2;$/m.test(view), view);
  check('other roles see the plain file', !/\d\| const/.test(await general.read_file.run({ path: 'a.js' })));
  check('a non-code file stays plain for the coder', !/\d\| buy/.test(await coder.read_file.run({ path: 'notes.txt' })));

  await coder.edit_file.run({ path: 'a.js', old_text: '2| const y = 2;', new_text: '2| const y = 20;' });
  check('an edit with copied line-number prefixes still applies, without the prefixes', fs.readFileSync(path.join(tmp, 'a.js'), 'utf8') === 'const x = 1;\nconst y = 20;\n');
  check('text that really has such prefixes in the file is left alone', stripLineNumbers('1| a', '1| a\n2| b') === '1| a');
  check('a snippet where only some lines look numbered is left alone', stripLineNumbers('1| a\nplain', 'x') === '1| a\nplain');
  const long = Array.from({ length: 400 }, (_, i) => `const value${i} = ${'x'.repeat(30)};`).join('\n');
  fs.writeFileSync(path.join(tmp, 'long.js'), long);
  const lv = await coder.read_file.run({ path: 'long.js' });
  check('a long numbered view stays under what the agent is shown', lv.length < 10000, String(lv.length));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
