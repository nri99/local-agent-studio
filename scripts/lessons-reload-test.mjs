// lessons.js: a change to the lessons file made outside the server is picked up, not overwritten by the server's
// cached copy on its next save (2026-11-17: lessons rejected or corrected from outside came back). Temporary file only.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lessons-reload-'));
const file = path.join(tmp, 'lessons.json');
process.env.AGENT_STUDIO_LESSONS_FILE = file;
const lesson = (id, text) => ({ id, text, tags: [], scope: 'general', status: 'approved', source: 'test', date: '2026-11-17', uses: 0 });
try {
  fs.writeFileSync(file, JSON.stringify([lesson('aaaa1111', 'Use the find parameter to read the fees section first.'), lesson('bbbb2222', 'Rely on a tourism site for climate normals.')]));
  const { listLessons, setLessonStatus } = await import('../server/lessons.js');
  check('the store reads the file', (await listLessons()).length === 2);
  // Someone outside the server removes the bad lesson (a review or cleanup script).
  await new Promise((r) => setTimeout(r, 20));
  fs.writeFileSync(file, JSON.stringify([lesson('aaaa1111', 'Use the find parameter to read the fees section first.')]));
  check('an outside change is picked up', (await listLessons()).length === 1);
  await setLessonStatus('aaaa1111', 'candidate');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  check('the next save keeps the outside change (the removed lesson does not come back)', saved.length === 1 && saved[0].status === 'candidate', JSON.stringify(saved.map((l) => l.id)));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
