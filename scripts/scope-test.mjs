// Offline unit + planted-bug tests for server/scope.js (personal vs shareable knowledge filtering).
// Run: node scripts/scope-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpMem = fs.mkdtempSync(path.join(os.tmpdir(), 'scope-mem-'));
const prevMemDir = process.env.AGENT_STUDIO_MEMORY_DIR;
process.env.AGENT_STUDIO_MEMORY_DIR = tmpMem;
fs.writeFileSync(path.join(tmpMem, 'travel.md'), 'Trip notes: usually flies Frontier to Spokane.\nWorks with Acme Windows and Amy on Tuesday.\n', 'utf8');

const { personalWords, isPersonal } = await import('../server/scope.js');

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

try {
  // personalWords extracts distinctive mid-sentence names, skipping COMMON words & short singletons
  const words = personalWords();
  check('personalWords extracts distinctive mid-sentence names including mixed common+distinctive phrase',
    words.includes('frontier') && words.includes('spokane') && words.includes('acme windows'),
    JSON.stringify(words));
  check('personalWords excludes common words, short 3-char names, and sentence-start words',
    !words.includes('tuesday') && !words.includes('works') && !words.includes('trip') && !words.includes('amy'));
  check('personalWords cache returns consistent array within TTL',
    personalWords() === words);

  // isPersonal: PII patterns
  check('isPersonal flags email addresses', isPersonal('Send summary to alex.doe@example.com'));
  check('isPersonal flags phone numbers', isPersonal('Call 555-234-5678 for support'));
  check('isPersonal flags 8+ digit account numbers', isPersonal('Account 123456789 is active'));
  check('isPersonal flags balance amounts', isPersonal('Checking has balance of $1,250'));
  check('isPersonal flags street addresses', isPersonal('Mail form to 123 Maple Ave tomorrow'));
  check('isPersonal flags loopback hosts', isPersonal('Open http://127.0.0.1/status') && isPersonal('Check localhost:3000/api'));

  // isPersonal: financial institutions
  check('isPersonal flags named banks and payment services',
    isPersonal('Download CSV from Chase') && isPersonal('Pay via Venmo') && isPersonal('Call USAA'));

  // isPersonal: memory note terms
  check('isPersonal flags words matching user memory notes',
    isPersonal('Check baggage rules for frontier before packing'));

  // isPersonal: clean general technical/travel guidance passes
  check('isPersonal allows generic non-personal guidance',
    isPersonal('Run npm test after editing any parser rule on Monday in Windows') === false);
  check('isPersonal handles empty/nullish input safely',
    isPersonal('') === false && isPersonal(null) === false);
} finally {
  if (prevMemDir === undefined) delete process.env.AGENT_STUDIO_MEMORY_DIR;
  else process.env.AGENT_STUDIO_MEMORY_DIR = prevMemDir;
  fs.rmSync(tmpMem, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
