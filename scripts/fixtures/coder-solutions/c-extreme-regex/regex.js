// Reference solution for c-extreme-regex: parse to a Thompson NFA, then simulate all states at once (linear time).
export function fullMatch(pattern, text) {
  const states = [];
  const st = (o) => { states.push(o); return states.length - 1; };
  const patch = (outs, s) => { for (const [n, k] of outs) states[n][k] = s; };
  const isDigit = (c) => c >= '0' && c <= '9';
  const isWord = (c) => isDigit(c) || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
  let i = 0;
  const escape = (e) => (e === 'd' ? isDigit : e === 'w' ? isWord : (c) => c === e);
  const charFrag = (test) => { const s = st({ type: 'char', test, out: -1 }); return { start: s, outs: [[s, 'out']] }; };
  const parseAtom = () => {
    const c = pattern[i++];
    if (c === '(') { const f = parseAlt(); i++; return f; }
    if (c === '.') return charFrag(() => true);
    if (c === '\\') return charFrag(escape(pattern[i++]));
    if (c === '[') {
      const neg = pattern[i] === '^'; if (neg) i++;
      const items = [];
      while (i < pattern.length && pattern[i] !== ']') {
        let lo = pattern[i++];
        if (lo === '\\') { items.push(escape(pattern[i++])); continue; }
        if (pattern[i] === '-' && i + 1 < pattern.length && pattern[i + 1] !== ']') { const hi = pattern[i + 1]; i += 2; items.push((ch) => ch >= lo && ch <= hi); } else items.push((ch) => ch === lo);
      }
      i++;
      return charFrag((ch) => items.some((f) => f(ch)) !== neg);
    }
    return charFrag((ch) => ch === c);
  };
  const parseSeq = () => {
    let f = null;
    while (i < pattern.length && pattern[i] !== '|' && pattern[i] !== ')') {
      let a = parseAtom();
      while (i < pattern.length && '*+?'.includes(pattern[i])) {
        const q = pattern[i++];
        const s = st({ type: 'split', out: a.start, out1: -1 });
        if (q === '*') { patch(a.outs, s); a = { start: s, outs: [[s, 'out1']] }; }
        else if (q === '+') { patch(a.outs, s); a = { start: a.start, outs: [[s, 'out1']] }; }
        else a = { start: s, outs: [...a.outs, [s, 'out1']] };
      }
      if (!f) f = a; else { patch(f.outs, a.start); f = { start: f.start, outs: a.outs }; }
    }
    if (!f) { const s = st({ type: 'eps', out: -1 }); f = { start: s, outs: [[s, 'out']] }; }
    return f;
  };
  const parseAlt = () => {
    let f = parseSeq();
    while (pattern[i] === '|') { i++; const g = parseSeq(); const s = st({ type: 'split', out: f.start, out1: g.start }); f = { start: s, outs: [...f.outs, ...g.outs] }; }
    return f;
  };
  const f = parseAlt();
  patch(f.outs, st({ type: 'match' }));
  const add = (list, s, seen) => {
    if (s < 0 || seen.has(s)) return;
    seen.add(s);
    const n = states[s];
    if (n.type === 'split') { add(list, n.out, seen); add(list, n.out1, seen); } else if (n.type === 'eps') add(list, n.out, seen); else list.push(s);
  };
  let cur = []; add(cur, f.start, new Set());
  for (const ch of text) {
    const next = []; const seen = new Set();
    for (const s of cur) { const n = states[s]; if (n.type === 'char' && n.test(ch)) add(next, n.out, seen); }
    cur = next;
    if (!cur.length) return false;
  }
  return cur.some((s) => states[s].type === 'match');
}
