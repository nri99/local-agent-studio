// 2026-11-09: inclusion is a property of a specific offer; matching its dollars is not enough.
export function feeInclusionClaims(answer,records) {
  const out=[];
  for(const clause of String(answer).split(/\n|(?<=[.!?])\s+/)) {
    if(!/\b(?:includes?|included|covers?|covered)\b/i.test(clause)||!/\b(?:under[- ]25|young[- ](?:renter|driver))\b/i.test(clause))continue;
    if(/\b(?:not|never|doesn't|isn't|aren't|may|might|whether|check if)\b|\?/i.test(clause))continue;
    const amount=clause.match(/\$\s*(\d+(?:\.\d+)?)/)?.[1];if(!amount)continue;
    const candidates=records.filter(r=>r.kind==='source'&&['deal_search','travel_agent','fetch_url','browser_read'].includes(r.name)).flatMap(r=>r.text.split('\n')).filter(line=>line.match(new RegExp('\\$\\s*'+amount.replace('.','\\.')+'(?![\\d.])')));
    const names=[...new Set(candidates.flatMap(line=>[...line.matchAll(/\b(?:via|rental company)\s+([A-Za-z][A-Za-z0-9.-]*)/gi)].map(m=>m[1])))];
    const mentioned=names.filter(p=>new RegExp('\\b'+p.replace(/\./g,'[.]')+'\\b','i').test(clause));
    const same=candidates.filter(line=>!mentioned.length||mentioned.every(p=>line.toLowerCase().includes(p.toLowerCase())));
    const extra=line=>/(?:\+|\b(?:plus|extra|additional|excludes?|excluding|not included)\b)[^\n]{0,100}\b(?:under[- ]25|young[- ](?:renter|driver))[^\n]{0,30}\bfee\b/i.test(line);
    // Conflicting offers or missing identity are ambiguous: leave them to verification, not a false alarm.
    if(same.length&&same.every(extra))out.push({kind:'scope',value:'under-25 fee included',actual:'This priced offer lists the young-renter fee as extra, not included. Keep the quoted base/total and the additional variable fee separate.'});
  }
  return [...out,...bagInclusionClaims(answer,records)];
}

// 2026-11-15 flight answer: "Delta includes a carry-on; United's cheapest fare does not." with no source line about
// Delta's bags. A fare said to include a carry-on or checked bag needs a source line naming that airline and the bag.
const AIRLINES=['Delta','United','American','Southwest','JetBlue','Alaska','Spirit','Frontier','Allegiant','Sun Country','Hawaiian','Breeze','Avelo'];
export function bagInclusionClaims(answer,records) {
  const out=[];
  const lines=records.filter(r=>r.kind==='source').flatMap(r=>String(r.text).split('\n'));
  for(const clause of String(answer).replace(/\*\*/g,'').split(/\n|(?<=[.!?;])\s+/)) {
    if(!/\b(?:includes?|included|comes? with|with (?:a|one|1) (?:free )?)\b[^.\n]{0,25}\b(?:carry[- ]?on|checked bag|bag)\b/i.test(clause))continue;
    if(/\b(?:not|never|doesn't|don't|isn't|no |may|might|whether|check)\b|\?/i.test(clause.split(/\b(?:includes?|included|comes? with)\b/i)[0]+' '))continue;
    const airline=AIRLINES.find(a=>new RegExp(`\\b${a}\\b`,'i').test(clause.split(/\b(?:includes?|included|comes? with)\b/i)[0]));
    if(!airline)continue;
    const backed=lines.some(l=>new RegExp(`\\b${airline}\\b`,'i').test(l)&&/\b(?:carry[- ]?on|bag|personal item)\b/i.test(l));
    if(!backed)out.push({kind:'scope',value:`${airline} bag included`,actual:`No source line says what ${airline}'s fare includes for bags. Check the fare's bag rules (the airline's fare page or the search result's bag info) or say it isn't confirmed.`});
  }
  return out;
}

// 2026-11-10: unknown scope is not shared scope. Field-level references travel with each offer,
// rather than letting a price, review count or introductory period migrate to another product.
export function comparisonRecords(records) {
  if(!Array.isArray(records)||records.length<2||records.length>20)throw Error('Use 2–20 comparison records.');
  const validRef=ref=>{if(!ref||typeof ref!=='object'||typeof ref.quote!=='string'||typeof ref.url!=='string'||!ref.quote.trim())return false;if(ref.url==='user')return true;try{const u=new URL(ref.url);return /^https?:$/.test(u.protocol)&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}};
  const fields=['identity','quantity','period','price_basis','price','currency','intro_months','location','rating','rating_scale','reviews'];
  const same=s=>typeof s==='string'?s.trim().toLowerCase().replace(/\s+/g,' '):s;
  return records.map((input,i)=>{
    const r={...input,id:'R'+(i+1)},missing=[],refs={};
    for(const f of fields) {
      let value=r[f];
      if(value===undefined||value===null||value===''||typeof value==='string'&&/^(unknown|not listed|varies)$/i.test(value)){missing.push(f);continue;}
      const ref=r.sources?.[f];
      if(!validRef(ref))missing.push(f+' source');
      else refs[f]={url:String(ref.url),quote:String(ref.quote)};
    }
    for(const f of ['quantity','price','intro_months','rating','rating_scale','reviews','regular_price'])if(r[f]!==undefined&&r[f]!==null) {
      const n=Number(r[f]);if(typeof r[f]==='boolean'||typeof r[f]==='object'||!Number.isFinite(n)||n<0||['quantity','rating_scale'].includes(f)&&n===0||['intro_months','reviews'].includes(f)&&!Number.isInteger(n)){missing.push(f+' valid number');r[f]=null;}else r[f]=n;
    }
    if(typeof r.identity!=='string')missing.push('identity valid string');
    r.period=same(r.period);r.price_basis=same(r.price_basis);r.currency=String(r.currency||'').toUpperCase();
    if(!['once','day','night','week','month','year'].includes(r.period))missing.push('period supported');
    if(!['total','per_unit'].includes(r.price_basis))missing.push('price_basis supported');
    if(!/^[A-Z]{3}$/.test(r.currency))missing.push('currency code');
    if(r.rating!=null&&r.rating_scale!=null&&r.rating>r.rating_scale)missing.push('rating within scale');
    if(r.intro_months>0) {
      if(r.period!=='month')missing.push('monthly intro period');
      const ref=r.sources?.regular_price;
      if(r.regular_price==null||!validRef(ref))missing.push('regular_price/source after intro');
      else refs.regular_price={url:String(ref.url),quote:String(ref.quote)};
    }
    const priceFields=['identity','quantity','period','price_basis','price','currency','intro_months','location','regular_price','monthly intro'];
    const priceReady=!missing.some(m=>priceFields.some(f=>m===f||m.startsWith(f+' ')||m.startsWith(f+'/')));
    // An exact identity string must include the relevant model/variant. No semantic product merging.
    const key=priceReady?JSON.stringify([same(r.identity),r.quantity,r.period,same(r.location),r.currency]):null;
    return {...r,missing:[...new Set(missing)],refs,key,priceReady};
  });
}
