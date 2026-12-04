import { createCustomer } from '../models/customer.js';
export class Customers {
  constructor() { this.byId = new Map(); }
  add(c) { const cust = createCustomer(c); this.byId.set(cust.id, cust); return cust; }
  get(id) { const c = this.byId.get(id); if (!c) throw new Error('unknown customer: ' + id); return c; }
  list() { return [...this.byId.values()]; }
}
