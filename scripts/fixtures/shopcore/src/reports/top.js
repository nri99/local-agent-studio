import { sortBy } from '../util/sort.js';
import { round2 } from '../util/money.js';
// Best sellers by net revenue (after discounts), ties broken by name A-Z. Cancelled orders don't count.
export function topProducts(orders, catalog, n = 5) {
  const by = new Map();
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    for (const l of o.lines) {
      const r = by.get(l.sku) || { sku: l.sku, name: catalog.get(l.sku).name, qty: 0, revenue: 0 };
      r.qty += l.qty; r.revenue = round2(r.revenue + l.net);
      by.set(l.sku, r);
    }
  }
  return sortBy([...by.values()], '-revenue', 'name').slice(0, n);
}
