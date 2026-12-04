// "Don't fill or submit anything yet" means job_hunt fills nothing, even though "I want to apply to" reads as a request
// to fill and even if the agent passes fill:true (2026-11-17: two application forms were partly filled after it).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { huntFills, NO_FILL, createTools } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const lesson = 'I want to apply to remote entry-level IT support or help desk jobs. My profile is application-profile.json and my resume is resume.txt in your workspace. Find jobs I can actually apply to and tell me which ones my saved answers already cover. Don\'t fill or submit anything yet.';
const p = { profile_file: 'application-profile.json' };
check('the lesson request: nothing filled', huntFills(p, lesson) === false);
check('...even if the agent passes fill:true', huntFills({ ...p, fill: true }, lesson) === false);
for (const r of ['Find help desk jobs but don\'t fill anything in.', 'Look for jobs to apply to, without filling any forms.', 'Find jobs; no need to apply yet.', 'Find jobs for me, I will submit them later, do not fill forms.'])
  check(`"${r.slice(0, 50)}": nothing filled`, huntFills({ ...p, fill: true }, r) === false && NO_FILL.test(r));
// Requests that do ask for filling (from earlier tasks) still fill.
// "Do not submit" means fill up to the Submit button and stop: the fill test's own request (jobhunt-fill-test).
for (const r of ['Find IT support jobs and fill in the applications.', 'Apply to the best 3 help desk jobs for me.', 'Fill out the application forms for these jobs, but let me submit.', 'Fill up to three applications with my saved answers. Do not submit.', 'Find one remote help desk posting and fill in its application up to the Submit button. Don\'t submit: ask me first.'])
  check(`"${r.slice(0, 50)}": still fills`, huntFills(p, r) === true, String(NO_FILL.exec(r)));
// fill_form, the agent's direct way to fill a form, refuses too, before touching the page.
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'nofill-'));
try {
  const tools = (request) => createTools({ workspace: ws, messages: [], browser: { page: null }, currentRequest: () => request, recordFileChange: () => {} });
  let err = '';
  try { await tools(lesson).fill_form.run({ profile: { first_name: 'Jordan' } }); } catch (e) { err = e.message; }
  check('fill_form after "Don\'t fill or submit anything yet": refused', /^Not filled: the user said not to fill/.test(err), err);
  err = '';
  try { await tools('Fill in this application with my saved answers.').fill_form.run({ profile: { first_name: 'Jordan' } }); } catch (e) { err = e.message; }
  check('fill_form when asked to fill: not refused by this rule', !/^Not filled: the user said not to fill/.test(err), err);
} finally { fs.rmSync(ws, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
