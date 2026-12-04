// "Test only what changed" (the user's choice, 2026-10-19: a full release run took 3-3.5 hours, and
// every fix restarted it). Instead of one fingerprint of all agent code, the code is split into:
//   core       - what every task runs: the agent loop and prompt, the model client, the fact check,
//                the tool picker, the knowledge and playbooks, and any file not known to belong to
//                specific tools (unknown means core, so a change is never missed by being unclassified)
//   tool:<name> - one tool's own code: its block in tools.js, the prompt lines shown only when it is
//                offered (has('<name>') in agent.js), and modules only that tool's block uses
// A lesson depends on core plus every tool it could use: the tools its role offers (the General role's
// keyword shortlist for its task) and every tool it called in its result. A result still counts for
// the release check when those fingerprints are unchanged. The full suite still runs when core changes.
//   glue      - agent.js's handling of a final answer (the send-backs: from `this.messages.push(msg);`
//               to the end of the `if (!toolCalls.length) {` block). Since 2026-11-02 it is its own part:
//               a change there only matters to a run it would have sent back, so a run with no send-back
//               whose checks still decide the same keeps counting (most fixes land there).
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLES } from '../../server/roles.js';
import { shortlist } from '../../server/toolpicker.js';
import { checkSignature, runFor } from './replay.mjs';
import { sendBacks } from './rescore.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
// Where the code is read from: the files on disk, or (gitSource) a commit, to fingerprint the code an
// old run ran on. list(dir) gives [{ name, dir }].
const DISK = {
  read: (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n'),
  list: (rel) => fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory() })),
};
// All of a commit's files come out of one `git cat-file --batch` call (one `git show` per file took
// minutes over a few dozen commits).
export function gitSource(commit) {
  const git = (args, input) => execFileSync('git', ['-C', ROOT, ...args], { input, maxBuffer: 256 * 1024 * 1024 });
  const tree = git(['ls-tree', '-r', commit, 'server', 'playbooks', 'knowledge']).toString('utf8').split('\n').filter(Boolean)
    .map((l) => l.match(/^\d+ blob ([0-9a-f]+)\t(.+)$/)).filter(Boolean).map((m) => ({ sha: m[1], file: m[2] }));
  const files = tree.map((t) => t.file);
  const texts = new Map();
  const out = git(['cat-file', '--batch'], tree.map((t) => t.sha).join('\n') + '\n');
  let at = 0;
  for (const t of tree) {
    const nl = out.indexOf(10, at);
    const size = Number(out.toString('latin1', at, nl).split(' ')[2]);
    texts.set(t.file, out.toString('utf8', nl + 1, nl + 1 + size).replace(/\r\n/g, '\n'));
    at = nl + 1 + size + 1;
  }
  return {
    read: (rel) => { if (!texts.has(rel)) throw new Error(`${rel} is not in ${commit}`); return texts.get(rel); },
    list: (rel) => [...new Map(files.filter((f) => f.startsWith(`${rel}/`)).map((f) => f.slice(rel.length + 1).split('/')).map((p) => [p[0], { name: p[0], dir: p.length > 1 }])).values()],
  };
}
let src = DISK;
let sourceVersion = 0;
const read = (rel) => {
  const text = src.read(rel);
  return sourceVersion >= 3 && /\.(?:js|mjs|cjs)$/i.test(rel) ? stripComments(text) : text;
};

// 2026-11-08: harmless comment edits were retiring hours of valid attempts. Normalize whole JS
// files before ownership splitting too, so a comment mentioning an import or helper cannot move it.
// Keep data/prompts byte-for-byte. This intentionally favors extra invalidation over erasing code:
// uncertain literal boundaries retain the remaining source, and ambiguous slash lines stay intact.
function stripComments(text) {
  if (/[\r\u2028\u2029]/.test(text)) return text;
  const quotedEnd = (start) => {
    for (let i = start + 1; i < text.length; i++) {
      if (text[i] === '\\') i++;
      else if (text[i] === text[start]) return i + 1;
      else if (text[i] === '\n') return -1;
    }
    return -1;
  };
  const templateEnd = (start) => {
    for (let i = start + 1; i < text.length; i++) {
      if (text[i] === '\\') i++;
      else if (text[i] === '`') return i + 1;
      else if (text[i] === '$' && text[i + 1] === '{') {
        const end = expressionEnd(i + 2);
        if (end < 0) return -1;
        i = end - 1;
      }
    }
    return -1;
  };
  const expressionEnd = (start) => {
    let depth = 1;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (c === "'" || c === '"' || c === '`') {
        const end = c === '`' ? templateEnd(i) : quotedEnd(i);
        if (end < 0) return -1;
        i = end - 1;
      } else if (c === '/') {
        // Regex versus division needs parser context. Keep this template and its tail on uncertainty.
        return -1;
      } else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return i + 1;
    }
    return -1;
  };
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      const end = c === '`' ? templateEnd(i) : quotedEnd(i);
      if (end < 0) return out + text.slice(i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    if (c !== '/') { out += c; i++; continue; }
    const lineStart = out.lastIndexOf('\n') + 1;
    const standalone = /^[\t ]*$/.test(out.slice(lineStart));
    const nextLine = text.indexOf('\n', i);
    const lineEnd = nextLine < 0 ? text.length : nextLine;
    if (text[i + 1] === '/') {
      if (standalone) {
        out = out.slice(0, lineStart);
        i = nextLine < 0 ? text.length : nextLine + 1;
      } else i = lineEnd;
      continue;
    }
    if (text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      if (close < 0) return out + text.slice(i);
      const end = close + 2;
      const followingLine = text.indexOf('\n', end);
      const after = followingLine < 0 ? text.length : followingLine;
      if (standalone && /^[\t ]*$/.test(text.slice(end, after))) {
        out = out.slice(0, lineStart);
        i = followingLine < 0 ? text.length : followingLine + 1;
      } else {
        // A newline inside an inline comment can change automatic semicolon insertion. Preserve it.
        out += text.slice(i, end).includes('\n') ? '\n' : ' ';
        i = end;
      }
      continue;
    }
    // Regex literals cannot span physical lines. Resume on the next line only if this opaque line
    // cannot open a block comment, template, or continued string. Otherwise retain the entire tail.
    const rest = text.slice(i, lineEnd);
    if (rest.includes('/*') || rest.includes('//') || rest.includes('`') || rest.endsWith('\\')) return out + text.slice(i);
    out += rest;
    i = lineEnd;
  }
  return out;
}

// browser.js is constructed by every agent but only acts through these tools (and fetch_url's archive
// fallback and bot-wall check).
const BROWSER_USERS = ['browser_open', 'browser_read', 'browser_click', 'browser_type', 'browser_upload', 'fill_form', 'browser_scroll', 'browser_back', 'browser_look', 'request_sign_in', 'download_file', 'fetch_url'];

// tools.js split into each tool's block (`    name: {` at 4 spaces, up to the next one or the end of
// the tools object) and the rest.
function toolBlocks(src) {
  const lines = src.split('\n');
  const blocks = {};
  let core = '';
  let cur = null;
  for (const line of lines) {
    const start = line.match(/^ {4}([a-z][a-z0-9_]*): \{\s*$/);
    if (start) { cur = start[1]; blocks[cur] = (blocks[cur] || '') + `${line}\n`; continue; }
    if (cur && /^ {0,2}\S/.test(line)) cur = null; // left the tools object
    if (cur) blocks[cur] += `${line}\n`;
    else core += `${line}\n`;
  }
  // Only real tools (a block that declares its schema with its own name); any other object at that
  // indent is ordinary code and stays in core.
  for (const [name, text] of Object.entries(blocks)) if (!text.includes(`fn('${name}'`)) { core += text; delete blocks[name]; }
  return { blocks, core };
}

// agent.js: prompt lines shown only when a tool is offered, by tool; the final-answer handling (glue,
// unless `legacy`: how fingerprints were made before 2026-11-02); everything else is core.
function gatedLines(text, legacy = false) {
  const gated = {};
  let core = '';
  let glue = '';
  const lines = text.split('\n');
  const start = legacy ? -1 : lines.findIndex((l) => l === '        this.messages.push(msg);');
  const open = start < 0 ? -1 : lines.findIndex((l, i) => i > start && l === '        if (!toolCalls.length) {');
  const end = open < 0 ? -1 : lines.findIndex((l, i) => i > open && l === '        }');
  lines.forEach((line, i) => {
    const m = line.match(/^\s*has\('([a-z_]+)'\)(?: && has\('([a-z_]+)'\))? && /);
    if (m) for (const t of [m[1], m[2]].filter(Boolean)) gated[t] = (gated[t] || '') + `${line}\n`;
    else if (end > 0 && i > start && i <= end) glue += `${line}\n`;
    // What every send-back fix also adds outside it, doing nothing on its own: the check's import and
    // its "asked once" flag (b0a5c11's wantsSignIn changed core with only these two lines).
    else if (!legacy && (/^(import|export) \{[^}]*\} from '\.\/(answerchecks|factcheck)\.js';$/.test(line) || /^ {4}let \w+(Nudged|Nudges|Handed|Told)\b/.test(line))) glue += `${line}\n`;
    else core += `${line}\n`;
  });
  return { gated, core, glue };
}

// Which tools each server module belongs to. A module belongs to the tools that reach it: through
// tools.js (the tool blocks that use what it imports from the module), through other modules that
// belong to tools, or through the web server (index.js, the pseudo-tool _server). It is core only
// when the agent loop reaches it (agent.js, or code in tools.js outside the tool blocks) or nothing
// is known about it. Before (2026-10-22), a module imported in two places was core outright:
// search.js (web_search and deal_search's deals.js), jobs.js (job_search and job_hunt's jobhunt.js)
// and email.js (the email tool and the Settings page) made three of four releases rerun all lessons.
export const SERVER = '_server';
function moduleOwners(toolsSrc, blocks, toolsCore) {
  const importers = {};
  for (const f of src.list('server').filter((e) => !e.dir).map((e) => e.name).filter((n) => /\.(js|mjs)$/.test(n))) {
    const src = read(`server/${f}`);
    // Static imports, and `await import('./x.js')` inside a tool block (sizescan.js, stays.js): those
    // were missed and counted as core, so a change to them reran every lesson (2026-10-24).
    for (const m of src.matchAll(/from '\.\/([\w-]+\.js)'|import\('\.\/([\w-]+\.js)'\)/g)) (importers[m[1] || m[2]] ||= new Set()).add(f);
  }
  // The tool blocks' own dynamic imports (in server/tools/ since 2026-11-20) count as tools.js's, as before the move.
  for (const m of toolsSrc.matchAll(/import\('\.\/([\w-]+\.js)'\)/g)) (importers[m[1]] ||= new Set()).add('tools.js');
  // What tools.js imports from each module, and which tool blocks use it (null: code outside them does).
  const coreBody = toolsCore.split('\n').filter((l) => !/^import /.test(l)).join('\n');
  const viaTools = {};
  for (const m of toolsSrc.matchAll(/^import \{([^}]+)\} from '\.\/([\w-]+\.js)';/gm)) {
    const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean);
    if (names.some((n) => new RegExp(`\\b${n}\\b`).test(coreBody))) { viaTools[m[2]] = null; continue; }
    viaTools[m[2]] = Object.keys(blocks).filter((t) => names.some((n) => new RegExp(`\\b${n}\\b`).test(blocks[t])));
  }
  for (const m of toolsSrc.matchAll(/^import (?!\{)[^;]* from '\.\/([\w-]+\.js)';/gm)) viaTools[m[1]] = null; // default or namespace import: can't tell, core
  // A dynamic import belongs to the tool blocks it's written in (outside them: core).
  for (const file of new Set([...toolsSrc.matchAll(/import\('\.\/([\w-]+\.js)'\)/g)].map((m) => m[1]))) {
    const call = `import('./${file}')`;
    if (viaTools[file] === null) continue;
    if (coreBody.includes(call)) { viaTools[file] = null; continue; }
    viaTools[file] = [...new Set([...(viaTools[file] || []), ...Object.keys(blocks).filter((t) => blocks[t].includes(call))])];
  }
  const owners = { 'index.js': [SERVER] };
  const isCore = new Set(['agent.js', 'tools.js']);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [file, by] of Object.entries(importers)) {
      if (owners[file] || isCore.has(file) || file === 'browser.js') continue;
      const reach = [];
      let known = true;
      for (const from of by) {
        if (from === 'tools.js') { if (viaTools[file] === null || viaTools[file] === undefined) { known = false; break; } reach.push(...viaTools[file]); }
        else if (isCore.has(from)) { known = false; break; }
        else if (owners[from]) reach.push(...owners[from]);
        else { known = false; break; } // an importer not classified (yet): wait, or core
      }
      if (known && reach.length) { owners[file] = [...new Set(reach)].sort(); grew = true; }
    }
    // A module the agent loop reaches is core, and so is anything only it imports.
    for (const [file, by] of Object.entries(importers)) if (!owners[file] && !isCore.has(file) && [...by].some((f) => isCore.has(f) && (f !== 'tools.js' || viaTools[file] === null || viaTools[file] === undefined))) { isCore.add(file); grew = true; }
  }
  owners['browser.js'] = BROWSER_USERS;
  return owners;
}

// A tool block's interface (its schema: name, description, parameters, what the model reads to
// decide whether and how to call it) and its implementation (everything else).
function splitBlock(text) {
  const lines = text.split('\n');
  const s = lines.findIndex((l) => /^ {6}schema:/.test(l));
  if (s < 0) return { iface: '', impl: text };
  let e = lines.findIndex((l, i) => i > s && /^ {6}(async )?[a-zA-Z_]+[:(]/.test(l));
  if (e < 0) e = lines.length;
  return { iface: lines.slice(s, e).join('\n'), impl: [...lines.slice(0, s), ...lines.slice(e)].join('\n') };
}

// The answer checks (pure functions of the request, a draft and the tool results) are their own part:
// a change there doesn't rerun a lesson when replaying the new checks on its saved run gives the same
// decisions as when it ran (replay.mjs). Before (2026-10-23) they were core, and a round of fixes
// already measured on 1,760 saved answers still cost a full night of lessons.
export const CHECK_FILES = ['server/answerchecks.js', 'server/factcheck.js'];

let cached = null;
// { core: hash, checks: hash, tools: { name: { iface, impl } } } for the code on disk now. iface: what the model
// sees of a tool (its schema, its prompt lines); impl: the code that runs when it's called (the rest
// of its block and the modules it owns). A lesson offered a tool depends on its interface; only a
// lesson that called it depends on its implementation: web_search is offered to nearly every lesson,
// and a change inside search.js reran all 88 (2026-10-22). glue: see the top. `source` and `legacy`
// fingerprint other code (an old commit) or the old way (glue inside core); only the default is cached.
// Versions of how the code is split: 0 (legacy) before 2026-11-02, 1 with the glue part, 2 with
// tools.js helpers used only by some tools counted as those tools' code (see toolHelpers). A saved run
// records its version, so attempts.mjs can match old runs to their commit under the version they used.
// 2026-11-08: version 3 removes proven JS comments before splitting/hashing; versions 0-2 retain
// their exact raw-source path so backfill can still identify the commit of an older saved attempt.
export const IMPACT_VERSION = 3;
export function impactHashes(source = DISK, { legacy = false, version = legacy ? 0 : IMPACT_VERSION } = {}) {
  const mine = source === DISK && version === IMPACT_VERSION;
  if (mine && cached) return cached;
  const before = src;
  const beforeVersion = sourceVersion;
  src = source;
  sourceVersion = version;
  try { const h = fingerprint(version); if (mine) cached = h; return h; }
  finally { src = before; sourceVersion = beforeVersion; }
}
// tools.js's top-level helpers (functions and constants outside createTools) used only by some tool
// blocks, directly or through other such helpers, belong to those tools: skipsSiteSearch, used only by
// browser_open, made a weather.gov fix count as core and invalidate every saved result (2026-11-02).
// One that core code, another module (an import from './tools.js') or nothing uses stays core.
// Returns { core, moved: { tool: text } }.
function toolHelpers(core, blocks) {
  const segs = [];
  let cur = { name: null, text: '' };
  let comment = '';
  for (const line of core.split('\n')) {
    const m = line.match(/^(?:export )?(?:async )?function\*? ([A-Za-z_$][\w$]*)\s*\(|^(?:export )?(?:const|let|var) ([A-Za-z_$][\w$]*)\s*=/);
    if (m) { segs.push(cur); cur = { name: m[1] || m[2], text: `${comment}${line}\n` }; comment = ''; continue; }
    if (/^\/\//.test(line)) { comment += `${line}\n`; continue; }
    if (/^\S/.test(line) && !/^[}\])]/.test(line)) { segs.push(cur); cur = { name: null, text: `${comment}${line}\n` }; comment = ''; continue; }
    cur.text += `${comment}${line}\n`;
    comment = '';
  }
  cur.text += comment;
  segs.push(cur);
  const importedElsewhere = new Set();
  for (const f of src.list('server').filter((e) => !e.dir && /\.(js|mjs)$/.test(e.name) && e.name !== 'tools.js')) {
    for (const m of read(`server/${f.name}`).matchAll(/import \{([^}]+)\} from '\.\/tools\.js'/g)) m[1].split(',').forEach((n) => importedElsewhere.add(n.trim().split(/\s+as\s+/)[0]));
  }
  const uses = (name, text) => new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(text);
  const owner = new Map();
  for (let grew = true; grew;) {
    grew = false;
    for (const s of segs) {
      if (!s.name || owner.has(s.name) || importedElsewhere.has(s.name) || s.name === 'createTools') continue;
      const tools = new Set(Object.keys(blocks).filter((t) => uses(s.name, blocks[t])));
      let coreUse = false;
      for (const o of segs) {
        if (o === s || !uses(s.name, o.text)) continue;
        if (o.name && owner.has(o.name)) owner.get(o.name).forEach((t) => tools.add(t)); else { coreUse = true; break; }
      }
      if (!coreUse && tools.size) { owner.set(s.name, tools); grew = true; }
    }
  }
  const moved = {};
  let rest = '';
  for (const s of segs) {
    if (s.name && owner.has(s.name)) for (const t of owner.get(s.name)) moved[t] = `${moved[t] || ''}${s.text}`;
    else rest += s.text;
  }
  return { core: rest, moved };
}
// Since 2026-11-20 the tool blocks live in server/tools/<area>.js (moved unchanged). They are read back as if they
// were still inside tools.js, so a tool's fingerprint is the same as before the move and old commits (no
// server/tools/) read as they always did. Left out as wiring: tools.js's `const ctx = {...}` line and each area
// file's header and `const {...} = ctx;` line (tool-list-test checks that wiring); in the file the dynamic imports
// say '../x.js', read as './x.js' as in tools.js.
function toolsSource() {
  const base = read('server/tools.js').replace(/^export const TOOL_ORDER = \[[\s\S]*?^\];\n/m, '').split('\n').filter((l) => !/^ {2}const ctx = \{.*\};$/.test(l)).join('\n');
  let areas = [];
  try { areas = src.list('server/tools').filter((e) => !e.dir && /\.js$/.test(e.name)).map((e) => e.name).sort(); } catch { /* an old commit: no area files */ }
  const parts = areas.map((f) => {
    const body = read(`server/tools/${f}`).split('\n').filter((l) => /^ {4}|^\s*$/.test(l)).join('\n').replace(/import\((['"])\.\.\//g, 'import($1./');
    return `  return {\n${body}\n  };`;
  });
  return [base, ...parts].join('\n');
}
function fingerprint(version) {
  const legacy = version < 1;
  const toolsSrc = toolsSource();
  const split = toolBlocks(toolsSrc);
  const { blocks } = split;
  const helpers = version >= 2 ? toolHelpers(split.core, blocks) : { core: split.core, moved: {} };
  const toolsCore = helpers.core;
  const { gated, core: agentCore, glue } = gatedLines(read('server/agent.js'), legacy);
  const owners = moduleOwners(toolsSrc, blocks, toolsCore);
  const iface = {};
  const impl = {};
  for (const t of Object.keys(blocks)) { const b = splitBlock(blocks[t]); iface[t] = `${b.iface}\n${gated[t] || ''}`; impl[t] = `${b.impl}${helpers.moved[t] || ''}`; }
  const coreParts = [`server/tools.js\n${toolsCore}`, `server/agent.js\n${agentCore}`];
  const checkParts = CHECK_FILES.map((r) => `${r}\n${read(r)}`);
  const walk = (rel) => {
    for (const e of src.list(rel).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = `${rel}/${e.name}`;
      if (e.dir) { if (r !== 'server/tools') walk(r); continue; } // the area files are read as tools.js's blocks
      if (!/\.(js|mjs|cjs|md|json|txt|ps1)$/i.test(e.name) || r === 'server/tools.js' || r === 'server/agent.js' || CHECK_FILES.includes(r)) continue;
      const own = rel === 'server' ? owners[e.name] : null;
      if (own) for (const t of own) impl[t] = `${impl[t] || ''}${r}\n${read(r)}`;
      else coreParts.push(`${r}\n${read(r)}`);
    }
  };
  ['server', 'playbooks', 'knowledge'].forEach(walk);
  const names = [...new Set([...Object.keys(iface), ...Object.keys(impl)])];
  return { core: sha(coreParts.join('\n')), checks: sha(checkParts.join('\n')), ...(legacy ? {} : { glue: sha(glue), version }), tools: Object.fromEntries(names.map((t) => [t, { iface: sha(iface[t] || ''), impl: sha(impl[t] || '') }])), owners };
}

// The web server (index.js: the page, settings, sign-in, the connection agents are driven through)
// is checked by a few quick lessons, not all of them: a change there reruns these.
export const SERVER_SMOKE = ['l1-tip', 'l1-weather', 'l3-loan', 'l6-alert', 't-holidays-time'];
// The tools a lesson depends on: { offered } (their interface: what its role offers for its task) and
// { used } (their implementation too: what it called in this result; the server for smoke lessons).
export function lessonTools(task, used = []) {
  const { tools } = impactHashes();
  const all = Object.keys(tools);
  const role = ROLES[task.role || 'general'];
  const offered = role?.tools ? role.tools : (shortlist(task.task || '', all)?.names || all);
  const ran = [...used, ...(SERVER_SMOKE.includes(task.id) ? [SERVER] : [])];
  return { offered: [...new Set([...offered, ...ran])].filter((t) => all.includes(t)).sort(), used: [...new Set(ran)].filter((t) => all.includes(t)).sort() };
}

// True when `result` (from a run with impact hashes `then`) still counts for the code on disk. A
// result from before interface/implementation fingerprints (a plain hash per tool) doesn't, and
// neither does one from before the checks had their own fingerprint (its core then included them).
// A run sent back by the final-answer handling: its notices say so ("sent the agent back", "asked the
// agent to...", "asked again", "sorted it", "asked the user to sign in").
const SENT_BACK = /sent the agent back|asked the agent|asked again|asked for its final answer|added the check|sorted it|asked the user to sign in|asking the user to approve/i;
// So is one that asked the user something and went on working: its final checks were skipped while the
// question was open until 2026-11-03 (agent.js questionOpen), so a change there may decide it differently.
const ASKS = new Set(['ask_user', 'request_sign_in']);
export const sentBack = (result) => (result.notices || []).some((n) => SENT_BACK.test(n))
  || (result.toolCalls || []).some((c, i, all) => ASKS.has(c.name) && i < all.length - 1);
export function stillCounts(task, result, then) {
  if (!then?.core || !then.tools || !then.checks) return false;
  const now = impactHashes();
  if (then.core !== now.core) return false;
  const { offered, used } = lessonTools(task, result.toolNames || []);
  const same = (t, part) => typeof then.tools[t] === 'object' && then.tools[t]?.[part] === now.tools[t]?.[part];
  if (!offered.every((t) => same(t, 'iface')) || !used.every((t) => same(t, 'impl'))) return false;
  // Final-answer handling changed: only a run it sent back could go differently.
  if (then.glue !== now.glue && (!then.glue || sentBack(result))) return false;
  // ...or one today's final-answer checks would send back, passed or failed: h-homedepot-brand's made-up
  // links weren't sent back because the fact check then counted the agent's own words as a source, and
  // after that was fixed its failure still counted though today's code would act on it (2026-11-06).
  if (then.glue !== now.glue && (() => { try { return sendBacks(task.task || '', result).length > 0; } catch { return false; } })()) return false;
  // Checks unchanged, or changed but deciding exactly the same on this run's drafts and scripts.
  if (then.checks === now.checks) return true;
  return !!result.checkSig && checkSignature(runFor(task, result), result.sigAt ? new Date(result.sigAt) : new Date()) === result.checkSig;
}
