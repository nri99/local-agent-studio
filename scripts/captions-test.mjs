import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {factEvidence} from '../server/grounding.js';
import {captionFile,readDocument} from '../server/doctools.js';import {shortlist} from '../server/toolpicker.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'captions-'));
try {
 const vtt='WEBVTT\n\nfirst\n00:00:01.000 --> 00:00:03.500 align:start\n<v Speaker>Hello &amp; welcome.</v>\n\n00:00:08.000 --> 00:00:11.000\nThe total is 2468.\n';
 fs.writeFileSync(path.join(tmp,'talk.vtt'),vtt);
 const p=captionFile(vtt);check('real VTT timing and voice text are retained',p.cues.length===2&&p.cues[0].text==='Hello & welcome.'&&p.cues[1].start===8);
 check('first/last timestamps and untimed gaps are explicit',p.coverage.includes('00:00:01.000')&&p.coverage.includes('00:00:11.000')&&p.gaps[0].from===3.5&&p.gaps[0].to===8&&p.coverage.includes('unknown'));
 const read=await readDocument(path.join(tmp,'talk.vtt'),{find:'2468'});check('read_document find includes cue time and file line',read.includes('2468')&&read.includes('00:00:08.000')&&read.includes('file line'));
 const positioned=[{name:'read_document',args:{path:'talk.vtt'},result:'COMPLETE VTT caption-file parse: first 00:08:00.000; last 00:08:30.000.\n[cue 1; file line 3; 00:08:00.000 --> 00:08:30.000] The flight departs at 9:15 AM.'}];
 check('media timecodes never establish a spoken clock time',!factEvidence(positioned,{request:'When does the flight depart?'}).includes('00:08:00')&&factEvidence(positioned).includes('9:15 AM'));
 check('line-location requests retain caption locations',factEvidence(positioned,{request:'Which line mentions the flight?'}).includes('file line 3'));
 check('timestamp requests retain cue timing',factEvidence(positioned,{request:'At what timestamp was the flight discussed?'}).includes('00:08:00'));
 const srt='1\r\n00:01:02,000 --> 00:01:04,500\r\nFirst line\r\nsecond line\r\n\r\n2\r\n00:01:04,500 --> 00:01:06,000\r\nDone.\r\n';fs.writeFileSync(path.join(tmp,'talk.srt'),srt);
 check('real SRT multiline/comma timestamps parse',captionFile(srt,{format:'srt'}).cues[0].text==='First line second line'&&(await readDocument(path.join(tmp,'talk.srt'))).includes('SRT caption-file parse'));
 const description=captionFile('WEBVTT\n\nThis video describes a trip.');check('a description with no cues is never reported as a transcript',!description.complete&&description.cues.length===0&&description.text.includes('No transcript text was read'));
 check('WebVTT NOTE bodies are not treated as spoken cues',captionFile('WEBVTT\n\nNOTE example\n00:00:01.000 --> 00:00:02.000\nDescription only.').cues.length===0);
 const bad=captionFile('00:00:99.000 --> 00:00:01.000\nBad.');check('invalid timing is PARTIAL',!bad.complete&&bad.coverage.includes('1 invalid'));
 const long='WEBVTT\n\n00:00:01.000 --> 00:00:10.000\n'+'intro '.repeat(1000)+'needle';fs.writeFileSync(path.join(tmp,'long.vtt'),long);
 check('a match deep inside a long cue still has its timestamp',(await readDocument(path.join(tmp,'long.vtt'),{find:'needle'})).includes('[cue 1; file line 3; 00:00:01.000'));
 const nested=captionFile('WEBVTT\n\n00:00:00.000 --> 00:00:10.000\nLong cue.\n\n00:00:01.000 --> 00:00:02.000\nShort cue.\n\n00:00:05.000 --> 00:00:06.000\nNested cue.');
 check('nested caption intervals do not invent gaps and count overlaps',nested.gaps.length===0&&nested.coverage.includes('2 overlaps'));
 const capped=captionFile('WEBVTT\n\n'+Array.from({length:5001},()=> '00:00:01.000 --> 00:00:02.000\nMade-up cue.').join('\n\n'));
 check('cue limit reports later unread cues, not a fabricated omitted count',!capped.complete&&capped.cues.length===5000&&capped.coverage.includes('5000-cue limit'));
 const available=['read_document',...Array.from({length:40},(_,i)=>'other'+i)];check('caption requests select read_document',shortlist('Summarize this VTT transcript with timestamps',available)?.names.includes('read_document'));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exit(failed?1:0);
