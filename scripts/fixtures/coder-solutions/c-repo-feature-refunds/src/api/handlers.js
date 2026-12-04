import { serializeOrder } from './serialize.js';
// handle({ method, path, body }) -> { status, body }. Errors from the services become 400s.
export function createHandler(app) {
  const ok = (body, status = 200) => ({ status, body });
  return function handle({ method, path, body = {} }) {
    try {
      const url = new URL(path, 'http://shop.local');
      const p = url.pathname, q = url.searchParams;
      let m;
      if (method === 'GET' && p === '/products') return ok(app.catalog.search(q.get('q') || '', { page: Number(q.get('page') || 1), size: Number(q.get('size') || 10) }));
      if (method === 'POST' && p === '/orders') return ok(serializeOrder(app.orders.place(body)), 201);
      if (method === 'GET' && (m = p.match(/^\/orders\/([\w-]+)$/))) return ok(serializeOrder(app.orders.get(m[1])));
      if (method === 'POST' && (m = p.match(/^\/orders\/([\w-]+)\/cancel$/))) return ok(serializeOrder(app.orders.cancel(m[1])));
      if (method === 'POST' && (m = p.match(/^\/orders\/([\w-]+)\/refund$/))) { const r = app.orders.refund(m[1], body.lines, body.date); return ok({ id: r.id, orderId: r.orderId, date: r.date, amount: r.amount }, 201); }
      if (method === 'GET' && p === '/reports/sales') return ok(app.reports.sales(q.get('from'), q.get('to')));
      if (method === 'GET' && p === '/reports/top') return ok(app.reports.top(Number(q.get('n') || 5)));
      return { status: 404, body: { error: 'not found' } };
    } catch (e) {
      return { status: 400, body: { error: e.message } };
    }
  };
}
