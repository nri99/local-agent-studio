// 2026-11-09: a remembered answer or a file we wrote is a work product, not a second source.
// Keep provenance outside agent history: compaction, clearing a chat, and another agent must not erase it.
import fs from 'node:fs';
// A workspace file that no longer exists counts as legacy (not a source). Replays of saved answers override this
// (setMissingIsLegacy): the files existed when the answer was saved and were removed in a later cleanup.
let missingIsLegacy=()=>true;
export function setMissingIsLegacy(fn){missingIsLegacy=typeof fn==='function'?fn:()=>true;}
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dataDir=()=>path.resolve(process.env.AGENT_STUDIO_DATA||path.join(ROOT,'data'));
const key=p=>path.resolve(String(p)).replace(/\\/g,'/').toLowerCase();
const normalized=s=>String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
const liveAuthored=new Set();
const LEDGER_START=Date.parse('2026-11-09T23:00:00Z');
const readJson=(f,fallback)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch{return fallback;}};
export const unverifiedAnswer=s=>/\*\*Not confirmed by a source:|\*\*Final check unavailable:/i.test(String(s));

// Lazy and injectable: tests never consult the real user's review/run folders. No reads on import.
export function rejectedAnswers({dir=dataDir(),read=readJson}={}) {
  const reviews=read(path.join(dir,'ask-review.json'),{}),out=[];
  for(const [file,r] of Object.entries(reviews||{}).slice(-200)) {
    if(!['wrong','partial'].includes(r?.verdict)||path.basename(file)!==file)continue;
    const run=read(path.join(dir,'ask-runs',file),{});
    if(run?.answer)out.push({answer:String(run.answer),task:String(run.task||'')});
  }
  return out;
}
export function rejectedText(text,rejected=[]) {
  if(unverifiedAnswer(text))return true;
  const t=normalized(text);if(!t)return false;
  return rejected.some(r=>{
    const a=normalized(r.answer??r);if(a&&a===t)return true;if(a.length<20)return false;
    if(t.includes(a)||a.includes(t)&&t.length>=40)return true;
    // Memory often keeps only a table row or a sentence, not the full reviewed answer.
    return String(r.answer??r).split(/\n|(?<=[.!?])\s+/).some(l=>{
      const n=normalized(l);return n.length>=16&&/\d|\$|\b(?:free|ready|filled)\b/.test(n)&&t.includes(n);
    });
  });
}
export function safeRecall(text,rejected=rejectedAnswers()) {
  return String(text||'').split(/(?=^##?\s)/m).filter(block=>!rejectedText(block,rejected)).join('');
}
export function safePastMessages(messages,rejected=[]) {
  const boundary=messages.findLastIndex(m=>m.role==='user'&&!String(m.content||'').startsWith('[Agent Studio'));
  const notice='[Past agent work product withheld: reviewed wrong/partial or unverified. Use fresh independent sources.]';
  return messages.map((m,i)=>{
    if(i>=boundary)return m;
    let next=m;
    const work=m.role==='assistant'||m.notes||m.role==='tool'&&['read_file','read_document','recall','run_python','run_command','write_file','edit_file'].includes(m.tool_name);
    if(work&&(m.groundingUnverified||rejectedText(m.content,rejected))){next={...m,content:notice};delete next.thinking;delete next.modelContent;}
    if(m.tool_calls) {
      const calls=m.tool_calls.map(c=>{
        const f=c.function||{};let args=f.arguments;
        if(typeof args==='string'){try{args=JSON.parse(args);}catch{return c;}}
        if(!args||typeof args!=='object')return c;
        const kept=Object.fromEntries(Object.entries(args).map(([k,v])=>[k,['content','new_text','code','body','sheets'].includes(k)&&rejectedText(typeof v==='string'?v:JSON.stringify(v),rejected)?notice:v]));
        return JSON.stringify(kept)===JSON.stringify(args)?c:{...c,function:{...f,arguments:typeof f.arguments==='string'?JSON.stringify(kept):kept}};
      });
      if(calls.some((c,j)=>c!==m.tool_calls[j]))next={...next,tool_calls:calls};
    }
    return next;
  });
}

const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
export function markAuthored(file,{dir=dataDir(),download=false}={}) {
  if(!file)return;
  const target=path.join(dir,'authored-files.json'),all=readJson(target,{});
  if(download){liveAuthored.delete(key(file));all[key(file)]={downloadHash:digest(file)};}
  else {liveAuthored.add(key(file));all[key(file)]=true;}
  // Writes are synchronous and atomic in the single server process; failure never makes a known file trusted.
  fs.mkdirSync(dir,{recursive:true});const tmp=target+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(all));fs.renameSync(tmp,target);
}
// Source code is never a past answer: agent.js and answerchecks.js implement the unverified-note markers, so the
// rule withheld them whole and the coder couldn't read or search them (2026-11-16).
const SOURCE_FILE=/\.(?:[cm]?js|jsx|tsx?|py|rb|go|rs|java|kt|cs|c|cc|cpp|h|hpp|php|swift|sh|ps1|psm1|bat|sql|css|scss|vue|svelte|lua|r)$/i;
export function recalledFile(text,file) {
  if(!SOURCE_FILE.test(String(file||''))&&rejectedText(text,rejectedAnswers()))return 'Content withheld: this past answer was reviewed wrong/partial or carries an unverified note. Read fresh independent sources; do not reuse its factual claims.';
  return (authoredFile(file)?'AGENT WORK PRODUCT (including legacy generated workspace files): not independent evidence; verify its claims from original sources.\n':'')+text;
}
// 2026-11-09: the agent must still find files it wrote (its own code, a document it made for the user):
// the tool shows them (showAuthored) and only the fact check leaves them out of the evidence.
export function fileSearchResult(name,text,{workspace='',root='',rejected=rejectedAnswers(),showAuthored=false}={}) {
  text=String(text||'');
  if(name==='search_my_files')return text.split(/(?=^\d+\. )/m).filter(block=>{
    const file=block.match(/^\d+\. ([^\n]+)/)?.[1];
    return !file||(showAuthored||!authoredFile(file,{workspace}))&&!rejectedText(block,rejected);
  }).join('');
  if(name==='search_files') {
    const lines=text.split('\n'),base=lines[0]||root||workspace;
    return lines.filter(line=>{
      const m=line.match(/^(.+?):\d+:\s*(.*)$/);if(!m)return true;
      return (showAuthored||!authoredFile(path.resolve(base,m[1]),{workspace}))&&!rejectedText(m[2],rejected);
    }).join('\n');
  }
  return text;
}
export function authoredFile(file,{dir=dataDir(),workspace='',known=[]}={}) {
  if(!file)return false;
  const absolute=path.resolve(workspace||'.',String(file));
  if(known.some(p=>key(path.resolve(workspace||'.',p))===key(absolute)))return true;
  if(liveAuthored.has(key(absolute)))return true;
  const saved=readJson(path.join(dir,'authored-files.json'),{})[key(absolute)];
  if(saved?.downloadHash){try{return digest(absolute)!==saved.downloadHash;}catch{return true;}}
  if(saved)return true;
  // Legacy internal workspaces predate the ledger. Their unknown-origin files cannot certify facts.
  // User documents outside that generated workspace tree still work as independent input documents.
  // Only files from before the ledger (LEDGER_START): a newer file nobody marked was put there for
  // the agent to read (an upload, a test's input file), so it stays a source.
  const rel=path.relative(path.join(ROOT,'workspaces'),absolute);
  if(rel===''||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel))return false;
  try{const st=fs.statSync(absolute);return Math.max(st.mtimeMs,st.birthtimeMs)<LEDGER_START;}catch{return missingIsLegacy(absolute);}
}
