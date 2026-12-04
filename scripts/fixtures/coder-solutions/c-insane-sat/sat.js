// Reference solution for c-insane-sat: CDCL (two watched literals, 1UIP clause learning, VSIDS, phase saving,
// geometric restarts).
export function solve(n, clauses) {
  const val = new Int8Array(n + 1), level = new Int32Array(n + 1), reason = new Int32Array(n + 1).fill(-1);
  const activity = new Float64Array(n + 1), phase = new Int8Array(n + 1).fill(-1), seen = new Uint8Array(n + 1);
  const litVal = (l) => (l > 0 ? val[l] : -val[-l]);
  const li = (l) => (l > 0 ? 2 * l : -2 * l + 1);
  const watches = Array.from({ length: 2 * n + 2 }, () => []);
  const cls = [], trail = [], lim = [];
  let qhead = 0, inc = 1;
  const enqueue = (l, r) => { const v = Math.abs(l); val[v] = l > 0 ? 1 : -1; level[v] = lim.length; reason[v] = r; trail.push(l); };
  const addClause = (c) => { cls.push(c); const i = cls.length - 1; if (c.length > 1) { watches[li(c[0])].push(i); watches[li(c[1])].push(i); } return i; };
  for (const c0 of clauses) {
    const c = [...new Set(c0)];
    if (!c.length) return 'UNSAT';
    if (c.some((l) => c.includes(-l))) continue;
    if (c.length === 1) { const lv = litVal(c[0]); if (lv === -1) return 'UNSAT'; if (lv === 0) enqueue(c[0], -1); } else addClause(c);
  }
  const propagate = () => {
    while (qhead < trail.length) {
      const fl = -trail[qhead++]; const ws = watches[li(fl)];
      for (let j = 0; j < ws.length;) {
        const ci = ws[j]; const c = cls[ci];
        if (c[0] === fl) { c[0] = c[1]; c[1] = fl; }
        if (litVal(c[0]) === 1) { j++; continue; }
        let moved = false;
        for (let k = 2; k < c.length; k++) if (litVal(c[k]) !== -1) { c[1] = c[k]; c[k] = fl; watches[li(c[1])].push(ci); ws[j] = ws[ws.length - 1]; ws.pop(); moved = true; break; }
        if (moved) continue;
        if (litVal(c[0]) === -1) return ci;
        enqueue(c[0], ci); j++;
      }
    }
    return -1;
  };
  const bump = (v) => { if ((activity[v] += inc) > 1e100) { for (let k = 1; k <= n; k++) activity[k] *= 1e-100; inc *= 1e-100; } };
  const cancelUntil = (lv) => {
    if (lim.length <= lv) return;
    for (let k = trail.length - 1; k >= lim[lv]; k--) { const v = Math.abs(trail[k]); phase[v] = val[v]; val[v] = 0; reason[v] = -1; }
    trail.length = lim[lv]; lim.length = lv; qhead = trail.length;
  };
  const analyze = (confl) => {
    const learnt = [0]; let pathC = 0, p = 0, idx = trail.length - 1; const cur = lim.length;
    do {
      for (const q of cls[confl]) {
        if (q === p) continue;
        const v = Math.abs(q);
        if (!seen[v] && level[v] > 0) { seen[v] = 1; bump(v); if (level[v] >= cur) pathC++; else learnt.push(q); }
      }
      while (!seen[Math.abs(trail[idx])]) idx--;
      p = trail[idx--]; confl = reason[Math.abs(p)]; seen[Math.abs(p)] = 0; pathC--;
    } while (pathC > 0);
    learnt[0] = -p;
    let bt = 0, bi = 1;
    for (let k = 1; k < learnt.length; k++) { seen[Math.abs(learnt[k])] = 0; if (level[Math.abs(learnt[k])] > bt) { bt = level[Math.abs(learnt[k])]; bi = k; } }
    if (learnt.length > 1) [learnt[1], learnt[bi]] = [learnt[bi], learnt[1]];
    return [learnt, bt];
  };
  let conflicts = 0, restartAt = 100;
  for (;;) {
    const confl = propagate();
    if (confl >= 0) {
      if (lim.length === 0) return 'UNSAT';
      conflicts++;
      const [learnt, bt] = analyze(confl);
      cancelUntil(bt);
      if (learnt.length === 1) enqueue(learnt[0], -1); else enqueue(learnt[0], addClause(learnt));
      inc /= 0.95;
      if (conflicts >= restartAt) { restartAt += Math.round(restartAt * 0.5); cancelUntil(0); }
      continue;
    }
    let best = 0;
    for (let v = 1; v <= n; v++) if (val[v] === 0 && (best === 0 || activity[v] > activity[best])) best = v;
    if (best === 0) return Array.from({ length: n + 1 }, (_, v) => v > 0 && val[v] === 1);
    lim.push(trail.length);
    enqueue(phase[best] === 1 ? best : -best, -1);
  }
}
