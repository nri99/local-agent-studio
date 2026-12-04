// Dates travel as 'YYYY-MM-DD' strings; Date objects (UTC midnight, so days are always 24 hours) only inside these helpers.
export function parseDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export const formatDate = (d) => d.toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
export const daysBetween = (a, b) => Math.round((b - a) / 86400000);
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s));
