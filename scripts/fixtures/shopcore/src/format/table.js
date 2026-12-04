// Renders rows of objects as a fixed-width text table (used for printable reports).
export function table(rows, columns) {
  const w = columns.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
  const line = (vals) => vals.map((v, i) => String(v).padEnd(w[i])).join('  ').trimEnd();
  return [line(columns), line(w.map((n) => '-'.repeat(n))), ...rows.map((r) => line(columns.map((c) => r[c])))].join('\n');
}
