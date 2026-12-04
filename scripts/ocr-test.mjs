import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {factEvidence} from '../server/grounding.js';
import {windowsOcr,formatOcr,readDocument} from '../server/doctools.js';import {shortlist} from '../server/toolpicker.js';import {createTools} from '../server/tools.js';import {nativeImages,imagePdf} from './fixtures/native-images.mjs';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ocr-'));
try {
 const located=[{name:'read_document',args:{path:'receipt.png'},result:'COMPLETE OCR coverage: 1/1 pages.\n[Page 1, line 1; pixels 999,200,300,40] Admission: $40.'}];
 check('OCR pixels do not become factual prices/numbers',!factEvidence(located).includes('999')&&factEvidence(located).includes('$40'));
 check('explicit pixel/location questions can still use metadata',factEvidence(located,{request:'What pixel bounding box contains the text?'}).includes('999'));
 const unavailable=await windowsOcr('unused.png',{platform:'other'});
 check('no Windows engine is reported plainly without a download',!unavailable.available&&formatOcr(unavailable).text.includes('OCR unavailable'));
 const empty=formatOcr({available:true,language:'en-US',pages:[{page:1,status:'no_text',lines:[]}]});
 check('no text recognized is PARTIAL, not proof of a blank page',!empty.complete&&empty.text.includes('not proof that the page is blank'));
 if(process.platform==='win32') {
  await nativeImages(tmp);
  const real=await windowsOcr(path.join(tmp,'text.png'));console.log('Native OCR: '+JSON.stringify({available:real.available,error:real.error,pages:real.pages}));
  if(real.available) {
   check('actual Windows OCR reads rendered text and digits',real.pages.some(p=>p.lines.some(l=>/AGENT STUDIO 2468/i.test(l.text))));
   check('OCR has page/line and pixel locations',real.pages[0].page===1&&real.pages[0].lines[0].line===1&&real.pages[0].lines[0].width>0);
   const routed=await readDocument(path.join(tmp,'text.png'),{find:'2468'});
   check('read_document routes an image through OCR and searchable text',routed.includes('2468')&&routed.includes('OCR coverage'));
   fs.writeFileSync(path.join(tmp,'scan.pdf'),imagePdf(fs.readFileSync(path.join(tmp,'small.jpg')),{pages:2}));
   const scanned=await readDocument(path.join(tmp,'scan.pdf'),{maxPages:1});
   if(!scanned.includes('AGENT STUDIO 2468'))console.log(scanned.slice(0,2400));
   check('a real scanned PDF renders through Windows OCR',scanned.includes('AGENT STUDIO 2468'));
   check('unread scanned pages are explicitly PARTIAL with continuation',scanned.includes('PARTIAL PDF')&&scanned.includes('start_page=2'));
   const allPages=await readDocument(path.join(tmp,'scan.pdf'),{maxPages:2});
   check('all scanned pages can have complete extraction without false per-page omissions',allPages.includes('COMPLETE PDF text extraction')&&!allPages.includes('Other pages were not OCR-read'));
   const tools=createTools({workspace:tmp,messages:[],browser:{page:null},currentRequest:()=>''});
   check('read_file image route also uses OCR',(await tools.read_file.run({path:'text.png'},{})).includes('2468'));
   const blank=await windowsOcr(path.join(tmp,'blank.png'));
   check('real blank rendered image reports no text',blank.pages[0].status==='no_text'&&formatOcr(blank).text.startsWith('PARTIAL'));
   fs.copyFileSync(path.join(tmp,'blank.png'),path.join(tmp,'text.png'));
   const changed=await windowsOcr(path.join(tmp,'text.png'));
   check('changed image bytes cannot recycle cached OCR text',changed.pages[0].status==='no_text'&&!changed.pages[0].lines.some(l=>l.text.includes('2468')));
  } else {check('native OCR unavailable limit is explicit',formatOcr(real).text.includes('No OCR text was read'));}
 }
 const available=['read_document',...Array.from({length:40},(_,i)=>'other'+i)];
 check('OCR/image requests select read_document',shortlist('OCR this scanned receipt image',available)?.names.includes('read_document'));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
