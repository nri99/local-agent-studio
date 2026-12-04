import { check, isPositiveInt, isSku } from '../util/validate.js';
import { isDate } from '../util/dates.js';
export function createOrder({ customerId, lines, date }) {
  check(customerId, 'order needs a customer');
  check(Array.isArray(lines) && lines.length, 'order needs lines');
  for (const l of lines) { check(isSku(l.sku), 'bad sku: ' + l.sku); check(isPositiveInt(l.qty), 'bad qty for ' + l.sku); }
  check(isDate(date), 'order date must be YYYY-MM-DD');
  return { customerId, lines: lines.map((l) => ({ sku: l.sku, qty: l.qty })), date };
}
