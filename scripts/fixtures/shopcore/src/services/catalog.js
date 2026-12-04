import { createProduct } from '../models/product.js';
import { memoize } from '../util/cache.js';
import { sortBy } from '../util/sort.js';
import { paginate } from '../util/paginate.js';
export class Catalog {
  constructor() {
    this.products = new Map();
    // Searches are cached until the catalog changes.
    this.search = memoize((query, opts) => this.searchUncached(query, opts));
  }
  add(p) { const prod = createProduct(p); this.products.set(prod.sku, prod); this.search.clear(); return prod; }
  get(sku) { const p = this.products.get(sku); if (!p) throw new Error('unknown sku: ' + sku); return p; }
  setStock(sku, stock) { this.get(sku).stock = stock; this.search.clear(); }
  // search('mug', { page: 2, size: 10, sort: 'name' }): case-insensitive match on the name or an exact tag.
  searchUncached(query = '', { page = 1, size = 10, sort = 'name' } = {}) {
    const q = query.toLowerCase();
    const hits = [...this.products.values()].filter((p) => p.name.toLowerCase().includes(q) || p.tags.some((t) => t.toLowerCase() === q));
    return paginate(sortBy(hits, ...[].concat(sort)), page, size);
  }
}
