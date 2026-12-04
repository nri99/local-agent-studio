// tools.js commandHint: floating-point near-misses and top-level await in node -e (2026-11-16 c-write-tests). The
// assertion text comes from a real failing node assert, not typed by hand.
import { execFileSync } from 'node:child_process';
import { commandHint } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
let real = '';
try { execFileSync(process.execPath, ['-e', "require('node:assert').strictEqual(0.1 + 0.2, 0.3)"], { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { real = String(e.stderr || e.stdout || e.message); }
check('a real 0.1 + 0.2 !== 0.3 assertion gets the floating-point hint', /floating-point/.test(commandHint(real, 'node cart.test.js')), real.slice(0, 200));
check('identical-looking numbers get it too', /floating-point/.test(commandHint('AssertionError: 53.5 !== 53.5', 'node t.js')));
check('a real wrong value does not', !/floating-point/.test(commandHint('AssertionError: 54.14 !== 59.48', 'node t.js')));
let esm = '';
try { execFileSync(process.execPath, ['-e', "const m = await import('node:path'); console.log(m.sep)"], { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { esm = String(e.stderr || e.message); }
check('top-level await in node -e gets the --input-type=module hint (real error text)', !esm || /input-type=module/.test(commandHint(esm, `node -e "const m = await import('node:path')"`)), esm.slice(0, 200));
check('a plain node script error does not', !/input-type/.test(commandHint('SyntaxError: Unexpected token', 'node app.js')));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
