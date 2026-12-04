export function check(cond, msg) { if (!cond) throw new Error(msg); }
export const isPositiveInt = (x) => Number.isInteger(x) && x > 0;
export const isSku = (s) => /^[A-Z]{3}-\d{3}$/.test(String(s));
