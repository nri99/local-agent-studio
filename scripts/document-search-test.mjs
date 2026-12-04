import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {documentMatches,readDocument} from '../server/doctools.js';
import {createTools} from '../server/tools.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
// A real, parseable forty-page PDF with an important clause near the end.
function pdf(pages) {
 const objs=['<< /Type /Catalog /Pages 2 0 R >>',`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>`${4+2*i} 0 R`).join(' ')}] >>`,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 for(const [i,text] of pages.entries()) {
  const lines=text.match(/.{1,75}(?:\s|$)/g)||[text];
  const stream='BT /F1 11 Tf 40 750 Td '+lines.map((l,j)=>(j?'0 -14 Td ':'')+'('+l.replace(/[\\()]/g,c=>'\\'+c)+') Tj').join(' ')+' ET';
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+2*i} 0 R >>`,`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
 }
 let text='%PDF-1.4\n',positions=[0];for(const [i,o] of objs.entries()){positions.push(Buffer.byteLength(text));text+=`${i+1} 0 obj\n${o}\nendobj\n`;}
 const start=Buffer.byteLength(text);text+=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`+positions.slice(1).map(p=>String(p).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objs.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
 return Buffer.from(text);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'doc-search-'));
try {
 const file=path.join(tmp,'lease.pdf'),pages=Array.from({length:40},(_,i)=>i===37?'Termination notice: 60 days. Reletting fee $450. Exceptions require written consent.':`Section ${i+1}. `+'Ordinary lease provisions. '.repeat(35));fs.writeFileSync(file,pdf(pages));
 const first=await readDocument(file);check('normal reading still uses bounded offsets',/offset=6000/.test(first)&&!first.includes('Reletting fee $450'));
 check('the first PDF window states how many of forty pages are outside its view',Number(first.match(/PAGES OUTSIDE VIEW=(\d+)/)?.[1])>30&&Number(first.match(/PAGES IN VIEW=(\d+)/)?.[1])+Number(first.match(/PAGES OUTSIDE VIEW=(\d+)/)?.[1])===40);
 const found=await readDocument(file,{find:'notice|reletting'});
 check('whole-document retrieval finds late-page clauses',found.includes('Reletting fee $450')&&found.includes('60 days'));
 check('real PDF match includes page citation and exception context',found.includes('Page 38;')&&/Exceptions\s+require\s+written\s+consent/.test(found));
 check('late-clause excerpts still carry unrelated pages outside this view',Number(found.match(/PAGES OUTSIDE VIEW=(\d+)/)?.[1])>30);
 check('excerpts never claim a complete summary',found.includes('not a complete document summary'));
 const many=Array.from({length:30},(_,i)=>'--- Page '+(i+1)+' ---\nDeadline '+i+' is February 2.').join('\n');
 const one=documentMatches(many,'Deadline',{maxMatches:2}),at=Number(one.match(/offset=(\d+)/)?.[1]);
 const two=documentMatches(many,'Deadline',{maxMatches:2,offset:at});
 check('search has an exact non-repeating continuation',Number.isInteger(at)&&two.includes('Page 3;')&&!two.includes('Page 1;'));
 check('no-match is scoped to search terms',documentMatches(many,'pet deposit').includes('does not establish'));
 check('find treats punctuation as literal, not regex',documentMatches('Fee (a+b): $35.','(a+b)').includes('1 match(es)'));
 const tools=createTools({workspace:tmp,messages:[],browser:{page:null},currentRequest:()=>''});
 check('read_document exposes and routes find',tools.read_document.schema.function.parameters.properties.find&&String(await tools.read_document.run({path:'lease.pdf',find:'reletting'})).includes('Page 38;'));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
