// The user's own travel tool (travel-browser-agent: flights, hotels, cars, whole-trip plans across many
// booking sites). Offered to agents only while it's installed: its folder exists and holds a built
// travel-agent.exe. Agent Studio runs the newest build in dist\ (that project's rule: run the compiled
// binary, never change its source), from its own folder so its settings and caches apply, and only
// its search commands; the ones that change its saved state (watch, booked, ...) are refused.
// Location: data/settings.json "travelAgentDir", else the folder next to Agent Studio's.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalizeDate } from './records.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function configuredDir() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'settings.json'), 'utf8'));
    if (s.travelAgentDir) return path.resolve(s.travelAgentDir);
  } catch { /* defaults */ }
  return process.env.AGENT_STUDIO_TRAVEL_AGENT_DIR || path.join(ROOT, '..', 'travel-browser-agent');
}

// dist\vX.Y.Z\travel-agent\travel-agent.exe, newest version first. Nothing polls: whether it's
// installed (which decides if agents are offered the tool) is remembered for 10 minutes, and the
// version is looked up fresh each time it's about to run, so a new release is always the one used.
let cache = { at: 0, value: null };
export function travelAgentExe({ fresh = false } = {}) {
  if (!fresh && Date.now() - cache.at < 10 * 60000) return cache.value;
  let value = null;
  try {
    const dir = configuredDir();
    const versions = fs.readdirSync(path.join(dir, 'dist'))
      .map((v) => ({ v, n: v.match(/^v(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number) }))
      .filter((x) => x.n)
      .sort((a, b) => b.n[0] - a.n[0] || b.n[1] - a.n[1] || b.n[2] - a.n[2]);
    for (const { v } of versions) {
      const exe = path.join(dir, 'dist', v, 'travel-agent', 'travel-agent.exe');
      // A new release is used as soon as it's built; one still being written (changed in the last
      // minute) is skipped until it's finished, so a half-built program is never run.
      const st = fs.existsSync(exe) ? fs.statSync(exe) : null;
      if (st && st.size > 0 && Date.now() - st.mtimeMs > 60000) { value = { dir, exe, version: v }; break; }
    }
  } catch { value = null; }
  cache = { at: Date.now(), value };
  return value;
}

// Plain fields -> the program's command line. A 9B model given a free-form argument list once got
// stuck repeating a sentence inside it until its whole context was full; named fields it fills fine.
// Dates and times are taken as people write them ("January 23, 2027", "4:20 PM").
export const TRAVEL_COMMANDS = ['plan', 'flight', 'car', 'stay', 'deals', 'trip', 'doctor'];

export const REGION_AIRPORTS = {
  west: 'LAS,DEN,PHX,LAX,SFO,SEA',
  'the west': 'LAS,DEN,PHX,LAX,SFO,SEA',
  'out west': 'LAS,DEN,PHX,LAX,SFO,SEA',
  'western us': 'LAS,DEN,PHX,LAX,SFO,SEA',
  'west us': 'LAS,DEN,PHX,LAX,SFO,SEA',
  'west coast': 'LAX,SFO,SEA,SAN,PDX',
  'pacific northwest': 'SEA,PDX',
  pnw: 'SEA,PDX',
  northwest: 'SEA,PDX',
  california: 'LAX,SFO,SAN,OAK,SJC',
  cali: 'LAX,SFO,SAN,OAK,SJC',
  'northern california': 'SFO,OAK,SJC,SMF',
  norcal: 'SFO,OAK,SJC,SMF',
  'bay area': 'SFO,OAK,SJC',
  'southern california': 'LAX,SAN,SNA,ONT,BUR',
  socal: 'LAX,SAN,SNA,ONT,BUR',
  'mountain west': 'DEN,PHX,LAS,SLC,ABQ',
  rockies: 'DEN,SLC,BZN,ASE',
  southwest: 'PHX,LAS,ABQ,TUS',
  florida: 'MCO,MIA,FLL,TPA',
  northeast: 'NYC,BOS,DCA,PHL',
  'east coast': 'NYC,BOS,DCA,PHL',
  texas: 'DFW,IAH,AUS,SAT',
  midwest: 'ORD,DTW,MSP,STL',
  europe: 'LHR,CDG,DUB,MAD,FCO',
};

// Expands coarse regional destination aliases (e.g. "west", "california") into comma-separated airport codes.
export function expandTravelDestination(to) {
  const raw = String(to || '').trim();
  if (!raw || raw.includes(',') || raw.includes(';')) return raw;
  return REGION_AIRPORTS[raw.toLowerCase()] || raw;
}

const REGION_KEYS_BY_LENGTH = Object.keys(REGION_AIRPORTS).sort((a, b) => b.length - a.length);

// Infers a regional airport list from the user's request when the model omits `to` on a region flight/trip query.
export function inferRegionDestination(request = '') {
  const text = String(request || '');
  for (const key of REGION_KEYS_BY_LENGTH) {
    const clean = key.replace(/^the\s+/, '');
    const esc = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b(?:to|in|across|around)\\s+(?:the\\s+)?${esc}\\b`, 'i').test(text)) {
      return REGION_AIRPORTS[key];
    }
  }
  return '';
}

// Auto-repairs common small-model travel argument mistakes (e.g. YYYY-MM in depart/return, region names in to,
// or month scans omitted nights) before validation throws.
export function repairTravelFields(command, fields = {}) {
  const f = fields && typeof fields === 'object' ? { ...fields } : {};
  const cmd = String(command || '').toLowerCase();
  if (['flight', 'trip'].includes(cmd) && f.to && !/^any(where)?$/i.test(String(f.to).trim())) {
    f.to = expandTravelDestination(f.to);
  }
  const MONTH_LIST_RE = /^\d{4}-\d\d(?:\s*,\s*\d{4}-\d\d)*$/;
  if (MONTH_LIST_RE.test(String(f.depart ?? '').trim())) {
    if (!f.month) f.month = String(f.depart).trim().replace(/\s+/g, '');
    delete f.depart;
  }
  if (MONTH_LIST_RE.test(String(f.return ?? '').trim())) {
    if (!f.month) f.month = String(f.return).trim().replace(/\s+/g, '');
    delete f.return;
  }
  if (['flight', 'trip', 'plan'].includes(cmd) && f.month && !f.depart && !f.nights) {
    f.nights = '3-4';
  }
  return f;
}
function day(v, name) {
  if (v === undefined || v === null || v === '') return null;
  const d = normalizeDate(v);
  if (!d) throw new Error(`${name} must be a date like 2027-01-23, not "${v}".`);
  return d;
}
function clock(v, name) {
  if (!v) return null;
  const m = String(v).trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/);
  if (!m) throw new Error(`${name} must be a time like 16:20 or 4:20 PM, not "${v}".`);
  let h = Number(m[1]);
  const ap = (m[3] || '').replace(/\./g, '');
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || Number(m[2] || 0) > 59) throw new Error(`${name}: "${v}" isn't a time.`);
  return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
}
const code = (v) => String(v || '').trim().toUpperCase().replace(/\s+/g, '');
// stay --arrive/--leave are flight times: the car is priced from 1 hour after landing to 2 hours
// before take-off. Passing car times there once priced a 5 PM-6 AM rental as 6 PM-4 AM.
const PICKUP_AFTER_LANDING_H = 1;
const RETURN_BEFORE_FLIGHT_H = 2;
function shift(hhmm, hours) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  const t = (((h * 60 + m + hours * 60) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
export function buildArgs(command, f = {}) {
  f = repairTravelFields(command, f);
  // "trip" with no destination means "where can I go": that's plan anywhere. An agent asked for cheap
  // destinations called trip without one, got an error, and made up dates for 16 manual searches.
  if (command === 'trip' && (!f.to || /^any(where)?$/i.test(String(f.to).trim()))) return buildArgs('plan', { ...f, to: 'anywhere' });
  const need = (cond, msg) => { if (!cond) throw new Error(msg); };
  const depart = day(f.depart, 'depart');
  const ret = day(f.return, 'return');
  const n = (v) => (v === undefined || v === null || v === '' ? null : String(Math.max(1, Math.round(Number(v)) || 1)));
  const a = [];
  if (command === 'plan') {
    need(f.from, 'plan needs from (home airport, e.g. CMH).');
    // The destination is a required positional argument ("Nashville", or "anywhere"): without it
    // every plan failed with a usage error, three times in a row in one lesson.
    a.push(String(f.to || 'anywhere').trim().slice(0, 80), '--from', code(f.from));
    if (f.car === false) a.push('--no-car');
    if (depart) a.push('--depart', depart);
    if (ret) a.push('--return', ret);
    if (!depart && f.month) a.push('--month', String(f.month).slice(0, 7));
    need(depart || f.month, 'plan needs depart (and return) dates, or month (YYYY-MM).');
    if (f.nights) a.push('--nights', String(f.nights));
    if (n(f.travelers)) a.push('--pax', n(f.travelers));
    // "Anywhere" scans every destination: the full scan ran past 15 minutes and was killed, so it is
    // always the quick one (3-4 minutes) unless quick is explicitly false.
    if (f.quick || /^anywhere$/i.test(String(f.to || 'anywhere').trim())) a.push('--quick'); // even if quick=false was passed (an agent did)
  } else if (command === 'flight') {
    need(f.from && f.to, 'flight needs from and to airports (e.g. CMH, DEN).');
    // Fixed dates, or "the cheapest dates in a month" (month + nights) for flexible travelers.
    need(depart || f.month, 'flight needs depart (YYYY-MM-DD), or month (YYYY-MM) with nights for flexible dates.');
    a.push('--origin', code(f.from), '--destination', code(f.to));
    if (depart) a.push('--depart', depart);
    if (ret) a.push('--return', ret);
    if (!depart && f.month) a.push('--month', String(f.month).slice(0, 7));
    if (!depart && f.nights) a.push('--duration', String(f.nights));
    if (n(f.flex_days)) a.push('--flex', n(f.flex_days));
    if (f.weekends) a.push('--weekends');
    if (Number(f.max_price) > 0) a.push('--max-price', String(Math.round(Number(f.max_price))));
    if (n(f.travelers)) a.push('--passengers', n(f.travelers));
    if (f.nonstop) a.push('--nonstop');
  } else if (command === 'car') {
    // A car has one airport; the model puts it under from or to, so either works.
    const airport = f.to || f.from;
    need(airport, 'car needs the pick-up airport (e.g. ABQ) in to.');
    need(depart && ret, 'car needs depart (pick-up date) and return (drop-off date).');
    a.push('--pickup', code(airport), '--pickup-date', depart, '--dropoff-date', ret);
    const pt = clock(f.pickup_time, 'pickup_time') || shift(clock(f.flight_lands, 'flight_lands'), PICKUP_AFTER_LANDING_H);
    const dt = clock(f.dropoff_time, 'dropoff_time') || shift(clock(f.flight_leaves, 'flight_leaves'), -RETURN_BEFORE_FLIGHT_H);
    if (pt) a.push('--pickup-time', pt);
    if (dt) a.push('--dropoff-time', dt);
  } else if (command === 'stay' || command === 'deals') {
    need(f.to, `${command} needs to: the destination city (e.g. "Denver, CO").`);
    need(depart, `${command} needs depart (check-in date).`);
    a.push(String(f.to).trim().slice(0, 80), '--dates', depart);
    if (ret) a.push(ret);
    if (n(f.travelers)) a.push('--guests', n(f.travelers));
    if (command === 'deals' && !ret && f.nights) a.push('--nights', String(f.nights));
    if (command === 'stay' && f.car) {
      a.push('--car');
      // Flight times as given; car times converted to the flight times that give them.
      const lands = clock(f.flight_lands, 'flight_lands') || shift(clock(f.pickup_time, 'pickup_time'), -PICKUP_AFTER_LANDING_H);
      const leaves = clock(f.flight_leaves, 'flight_leaves') || shift(clock(f.dropoff_time, 'dropoff_time'), RETURN_BEFORE_FLIGHT_H);
      if (lands) a.push('--arrive', lands);
      if (leaves) a.push('--leave', leaves);
    }
  } else if (command === 'trip') {
    need(f.from && f.to, 'trip needs from and to.');
    a.push('--origin', code(f.from), '--destination', code(f.to));
    if (depart) a.push('--depart', depart);
    if (ret) a.push('--return', ret);
    if (!depart && f.month) a.push('--month', String(f.month).slice(0, 7));
    need(depart || f.month, 'trip needs depart dates or month.');
    if (f.nights) a.push('--duration', String(f.nights));
    if (n(f.travelers)) a.push('--passengers', n(f.travelers), '--guests', n(f.travelers));
    if (n(f.flex_days)) a.push('--flex', n(f.flex_days));
    if (f.weekends) a.push('--weekends');
    if (f.nonstop) a.push('--nonstop');
    if (Number(f.budget) > 0) a.push('--budget', String(Math.round(Number(f.budget))));
  } else if (command !== 'doctor') {
    throw new Error(`command must be one of ${TRAVEL_COMMANDS.join(', ')}.`);
  }
  // These open visible browser windows unless told otherwise; run them in the background.
  if (['flight', 'car', 'trip'].includes(command)) a.push('--headless');
  return a;
}

export const SEARCH_COMMANDS =['plan', 'flight', 'car', 'stay', 'deals', 'trip', 'compare', 'unmask', 'search', 'inspect', 'doctor'];
const STATEFUL_FLAGS = /^--(watch|home)$/; // stay --watch saves a nightly job

// ---- compatibility with new releases ----------------------------------------------------------
// The travel agent is updated independently and the newest release is used automatically. Its
// options are checked once per release against the ones buildArgs sends: an option a release doesn't
// accept is left out (with a note) instead of failing every search the way a missing destination once
// failed every plan. Results are kept in data/travel-compat.json.
const COMPAT_FILE = path.join(ROOT, 'data', 'travel-compat.json');
const SENDS = {
  plan: ['--from', '--depart', '--return', '--month', '--nights', '--pax', '--quick', '--no-car'],
  flight: ['--origin', '--destination', '--depart', '--return', '--month', '--duration', '--flex', '--weekends', '--max-price', '--passengers', '--nonstop', '--headless'],
  car: ['--pickup', '--pickup-date', '--dropoff-date', '--pickup-time', '--dropoff-time', '--headless'],
  stay: ['--dates', '--guests', '--car', '--arrive', '--leave'],
  deals: ['--dates', '--guests', '--nights'],
  trip: ['--origin', '--destination', '--depart', '--return', '--month', '--duration', '--passengers', '--guests', '--flex', '--weekends', '--nonstop', '--budget', '--headless'],
};
function helpText(t, command) {
  return new Promise((resolve) => {
    let out = '';
    const child = spawn(t.exe, [command, '-h'], { cwd: t.dir, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } resolve(out); }, 30000);
    child.stdout.on('data', (b) => { out += b; });
    child.stderr.on('data', (b) => { out += b; });
    child.on('close', () => { clearTimeout(timer); resolve(out); });
    child.on('error', () => { clearTimeout(timer); resolve(out); });
  });
}
const compat = new Map(); // version -> Promise<{ [command]: Set of accepted flags | null }>
export function compatibility(t) {
  if (compat.has(t.version)) return compat.get(t.version);
  const job = (async () => {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(COMPAT_FILE, 'utf8')); } catch { /* first check */ }
    if (saved.version === t.version && saved.accepted) return Object.fromEntries(Object.entries(saved.accepted).map(([c, f]) => [c, f ? new Set(f) : null]));
    const accepted = {};
    for (const command of Object.keys(SENDS)) {
      const text = await helpText(t, command);
      const flags = new Set(text.match(/--[a-z][a-z-]*/g) || []);
      accepted[command] = flags.size ? flags : null; // null: couldn't read the help, so don't filter
    }
    const missing = Object.entries(SENDS).flatMap(([c, fl]) => (accepted[c] ? fl.filter((f) => !accepted[c].has(f)).map((f) => `${c} ${f}`) : []));
    try {
      fs.writeFileSync(COMPAT_FILE, JSON.stringify({ version: t.version, checkedAt: new Date().toISOString(), missing, accepted: Object.fromEntries(Object.entries(accepted).map(([c, s]) => [c, s ? [...s] : null])) }, null, 1));
    } catch { /* optional */ }
    if (missing.length) console.log(`  Travel agent ${t.version}: options Agent Studio sends that it no longer accepts: ${missing.join(', ')}`);
    return accepted;
  })();
  compat.set(t.version, job);
  return job;
}
// Removes options this release doesn't accept (and their values). Returns { args, dropped }.
export function fitArgs(command, args, accepted) {
  const ok = accepted?.[command];
  if (!ok) return { args, dropped: [] };
  const out = [];
  const dropped = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--') && !ok.has(a)) {
      dropped.push(a);
      while (i + 1 < args.length && !args[i + 1].startsWith('--')) i++; // its values
      continue;
    }
    out.push(a);
  }
  return { args: out, dropped };
}

let busy = Promise.resolve(); // one run at a time: each run drives several browsers

// Runs one command. onOutput(text) streams to the agent's terminal panel. Resolves with the output.
export function runTravelAgent(command, args = [], { signal, onOutput, timeoutMs = 15 * 60 * 1000 } = {}) {
  const t = travelAgentExe({ fresh: true }); // the newest release, right now
  if (!t) return Promise.reject(new Error('The travel agent isn\'t installed (no built travel-agent.exe found).'));
  if (!SEARCH_COMMANDS.includes(command)) return Promise.reject(new Error(`Only these travel agent commands are allowed: ${SEARCH_COMMANDS.join(', ')}.`));
  args = (Array.isArray(args) ? args : []).map(String).filter((a) => a.length && a.length < 200);
  const bad = args.find((a) => STATEFUL_FLAGS.test(a));
  if (bad) return Promise.reject(new Error(`${bad} changes the travel agent's saved jobs; that's not allowed from Agent Studio.`));
  let note = '';
  const run = busy.then(async () => {
    const fit = fitArgs(command, args, await compatibility(t).catch(() => null));
    if (fit.dropped.length) note = `(Note: travel agent ${t.version} doesn't accept ${fit.dropped.join(', ')}, so ${fit.dropped.length > 1 ? 'they were' : 'it was'} left out of this search. Mention it if it matters for the answer.)\nCOUNTS: OPTIONS NOT APPLIED=${fit.dropped.length}\n`;
    args = fit.args;
  }).then(() => new Promise((resolve, reject) => {
    // No shell: arguments go to the program as-is, so nothing in them can run as a command.
    const child = spawn(t.exe, [command, ...args], { cwd: t.dir, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    let out = '';
    const add = (b) => {
      const s = b.toString('utf8').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
      out += s;
      if (out.length > 400000) out = out.slice(-200000);
      onOutput?.(s);
    };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    const stop = () => { try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); } catch { child.kill(); } };
    const timer = setTimeout(() => { stop(); reject(new Error(`The travel agent didn't finish within ${Math.round(timeoutMs / 60000)} minutes; it was stopped.`)); }, timeoutMs);
    signal?.addEventListener('abort', () => { stop(); reject(new Error('Stopped.')); }, { once: true });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out: `${note}${out.trim()}`, version: t.version });
    });
  }));
  busy = run.catch(() => {});
  return run;
}
