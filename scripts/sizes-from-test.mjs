// tools.js sizesFrom: a size search fills missing sizes from the request (2026-11-15 queue: a Brooks Ghost search
// failed "size needs ... sizes" with "size 10.5" in the request).
import { sizesFrom } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('"size 10.5"', sizesFrom('Find Brooks Ghost running shoes in size 10.5 under $100') === '10.5');
check('"sizes 9, 9.5 or 10"', sizesFrom('sizes 9, 9.5 or 10') === '9,9.5,10');
check('"in a 10 wide"', sizesFrom('a pair of Hoka Clifton in a 10 wide') === '10');
check('no size: nothing', sizesFrom('cheapest 55 inch TV') === '');
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
