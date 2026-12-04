import { Catalog } from './services/catalog.js';
import { Customers } from './services/customers.js';
import { Inventory } from './services/inventory.js';
import { Ledger } from './services/ledger.js';
import { Loyalty } from './services/loyalty.js';
import { OrderService } from './services/orders.js';
import { EventBus } from './util/events.js';
import { salesByDay } from './reports/sales.js';
import { topProducts } from './reports/top.js';
import { customerSummary } from './reports/customers.js';
import { table } from './format/table.js';
import { createHandler } from './api/handlers.js';
// Wires a whole store together. The store runs in America/Chicago.
export function createApp() {
  const bus = new EventBus();
  const catalog = new Catalog();
  const customers = new Customers();
  const inventory = new Inventory(catalog);
  const ledger = new Ledger();
  const loyalty = new Loyalty();
  const orders = new OrderService({ catalog, inventory, ledger, loyalty, customers, bus });
  const reports = {
    sales: (from, to) => salesByDay(orders.list(), from, to),
    top: (n) => topProducts(orders.list(), catalog, n),
    customers: () => customerSummary(orders.list(), customers),
    print: (rows) => table(rows, Object.keys(rows[0] || {})),
  };
  const app = { bus, catalog, customers, inventory, ledger, loyalty, orders, reports };
  app.handle = createHandler(app);
  return app;
}
