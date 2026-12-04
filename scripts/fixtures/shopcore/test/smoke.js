// Quick checks of everyday behavior: node test/smoke.js
import assert from 'node:assert/strict';
import { createApp } from '../src/index.js';
const app = createApp();
app.catalog.add({ sku: 'PEN-001', name: 'Gel Pen', price: 5, stock: 20, tags: ['office'] });
app.catalog.add({ sku: 'NTB-001', name: 'Notebook', price: 19.99, stock: 10, tags: ['office', 'paper'] });
app.customers.add({ id: 'c1', name: 'Ana', region: 'FL', joined: '2025-01-10', phone: '555 123 4567' });
app.customers.add({ id: 'c2', name: 'Ben', tier: 'silver', region: 'NY', joined: '2024-06-01' });
const o1 = app.orders.place({ customerId: 'c1', lines: [{ sku: 'PEN-001', qty: 2 }], date: '2026-02-02' });
assert.equal(o1.total, 10.6);
const o2 = app.orders.place({ customerId: 'c2', lines: [{ sku: 'NTB-001', qty: 3 }], date: '2026-02-03' });
assert.equal(o2.total, 61.53);
assert.equal(app.inventory.stockOf('NTB-001'), 7);
assert.throws(() => app.orders.place({ customerId: 'c1', lines: [{ sku: 'NTB-001', qty: 99 }], date: '2026-02-03' }), /out of stock/);
assert.equal(app.customers.get('c1').phone, '(555) 123-4567');
assert.equal(app.reports.sales('2026-02-01', '2026-02-03').length, 3);
assert.equal(app.handle({ method: 'GET', path: '/orders/' + o1.id }).body.display, '$10.60');
assert.equal(app.handle({ method: 'GET', path: '/orders/nope' }).status, 400);
console.log('smoke ok');
