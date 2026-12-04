// Reference solution for c-insane-types: recursive-descent parser + algorithm W with union-find type variables.
const KEYWORDS = new Set(['fun', 'let', 'rec', 'in', 'if', 'then', 'else', 'true', 'false']);
function parse(src) {
  const toks = []; const re = /\s*(?:(\d+)|([a-z_][A-Za-z0-9_']*)|(->|::|\[\]|[()+\-*=<,]))/y;
  let m;
  while (re.lastIndex < src.length && (m = re.exec(src))) toks.push(m[1] ? { num: +m[1] } : m[2] ? { id: m[2] } : { op: m[3] });
  if (re.lastIndex < src.trimEnd().length) throw new Error('syntax error');
  let i = 0;
  const is = (v) => toks[i] && (toks[i].op === v || toks[i].id === v);
  const eat = (v) => { if (!is(v)) throw new Error('syntax error: expected ' + v); i++; };
  const ident = () => { const t = toks[i++]; if (!t || !t.id || KEYWORDS.has(t.id)) throw new Error('syntax error'); return t.id; };
  const startsAtom = () => { const t = toks[i]; return t && (t.num !== undefined || (t.id && !['fun', 'let', 'rec', 'in', 'if', 'then', 'else'].includes(t.id)) || t.op === '(' || t.op === '[]'); };
  const expr = () => {
    if (is('fun')) { i++; const ps = []; while (!is('->')) ps.push(ident()); eat('->'); let b = expr(); for (const p of ps.reverse()) b = { k: 'fun', p, b }; return b; }
    if (is('let')) { i++; const rec = is('rec') ? (i++, true) : false; const n = ident(); eat('='); const e = expr(); eat('in'); return { k: 'let', rec, n, e, b: expr() }; }
    if (is('if')) { i++; const c = expr(); eat('then'); const t = expr(); eat('else'); return { k: 'if', c, t, e: expr() }; }
    const l = cons();
    if (is('=') || is('<')) { const op = toks[i++].op; return { k: 'bin', op, l, r: cons() }; }
    return l;
  };
  const cons = () => { const h = add(); if (is('::')) { i++; return { k: 'cons', h, t: cons() }; } return h; };
  const add = () => { let l = mul(); while (is('+') || is('-')) { const op = toks[i++].op; l = { k: 'bin', op, l, r: mul() }; } return l; };
  const mul = () => { let l = app(); while (is('*')) { i++; l = { k: 'bin', op: '*', l, r: app() }; } return l; };
  const app = () => { let f = atom(); while (startsAtom()) f = { k: 'app', f, a: atom() }; return f; };
  const atom = () => {
    const t = toks[i];
    if (!t) throw new Error('syntax error');
    if (t.num !== undefined) { i++; return { k: 'int' }; }
    if (t.id === 'true' || t.id === 'false') { i++; return { k: 'bool' }; }
    if (t.op === '[]') { i++; return { k: 'nil' }; }
    if (t.op === '(') { i++; const a = expr(); if (is(',')) { i++; const b = expr(); eat(')'); return { k: 'pair', a, b }; } eat(')'); return a; }
    return { k: 'var', n: ident() };
  };
  const e = expr();
  if (i < toks.length) throw new Error('syntax error');
  return e;
}
let nextId = 0;
const fresh = () => ({ t: 'var', id: nextId++, ref: null });
const con = (name, ...args) => ({ t: 'con', name, args });
const INT = con('int'), BOOL = con('bool');
const fn = (a, b) => con('->', a, b);
const prune = (t) => { while (t.t === 'var' && t.ref) t = t.ref; return t; };
const occurs = (v, t) => { t = prune(t); return t === v || (t.t === 'con' && t.args.some((a) => occurs(v, a))); };
function unify(a, b) {
  a = prune(a); b = prune(b);
  if (a === b) return;
  if (a.t === 'var') { if (occurs(a, b)) throw new Error('type error: infinite type'); a.ref = b; return; }
  if (b.t === 'var') return unify(b, a);
  if (a.name !== b.name || a.args.length !== b.args.length) throw new Error('type error: ' + show(a) + ' vs ' + show(b));
  a.args.forEach((x, k) => unify(x, b.args[k]));
}
const ftv = (t, out = new Set()) => { t = prune(t); if (t.t === 'var') out.add(t); else t.args.forEach((a) => ftv(a, out)); return out; };
const envFtv = (env) => { const out = new Set(); for (const s of env.values()) { const own = ftv(s.t); for (const v of own) if (!s.vars.includes(v)) out.add(v); } return out; };
const generalize = (t, env) => { const fixed = envFtv(env); return { vars: [...ftv(t)].filter((v) => !fixed.has(v)), t }; };
const instantiate = (s) => { const map = new Map(s.vars.map((v) => [v, fresh()])); const go = (t) => { t = prune(t); return t.t === 'var' ? map.get(t) || t : con(t.name, ...t.args.map(go)); }; return go(s.t); };
const mono = (t) => ({ vars: [], t });
const poly = (mk) => { const a = fresh(), b = fresh(); return { vars: [a, b], t: mk(a, b) }; };
function infer(e, env) {
  switch (e.k) {
    case 'int': return INT;
    case 'bool': return BOOL;
    case 'nil': return con('list', fresh());
    case 'var': { const s = env.get(e.n); if (!s) throw new Error('unbound variable ' + e.n); return instantiate(s); }
    case 'fun': { const a = fresh(); const env2 = new Map(env); env2.set(e.p, mono(a)); return fn(a, infer(e.b, env2)); }
    case 'app': { const f = infer(e.f, env), a = infer(e.a, env), r = fresh(); unify(f, fn(a, r)); return r; }
    case 'let': {
      let t1;
      if (e.rec) { const a = fresh(); const env1 = new Map(env); env1.set(e.n, mono(a)); t1 = infer(e.e, env1); unify(a, t1); } else t1 = infer(e.e, env);
      const env2 = new Map(env); env2.set(e.n, generalize(t1, env)); return infer(e.b, env2);
    }
    case 'if': { unify(infer(e.c, env), BOOL); const t = infer(e.t, env); unify(t, infer(e.e, env)); return t; }
    case 'pair': return con('*', infer(e.a, env), infer(e.b, env));
    case 'bin': { unify(infer(e.l, env), INT); unify(infer(e.r, env), INT); return e.op === '=' || e.op === '<' ? BOOL : INT; }
    case 'cons': { const h = infer(e.h, env), t = infer(e.t, env); unify(t, con('list', h)); return t; }
  }
  throw new Error('syntax error');
}
function show(t, names = new Map(), ctx = 0) {
  t = prune(t);
  if (t.t === 'var') { if (!names.has(t)) names.set(t, "'" + String.fromCharCode(97 + names.size)); return names.get(t); }
  if (t.name === '->') { const s = show(t.args[0], names, 1) + ' -> ' + show(t.args[1], names, 0); return ctx >= 1 ? '(' + s + ')' : s; }
  if (t.name === '*') { const s = show(t.args[0], names, 2) + ' * ' + show(t.args[1], names, 2); return ctx >= 2 ? '(' + s + ')' : s; }
  if (t.name === 'list') return show(t.args[0], names, 2) + ' list';
  return t.name;
}
export function typeOf(source) {
  const env = new Map([
    ['fst', poly((a, b) => fn(con('*', a, b), a))], ['snd', poly((a, b) => fn(con('*', a, b), b))],
    ['hd', poly((a) => fn(con('list', a), a))], ['tl', poly((a) => fn(con('list', a), con('list', a)))], ['null', poly((a) => fn(con('list', a), BOOL))],
  ]);
  return show(infer(parse(source), env));
}
