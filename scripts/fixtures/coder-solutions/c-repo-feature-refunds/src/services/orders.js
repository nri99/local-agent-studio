import { ORDER_DEFAULTS } from '../config/defaults.js';
import { TAX } from '../config/regions.js';
import { createOrder } from '../models/order.js';
import { priceOrder } from './pricing.js';
import { nextId } from '../util/ids.js';
import { round2, percentOf, sum } from '../util/money.js';
import { check, isPositiveInt } from '../util/validate.js';
export class OrderService {
  constructor({ catalog, inventory, ledger, loyalty, customers, bus }) {
    Object.assign(this, { catalog, inventory, ledger, loyalty, customers, bus });
    this.orders = new Map();
  }
  place(input) {
    const order = createOrder(input);
    const options = Object.assign(ORDER_DEFAULTS, input.options);
    const customer = this.customers.get(order.customerId);
    const price = priceOrder({ lines: order.lines, customer, options }, this.catalog);
    this.inventory.take(order.lines);
    const placed = { id: nextId('ORD'), ...order, options, ...price, status: 'placed', refunds: [] };
    this.orders.set(placed.id, placed);
    this.ledger.record('sale', placed.id, placed.total, placed.date);
    this.loyalty.award(customer, placed);
    this.bus.emit('order.placed', placed);
    return placed;
  }
  get(id) { const o = this.orders.get(id); if (!o) throw new Error('unknown order: ' + id); return o; }
  cancel(id) {
    const o = this.get(id);
    check(!(o.refunds || []).length, 'order has refunds and cannot be cancelled: ' + id);
    this.inventory.restock(o.lines);
    o.status = 'cancelled';
    this.ledger.record('cancel', o.id, -o.total, o.date);
    this.loyalty.revoke(this.customers.get(o.customerId), o);
    this.bus.emit('order.cancelled', o);
    return o;
  }
  refunded(o, sku) { return (o.refunds || []).flatMap((r) => r.lines).filter((l) => l.sku === sku).reduce((a, l) => a + l.qty, 0); }
  refund(id, lines, date) {
    const o = this.get(id);
    check(o.status !== 'cancelled', 'cannot refund a cancelled order: ' + id);
    check(Array.isArray(lines) && lines.length, 'refund needs lines');
    const want = new Map();
    for (const l of lines) { check(isPositiveInt(l.qty), 'bad qty for ' + l.sku); want.set(l.sku, (want.get(l.sku) || 0) + l.qty); }
    const parts = [];
    for (const [sku, qty] of want) {
      const line = o.lines.find((x) => x.sku === sku);
      check(line, 'sku not in order: ' + sku);
      check(qty <= line.qty - this.refunded(o, sku), 'cannot refund more ' + sku + ' than was bought');
      parts.push({ sku, qty, net: round2((line.net * qty) / line.qty) });
    }
    const customer = this.customers.get(o.customerId);
    const net = sum(parts.map((p) => p.net));
    const amount = round2(net + percentOf(net, TAX[customer.region] || 0));
    const refund = { id: nextId('REF'), orderId: o.id, date, lines: parts, amount };
    o.refunds = [...(o.refunds || []), refund];
    this.inventory.restock(parts);
    this.ledger.record('refund', o.id, -amount, date);
    this.loyalty.add(customer.id, -Math.floor(net));
    o.status = o.lines.every((l) => this.refunded(o, l.sku) >= l.qty) ? 'refunded' : 'partially_refunded';
    this.bus.emit('order.refunded', refund);
    return refund;
  }
  list() { return [...this.orders.values()]; }
}
