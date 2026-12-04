// Money helpers. Amounts are dollars as plain numbers; every result is rounded to cents, half up.
export const round2 = (x) => Math.round(x * 100) / 100;
export const sum = (xs) => round2(xs.reduce((a, b) => a + b, 0));
export const percentOf = (x, pct) => round2((x * pct) / 100);
export const format = (x, currency = 'USD') => (currency === 'USD' ? '$' : currency + ' ') + round2(x).toFixed(2);
