// Inputs a model naturally gives, from the 2026-11-19 tool tour: "Friday the 13th" (weekday + day_of_month), a savings
// goal with a monthly deposit and no time span, a recipe as text lines, and a car search sent as kind "rental".
import { dateMath as dateTool } from '../server/datetools.js';
import { moneyMath as moneyTool } from '../server/money.js';
import { scaleRecipe, parseIngredientLine } from '../server/units.js';
import { rentalDeals } from '../server/stays.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };

// Friday the 13ths after 2026-11-19, from a calendar: Aug 13 2027, Oct 13 2028, Apr 13 2029.
const f13 = await dateTool({ action: 'occurrences', weekday: 'Friday', day_of_month: 13, after: '2026-11-19', count: 3 });
check('Friday the 13th lists only Fridays', /Fri, August 13, 2027[\s\S]*Fri, October 13, 2028[\s\S]*Fri, April 13, 2029/.test(f13) && !/Sun|Wed|Sat/.test(f13.split('\n').slice(1).join('\n')), f13);
check('...and says so in its heading', /^Friday the 13th after/.test(f13), f13.split('\n')[0]);
const plain = await dateTool({ action: 'occurrences', day_of_month: 13, after: '2026-11-19', count: 2 });
check('day_of_month alone still lists every month', /December 13, 2026[\s\S]*January 13, 2027/.test(plain), plain);

// $300/month toward $5,000 at 0%: 17 months (16 x 300 = 4,800 < 5,000; 17 x 300 = 5,100).
const goal0 = await moneyTool({ action: 'savings', goal: 5000, monthly: 300, rate: 0 });
check('a goal and a monthly deposit gives the months needed', /after 17 months \(1 years 5 months\)/.test(goal0), goal0);
const goal4 = await moneyTool({ action: 'savings', goal: 5000, monthly: 300, rate: 4.2 });
check('interest can only shorten it', /after (16|17) months/.test(goal4), goal4);
const given = await moneyTool({ action: 'savings', goal: 5000, rate: 0, months: 10 });
check('a goal with a time span still gives the deposit needed', /deposit \$500\.00 a month/.test(given), given);

check('"2 cups flour" reads as amount, unit, name', JSON.stringify(parseIngredientLine('2 cups flour')) === JSON.stringify({ name: 'flour', amount: '2', unit: 'cups' }), JSON.stringify(parseIngredientLine('2 cups flour')));
check('"1 1/2 tsp vanilla"', parseIngredientLine('1 1/2 tsp vanilla')?.amount === '1 1/2' && parseIngredientLine('1 1/2 tsp vanilla')?.name === 'vanilla');
check('"3 eggs" has no unit', parseIngredientLine('3 eggs')?.unit === '' && parseIngredientLine('3 eggs')?.name === 'eggs');
check('"salt to taste"', parseIngredientLine('salt to taste')?.to_taste === true && parseIngredientLine('salt to taste')?.name === 'salt');
const scaled = scaleRecipe({ servings_from: 4, servings_to: 10, ingredients: '2 cups flour\n1 tsp salt\n3 eggs\n1/2 cup milk' });
check('a recipe as text lines is scaled (x2.5)', /flour: 5 cups/.test(scaled) && /salt: 2\.5 tsp/.test(scaled) && /eggs: 7\.5/.test(scaled) && /milk: 1\.25 cup/.test(scaled), scaled);

const err = await rentalDeals(null, { where: 'Albuquerque, NM', pickup: '2027-01-23', dropoff: '2027-01-26', driver_age: 23 }).then(() => '', (e) => e.message);
check('car dates under kind "rental" point to kind "car"', /kind "car"/.test(err), err);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
