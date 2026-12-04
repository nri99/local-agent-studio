import { parseDate, formatDate, addDays, daysBetween } from '../util/dates.js';
import { sum } from '../util/money.js';
// One row per day from..to inclusive: { date, orders, revenue }. Cancelled orders don't count; refunds lower the
// revenue of the day they happened.
export function salesByDay(orders, from, to) {
  const start = parseDate(from);
  const n = daysBetween(start, parseDate(to));
  const refunds = orders.flatMap((o) => o.refunds || []);
  const rows = [];
  for (let i = 0; i <= n; i++) {
    const date = formatDate(addDays(start, i));
    const day = orders.filter((o) => o.date === date && o.status !== 'cancelled');
    rows.push({ date, orders: day.length, revenue: sum([...day.map((o) => o.total), ...refunds.filter((r) => r.date === date).map((r) => -r.amount)]) });
  }
  return rows;
}
