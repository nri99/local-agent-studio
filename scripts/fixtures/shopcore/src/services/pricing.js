import { round2, percentOf, sum } from '../util/money.js';
import { TIER_DISCOUNT } from '../config/tiers.js';
import { TAX } from '../config/regions.js';
import { FEES } from '../config/defaults.js';
// Each line: gross = price * qty; discount = the tier percent of gross (rounded half up to cents); net = gross - discount.
// Tax is the region percent of the summed nets. Fees are added after tax and never taxed.
export function priceOrder({ lines, customer, options }, catalog) {
  const pct = TIER_DISCOUNT[customer.tier] || 0;
  const priced = lines.map((l) => {
    const gross = round2(catalog.get(l.sku).price * l.qty);
    const discount = percentOf(gross, pct);
    return { ...l, gross, discount, net: round2(gross - discount) };
  });
  const subtotal = sum(priced.map((l) => l.net));
  const tax = percentOf(subtotal, TAX[customer.region] || 0);
  const fees = (options.giftWrap ? FEES.giftWrap : 0) + (options.express ? FEES.express : 0);
  return { lines: priced, subtotal, tax, fees, total: round2(subtotal + tax + fees) };
}
