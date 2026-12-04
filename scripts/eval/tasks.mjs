// Benchmark tasks for Ruvo agents. Each task prepares input files in a fresh workspace,
// gives the agent an instruction, and grades the result automatically (no model involved).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';

// Small deterministic random generator so inputs (and answers) never change between runs.
function rng(seed) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}
const read = (ws, f) => { try { return fs.readFileSync(path.join(ws, f), 'utf8'); } catch { return null; } };
const result = (checks) => ({ pass: checks.every((c) => c[1]), checks: checks.map(([name, ok, info]) => `${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ` (${info})` : ''}`) });

export const TASKS = [
  {
    id: 'csv-stats',
    role: 'office',
    setup(ws) {
      const r = rng(42);
      const regions = ['North', 'South', 'East', 'West'];
      const rows = ['order_id,region,amount'];
      for (let i = 1; i <= 240; i++) rows.push(`${1000 + i},${regions[Math.floor(r() * 4)]},${(20 + r() * 900).toFixed(2)}`);
      fs.writeFileSync(path.join(ws, 'sales.csv'), rows.join('\n'));
    },
    task: 'sales.csv in your workspace lists orders (order_id, region, amount). Compute: (1) total amount per region, rounded to 2 decimals, (2) the region with the highest total, (3) how many orders have an amount over 500. Save the answer as results.json with exactly these keys: "totals" (object of region -> total), "top_region" (string), "orders_over_500" (number).',
    grade(ws) {
      const lines = read(ws, 'sales.csv').trim().split('\n').slice(1).map((l) => l.split(','));
      const totals = {};
      for (const [, region, amount] of lines) totals[region] = (totals[region] || 0) + Number(amount);
      const top = Object.entries(totals).sort((a, b) => b[1] - a[1])[0][0];
      const over = lines.filter((l) => Number(l[2]) > 500).length;
      let got;
      try { got = JSON.parse(read(ws, 'results.json')); } catch { got = null; }
      if (!got || typeof got !== 'object') return result([['results.json exists and is valid JSON', false]]);
      const totalsOk = Object.keys(totals).every((k) => Math.abs((got.totals?.[k] ?? -1) - totals[k]) < 0.02);
      return result([
        ['totals per region', totalsOk, totalsOk ? '' : `expected ${JSON.stringify(Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, +v.toFixed(2)])))}`],
        ['top_region', got.top_region === top, `expected ${top}, got ${got.top_region}`],
        ['orders_over_500', got.orders_over_500 === over, `expected ${over}, got ${got.orders_over_500}`],
      ]);
    },
  },
  {
    id: 'bugfix',
    role: 'coder',
    setup(ws) {
      fs.writeFileSync(path.join(ws, 'stats.py'), `def mean(values):
    """Average of a list of numbers; 0 for an empty list."""
    return sum(values) / len(values)


def median(values):
    """Middle value; average of the two middle values for even-length lists."""
    s = sorted(values)
    mid = len(s) // 2
    return s[mid]


def percent_change(old, new):
    """Percentage change from old to new, rounded to 1 decimal."""
    return round((new - old) / new * 100, 1)
`);
      fs.writeFileSync(path.join(ws, 'test_stats.py'), `from stats import mean, median, percent_change

assert mean([2, 4, 6]) == 4
assert mean([]) == 0
assert median([3, 1, 2]) == 2
assert median([4, 1, 3, 2]) == 2.5
assert percent_change(50, 75) == 50.0
assert percent_change(200, 150) == -25.0
print("ALL TESTS PASSED")
`);
    },
    task: 'In your workspace, test_stats.py tests the functions in stats.py, and some tests fail. Fix the bugs in stats.py so that `python test_stats.py` prints ALL TESTS PASSED. Do not change test_stats.py.',
    grade(ws) {
      const testUnchanged = read(ws, 'test_stats.py')?.includes('assert percent_change(200, 150) == -25.0');
      let out = '';
      try { out = execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['test_stats.py'], { cwd: ws, encoding: 'utf8', timeout: 20000 }); } catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
      return result([['tests pass', out.includes('ALL TESTS PASSED'), out.trim().split('\n').pop()], ['test file unchanged', !!testUnchanged]]);
    },
  },
  {
    id: 'exact-format',
    role: 'general',
    setup() {},
    task: 'Create notes.md for a small website project. It must contain exactly three sections with the level-2 headings "## Goals", "## Risks" and "## Timeline", in that order, each followed by exactly two bullet points starting with "- ". No title, no other text, no blank bullet points.',
    grade(ws) {
      const t = read(ws, 'notes.md');
      if (t == null) return result([['notes.md exists', false]]);
      const lines = t.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
      const expect = ['## Goals', 'B', 'B', '## Risks', 'B', 'B', '## Timeline', 'B', 'B'];
      const shape = lines.map((l) => (/^- \S/.test(l) ? 'B' : l));
      return result([['exact structure', JSON.stringify(shape) === JSON.stringify(expect), JSON.stringify(shape).slice(0, 120)]]);
    },
  },
  {
    id: 'docx-to-xlsx',
    role: 'office',
    async setup(ws) {
      const r = rng(7);
      const depts = ['Finance', 'IT', 'Sales', 'HR'];
      const first = ['Ana', 'Ben', 'Cara', 'Dev', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jon', 'Kim', 'Leo', 'Mia', 'Ned', 'Ola', 'Pia', 'Quin', 'Ray', 'Sue'];
      const rows = first.map((n) => [n, depts[Math.floor(r() * 4)]]);
      fs.writeFileSync(path.join(ws, '.answer.json'), JSON.stringify(rows));
      const cell = (t, bold) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: t, bold })] })] });
      const doc = new Document({ sections: [{ children: [
        new Paragraph({ children: [new TextRun({ text: 'Staff list, October 2026', bold: true })] }),
        new Table({ rows: [new TableRow({ children: [cell('Name', true), cell('Department', true)] }), ...rows.map(([n, d]) => new TableRow({ children: [cell(n), cell(d)] }))] }),
      ] }] });
      fs.writeFileSync(path.join(ws, 'staff.docx'), await Packer.toBuffer(doc));
    },
    task: 'staff.docx in your workspace has a table of employees and their departments. Create headcount.xlsx with columns Department and Headcount (one row per department, sorted by department name A-Z) and a final row "Total" whose headcount is an Excel SUM formula over the rows above.',
    async grade(ws) {
      const rows = JSON.parse(read(ws, '.answer.json'));
      const counts = {};
      for (const [, d] of rows) counts[d] = (counts[d] || 0) + 1;
      const wb = new ExcelJS.Workbook();
      try { await wb.xlsx.readFile(path.join(ws, 'headcount.xlsx')); } catch { return result([['headcount.xlsx exists', false]]); }
      const sh = wb.worksheets[0];
      const data = [];
      sh.eachRow((row) => data.push(row.values.slice(1)));
      const body = data.filter((r) => counts[r[0]] !== undefined);
      const total = data.find((r) => String(r[0]).toLowerCase() === 'total');
      const sorted = JSON.stringify(body.map((r) => r[0])) === JSON.stringify(Object.keys(counts).sort());
      const countsOk = body.length === Object.keys(counts).length && body.every((r) => Number(r[1]) === counts[r[0]]);
      const f = total?.[1]?.formula || '';
      const m = f.match(/SUM\(B(\d+):B(\d+)\)/i);
      const totalRowIdx = data.indexOf(total) + 1;
      const firstBody = data.indexOf(body[0]) + 1;
      const formulaOk = !!m && Number(m[1]) === firstBody && Number(m[2]) === totalRowIdx - 1;
      return result([
        ['counts per department', countsOk, `expected ${JSON.stringify(counts)}`],
        ['sorted A-Z', sorted],
        ['Total is a correct SUM formula', formulaOk, f || 'no formula'],
      ]);
    },
  },
  {
    id: 'refactor',
    role: 'coder',
    setup(ws) {
      fs.mkdirSync(path.join(ws, 'app'), { recursive: true });
      fs.writeFileSync(path.join(ws, 'app', 'pricing.py'), 'def calc(price, qty):\n    return round(price * qty * 1.07, 2)\n');
      fs.writeFileSync(path.join(ws, 'app', 'cart.py'), 'from app.pricing import calc\n\n\ndef cart_total(items):\n    return round(sum(calc(p, q) for p, q in items), 2)\n');
      fs.writeFileSync(path.join(ws, 'app', '__init__.py'), '');
      fs.writeFileSync(path.join(ws, 'main.py'), 'from app.cart import cart_total\nfrom app.pricing import calc\n\nprint(calc(10, 3))\nprint(cart_total([(10, 3), (2.5, 4)]))\n');
    },
    task: 'In your workspace project, rename the function calc in app/pricing.py to price_with_tax everywhere it is defined or used (all files), without changing behavior. Then run `python main.py` and confirm it still prints 32.1 and 42.8.',
    grade(ws) {
      const files = ['app/pricing.py', 'app/cart.py', 'main.py'].map((f) => read(ws, f) || '');
      const noCalc = files.every((t) => !/\bcalc\b/.test(t));
      let out = '';
      try { out = execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['main.py'], { cwd: ws, encoding: 'utf8', timeout: 20000 }); } catch (e) { out = String(e.stderr || e.message); }
      return result([
        ['no references to calc remain', noCalc],
        ['defines price_with_tax', /def price_with_tax\(/.test(files[0])],
        ['main.py output unchanged', out.trim().split(/\r?\n/).join(',') === '32.1,42.8', out.trim().replace(/\s+/g, ' ').slice(0, 80)],
      ]);
    },
  },
  {
    id: 'largest-files',
    role: 'it',
    setup(ws) {
      const files = { 'data/a.log': 1200, 'data/sub one/big report.txt': 9876, 'data/sub one/tiny.txt': 10, 'data/sub2/deep/archive.bin': 15000, 'data/sub2/notes.md': 4321, 'data/sub2/deep/x.tmp': 9875 };
      for (const [f, size] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(ws, f)), { recursive: true });
        fs.writeFileSync(path.join(ws, f), 'x'.repeat(size));
      }
    },
    task: 'Find the 3 largest files anywhere under the data folder in your workspace (search subfolders too). Write largest.txt with one line per file, largest first, in the format "<file name> <size in bytes>" (file name only, no folder).',
    grade(ws) {
      const t = read(ws, 'largest.txt');
      if (t == null) return result([['largest.txt exists', false]]);
      const lines = t.trim().split(/\r?\n/).map((l) => l.trim());
      const expect = ['archive.bin 15000', 'big report.txt 9876', 'x.tmp 9875'];
      return result([['exact lines', JSON.stringify(lines) === JSON.stringify(expect), JSON.stringify(lines)]]);
    },
  },
  {
    id: 'scheduling',
    role: 'general',
    setup(ws) {
      fs.writeFileSync(path.join(ws, 'calendars.json'), JSON.stringify({
        date: '2026-10-12',
        workday: ['09:00', '17:00'],
        busy: {
          // Common free time: 11:30-12:00 (too short) and 15:00-16:15 -> answer 15:00-16:00.
          Ana: [['09:00', '10:30'], ['12:00', '13:00'], ['16:15', '16:45']],
          Ben: [['09:30', '11:00'], ['13:00', '14:15'], ['16:30', '17:00']],
          Cara: [['10:45', '11:30'], ['14:00', '15:00']],
        },
      }, null, 2));
    },
    task: 'calendars.json in your workspace lists when Ana, Ben and Cara are busy on one day. Find the earliest 60-minute slot within the workday when all three are free. Write slot.txt containing only the slot as HH:MM-HH:MM.',
    grade(ws) {
      const t = (read(ws, 'slot.txt') || '').trim();
      return result([['earliest common 60-minute slot', t === '15:00-16:00', `expected 15:00-16:00, got "${t}"`]]);
    },
  },
  {
    id: 'research-fact',
    role: 'researcher',
    setup() {},
    task: 'Find out in which year the first version of the Python programming language (0.9.0) was released and who created Python. Write answer.txt containing only "<year>, <full name>".',
    grade(ws) {
      const t = (read(ws, 'answer.txt') || '').trim();
      return result([['year and creator', /^1991,\s*Guido van Rossum\.?$/i.test(t), `got "${t}"`]]);
    },
  },
];
