// job_hunt checks forms against the workspace's saved answers even when the agent forgets profile_file, and still
// fills nothing unless asked (2026-11-17, reviewer-off l14-job-hunt).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { withProfile, huntFills } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'jobprof-'));
try {
  const find = 'Find me entry-level IT support jobs and tell me which ones my saved answers cover.';
  const fill = 'Find IT support jobs and fill in the applications.';
  check('no profile in the workspace: nothing is added', withProfile({ titles: 'IT' }, find, ws).profile_file === undefined);
  fs.writeFileSync(path.join(ws, 'application-profile.json'), '{}');
  fs.writeFileSync(path.join(ws, 'resume.txt'), 'x');
  const a = withProfile({ titles: 'IT' }, find, ws);
  check('a search request uses the workspace profile for the coverage check', a.profile_file === path.join(ws, 'application-profile.json'), String(a.profile_file));
  check('...and fills nothing', huntFills(a, find) === false);
  check('fill:false keeps the coverage check and fills nothing', withProfile({ fill: false }, fill, ws).profile_file && !huntFills(withProfile({ fill: false }, fill, ws), fill));
  check('a request to fill still fills', huntFills(withProfile({}, fill, ws), fill) === true);
  check('a profile the agent named is kept', withProfile({ profile_file: 'mine.json' }, find, ws).profile_file === 'mine.json');
} finally { fs.rmSync(ws, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
