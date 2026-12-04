import {scaleRecipe,recipeAmount,convertUnits} from '../server/units.js';
import {shortlist} from '../server/toolpicker.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
check('mixed, unicode and simple fractions parse exactly',recipeAmount('1 1/2')===1.5&&recipeAmount('1½')===1.5&&recipeAmount('¼')===0.25&&recipeAmount('2/3')===2/3);
const args={action:'scale_recipe',servings_from:4,servings_to:6,ingredients:[{name:'flour',amount:'1 1/2',unit:'cups'},{name:'milk',amount:1,unit:'cup'},{name:'milk',amount:2,unit:'tbsp'},{name:'egg',amount:1,unit:''},{name:'salt',to_taste:true}]};
const r=convertUnits(args);
check('recipe scales by servings, including fractional eggs',r.includes('flour: 2.25 cups')&&r.includes('egg: 1.5'));
check('shopping quantities consolidate compatible volume units',r.includes('milk: 1.6875 cup'));
check('to taste is preserved without inventing a quantity',r.includes('salt: to taste (not multiplied)'));
check('time, temperature and package counts are not guessed',r.includes('Cooking time, oven temperature, pan size and package counts were not inferred'));
const mixed=scaleRecipe({servings_from:2,servings_to:2,ingredients:[{name:'flour',amount:1,unit:'cup'},{name:'flour',amount:125,unit:'g'}]});
check('volume and mass are not silently merged using a guessed density',mixed.includes('flour: 1 cup')&&mixed.includes('flour: 125 g'));
check('existing exact conversion still works',convertUnits({value:1,from:'mi',to:'km'}).includes('1.60934'));
for(const x of [{...args,servings_from:0},{...args,ingredients:[{name:'flour',amount:'1/0',unit:'cup'}]},{...args,ingredients:[{name:'flour',amount:'some',unit:'cup'}]}]){let refused=false;try{scaleRecipe(x);}catch{refused=true;}check('bad quantity/servings are refused',refused);}
const available=['units',...Array.from({length:30},(_,i)=>'dummy'+i)];
check('recipe requests select the dedicated tool',shortlist('Scale this recipe to 6 servings and make a shopping list',available)?.names.includes('units'));
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
