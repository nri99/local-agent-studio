import {amortization,formatAmortization,moneyMath} from '../server/money.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
const r=amortization({amount:1000,rate:12,monthly_payment:100,extra_payment:50});
check('12% fixture has correct first interest/principal/balance',r.rows[0].interest===10&&r.rows[0].principal===140&&r.rows[0].balance===860);
check('last payment is capped to the real remaining balance',r.months===7&&r.rows.at(-1).payment===140.12&&r.rows.at(-1).balance===0);
check('cent-exact total and interest',r.total===1040.12&&r.interest===40.12);
check('all principal payments reconcile to the input balance',Math.round(r.rows.reduce((n,x)=>n+x.principal,0)*100)===100000);
check('exact half-cent monthly interest rounds up without binary APR error',amortization({amount:20,rate:0.3,monthly_payment:10}).rows[0].interest===0.01);
const zero=amortization({amount:1000,rate:0,monthly_payment:100,extra_payment:50});
check('zero APR has no phantom interest',zero.months===7&&zero.total===1000&&zero.interest===0&&zero.rows.at(-1).payment===100);
check('term-derived payment remains available',amortization({amount:1100,down_payment:100,rate:0,months:10}).monthly===100);
const formatted=formatAmortization({amount:1000,rate:12,monthly_payment:100,extra_payment:50,limit:2});
check('long schedules have explicit row continuation and full payoff totals',formatted.includes('offset=2')&&formatted.includes('$1,040.12')&&!formatted.includes('3 |'));
check('continuing starts at the next row',formatAmortization({amount:1000,rate:12,monthly_payment:100,extra_payment:50,offset:2,limit:2}).includes('3 | $150.00'));
check('money action routes to the ledger',(await moneyMath({action:'amortize',amount:1000,rate:0,months:10})).includes('Month | Payment | Interest | Principal | Balance'));
for(const args of [{amount:1000,rate:12,monthly_payment:5},{amount:1000,rate:0,monthly_payment:0},{amount:1000,down_payment:1000,rate:0,months:10},{amount:1000,rate:0}]) {
 let refused=false;try{amortization(args);}catch{refused=true;}check('invalid/nonamortizing input is refused: '+JSON.stringify(args),refused);
}
const mortgage=amortization({amount:100000,rate:6,years:30});
check('term-derived cent rounding does not add a phantom 361st month',mortgage.months===360&&mortgage.rows.at(-1).balance===0&&mortgage.rows.at(-1).payment===600);
check('lender assumptions are explicit',formatted.includes('Excludes lender fees, escrow and daily-interest differences'));
check('term-derived final adjustment is disclosed',formatAmortization({amount:100000,rate:6,years:30}).includes('final payment adjusts for cent rounding'));
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
