// Reference solution for c-extreme-lisp: an evaluator loop that replaces tail calls instead of recursing.
class Env { constructor(vars, outer) { this.vars = vars; this.outer = outer; } find(name) { for (let e = this; e; e = e.outer) if (e.vars.has(name)) return e; throw new Error('unbound variable: ' + name); } }
class Proc { constructor(params, body, env) { this.params = params; this.body = body; this.env = env; } }
const show = (v) => (typeof v === 'number' ? String(v) : v === true ? '#t' : v === false ? '#f' : Array.isArray(v) ? '(' + v.map(show).join(' ') + ')' : typeof v === 'string' ? v : '#<procedure>');
const builtins = () => new Map(Object.entries({
  '+': (...a) => a.reduce((x, y) => x + y, 0), '*': (...a) => a.reduce((x, y) => x * y, 1),
  '-': (a, ...r) => (r.length ? r.reduce((x, y) => x - y, a) : -a),
  '<': (a, b) => a < b, '>': (a, b) => a > b, '=': (a, b) => a === b,
  cons: (a, b) => [a, ...b], car: (l) => l[0], cdr: (l) => l.slice(1), list: (...a) => a, 'null?': (l) => Array.isArray(l) && l.length === 0,
}));
function evaluate(x, env) {
  for (;;) {
    if (typeof x === 'string') return env.find(x).vars.get(x);
    if (!Array.isArray(x)) return x;
    if (!x.length) return [];
    const [op, ...args] = x;
    if (op === 'quote') return args[0];
    if (op === 'if') { x = evaluate(args[0], env) !== false ? args[1] : args[2]; if (x === undefined) return false; continue; }
    if (op === 'define') {
      if (Array.isArray(args[0])) { const [name, ...params] = args[0]; env.vars.set(name, new Proc(params, args.slice(1), env)); return name; }
      env.vars.set(args[0], evaluate(args[1], env)); return args[0];
    }
    if (op === 'set!') { const e = env.find(args[0]); const v = evaluate(args[1], env); e.vars.set(args[0], v); return v; }
    if (op === 'lambda') return new Proc(args[0], args.slice(1), env);
    let body;
    if (op === 'begin') body = args;
    else if (op === 'let') { env = new Env(new Map(args[0].map(([n, v]) => [n, evaluate(v, env)])), env); body = args.slice(1); }
    else {
      const f = evaluate(op, env); const vals = args.map((a) => evaluate(a, env));
      if (typeof f === 'function') return f(...vals);
      if (!(f instanceof Proc)) throw new Error('not a procedure: ' + show(f));
      env = new Env(new Map(f.params.map((p, i) => [p, vals[i]])), f.env); body = f.body;
    }
    if (!body.length) return false;
    for (const e of body.slice(0, -1)) evaluate(e, env);
    x = body[body.length - 1];
  }
}
export function run(source) {
  const tokens = source.replace(/;[^\n]*/g, '').replace(/([()'])/g, ' $1 ').trim().split(/\s+/).filter(Boolean);
  const read = () => {
    const t = tokens.shift();
    if (t === '(') { const l = []; while (tokens[0] !== ')') l.push(read()); tokens.shift(); return l; }
    if (t === "'") return ['quote', read()];
    if (/^-?\d+$/.test(t)) return Number(t);
    return t === '#t' ? true : t === '#f' ? false : t;
  };
  const env = new Env(builtins(), null);
  let last;
  while (tokens.length) last = evaluate(read(), env);
  return show(last);
}
