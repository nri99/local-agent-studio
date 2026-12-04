// grounding.js: for a coding request, a successful run of a program file counts as evidence for the values it
// printed (c-python-script, 2026-11-14); echoes, failed runs and non-coding requests do not.
import { factEvidence } from '../server/grounding.js';
let failed = 0; const check = (n, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}`); if (!ok) failed++; };
const call = (name, result, args) => ({ name, args, result });
const req = 'Write a Python script top_items.py that reads sales.csv and prints each item with its total revenue';
check('program run counts', factEvidence([call('run_command', 'Gadget: $30.00\nWidget: $12.50', { command: 'python top_items.py' })], { request: req }).includes('$30.00'));
check('echo does not', !factEvidence([call('run_command', 'Fee $99', { command: 'echo Fee $99' })], { request: req }).includes('$99'));
check('non-coding request does not', !factEvidence([call('run_command', 'Gadget: $30.00', { command: 'python top_items.py' })], { request: 'cheapest gadget near me' }).includes('$30.00'));
check('failed run does not', !factEvidence([call('run_command', 'Error: boom $30.00', { command: 'python top_items.py' })], { request: req }).includes('$30.00'));
// c-write-tests (2026-11-15): the code files the agent wrote back what its answer says about them; reports do not.
const testReq = 'cart.js has no tests. Write cart.test.js (run with node cart.test.js) that checks every rule.';
const testFile = call('write_file', 'Created cart.test.js', { path: 'cart.test.js', content: "assert.equal(total(it(45), 'SAVE10'), 54.14);" });
check('a code file the agent wrote counts in a coding request', factEvidence([testFile], { request: testReq }).includes('54.14'));
check('a report or note file it wrote does not', !factEvidence([call('write_file', 'Created report.md', { path: 'report.md', content: 'Fee $99' })], { request: testReq }).includes('$99'));
check('its code files do not count for a non-coding request', !factEvidence([testFile], { request: 'cheapest flight to ABQ' }).includes('54.14'));
console.log(failed ? `${failed} failed` : 'all checks passed'); process.exitCode = failed ? 1 : 0;
