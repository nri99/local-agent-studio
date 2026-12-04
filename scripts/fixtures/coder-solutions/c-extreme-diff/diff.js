// Reference solution for c-extreme-diff: trim the common ends, then Myers' O((N+M)D) shortest edit script.
export function diff(a, b) {
  let pre = 0; while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0; while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);
  const N = A.length, M = B.length;
  const trace = []; let v = { 1: 0 };
  for (let d = 0, done = false; !done; d++) {
    const cur = {};
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[k - 1] < v[k + 1]) ? v[k + 1] : v[k - 1] + 1;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) { x++; y++; }
      cur[k] = x;
      if (x >= N && y >= M) { done = true; break; }
    }
    trace.push(cur); v = cur;
  }
  const ops = []; let x = N, y = M;
  for (let d = trace.length - 1; d > 0; d--) {
    const pv = trace[d - 1]; const k = x - y;
    const down = k === -d || (k !== d && pv[k - 1] < pv[k + 1]);
    const px = down ? pv[k + 1] : pv[k - 1];
    while (x > (down ? px : px + 1)) { ops.push({ op: '=', line: A[x - 1] }); x--; y--; }
    if (down) { ops.push({ op: '+', line: B[y - 1] }); y--; } else { ops.push({ op: '-', line: A[x - 1] }); x--; }
  }
  while (x > 0) { ops.push({ op: '=', line: A[x - 1] }); x--; }
  ops.reverse();
  const out = [];
  for (let i = 0; i < pre; i++) out.push({ op: '=', line: a[i] });
  for (const o of ops) out.push(o);
  for (let i = a.length - suf; i < a.length; i++) out.push({ op: '=', line: a[i] });
  return out;
}
