import { round2 } from '../util/money.js';
// Every money movement: { type, orderId, amount, date }. Sales are positive, cancellations negative.
export class Ledger {
  constructor() { this.entries = []; }
  record(type, orderId, amount, date) { const e = { type, orderId, amount: round2(amount), date }; this.entries.push(e); return e; }
  balance(orderId) { return round2(this.entries.filter((e) => orderId === undefined || e.orderId === orderId).reduce((a, e) => a + e.amount, 0)); }
}
