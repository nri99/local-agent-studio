import { sortBy } from '../util/sort.js';
import { round2 } from '../util/money.js';
// Per customer: orders placed and total spent (cancelled orders excluded), biggest spenders first, ties by name.
export function customerSummary(orders, customers) {
  const rows = customers.list().map((c) => {
    const mine = orders.filter((o) => o.customerId === c.id && o.status !== 'cancelled');
    return { id: c.id, name: c.name, orders: mine.length, spent: round2(mine.reduce((a, o) => a + o.total, 0)) };
  });
  return sortBy(rows, '-spent', 'name');
}
