import { check } from '../util/validate.js';
import { isDate } from '../util/dates.js';
import { formatPhone } from '../format/phone.js';
import { TAX } from '../config/regions.js';
import { TIER_DISCOUNT } from '../config/tiers.js';
export function createCustomer({ id, name, tier = 'basic', region, phone = '', joined }) {
  check(id, 'customer needs an id');
  check(tier in TIER_DISCOUNT, 'unknown tier: ' + tier);
  check(region in TAX, 'unknown region: ' + region);
  check(isDate(joined), 'joined must be YYYY-MM-DD');
  return { id, name, tier, region, phone: formatPhone(phone), joined };
}
