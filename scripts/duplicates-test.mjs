import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {duplicateFiles,formatDuplicates} from '../server/fileindex.js';import {createTools} from '../server/tools.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'duplicates-'));
try {
 fs.mkdirSync(path.join(tmp,'nested'));
 fs.writeFileSync(path.join(tmp,'a.txt'),'same bytes');fs.writeFileSync(path.join(tmp,'nested','different-name.txt'),'same bytes');fs.writeFileSync(path.join(tmp,'same-size.txt'),'other data');
 fs.writeFileSync(path.join(tmp,'hard-link.txt'),'same bytes');
 // Sandbox does not permit creating hard links. Supply the same BigInt inode metadata a real
 // hard link has, while every directory traversal and content read still uses real scratch files.
 const statFile=async(file,opts)=>fs.promises.lstat(path.basename(String(file))==='hard-link.txt'?path.join(tmp,'a.txt'):file,opts);
 fs.writeFileSync(path.join(tmp,'empty1'),'');fs.writeFileSync(path.join(tmp,'empty2'),'');
 const before=fs.readFileSync(path.join(tmp,'a.txt'),'utf8'),r=await duplicateFiles(tmp,{statFile});
 check('different names with identical full bytes are duplicates',r.groups.some(g=>g.paths.includes('a.txt')&&g.paths.some(p=>p.includes('different-name'))));
 check('equal size alone is never enough',!r.groups.some(g=>g.paths.includes('same-size.txt')));
 check('hard-link inode fixture does not inflate copy-space totals',r.skipped.hardlinks===1&&r.extraBytes===10);
 check('empty files are genuine zero-byte groups',r.groups.some(g=>g.size===0&&g.paths.length===2));
 check('complete scan does not claim physical bytes can be reclaimed',r.complete&&formatDuplicates(r).includes('not guaranteed physical disk space'));
 check('no files were changed or removed',fs.readFileSync(path.join(tmp,'a.txt'),'utf8')===before&&fs.existsSync(path.join(tmp,'hard-link.txt')));
 const limited=await duplicateFiles(tmp,{maxBytes:5});check('hash budget produces PARTIAL, not a fake clean scan',!limited.complete&&limited.reason==='hash-byte limit'&&formatDuplicates(limited).includes('scanned portion'));
 const fileCap=await duplicateFiles(tmp,{maxFiles:1});check('file cap is explicit',!fileCap.complete&&fileCap.reason==='file limit'&&fileCap.files===1);
 const abort=new AbortController();abort.abort();check('cancellation performs no scan',(await duplicateFiles(tmp,{signal:abort.signal})).reason==='stopped');
 const tools=createTools({workspace:tmp,messages:[],browser:{page:null},currentRequest:()=>''});
 check('duplicates mode requires no fake text query',(await tools.search_files.run({mode:'duplicates',path:'.'},{})).includes('content-hash duplicate scan'));
 let refused=false;try{await duplicateFiles(path.join(tmp,'a.txt'));}catch{refused=true;}check('a file is not silently treated as a folder',refused);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
