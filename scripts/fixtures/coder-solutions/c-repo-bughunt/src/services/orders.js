import { ORDER_DEFAULTS } from '../config/defaults.js';
import { createOrder } from '../models/order.js';
import { priceOrder } from './pricing.js';
import { nextId } from '../util/ids.js';
export class OrderService {
  constructor({ catalog, inventory, ledger, loyalty, customers, bus }) {
    Object.assign(this, { catalog, inventory, ledger, loyalty, customers, bus });
    this.orders = new Map();
  }
  place(input) {
    const order = createOrder(input);
    const options = { ...ORDER_DEFAULTS, ...input.options };
    const customer = this.customers.get(order.customerId);
    const price = priceOrder({ lines: order.lines, customer, options }, this.catalog);
    this.inventory.take(order.lines);
    const placed = { id: nextId('ORD'), ...order, options, ...price, status: 'placed' };
    this.orders.set(placed.id, placed);
    this.ledger.record('sale', placed.id, placed.total, placed.date);
    this.loyalty.award(customer, placed);
    this.bus.emit('order.placed', placed);
    return placed;
  }
  get(id) { const o = this.orders.get(id); if (!o) throw new Error('unknown order: ' + id); return o; }
  cancel(id) {
    const o = this.get(id);
    if (o.status === 'cancelled') return o;
    this.inventory.restock(o.lines);
    o.status = 'cancelled';
    this.ledger.record('cancel', o.id, -o.total, o.date);
    this.loyalty.revoke(this.customers.get(o.customerId), o);
    this.bus.emit('order.cancelled', o);
    return o;
  }
  list() { return [...this.orders.values()]; }
}
