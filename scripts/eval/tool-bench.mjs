// Tool benchmark: is each Agent Studio tool getting better at its job, for anyone? Lessons grade the
// agents; this grades the tools themselves, with no model: each task calls a tool the way an agent
// would, for people in different places with different needs, and checks what must be true of a good
// answer whatever today's live prices and listings are (enough results, the right kind, real links,
// totals that add up). Scores go to data/tool-bench.json and into INTELLIGENCE.md snapshots; the
// autopilot runs it with each release. The user asked for this (2026-10-24, "implement 1,3").
//   node scripts/eval/tool-bench.mjs [--only directions,job_search]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTools } from '../../server/tools.js';
import { AgentBrowser } from '../../server/browser.js';
import { scheduleOutOfOrder } from '../../server/factcheck.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BENCH_FILE = path.join(ROOT, 'data', 'tool-bench.json');
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const lines = (t, re) => String(t).split('\n').filter((l) => re.test(l));
const links = (t) => String(t).match(/https?:\/\/[^\s)\]>"'|]+/g) || [];
const DIRECT = /greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|bamboohr\.com|breezy\.hr|myworkdayjobs|icims\.com|rippling\.com|jobvite\.com|recruitee\.com|dayforcehcm|applytojob|oraclecloud|hcmUI/;

// { id, tool, args, checks: [[name, (out) => bool]], yield: (out) => number } — yield is the size of a
// good answer (results found), tracked over time; checks are pass/fail.
export const BENCH = [
  { id: 'drive-cities', tool: 'directions', args: { from: 'Columbus, OH', to: 'Chicago, IL' },
    checks: [['distance 330-380 miles', (o) => { const m = Number((o.match(/(\d[\d,]*) miles/) || [])[1]?.replace(',', '')); return m >= 330 && m <= 380; }]] },
  { id: 'drive-landmarks', tool: 'directions', args: { from: 'Space Needle, Seattle, WA', to: 'Pike Place Market, Seattle, WA' },
    checks: [['found both landmarks, under 5 miles', (o) => Number((o.match(/(\d+) miles/) || [])[1]) < 5]] },
  { id: 'itinerary', tool: 'itinerary', args: { arrive: `${day(40)} 2:05 PM`, depart: `${day(43)} 8:15 AM`, sights: 'Art Institute of Chicago (3); Navy Pier (2); Millennium Park (1.5)', city: 'Chicago, IL', airport: "Chicago O'Hare International Airport" },
    checks: [['time order, one check-in and check-out', (o) => scheduleOutOfOrder(o).length === 0], ['all three sights placed', (o) => !/Didn't fit/.test(o)], ['airport 2 h before the flight', (o) => /6:15 AM — At the airport/.test(o)]] },
  { id: 'weather', tool: 'weather', args: { location: 'Denver, CO', days: 3 },
    checks: [['three days of forecast', (o) => (o.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*/g) || []).length >= 3]] },
  { id: 'places', tool: 'places', args: { what: 'coffee', location: 'Portland, OR' },
    yield: (o) => lines(o, /^\s*(\d+\.|-)\s/).length, checks: [['5+ places', (o) => lines(o, /^\s*(\d+\.|-)\s/).length >= 5]] },
  { id: 'hotels', tool: 'deal_search', args: { kind: 'hotel', where: 'Austin, Texas, United States', checkin: day(60), checkout: day(62), adults: 2 },
    yield: (o) => lines(o, /^\d+\.\s+(about )?\$/).length,
    checks: [['5+ priced hotels', (o) => lines(o, /^\d+\.\s+(about )?\$/).length >= 5], ['totals with tax shown', (o) => /with tax/.test(o)], ['cheapest first', (o) => { const p = lines(o, /^\d+\.\s+(about )?\$/).map((l) => Number(l.match(/\$([\d,]+)/)[1].replace(/,/g, ''))); return p.length > 1 && p.every((v, i) => !i || v >= p[i - 1] * 0.9); }]] },
  { id: 'stay', tool: 'deal_search', args: { kind: 'stay', where: 'Asheville, North Carolina', checkin: day(50), checkout: day(53), adults: 2 },
    checks: [['one verdict over hotels and Airbnb', (o) => /Cheapest overall:/.test(o)], ['Airbnb listings read', (o) => /airbnb\.com\/rooms\//.test(o)]] },
  { id: 'size', tool: 'deal_search', args: { kind: 'size', query: 'hoka clifton', gender: 'men', sizes: '10', width: 'wide' },
    yield: (o) => lines(o, /^- \$/).length,
    checks: [['an in-stock pair found', (o) => lines(o, /^- \$/).length >= 1], ['every line is size 10 and wide', (o) => lines(o, /^- \$/).every((l) => /\b10(\.0)?\b/.test(l) && /wide|2e|4e/i.test(l))]] },
  { id: 'grocery', tool: 'deal_search', args: { kind: 'grocery', zip: '60614' },
    yield: (o) => lines(o, /\$\d/).length, checks: [['10+ priced items', (o) => lines(o, /\$\d/).length >= 10]] },
  { id: 'product', tool: 'deal_search', args: { kind: 'product', query: 'AirPods Pro 2' },
    yield: (o) => lines(o, /\$\d/).length, checks: [['2+ stores with a price', (o) => lines(o, /\$\d/).length >= 2]] },
  { id: 'jobs-remote', tool: 'job_search', args: { query: 'help desk, IT support', location: 'remote', level: 'entry' },
    yield: (o) => lines(o, /^- /).length,
    checks: [['10+ jobs', (o) => lines(o, /^- /).length >= 10], ['most link to the employer\'s application', (o) => { const l = links(o.split('\n').filter((x) => /^- /.test(x)).join('\n')); return l.length > 0 && l.filter((u) => DIRECT.test(u)).length / l.length >= 0.5; }], ['none abroad', (o) => !/\b(India|Philippines|UK|Canada only|LATAM)\b/.test(lines(o, /^- /).join('\n'))]] },
  { id: 'jobs-local', tool: 'job_search', args: { query: 'registered nurse', location: 'Phoenix AZ', level: 'any' },
    yield: (o) => lines(o, /^- /).length, checks: [['5+ jobs', (o) => lines(o, /^- /).length >= 5]] },
  { id: 'search-quoted', tool: 'web_search', args: { query: '"Golden Gate Bridge" toll price' },
    checks: [['results name the quoted thing', (o) => (o.match(/golden gate bridge/gi) || []).length >= 3]] },
  { id: 'page-read', tool: 'fetch_url', args: { url: 'https://www.python.org/downloads/' },
    // The first version of this check wanted "Download Python 3.x" and failed a correct read (the page
    // says "Python 3.15.1 ... Download"): checks test what must be true, not one wording.
    checks: [['reads the page and its release list', (o) => /python\.org/i.test(o) && (o.match(/Python 3\.\d+\.\d+/g) || []).length >= 2]] },
];

export async function runBench({ only = [] } = {}) {
  const workspace = path.join(ROOT, 'workspaces', 'claude');
  fs.mkdirSync(workspace, { recursive: true });
  const browser = new AgentBrowser({ isolated: true, id: 'tool-bench' });
  const agent = { id: 'tool-bench', name: 'tool-bench', role: 'general', workspace, browser, messages: [], taskMemo: null, currentRequest: () => '', recordFileChange: () => {}, setActivity: () => {}, askUser: async () => '', hub: { broadcast: () => {} } };
  const tools = createTools(agent);
  const results = [];
  for (const t of BENCH.filter((b) => !only.length || only.includes(b.id) || only.includes(b.tool))) {
    const t0 = Date.now();
    let out = '';
    let error = '';
    try { out = String(await Promise.race([tools[t.tool].run(t.args, { signal: AbortSignal.timeout(5 * 60000) }), new Promise((_, r) => setTimeout(() => r(new Error('took over 5 minutes')), 5 * 60000))]) ?? ''); } catch (e) { error = e.message; }
    const checks = t.checks.map(([name, ok]) => [name, !error && !!(() => { try { return ok(out); } catch { return false; } })()]);
    results.push({ id: t.id, tool: t.tool, pass: checks.every(([, ok]) => ok), checks, yield: t.yield && !error ? t.yield(out) : null, seconds: Math.round((Date.now() - t0) / 1000), error: error.slice(0, 200) });
    console.log(`${results.at(-1).pass ? 'ok  ' : 'FAIL'} ${t.id} (${t.tool}, ${results.at(-1).seconds}s)${results.at(-1).yield != null ? ` ${results.at(-1).yield} results` : ''}${checks.filter(([, ok]) => !ok).map(([n]) => `\n       failed: ${n}`).join('')}${error ? `\n       error: ${error.slice(0, 160)}` : ''}`);
  }
  await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 10000))]);
  const run = { at: new Date().toISOString(), passed: results.filter((r) => r.pass).length, total: results.length, results };
  let history = [];
  try { history = JSON.parse(fs.readFileSync(BENCH_FILE, 'utf8')); } catch { /* first run */ }
  if (!only.length) fs.writeFileSync(BENCH_FILE, JSON.stringify([...history, run].slice(-60), null, 1));
  return run;
}

// The latest full run, for INTELLIGENCE.md: { at, passed, total, yields: { id: n } }.
export function latestBench() {
  try {
    const run = JSON.parse(fs.readFileSync(BENCH_FILE, 'utf8')).at(-1);
    return run && { at: run.at.slice(0, 10), passed: run.passed, total: run.total, failing: run.results.filter((r) => !r.pass).map((r) => r.id), yields: Object.fromEntries(run.results.filter((r) => r.yield != null).map((r) => [r.id, r.yield])) };
  } catch { return null; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--only');
  const run = await runBench({ only: i > 0 ? String(process.argv[i + 1] || '').split(',').filter(Boolean) : [] });
  console.log(`\n${run.passed}/${run.total} tool tasks passed.`);
  process.exit(0);
}
