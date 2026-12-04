// tools.js globToRegex: file-name globs for search_files names mode and the content-mode glob filter (2026-11-16).
// Expected results come from how shells expand these globs, not from the code.
import { globToRegex, pathGlobToRegex } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const m = (g, f) => globToRegex(g).test(f);
check('*.js matches agent.js, not agent.json', m('*.js', 'agent.js') && !m('*.js', 'agent.json'));
check('*.{ts,tsx} matches a.ts and a.tsx, not a.js', m('*.{ts,tsx}', 'a.ts') && m('*.{ts,tsx}', 'a.tsx') && !m('*.{ts,tsx}', 'a.js'));
check('? is one character', m('te?t.md', 'test.md') && !m('te?t.md', 'teest.md'));
check('a plain word matches anywhere in the name', m('agent', 'my-agent.js'));
check('dots are literal', !m('*.js', 'agentxjs'));
// Path patterns (a slash in the pattern): ** spans folders, * stays within one folder name.
const p = (g, f) => pathGlobToRegex(g).test(f);
check('src/**/*.test.js matches tests at any depth under src only', p('src/**/*.test.js', 'src/a.test.js') && p('src/**/*.test.js', 'src/x/y/a.test.js') && !p('src/**/*.test.js', 'lib/a.test.js'));
check('src/*.js does not reach into subfolders', p('src/*.js', 'src/a.js') && !p('src/*.js', 'src/x/a.js'));
check('**/*.{ts,tsx} matches at the top and below', p('**/*.{ts,tsx}', 'b.ts') && p('**/*.{ts,tsx}', 'a/b.tsx') && !p('**/*.{ts,tsx}', 'a/b.js'));
check('a leading ./ and backslashes are accepted', p('./src\\*.js', 'src/a.js'));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
