// docs/architecture.md is the map AI agents read first (2026-11-26). It must name every server file, so a new module
// can't be added without saying where it fits, and it must not name a server file that no longer exists.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'architecture.md'), 'utf8');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const files = fs.readdirSync(path.join(ROOT, 'server')).filter((f) => f.endsWith('.js'));
const tools = fs.readdirSync(path.join(ROOT, 'server', 'tools')).filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, ''));
const missing = files.filter((f) => !doc.includes(`\`${f}\``));
check('every server/*.js file is on the map', !missing.length, missing.join(', '));
const missingTools = tools.filter((t) => !new RegExp(`\\b${t}\\b`).test(doc.slice(doc.indexOf('by\narea:'))));
check('every server/tools/*.js area is on the map', !missingTools.length, missingTools.join(', '));
const named = [...doc.matchAll(/`([a-z][\w-]*\.js)`/g)].map((m) => m[1]).filter((f) => !['app.js', 'index.html'].includes(f));
const gone = [...new Set(named)].filter((f) => !fs.existsSync(path.join(ROOT, 'server', f)) && !fs.existsSync(path.join(ROOT, 'public', f)));
check('the map names no server file that doesn\'t exist', !gone.length, gone.join(', '));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
