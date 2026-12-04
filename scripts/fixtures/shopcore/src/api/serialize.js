import { format } from '../util/money.js';
export function serializeOrder(o) {
  return { id: o.id, status: o.status, date: o.date, customerId: o.customerId, lines: o.lines.map((l) => ({ sku: l.sku, qty: l.qty, net: l.net })), subtotal: o.subtotal, tax: o.tax, fees: o.fees, total: o.total, display: format(o.total) };
}
