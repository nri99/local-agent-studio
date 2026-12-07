// Offline unit + planted-bug tests for scripts/eval/mutate.mjs (mutation candidate selection).
// Run: node scripts/mutate-test.mjs
import { candidates } from './eval/mutate.mjs';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

// Ignores comments, imports, export blocks, and operators inside string literals
{
  const src = [
    "import { x } from './other.js';",
    '// a === b && c',
    '* a === b',
    'export { foo, bar };',
    "const msg = 'if a === b || c > 0';",
    'const ok = a === b;',
  ].join('\n');
  const picks = candidates(src, 20);
  check('candidates ignores imports, comments, export blocks, and operators inside strings',
    picks.length === 1 && picks[0].line === 5 && picks[0].to === ' !== ', JSON.stringify(picks));
}

// Matches every supported mutation operator & respects per-file cap
{
  const lines = [
    'const a = x === y;',
    'const b = x !== y;',
    'const c = x >= 1;',
    'const d = x <= 1;',
    'const e = x > 1;',
    'const f = x < 1;',
    'const g = x && y;',
    'const h = x || y;',
    'const i = arr.some(fn);',
    'const j = arr.every(fn);',
    'const k = true;',
    'const l = false;',
  ].join('\n');
  const all = candidates(lines, 20);
  check('candidates detects all 12 mutation patterns', all.length === 12, `got ${all.length}`);
  const capped = candidates(lines, 4);
  check('candidates caps output at per limit and spreads selections across file',
    capped.length === 4 && capped[0].line > 0 && capped[3].line > capped[1].line, JSON.stringify(capped));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
