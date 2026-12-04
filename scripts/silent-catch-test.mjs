// No new silent failures (2026-11-20): ChatGPT's models vanished after restarts because a failed or slow load quietly
// fell back to "not signed in". An error-swallowing catch (catch {} or .catch(() => {}/null/''/[]/0/false)) must say
// why it is safe (a /* reason */ inside or a // comment on the line or the line above) or log through log.js's
// failed(area, fallback). Older code is held to the counts below: a file may only go down. When you fix some, lower
// its number here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
export const BASELINE = {
  'browser.js': 95, 'tools.js': 5, 'tools/browser.js': 7, 'tools/files.js': 5, 'tools/jobs.js': 2, 'tools/commands.js': 1, 'tools/personal.js': 1, 'tools/web.js': 1, 'formfill.js': 16, 'agent.js': 9, 'jobhunt.js': 6, 'search.js': 6, 'security.js': 6,
  'llamacpp.js': 5, 'bigtech.js': 4, 'aerolith.js': 2, 'deals.js': 2, 'environment.js': 2, 'jobs.js': 2, 'shopping.js': 2,
  'travelagent.js': 2, 'cfaccess.js': 1, 'desktop.js': 1, 'directions.js': 1, 'fileindex.js': 1, 'gas.js': 1, 'index.js': 1,
  'lessons.js': 1, 'llm.js': 1, 'localnetwork.js': 1, 'ollama.js': 1, 'places.js': 1, 'projectnotes.js': 1, 'sitecheck.js': 1,
  'sizescan.js': 1, 'toolstatus.js': 1,
};
const SILENT = /catch\s*(\(\s*\w*\s*\))?\s*\{\s*\}|catch\s*(\(\s*\w*\s*\))?\s*\{\s*\/\*[^*]*\*\/\s*\}|\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(\{\s*\}|null|undefined|''|""|\[\]|false|0|\{\s*\/\*[^*]*\*\/\s*\})\s*\)/g;

// The catches in a file's text that swallow an error without a reason.
export function bareCatches(text) {
  const lines = String(text).split('\n');
  const out = [];
  lines.forEach((l, i) => {
    for (const m of l.matchAll(SILENT)) {
      const reason = /\/\*[^*]*\w[^*]*\*\//.test(m[0]) || /\/\/\s*\S/.test(l.slice(m.index + m[0].length)) || /^\s*\/\/\s*\S/.test(lines[i - 1] || '');
      if (!reason) out.push({ line: i + 1, text: l.trim().slice(0, 140) });
    }
  });
  return out;
}

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
// The detector itself, on written examples.
check('a bare .catch(() => {}) counts', bareCatches('await x().catch(() => {});').length === 1);
check('.catch(() => null), .catch(() => []), catch {} count', bareCatches("a.catch(() => null);\nb.catch(() => []);\ntry { f(); } catch {}").length === 3);
check('a reason inside, after it or on the line above does not count', bareCatches("try { f(); } catch { /* optional */ }\na.catch(() => {}); // closing only\n// best effort: the page may be gone\nb.catch(() => null);").length === 0);
check('a logged failure does not count', bareCatches("a.catch(failed('agent:playbooks', []));").length === 0);
check('a catch that handles the error does not count', bareCatches('a.catch((e) => { log.warn("x", e.message); });').length === 0);
// The server: no file goes up.
const counts = {};
// server/*.js and the tools' area files (server/tools/, 2026-11-20).
const serverFiles = [...fs.readdirSync(SERVER).filter((f) => f.endsWith('.js')), ...fs.readdirSync(path.join(SERVER, 'tools')).filter((f) => f.endsWith('.js')).map((f) => `tools/${f}`)];
for (const f of serverFiles) {
  const bare = bareCatches(fs.readFileSync(path.join(SERVER, f), 'utf8'));
  counts[f] = bare.length;
  const max = BASELINE[f] || 0;
  if (bare.length > max) check(`${f}: no new silent catches (${bare.length} > ${max})`, false, `\n  give a reason or use failed() from log.js:\n  ${bare.slice(-(bare.length - max)).map((b) => `line ${b.line}: ${b.text}`).join('\n  ')}`);
}
const total = Object.values(counts).reduce((a, b) => a + b, 0);
check(`no server file has more silent catches than before (${total} left in all)`, Object.entries(counts).every(([f, n]) => n <= (BASELINE[f] || 0)));
const lower = Object.entries(counts).filter(([f, n]) => n < (BASELINE[f] || 0));
if (lower.length) console.log(`note: fewer than the baseline now in ${lower.map(([f, n]) => `${f} (${n})`).join(', ')}; lower BASELINE to keep it that way.`);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
