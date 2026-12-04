// server/claims.js: a step that can't be undone is claimed before it runs and is never repeated silently (2026-11-17,
// learned from n8n's Nod). Uses a temporary claims file and fixed times.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { claimKey, priorClaim, startClaim, finishClaim, priorClaimNote } from '../server/claims.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claims-'));
const file = path.join(tmp, 'claims.json');
const t0 = Date.UTC(2026, 10, 17, 12, 0, 0);
try {
  const reason = 'This click would commit you: "Submit application". Check the details on the page before allowing it.';
  const k1 = claimKey('browser_click', { ref: 'e41' }, { reason, url: 'https://jobs.example.com/apply/123?step=3' });
  const k2 = claimKey('browser_click', { ref: 'e77' }, { reason, url: 'https://jobs.example.com/apply/123?step=4' });
  check('the same button on the same page is one action, whatever its element id or query string', k1 === k2);
  check('another page is another action', k1 !== claimKey('browser_click', { ref: 'e41' }, { reason, url: 'https://jobs.example.com/apply/999' }));
  check('another button is another action', k1 !== claimKey('browser_click', { ref: 'e41' }, { reason: reason.replace('Submit application', 'Place order'), url: 'https://jobs.example.com/apply/123' }));
  const mail = (body) => claimKey('email', { action: 'send', to: 'anna@example.com', subject: 'Invoice', body });
  check('an email with different text is a different action', mail('Hi Anna') !== mail('Hi Anna, again'));

  check('nothing claimed yet', priorClaim(k1, { file, now: t0 }) === null && priorClaimNote(null) === '');
  const id = startClaim(k1, { name: 'browser_click', what: reason, file, now: t0 });
  check('a running claim is seen as possibly gone through', /may have gone through/.test(priorClaimNote(priorClaim(k1, { file, now: t0 + 60000 }), t0 + 60000)));
  finishClaim(id, 'submitted', { file, now: t0 + 2000 });
  const note = priorClaimNote(priorClaim(k1, { file, now: t0 + 10 * 60000 }), t0 + 10 * 60000);
  check('a submitted claim makes the approval say it was already done', /Already done 10 minutes ago/.test(note) && /twice/.test(note), note);
  finishClaim(id, 'uncertain', { file, now: t0 + 3000 });
  check('a claim ends once', priorClaim(k1, { file, now: t0 + 60000 }).state === 'submitted');

  const id2 = startClaim(mail('Hi Anna'), { name: 'email', file, now: t0 });
  finishClaim(id2, 'uncertain', { file, now: t0 + 5000 });
  check('a failed or interrupted send is uncertain and says to check first', /may have gone through/.test(priorClaimNote(priorClaim(mail('Hi Anna'), { file, now: t0 + 3600000 }), t0 + 3600000)));
  check('after a day the claim no longer blocks', priorClaim(k1, { file, now: t0 + 25 * 3600000 }) === null);
  check('the file holds no arguments, only a key and a short description', !fs.readFileSync(file, 'utf8').includes('Hi Anna'));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
