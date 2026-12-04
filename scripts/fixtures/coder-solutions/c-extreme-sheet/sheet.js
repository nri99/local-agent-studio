// Reference solution for c-extreme-sheet: formulas parsed at set time; values computed on demand in dependency
// order with an explicit stack (no deep recursion), cached until the next set.
const ERR = (err) => ({ err });
const isErr = (v) => v && typeof v === 'object' && 'err' in v;
const cellRe = /^([A-Z])(\d{1,4})$/;
function expand(from, to) {
  const [, c1, r1] = from.match(cellRe), [, c2, r2] = to.match(cellRe);
  const out = [];
  for (let c = Math.min(c1.charCodeAt(0), c2.charCodeAt(0)); c <= Math.max(c1.charCodeAt(0), c2.charCodeAt(0)); c++)
    for (let r = Math.min(+r1, +r2); r <= Math.max(+r1, +r2); r++) out.push(String.fromCharCode(c) + r);
  return out;
}
function parse(src) {
  const toks = []; const re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z]\d+)(?::([A-Za-z]\d+))?|([A-Za-z]+)|([-+*/(),]))/y;
  let m; re.lastIndex = 0;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    if (m[1]) toks.push({ t: 'num', v: +m[1] });
    else if (m[2]) toks.push(m[3] ? { t: 'range', cells: expand(m[2].toUpperCase(), m[3].toUpperCase()) } : { t: 'ref', c: m[2].toUpperCase() });
    else if (m[4]) toks.push({ t: 'name', v: m[4].toUpperCase() });
    else if (m[5]) toks.push({ t: 'op', v: m[5] });
    if (!m[0].trim() && re.lastIndex >= src.length) break;
  }
  let i = 0;
  const peek = (v) => toks[i] && toks[i].t === 'op' && toks[i].v === v;
  const expr = () => { let l = term(); while (peek('+') || peek('-')) { const op = toks[i++].v; l = { t: 'bin', op, l, r: term() }; } return l; };
  const term = () => { let l = unary(); while (peek('*') || peek('/')) { const op = toks[i++].v; l = { t: 'bin', op, l, r: unary() }; } return l; };
  const unary = () => (peek('-') ? (i++, { t: 'neg', e: unary() }) : peek('+') ? (i++, unary()) : primary());
  const primary = () => {
    const k = toks[i++];
    if (!k) throw new Error('bad formula');
    if (k.t === 'num' || k.t === 'ref' || k.t === 'range') return k;
    if (k.t === 'op' && k.v === '(') { const e = expr(); i++; return e; }
    if (k.t === 'name') { i++; const args = []; if (!peek(')')) { args.push(expr()); while (peek(',')) { i++; args.push(expr()); } } i++; return { t: 'fn', name: k.v, args }; }
    throw new Error('bad formula');
  };
  const ast = expr();
  if (i < toks.length) throw new Error('bad formula');
  return ast;
}
const depsOf = (n, out = []) => {
  if (n.t === 'ref') out.push(n.c); else if (n.t === 'range') out.push(...n.cells);
  else if (n.t === 'neg') depsOf(n.e, out); else if (n.t === 'bin') { depsOf(n.l, out); depsOf(n.r, out); } else if (n.t === 'fn') n.args.forEach((a) => depsOf(a, out));
  return out;
};
export class Sheet {
  constructor() { this.raw = new Map(); this.cache = new Map(); }
  set(cell, input) {
    cell = cell.toUpperCase(); this.cache = new Map();
    const s = String(input ?? '');
    if (s.trim() === '') this.raw.delete(cell);
    else if (s.startsWith('=')) { try { const ast = parse(s.slice(1)); this.raw.set(cell, { ast, deps: depsOf(ast) }); } catch { this.raw.set(cell, { ast: null, deps: [] }); } }
    else if (/^-?\d+(\.\d+)?$/.test(s.trim())) this.raw.set(cell, { v: Number(s) });
    else this.raw.set(cell, { v: s });
  }
  get(cell) {
    cell = cell.toUpperCase();
    this.compute(cell);
    const v = this.cache.get(cell);
    return isErr(v) ? v.err : v;
  }
  compute(start) {
    if (this.cache.has(start)) return;
    const stack = [[start, 0]]; const grey = new Set([start]);
    while (stack.length) {
      const top = stack[stack.length - 1]; const [c, i] = top;
      const deps = this.raw.get(c)?.deps || [];
      if (i < deps.length) { top[1]++; const d = deps[i]; if (!this.cache.has(d) && !grey.has(d)) { grey.add(d); stack.push([d, 0]); } continue; }
      stack.pop(); grey.delete(c);
      this.cache.set(c, this.evalCell(c));
    }
  }
  evalCell(c) {
    const r = this.raw.get(c);
    if (!r) return null;
    if (!('ast' in r)) return r.v;
    if (!r.ast) return ERR('#ERROR');
    const look = (d) => (this.cache.has(d) ? this.cache.get(d) : ERR('#CYCLE'));
    const num = (v) => { if (v === null || v === undefined) return 0; if (typeof v === 'number') return v; if (isErr(v)) throw v; throw ERR('#VALUE'); };
    const ev = (n) => {
      if (n.t === 'num') return n.v;
      if (n.t === 'ref') return num(look(n.c));
      if (n.t === 'neg') return -ev(n.e);
      if (n.t === 'range') throw ERR('#VALUE');
      if (n.t === 'bin') { const a = ev(n.l), b = ev(n.r); if (n.op === '+') return a + b; if (n.op === '-') return a - b; if (n.op === '*') return a * b; if (b === 0) throw ERR('#DIV/0'); return a / b; }
      const vals = [];
      for (const a of n.args) {
        const cells = a.t === 'range' ? a.cells : a.t === 'ref' ? [a.c] : null;
        if (!cells) { vals.push(ev(a)); continue; }
        for (const d of cells) { const v = look(d); if (isErr(v)) throw v; if (typeof v === 'number') vals.push(v); }
      }
      if (n.name === 'SUM') return vals.reduce((x, y) => x + y, 0);
      if (n.name === 'AVG') { if (!vals.length) throw ERR('#DIV/0'); return vals.reduce((x, y) => x + y, 0) / vals.length; }
      if (n.name === 'MIN') return vals.length ? Math.min(...vals) : 0;
      if (n.name === 'MAX') return vals.length ? Math.max(...vals) : 0;
      throw ERR('#NAME');
    };
    try { return ev(r.ast); } catch (e) { if (isErr(e)) return e; throw e; }
  }
}
