import { check, isSku } from '../util/validate.js';
export function createProduct({ sku, name, price, stock = 0, tags = [] }) {
  check(isSku(sku), 'bad sku: ' + sku);
  check(typeof name === 'string' && name.trim(), 'product needs a name');
  check(typeof price === 'number' && price >= 0, 'bad price for ' + sku);
  check(Number.isInteger(stock) && stock >= 0, 'bad stock for ' + sku);
  return { sku, name: name.trim(), price, stock, tags: [...tags] };
}
