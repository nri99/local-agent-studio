// 2026-11-09: a skipped/partially entered application is not a completed, unsubmitted application.
const norm=s=>String(s).toLowerCase().replace(/https?:\/\/\S+/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const identityKey=id=>norm(id.title)+'@'+norm(id.company).replace(/ /g,'');
const companyIn=(text,company)=>{const words=norm(text).split(' '),key=norm(company).replace(/ /g,'');for(let i=0;i<words.length;i++)for(let n=1;n<=6&&i+n<=words.length;n++)if(words.slice(i,i+n).join('')===key)return true;return false;};
export function formatJobOutcome(filled,skipped=[],partial=[]) {
  return `APPLICATION OUTCOME
COUNTS: FILLED=${filled?1:0}; FORMS LEFT PARTLY FILLED=${partial.length}; APPLICATIONS SKIPPED=${skipped.length}; SENT=0\nFILLED, NOT SENT: ${filled||'none'}\nPARTLY FILLED (NOT READY; NOT SENT):\n${partial.length?partial.map(s=>'- '+s).join('\n'):'- none'}\nSKIPPED (not completed; NOT SENT):\n${skipped.length?skipped.map(s=>'- '+s).join('\n'):'- none'}\nOnly the FILLED line identifies a completed form. PARTLY FILLED forms still have open/check-needed questions. SKIPPED jobs were not completed; some fields may have been entered.`;
}
function identities(text) {
  const m=String(text).replace(/\([^)]*https?:[^)]*\)/g,'').replace(/\.\s+The form[\s\S]*$/i,'').match(/^(.+?)\s+(?:at|@)\s+([^:]+?)(?::\s|$)/i);
  return m?{title:m[1].trim(),company:m[2].trim()}:null;
}
export function skippedJobsClaims(answer,records) {
  const state=new Map();
  for(const r of records.filter(r=>r.name==='job_hunt'&&r.kind==='source')) {
    let skipping=false;
    for(const line of r.text.split('\n')) {
      if(/^(?:SKIPPED\b|PARTLY FILLED\b|Skipped first:)/i.test(line)){skipping=true;continue;}
      const filled=line.match(/^FILLED, NOT SENT:\s*(.+)/i);
      if(filled){skipping=false;const id=identities(filled[1]);if(id)state.set(identityKey(id),{...id,status:'filled'});continue;}
      if(skipping&&/^\s*-\s+/.test(line)){const id=identities(line.replace(/^\s*-\s+/,''));if(id)state.set(identityKey(id),{...id,status:'skipped',why:(line.split(/NOT READY:\s*/)[1]||'').trim()});}
      else if(skipping&&line.trim())skipping=false;
    }
  }
  const out=[];
  for(const id of state.values())if(id.status==='skipped') {
    // A company with another, actually completed job is ambiguous without the skipped title.
    for(const clause of String(answer).split(/\n|(?<=[.!])\s+/)) {
      if(!companyIn(clause,id.company)||!/(?:\bfilled\b)/i.test(clause))continue;
      if(/\?|\b(?:not|never|wasn't|weren't|isn't|couldn't)\b[^.]{0,20}\bfilled\b|\b(?:(?:partly|partially) filled|some fields|not completed|skipped)\b/i.test(clause))continue;
      if([...state.values()].some(x=>x.status==='filled'&&norm(x.company).replace(/ /g,'')===norm(id.company).replace(/ /g,''))&&!norm(clause).includes(norm(id.title)))continue;
      out.push({kind:'application status',value:id.company,actual:'job_hunt lists this application as SKIPPED, not a completed form. Report it as skipped and explain the missing/check-needed answers.'});break;
    }
    // 2026-11-10: a real hunt answer filed two PARTLY FILLED forms under "READY TO SUBMIT … can submit immediately".
    // Readiness is claimed by the clause naming the company, or by the heading the company is listed under.
    if(out.some(o=>o.company===id.company||o.value===id.company))continue;
    if([...state.values()].some(x=>x.status==='filled'&&norm(x.company).replace(/ /g,'')===norm(id.company).replace(/ /g,'')))continue;
    const READY=/\bready\s+(?:to|for)\s+(?:you\s+to\s+)?(?:be\s+)?(?:submit\w*|sen[dt]\w*|submission)\b|\bcan\s+(?:be\s+)?submit(?:ted)?\b|\ball required (?:fields|questions)(?: are| were)? (?:complete|completed|filled|answered)\b|\bfully (?:filled|completed?)\b/i;
    const DENIED=/\?|\b(?:not|never|isn't|aren't|wasn't|weren't|cannot|can't|couldn't|before|once|after|until|if)\b/i;
    let heading='',named=false,hit=false;
    for(const line of String(answer).split('\n')) {
      if(/^\s*#+\s+/.test(line)){heading=line;named=false;}
      else if(/^\s*(?:\*\*|\d+[.)]\s)/.test(line))named=false;
      if(companyIn(line,id.company))named=true;
      const claims=t=>READY.test(t)&&!DENIED.test(t);
      if(named&&(claims(heading)||line.split(/(?<=[.!])\s+/).some(c=>claims(c)&&(companyIn(c,id.company)||!/[A-Z][a-z]+ (?:at|and) [A-Z]/.test(c)&&c.length<80)))){hit=true;break;}
    }
    if(hit)out.push({kind:'application status',value:id.company,note:id.company+' is not ready to submit (the form is only partly filled'+(id.why?': '+id.why:'')+')',actual:'job_hunt lists this application as NOT READY'+(id.why?' ('+id.why+')':'')+'. Do not call it ready or submittable; report it as partly filled and say what is still open.'});
  }
  return out;
}

// 2026-11-09: a discovered posting is not proof that the saved answers cover its application.
export function unverifiedJobClaims(answer,records,{request=''}={}) {
  if(!/\b(?:jobs?|applications?|apply|job hunt)\b/i.test(request+'\n'+answer)&&!records.some(r=>['job_hunt','fill_form'].includes(r.name)))return [];
  const confirmations=[];
  for(const r of records.filter(r=>r.kind==='source'&&['job_hunt','fill_form'].includes(r.name))) {
    let status='';
    for(const line of r.text.split('\n')) {
      if(/^READY\s*:/i.test(line))status=/^READY\s*:\s*(?:none|0|no jobs)\b/i.test(line)?'':'ready';
      else if(/^FILLED, NOT SENT:/i.test(line)){status='';if(!/^FILLED, NOT SENT:\s*(?:none|0)\b/i.test(line)){status='filled';confirmations.push({status,text:line});}}
      else if(/^(?:NEEDS ANSWERS|SKIPPED|APPLICATION PAGE|NOT CHECKED|PARTLY FILLED|LISTING ONLY|The hunt:)/i.test(line))status='';
      if(status&&/^\s*[-*]\s+/.test(line))confirmations.push({status,text:line});
    }
    if(r.name==='fill_form'&&/^Filled [1-9]\d* fields?:/m.test(r.text)&&!/Not filled:\s*\([1-9]|required[^\n]*not (?:filled|answered)/i.test(r.text))confirmations.push({status:'filled',text:r.text,anonymous:true});
  }
  const out=[];let section='';
  for(const line of String(answer).split('\n')) {
    if(/^\s*#+\s+/.test(line))section='';
    const explicit=/\bfully covered(?: by (?:your|the) saved answers)?\b|\bREADY\b|\bfilled\b/.test(line);
    if(/\b(?:when|once|if|would|could|to be)\b[^.]{0,35}\b(?:READY|fully covered)\b|\bfilled\s+\d+\s+fields?\b/i.test(line)){section='';continue;}
    // 2026-11-09: zero-count headings deny readiness; they do not assert an unverified job.
    // Keep this local to the status clause so a zero elsewhere cannot hide a positive claim.
    const zeroStatus=/^\s*(?:[#*]+\s*)?(?:READY(?: TO (?:SEND|SUBMIT))?|FILLED|SENT)\s*(?:[:—–-]\s*)?(?:\(\s*0\s+(?:jobs?|applications?|forms?)\s*\)|0\s+(?:jobs?|applications?|forms?))\s*[:.*#]*\s*$/i.test(line)||/^\s*0\s+(?:jobs?|applications?|forms?)\s+(?:are |were |have been )?(?:ready|filled|sent)\s*[.!]*\s*$/i.test(line);
    const negative=zeroStatus||/\?|\b(?:none|no jobs?|no (?:applications?|forms?) (?:were |are |have been )?(?:filled|sent|ready)|not|never|wasn't|weren't|couldn't|cannot|can't|unverified|unchecked|partly|partially|not yet|need checking|skipped)\b/i.test(line);
    if(explicit&&negative){section='';continue;}
    if(explicit)section=/\bfilled\b/i.test(line)?'filled':'ready';
    if(!section||!line.trim())continue;
    const relevant=confirmations.filter(c=>section==='ready'||c.status==='filled');
    const urls=line.match(/https?:\/\/[^\s)|>]+/g)||[];
    const sameJob=c=>{
      const columns=c.text.replace(/^\s*[-*]\s*/,'').split('|');
      const id=columns.length>=2?{title:columns[0].trim(),company:columns[1].trim()}:identities(c.text.replace(/^FILLED, NOT SENT:\s*/i,''));
      return id&&companyIn(line,id.company)&&norm(id.title).split(' ').filter(w=>w.length>2).some(w=>norm(line).split(' ').includes(w));
    };
    if(!relevant.length||(urls.length&&urls.every(u=>!relevant.some(c=>c.text.includes(u)||sameJob(c))))) {
      out.push({kind:'application status',value:section==='filled'?'filled applications':'READY / fully covered jobs',actual:'No successful job_hunt/fill_form result in this run confirms that status for these jobs. Report them as listings with coverage not checked, not READY or filled.'});break;
    }
    if(!/^\s*(?:[-*]|\d+[.)]|\|)/.test(line)&&!explicit)section='';
  }
  return out;
}
