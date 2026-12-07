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
  ];
  const expectedMutated = [
    'const a = x !== y;',
    'const b = x === y;',
    'const c = x > 1;',
    'const d = x < 1;',
    'const e = x >= 1;',
    'const f = x <= 1;',
    'const g = x || y;',
    'const h = x && y;',
    'const i = arr.every(fn);',
    'const j = arr.some(fn);',
    'const k = false;',
    'const l = true;',
  ];
  const src = lines.join('\n');
  const all = candidates(src, 20);
  const actualMutated = all.map((c) => lines[c.line].replace(c.re, c.to));
  check('candidates detects all 12 operators and applies exact expected replacements',
    all.length === 12 && actualMutated.every((m, idx) => m === expectedMutated[idx]),
    JSON.stringify(actualMutated));
  const capped = candidates(src, 4);
  // Independent spread formula: floor((k + 0.5) * 12 / 4) for k=0..3 -> [1, 4, 7, 10]
  check('candidates caps output at per limit with exact spread indices [1,4,7,10]',
    capped.map((c) => c.line).join(',') === '1,4,7,10', JSON.stringify(capped));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
