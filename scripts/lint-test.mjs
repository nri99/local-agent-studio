// Code checks without running anything (2026-11-26): an undefined name or a variable used before its line
// ("Cannot access 'budget' before initialization", 2026-11-24) broke every real task while all unit tests
// passed, because none runs a real agent step. ESLint finds that class of bug in seconds. Only rules that
// mean a real bug are on (no style rules), so a finding here is always worth fixing.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import globals from 'globals';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUG_RULES = {
  'no-undef': 'error',
  'no-use-before-define': ['error', { functions: false, classes: false, variables: false, allowNamedExports: true }],
  'no-const-assign': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-dupe-else-if': 'error',
  'no-duplicate-case': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-self-assign': 'error',
  'no-unreachable': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'getter-return': 'error',
  'no-redeclare': 'error',
  'no-class-assign': 'error',
  'no-obj-calls': 'error',
  'no-compare-neg-zero': 'error',
};
const eslint = new ESLint({
  cwd: ROOT,
  overrideConfigFile: true,
  overrideConfig: [
    { ignores: ['node_modules/**', 'data/**', 'engine/**', 'models/**', 'workspaces/**', 'scripts/fixtures/**'] },
    { files: ['**/*.js', '**/*.mjs'], languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } }, rules: BUG_RULES },
    // The web UI runs in the browser (and its service worker); code passed to page.evaluate() runs in the page too.
    { files: ['public/**/*.js'], languageOptions: { globals: { ...globals.browser, ...globals.serviceworker } } },
    { files: ['public/sw.js'], languageOptions: { sourceType: 'script' } },
    { files: ['server/**/*.js', 'scripts/**/*.mjs'], languageOptions: { globals: { ...globals.browser } } },
  ],
});
// The checks prove themselves: the 2026-11-24 crash (a name used before its own line in the same function) and a
// helper called from a scope that can't see it (2026-11-26, index.js checkBilling) must both be caught.
const planted = [
  ['server/_planted.js', 'export async function step(budget) {\n  const ctx = Math.min(8000, historyBudget);\n  const historyBudget = budget;\n  return ctx;\n}\n', 'no-use-before-define'],
  ['server/_planted.js', 'const handlers = { refresh() { return checkBilling(); } };\nif (handlers) { const checkBilling = () => 1; checkBilling(); }\nexport { handlers };\n', 'no-undef'],
  ['server/_planted.js', 'export const dupes = { ok: 1, ok: 2 };\n', 'no-dupe-keys'],
  ['server/_planted.js', 'const x = 1; x = 2;\nexport { x };\n', 'no-const-assign'],
  ['server/_planted.js', 'export function unreachable() {\n  return 1;\n  return 2;\n}\n', 'no-unreachable'],
  ['server/_planted.js', 'export function badNaN(v) { return v === NaN; }\n', 'use-isnan'],
  ['server/_planted.js', 'export function badTypeof(v) { return typeof v === "strng"; }\n', 'valid-typeof'],
  ['server/_planted.js', 'export function badNeg(a, b) { return !a in b; }\n', 'no-unsafe-negation'],
];
let n = 0;
for (const [filePath, code, rule] of planted) {
  const [r] = await eslint.lintText(code, { filePath: path.join(ROOT, filePath) });
  if (!r.messages.some((m) => m.ruleId === rule)) { n++; console.log(`FAIL the lint check misses a planted ${rule} bug`); }
}
const results = await eslint.lintFiles(['server', 'public', 'scripts']);
for (const r of results) for (const m of r.messages) {
  n++;
  console.log(`FAIL ${path.relative(ROOT, r.filePath)}:${m.line}:${m.column} ${m.ruleId || 'parse'}: ${m.message}`);
}
console.log(n ? `\n${n} problem(s) in ${results.filter((r) => r.messages.length).length} file(s)` : `ok   ${results.length} files checked\n\nall checks passed`);
process.exitCode = n ? 1 : 0;
