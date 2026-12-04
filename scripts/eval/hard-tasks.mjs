// Harder benchmark tasks: messy inputs, multi-file reasoning, long documents, constraints and
// multi-hop research. Same shape as tasks.mjs: setup(ws), task, grade(ws).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from 'docx';

function rng(seed) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}
const read = (ws, f) => { try { return fs.readFileSync(path.join(ws, f), 'utf8'); } catch { return null; } };
const result = (checks) => ({ pass: checks.every((c) => c[1]), checks: checks.map(([name, ok, info]) => `${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ` (${info})` : ''}`) });
const save = (ws, f, v) => fs.writeFileSync(path.join(ws, f), typeof v === 'string' ? v : JSON.stringify(v));
const key = (ws) => JSON.parse(read(ws, '.answer.json'));

export const HARD_TASKS = [
  {
    // Mixed date formats, "$1,234.50" amounts, duplicate rows and blank amounts.
    id: 'messy-data',
    role: 'office',
    setup(ws) {
      const r = rng(11);
      const lines = ['Date,Customer,Amount'];
      const clean = [];
      const fmt = (y, m, d, k) => [`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, `${m}/${d}/${y}`, `${String(d).padStart(2, '0')}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'][m - 1]}-${y}`][k];
      for (let i = 0; i < 150; i++) {
        const m = 1 + Math.floor(r() * 6);
        const d = 1 + Math.floor(r() * 28);
        const amt = Math.round((10 + r() * 2000) * 100) / 100;
        const cust = ['Acme', 'Globex', 'Initech', 'Umbrella', 'Hooli'][Math.floor(r() * 5)];
        const amountStr = r() < 0.5 ? `"$${amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}"` : amt.toFixed(2);
        const line = `${fmt(2026, m, d, Math.floor(r() * 3))},${cust},${amountStr}`;
        lines.push(line);
        clean.push({ m, amt });
        if (r() < 0.08) { lines.push(line); } // exact duplicate row: must be removed
        if (r() < 0.05) lines.push(`${fmt(2026, m, d, 0)},${cust},`); // blank amount: must be skipped
      }
      save(ws, 'transactions.csv', lines.join('\n'));
      const totals = {};
      for (const { m, amt } of clean) totals[m] = Math.round(((totals[m] || 0) + amt) * 100) / 100;
      save(ws, '.answer.json', totals);
    },
    task: 'transactions.csv in your workspace is messy: dates come in several formats, some amounts are written like "$1,234.50", some rows are exact duplicates (count each only once) and some have no amount (skip them). Compute the total amount for each month (all dates are in 2026) and save monthly.json as an object mapping month number ("1" to "6") to the total rounded to 2 decimals.',
    grade(ws) {
      const want = key(ws);
      let got;
      try { got = JSON.parse(read(ws, 'monthly.json')); } catch { got = null; }
      if (!got) return result([['monthly.json exists and is valid JSON', false]]);
      const bad = Object.keys(want).filter((m) => Math.abs(Number(got[m]) - want[m]) > 0.02);
      return result([['monthly totals', bad.length === 0, bad.length ? `wrong months ${bad.join(',')}; expected ${JSON.stringify(want)}` : '']]);
    },
  },
  {
    // The bug is in a helper two files away from where the symptom shows.
    id: 'hidden-bug',
    role: 'coder',
    setup(ws) {
      fs.mkdirSync(path.join(ws, 'billing'), { recursive: true });
      save(ws, 'billing/__init__.py', '');
      save(ws, 'billing/dates.py', `from datetime import date, timedelta


def days_between(start, end):
    """Number of days from start to end, counting both start and end days."""
    return (end - start).days


def month_days(year, month):
    if month == 12:
        return 31
    return (date(year, month + 1, 1) - timedelta(days=1)).day
`);
      save(ws, 'billing/rates.py', `DAILY_RATE = {"basic": 2.0, "pro": 5.5}


def rate_for(plan):
    return DAILY_RATE[plan.lower()]
`);
      save(ws, 'billing/invoice.py', `from billing.dates import days_between
from billing.rates import rate_for


def invoice_total(plan, start, end, discount_pct=0):
    days = days_between(start, end)
    total = days * rate_for(plan)
    return round(total * (1 - discount_pct / 100), 2)
`);
      save(ws, 'test_billing.py', `from datetime import date
from billing.invoice import invoice_total
from billing.dates import days_between, month_days

assert days_between(date(2026, 3, 1), date(2026, 3, 1)) == 1
assert days_between(date(2026, 3, 1), date(2026, 3, 31)) == 31
assert month_days(2026, 2) == 28
assert month_days(2026, 12) == 31
assert invoice_total("basic", date(2026, 3, 1), date(2026, 3, 10)) == 20.0
assert invoice_total("Pro", date(2026, 3, 1), date(2026, 3, 2), discount_pct=10) == 9.9
print("ALL TESTS PASSED")
`);
    },
    task: 'Customers report wrong invoice totals. The project in your workspace has tests in test_billing.py that currently fail. Find the root cause and fix it so `python test_billing.py` prints ALL TESTS PASSED. Do not change the tests.',
    grade(ws) {
      let out = '';
      try { out = execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['test_billing.py'], { cwd: ws, encoding: 'utf8', timeout: 20000 }); } catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
      const testsUnchanged = (read(ws, 'test_billing.py') || '').includes('discount_pct=10) == 9.9');
      return result([['tests pass', out.includes('ALL TESTS PASSED'), out.trim().split('\n').pop()], ['tests unchanged', testsUnchanged]]);
    },
  },
  {
    // ~25 pages of filler with four facts scattered through it; read_document returns it in parts.
    id: 'long-doc',
    role: 'office',
    async setup(ws) {
      const r = rng(5);
      const words = 'the committee reviewed general operational updates and noted routine progress across several ongoing initiatives without further changes to existing plans'.split(' ');
      const filler = () => Array.from({ length: 70 }, () => words[Math.floor(r() * words.length)]).join(' ') + '.';
      const facts = {
        8: 'Decision: the annual budget for the Riverside project was approved at 412,000 dollars.',
        23: 'Update: the Riverside project manager is now Priya Natarajan, replacing the previous lead.',
        41: 'Schedule: the Riverside opening date moved from May 4 to June 18.',
        57: 'Vendor: the selected construction vendor for Riverside is Halvorsen & Lee.',
      };
      const paras = [];
      for (let i = 0; i < 64; i++) {
        if (i % 8 === 0) paras.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(`Section ${i / 8 + 1}`)] }));
        paras.push(new Paragraph(filler()));
        if (facts[i]) paras.push(new Paragraph(`${filler()} ${facts[i]} ${filler()}`));
      }
      const doc = new Document({ sections: [{ children: [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun('Board minutes, 2026')] }), ...paras] }] });
      fs.writeFileSync(path.join(ws, 'minutes.docx'), await Packer.toBuffer(doc));
    },
    task: 'minutes.docx in your workspace is a long set of board minutes. Read all of it and answer: the approved Riverside budget (number in dollars), the current Riverside project manager, the new opening date, and the construction vendor. Save answers.json with keys "budget" (number), "manager", "opening_date" (like "June 1") and "vendor".',
    grade(ws) {
      let a;
      try { a = JSON.parse(read(ws, 'answers.json')); } catch { a = null; }
      if (!a) return result([['answers.json exists and is valid JSON', false]]);
      return result([
        ['budget', Number(String(a.budget).replace(/[$,]/g, '')) === 412000, String(a.budget)],
        ['manager', /priya natarajan/i.test(a.manager || ''), a.manager],
        ['opening_date', /june\s*18/i.test(a.opening_date || ''), a.opening_date],
        ['vendor', /halvorsen\s*&\s*lee/i.test(a.vendor || ''), a.vendor],
      ]);
    },
  },
  {
    // A small constraint puzzle; the grader checks the rules instead of one fixed answer.
    id: 'constraints',
    role: 'general',
    setup(ws) {
      save(ws, 'shifts.json', JSON.stringify({
        people: ['Avery', 'Blake', 'Casey', 'Drew'],
        days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        rules: [
          'Exactly one person works each day.',
          'Each person works at least 1 and at most 2 days.',
          'Avery cannot work Mon or Tue.',
          'Blake must work Wed.',
          'Casey cannot work two days in a row.',
          'Drew works Fri only if Casey works Mon.',
          'Casey works exactly 2 days.',
        ],
      }, null, 2));
    },
    task: 'shifts.json in your workspace describes a weekly shift schedule with rules. Find an assignment that satisfies every rule and save schedule.json as an object mapping each day ("Mon" to "Fri") to the person working it.',
    grade(ws) {
      let s;
      try { s = JSON.parse(read(ws, 'schedule.json')); } catch { s = null; }
      if (!s) return result([['schedule.json exists and is valid JSON', false]]);
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
      const people = ['Avery', 'Blake', 'Casey', 'Drew'];
      const count = (p) => days.filter((d) => s[d] === p).length;
      const casey = days.map((d) => s[d] === 'Casey');
      const checks = [
        ['every day has one valid person', days.every((d) => people.includes(s[d]))],
        ['1-2 days each', people.every((p) => count(p) >= 1 && count(p) <= 2)],
        ['Avery not Mon/Tue', s.Mon !== 'Avery' && s.Tue !== 'Avery'],
        ['Blake on Wed', s.Wed === 'Blake'],
        ['Casey never two days in a row', !casey.some((c, i) => c && casey[i + 1])],
        ['Drew Fri only if Casey Mon', s.Fri !== 'Drew' || s.Mon === 'Casey'],
        ['Casey exactly 2 days', count('Casey') === 2],
      ];
      return result(checks.map(([n, ok]) => [n, ok, ok ? '' : JSON.stringify(s)]));
    },
  },
  {
    // European CSV: semicolon separators and decimal commas. Naive parsing gives wrong sums.
    id: 'encoding-trap',
    role: 'office',
    setup(ws) {
      const r = rng(23);
      const rows = ['Produkt;Menge;Preis'];
      let total = 0;
      for (let i = 0; i < 40; i++) {
        const qty = 1 + Math.floor(r() * 9);
        const price = Math.round((1 + r() * 300) * 100) / 100;
        total += qty * price;
        rows.push(`Artikel ${i + 1};${qty};${price.toFixed(2).replace('.', ',')}`);
      }
      fs.writeFileSync(path.join(ws, 'bestellung.csv'), '﻿' + rows.join('\r\n'), 'utf8');
      save(ws, '.answer.json', { total: Math.round(total * 100) / 100 });
    },
    task: 'bestellung.csv in your workspace is an order export from a German system (columns: product, quantity, unit price). Compute the order total (sum of quantity x unit price) and write total.txt containing only the number rounded to 2 decimals, using a dot as the decimal separator.',
    grade(ws) {
      const want = key(ws).total;
      const got = Number((read(ws, 'total.txt') || '').trim());
      return result([['order total', Math.abs(got - want) < 0.01, `expected ${want.toFixed(2)}, got ${got}`]]);
    },
  },
  {
    // Two hops: which version introduced the feature, then when that version was released.
    id: 'multi-hop',
    role: 'researcher',
    setup() {},
    task: 'Which Python version introduced the match statement (structural pattern matching), and on what date was that version first released? Write answer.txt containing only "<version>, <YYYY-MM-DD>".',
    grade(ws) {
      const t = (read(ws, 'answer.txt') || '').trim();
      return result([['version and release date', /^(Python\s*)?3\.10(\.0)?,\s*2021-10-04$/i.test(t), `got "${t}"`]]);
    },
  },
  {
    // Ten meeting notes; action items appear in different phrasings.
    id: 'notes-extract',
    role: 'office',
    setup(ws) {
      fs.mkdirSync(path.join(ws, 'notes'), { recursive: true });
      const items = [
        ['Maria', 'send the revised budget to finance'],
        ['Tom', 'book the venue for the offsite'],
        ['Maria', 'review the vendor contract'],
        ['Jin', 'update the onboarding guide'],
        ['Tom', 'fix the login bug on the portal'],
        ['Ola', 'prepare the Q3 sales deck'],
        ['Jin', 'schedule interviews with candidates'],
      ];
      const styles = [
        (o, t) => `ACTION: ${o} to ${t}.`,
        (o, t) => `- [ ] ${t} (owner: ${o})`,
        (o, t) => `${o} agreed to ${t} by Friday.`,
        (o, t) => `Next step: ${t}. Assigned to ${o}.`,
      ];
      const chatter = ['We reviewed last week\'s numbers.', 'No blockers were raised.', 'Discussion about the roadmap continued.', 'Everyone agreed the demo went well.', 'The team discussed hiring plans in general.'];
      for (let n = 1; n <= 10; n++) {
        const lines = [`Meeting notes #${n}`, '', chatter[n % 5], chatter[(n + 2) % 5]];
        const item = items[n - 1];
        if (item) lines.push(styles[(n - 1) % 4](...item));
        lines.push(chatter[(n + 3) % 5]);
        save(ws, `notes/meeting-${String(n).padStart(2, '0')}.txt`, lines.join('\n'));
      }
      save(ws, '.answer.json', items);
    },
    task: 'The notes folder in your workspace has 10 meeting notes. Extract every action item (a task someone was assigned or agreed to do) and save actions.csv with columns owner,task and one row per action item. Ignore general discussion.',
    grade(ws) {
      const want = key(ws);
      const t = read(ws, 'actions.csv');
      if (!t) return result([['actions.csv exists', false]]);
      const rows = t.trim().split(/\r?\n/).slice(1).map((l) => l.toLowerCase());
      const found = want.filter(([o, task]) => rows.some((r) => r.includes(o.toLowerCase()) && task.toLowerCase().split(' ').slice(0, 3).every((w) => r.includes(w))));
      return result([
        ['all action items found', found.length === want.length, `${found.length}/${want.length}`],
        ['no extra rows', rows.filter((r) => r.trim()).length === want.length, `${rows.filter((r) => r.trim()).length} rows`],
      ]);
    },
  },
];
