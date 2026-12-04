import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {fileBatchPlan,formatBatchPlan,exifCaptureDate} from '../server/fileindex.js';import {nativeImages,nativeJpegInfo} from './fixtures/native-images.mjs';import {shortlist} from '../server/toolpicker.js';import {createTools} from '../server/tools.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
// The JPEG fixtures are drawn with Windows imaging (fixtures/native-images.mjs); the planner itself is plain Node.
if(process.platform!=='win32'){console.log('skip: JPEG fixtures need Windows imaging; fileBatchPlan is covered on Windows');process.exit(0);}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'file-plan-'));
function exif(jpeg,date,{tag=0x9003,offsetTag=0x9011,offset}={}) {
 const fields=[{tag,value:date},...(offset?[{tag:offsetTag,value:offset}]:[])];
 const start=26+2+12*fields.length+4,values=fields.map(f=>Buffer.from(f.value+'\0')),tiff=Buffer.alloc(start+values.reduce((n,b)=>n+b.length,0));
 tiff.write('II',0);tiff.writeUInt16LE(42,2);tiff.writeUInt32LE(8,4);
 tiff.writeUInt16LE(1,8);tiff.writeUInt16LE(0x8769,10);tiff.writeUInt16LE(4,12);tiff.writeUInt32LE(1,14);tiff.writeUInt32LE(26,18);tiff.writeUInt16LE(fields.length,26);
 let at=start;for(const [i,field] of fields.entries()){const p=28+12*i;tiff.writeUInt16LE(field.tag,p);tiff.writeUInt16LE(2,p+2);tiff.writeUInt32LE(values[i].length,p+4);tiff.writeUInt32LE(at,p+8);values[i].copy(tiff,at);at+=values[i].length;}
 const payload=Buffer.concat([Buffer.from('Exif\0\0'),tiff]),head=Buffer.alloc(4);head.writeUInt16BE(0xffe1,0);head.writeUInt16BE(payload.length+2,2);return Buffer.concat([jpeg.subarray(0,2),head,payload,jpeg.subarray(2)]);
}
try {
 await nativeImages(tmp);const real=exif(fs.readFileSync(path.join(tmp,'small.jpg')),'2019:04:05 06:07:08');
 fs.mkdirSync(path.join(tmp,'source'));fs.mkdirSync(path.join(tmp,'source','other'));
 fs.writeFileSync(path.join(tmp,'source','photo.jpg'),real);fs.writeFileSync(path.join(tmp,'source','other','photo.jpg'),real);
 fs.writeFileSync(path.join(tmp,'source','notes.txt'),'made-up file');fs.utimesSync(path.join(tmp,'source','notes.txt'),new Date('2020-01-02T03:04:05Z'),new Date('2020-01-02T03:04:05Z'));
 const destination=path.join(tmp,'target');fs.mkdirSync(path.join(destination,'2020','01'),{recursive:true});fs.writeFileSync(path.join(destination,'2020','01','notes.txt'),'existing destination');
 const independent=await nativeJpegInfo(path.join(tmp,'source','photo.jpg'));
 check('Windows independently decodes the real JPEG and its capture tag',independent.width===1000&&independent.height===220&&independent.date==='2019:04:05 06:07:08');
 const parsed=exifCaptureDate(real);check('real JPEG APP1/EXIF capture time is parsed',real.readUInt16BE(0)===0xffd8&&parsed.date==='2019-04-05T06:07:08'&&parsed.source==='EXIF DateTimeOriginal');
 const raw=fs.readFileSync(path.join(tmp,'small.jpg'));
 check('digitized time never borrows the original-capture offset',exifCaptureDate(exif(raw,'2019:04:05 06:07:08',{tag:0x9004,offset:'+05:00'})).zone==='camera local; timezone not listed');
 check('digitized time keeps its own matching offset',exifCaptureDate(exif(raw,'2019:04:05 06:07:08',{tag:0x9004,offsetTag:0x9012,offset:'+05:00'})).zone==='+05:00');
 check('camera timezone is not invented',parsed.zone==='camera local; timezone not listed');
 check('malformed EXIF is not guessed',!exifCaptureDate(real.subarray(0,30)).date);
 const before=fs.readFileSync(path.join(tmp,'source','photo.jpg')),plan=await fileBatchPlan(path.join(tmp,'source'),destination);
 check('proposed destination uses EXIF year/month',plan.entries.filter(e=>e.target===path.join('2019','04','photo.jpg')).length===2);
 check('same-name inputs and existing target are collisions',plan.collisions===3&&plan.entries.find(e=>e.source==='notes.txt').collision==='destination already exists');
 const fallback=plan.entries.find(e=>e.source==='notes.txt');check('non-photo fallback is explicitly filesystem UTC',fallback.dateSource.includes('filesystem mtime')&&fallback.date==='2020-01-02T03:04:05.000Z');
 check('dry run does not move, rename, delete or create a target tree',fs.readFileSync(path.join(tmp,'source','photo.jpg')).equals(before)&&!fs.existsSync(path.join(destination,'2019'))&&fs.readFileSync(path.join(destination,'2020','01','notes.txt'),'utf8')==='existing destination');
 const preview=formatBatchPlan(plan,{limit:1});check('display continuation is separate from complete scan',plan.complete&&preview.includes('PARTIAL display')&&preview.includes('offset=1'));
 const limited=await fileBatchPlan(path.join(tmp,'source'),destination,{maxFiles:1});check('file limit is reported as PARTIAL',!limited.complete&&limited.reason==='file limit');
 fs.writeFileSync(path.join(destination,'2019'),'blocked directory');
 const blocked=await fileBatchPlan(path.join(tmp,'source'),destination);
 check('a nondirectory destination parent is reported without acting',blocked.entries.some(e=>e.collision.includes('not a directory'))&&blocked.errors.length===0);
 const abort=new AbortController();abort.abort();check('stopped plan reads no entries',(await fileBatchPlan(path.join(tmp,'source'),destination,{signal:abort.signal})).entries.length===0);
 const tools=createTools({workspace:tmp,messages:[],browser:{page:null},currentRequest:()=>''});check('existing search_files routes plan without a query',(await tools.search_files.run({mode:'plan',path:'source',destination:'target'},{})).includes('DRY RUN ONLY'));
 const available=['search_files',...Array.from({length:40},(_,i)=>'other'+i)];check('photo/date-taken requests select the plan tool',shortlist('Organize my photos by date taken',available)?.names.includes('search_files'));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
