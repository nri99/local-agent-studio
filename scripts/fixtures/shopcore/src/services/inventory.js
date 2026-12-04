// Stock lives on the catalog's products; orders take it and cancellations put it back.
export class Inventory {
  constructor(catalog) { this.catalog = catalog; }
  stockOf(sku) { return this.catalog.get(sku).stock; }
  take(lines) {
    for (const l of lines) if (this.stockOf(l.sku) < l.qty) throw new Error('out of stock: ' + l.sku);
    for (const l of lines) this.catalog.setStock(l.sku, this.stockOf(l.sku) - l.qty);
  }
  restock(lines) { for (const l of lines) this.catalog.setStock(l.sku, this.stockOf(l.sku) + l.qty); }
}
