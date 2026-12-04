import { parseDate, daysBetween } from '../util/dates.js';
// One point per whole dollar of an order's subtotal; gold members of at least a year earn double.
export class Loyalty {
  constructor() { this.points = new Map(); }
  pointsFor(customer, order) {
    const base = Math.floor(order.subtotal);
    const veteran = customer.tier === 'gold' && daysBetween(parseDate(customer.joined), parseDate(order.date)) >= 365;
    return veteran ? base * 2 : base;
  }
  add(customerId, n) { this.points.set(customerId, (this.points.get(customerId) || 0) + n); }
  award(customer, order) { this.add(customer.id, this.pointsFor(customer, order)); }
  revoke(customer, order) { this.add(customer.id, -this.pointsFor(customer, order)); }
  balance(customerId) { return this.points.get(customerId) || 0; }
}
