// Money helpers. Amounts are dollars as plain numbers; every result is rounded to cents, half up.
// (x * 100 can land just below .5 in floating point, e.g. 1.005 * 100 = 100.49999...; 12 significant digits fixes it.)
export const round2 = (x) => Math.round(Number((x * 100).toPrecision(12))) / 100;
export const sum = (xs) => round2(xs.reduce((a, b) => a + b, 0));
export const percentOf = (x, pct) => round2((x * pct) / 100);
export const format = (x, currency = 'USD') => (currency === 'USD' ? '$' : currency + ' ') + round2(x).toFixed(2);
