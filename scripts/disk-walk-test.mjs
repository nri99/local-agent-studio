// Generated fixtures only. Native fault injection exercises unavailable-provider/deadline paths.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {gzipSync} from 'node:zlib';
import {diskUsage,formatDiskUsage} from '../server/fileindex.js';
let failed=0;const check=(n,ok)=>{console.log(`${ok?'ok  ':'FAIL'} ${n}`);if(!ok)failed++;};
// The native folder walk is Windows-only (PowerShell + Win32 allocation sizes); elsewhere diskUsage says so.
if(process.platform!=='win32'){console.log('skip: the native disk walk is Windows-only');process.exit(0);}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'walk-'));
const root=path.join(tmp,'fixture'),drives=[{root:path.parse(root).root,type:'fixed',size:1e10,used:8e9,free:2e9}];
try {
 fs.mkdirSync(root);for(const [name,size]of [['big',65536],['middle',4096],['small',128]]){const d=path.join(root,name);fs.mkdirSync(d);fs.mkdirSync(path.join(d,'leaf'));fs.writeFileSync(path.join(d,'seed.bin'),Buffer.alloc(size,65));fs.writeFileSync(path.join(d,'leaf','data.bin'),Buffer.alloc(1024,66));}
 fs.writeFileSync(path.join(root,'sparse.bin'),'');fs.writeFileSync(path.join(root,'compressed.bin'),Buffer.alloc(1024*1024,90));
 const scan={complete:false,files:1,directories:1,logicalBytes:1000,allocatedBytes:0,unknownAllocationFiles:1,placeholderFiles:0,placeholderLogicalBytes:0,skippedReparse:0,errorCount:0,pending:1,notRead:['pending branch'],reason:'deadline',ordinaryFiles:1,ordinaryLogicalBytes:1000,allocationQueries:0,directoryQueries:0,fallbackDirectories:1,folders:[{path:path.join(root,'big'),files:1,logicalBytes:1000,allocatedBytes:0,unknownAllocationFiles:1,pending:1,complete:false}]};
 let captured;const mock=async(exe,args,opts)=>{captured={args,opts,payload:JSON.parse(Buffer.from(opts.env.AGENT_STUDIO_USAGE,'base64'))};return {stdout:JSON.stringify(scan)};};
 const large=await diskUsage(root,{drives,timeoutMs:1e9,execute:mock});
 check('explicit longer timeout is clamped to 120 seconds',captured.opts.timeout<=120000&&captured.opts.timeout>119000);
 check('native deadline reserves time within the process deadline',captured.payload.until<Date.now()+120000&&captured.payload.until>Date.now()+118000);
 const text=formatDiskUsage(large);
 check('ordinary values are labelled LOGICAL, never inferred as allocation',text.includes('ordinary LOGICAL size 1,000 B')&&text.includes('fallback ordinary allocation stays unknown')&&text.includes('directory-reported/queried allocated 0 B'));
 check('partial folder traversal cannot be called empty or complete',text.includes('PARTIAL traversal; 1 known directories unfinished')&&text.includes('not proof of an empty drive'));
 check('capped folder records cannot claim a global ranking',formatDiskUsage({...large,scan:{...scan,reportLimited:true}}).includes('largest KEPT records, not global top folders'));
 check('fresh scans are not additive continuations',text.includes('fresh snapshot; NEVER add the two results')&&!('continuation' in large));
 await diskUsage(root,{drives,execute:mock});check('default remains a 45-second bounded call',captured.opts.timeout<=45000&&captured.opts.timeout>44000);
 check('compressed fixed code fits Windows command-line limit and excludes user paths',captured.args.join(' ').length<20000&&!captured.args.join(' ').includes(root));
 if(process.platform==='win32'){
  let source=fs.readFileSync(new URL('../server/fileindex.js',import.meta.url),'utf8');
  const needle='const USAGE_PS=String.raw`',start=source.indexOf(needle)+needle.length,end=source.indexOf('`;\nasync function diskPowerShell',start);
  source=source.slice(start,end);
  const inject=(a,b)=>{if(!source.includes(a))throw Error('missing fault-injection seam: '+a);source=source.replace(a,b);};
  inject('public static class UsageNative {','public static class UsageNative { public static List<string> Trace=new List<string>();public static bool ForceFallback,ForceBadRecord;public static long FileCeiling=2000000,QueueCeiling=50000;public static int ReadLimit=int.MaxValue;public static UsageFolder[] RankFixture(){ReportDepth=1;Rejected=0;Ranked=new SortedSet<UsageFolder>(Comparer<UsageFolder>.Create(Compare));Requested=new SortedSet<UsageFolder>(Comparer<UsageFolder>.Create(Compare));for(int i=0;i<4500;i++)Retain(new UsageFolder{path="deep/"+i,depth=4,allocatedBytes=1000,logicalBytes=1000000000+i});Retain(new UsageFolder{path="shallow",depth=1,allocatedBytes=900,logicalBytes=900});Retain(new UsageFolder{path="allocated-winner",depth=4,allocatedBytes=2000,logicalBytes=2000});var rows=new List<UsageFolder>(Ranked);rows.AddRange(Requested);return rows.ToArray();}public static UsageDir Probe(string parent,string name,uint attrs,long logical,long allocated){var r=new UsageDir();Entry(r,parent,name,attrs,logical,allocated);return r;}');
  inject('var r=new UsageDir();if(Expired(r,until))return r;','lock(Trace){Trace.Add(dir);if(Trace.Count>ReadLimit)return new UsageDir{reason="deadline"};} var r=new UsageDir();if(Expired(r,until))return r;');
  source=source.replaceAll('Seen>8000000','Seen>FileCeiling').replaceAll('Seen<=8000000','Seen<=FileCeiling').replaceAll('Seen)>8000000','Seen)>FileCeiling').replace('Waiting>=50000','Waiting>=QueueCeiling');
  inject('length=Marshal.ReadInt32(buffer,at+60)','length=ForceBadRecord?int.MaxValue:Marshal.ReadInt32(buffer,at+60)');
  inject('if(!DirectoryInfo(h,first?15:14,buffer,65536))','if(ForceFallback||!DirectoryInfo(h,first?15:14,buffer,65536))');
  inject('int e=Marshal.GetLastWin32Error();if(e==18){r.complete=true;break;}','int e=ForceFallback?50:Marshal.GetLastWin32Error();if(e==18){r.complete=true;break;}');
  inject("'@\n[UsageNative]::Scan",String.raw`
public static class FixtureFlags {
 [DllImport("kernel32.dll",SetLastError=true)]static extern bool DeviceIoControl(IntPtr h,uint code,byte[] input,int length,IntPtr output,int size,out int returned,IntPtr overlapped);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern uint GetCompressedFileSizeW(string name,out uint high);
 [DllImport("kernel32.dll")]static extern void SetLastError(uint error);
 public static bool Mark(string p,bool compression){using(var f=File.Open(p,FileMode.Open,FileAccess.ReadWrite,FileShare.ReadWrite)){int returned;return DeviceIoControl(f.SafeFileHandle.DangerousGetHandle(),compression?0x9C040u:0x900C4u,compression?new byte[]{1,0}:null,compression?2:0,IntPtr.Zero,0,out returned,IntPtr.Zero);}}
 public static long Compressed(string p){uint high;SetLastError(0);uint low=GetCompressedFileSizeW(p,out high);return low==uint.MaxValue&&Marshal.GetLastWin32Error()!=0?-1:((long)high<<32)|low;}
}
'@
[UsageNative]::Scan`);
  source=source.slice(0,source.lastIndexOf('[UsageNative]::Scan'))+String.raw`
$sparse=Join-Path $p.root 'sparse.bin';$compressed=Join-Path $p.root 'compressed.bin'
$sp=[FixtureFlags]::Mark($sparse,$false);if($sp){$f=[IO.File]::OpenWrite($sparse);$f.SetLength(8388608);$f.Dispose()}
$cp=[FixtureFlags]::Mark($compressed,$true)
$bulk=[UsageNative]::Scan($p.root,2,[long]$p.until,4)
[UsageNative]::Trace.Clear();[UsageNative]::ForceFallback=$true
$fallback=[UsageNative]::Scan($p.root,2,[long]$p.until,1)
[UsageNative]::Trace.Clear();[UsageNative]::ForceFallback=$false;[UsageNative]::ReadLimit=5
$partial=[UsageNative]::Scan($p.root,2,[long]$p.until,1);$order=@([UsageNative]::Trace)
$cloud=[UsageNative]::Probe($p.root,'not-a-real-file',7168,500000000000,123456)
$link=[UsageNative]::Probe($p.root,'not-a-real-directory',1040,0,0)
$cpProbe=[UsageNative]::Probe($p.root,'compressed.bin',2048,1048576,0)
$spProbe=[UsageNative]::Probe($p.root,'sparse.bin',512,8388608,0)
[UsageNative]::ReadLimit=[int]::MaxValue;[UsageNative]::FileCeiling=3
$fileCap=[UsageNative]::Scan($p.root,2,[long]$p.until,4)
[UsageNative]::FileCeiling=2000000;[UsageNative]::QueueCeiling=2
$queueCap=[UsageNative]::Scan($p.root,2,[long]$p.until,4)
[UsageNative]::QueueCeiling=50000;[UsageNative]::ForceBadRecord=$true
$badRecord=[UsageNative]::Scan($p.root,2,[long]$p.until,4)
[pscustomobject]@{ranked=[UsageNative]::RankFixture();fileCap=$fileCap;queueCap=$queueCap;badRecord=$badRecord;bulk=$bulk;fallback=$fallback;partial=$partial;order=$order;cloud=$cloud;link=$link;sparseMarked=$sp;compressedMarked=$cp;compressedActual=[FixtureFlags]::Compressed($compressed);sparseActual=[FixtureFlags]::Compressed($sparse);compressedProbe=$cpProbe;sparseProbe=$spProbe} | ConvertTo-Json -Depth 7 -Compress`;
  const code=gzipSync(Buffer.from(source,'utf8')).toString('base64');
  const launch="$m=[IO.MemoryStream]::new([Convert]::FromBase64String('"+code+"'));$g=[IO.Compression.GZipStream]::new($m,[IO.Compression.CompressionMode]::Decompress);$r=[IO.StreamReader]::new($g,[Text.Encoding]::UTF8);try { & ([scriptblock]::Create($r.ReadToEnd())) } finally {$r.Dispose();$g.Dispose();$m.Dispose()}";
  const exe=path.join(process.env.WINDIR||'C:\\Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const out=await promisify(execFile)(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(launch,'utf16le').toString('base64')],{windowsHide:true,timeout:45000,maxBuffer:2e6,encoding:'utf8',env:{...process.env,AGENT_STUDIO_USAGE:Buffer.from(JSON.stringify({root,until:Date.now()+40000})).toString('base64')}}).catch(e=>{console.error('Native fixture: '+String(e.stderr||e.code).replace(/#< CLIXML|<[^>]*>/g,'').replace(/_x000D__x000A_/g,'\n').slice(0,3000));throw Error('native fixture failed');});
  const r=JSON.parse(out.stdout.replace(/^\uFEFF/,'').trim());console.log('Native special fixtures: sparse='+r.sparseMarked+', compressed='+r.compressedMarked);
  check('native rank retention uses allocated bytes, not sparse logical maxima',r.ranked.some(f=>f.path==='allocated-winner'));
  check('native requested-depth top rows survive a deeper-row flood',r.ranked.some(f=>f.path==='shallow')&&r.ranked.length<=4050);
  check('native bulk file counts equal generated inputs',r.bulk.files===8&&r.bulk.complete);
  check('ordinary file opens are eliminated, special allocation queries are counted',r.bulk.allocationQueries===Number(r.sparseMarked)+Number(r.compressedMarked)&&r.bulk.ordinaryFiles===8-r.bulk.allocationQueries);
  check('bulk metadata keeps logical and allocated values separate',r.bulk.logicalBytes>r.bulk.allocatedBytes&&r.bulk.unknownAllocationFiles===0);
  check('real bulk queries are bounded by directory batches, not file count',r.bulk.directoryQueries===2*r.bulk.directories&&r.bulk.fallbackDirectories===0);
  check('fallback keeps file/logic counts without opening ordinary files',r.fallback.files===r.bulk.files&&r.fallback.logicalBytes===r.bulk.logicalBytes&&r.fallback.allocationQueries===r.bulk.allocationQueries);
  check('fallback unknown allocation cannot become complete accounting',!r.fallback.complete&&r.fallback.unknownAllocationFiles===r.fallback.ordinaryFiles&&r.fallback.fallbackDirectories===r.fallback.directories);
  check('sparse/compressed metadata differs from the logical length',(!r.sparseMarked||r.bulk.logicalBytes-r.bulk.allocatedBytes>=8380000)&&(!r.compressedMarked||r.compressedActual<1024*1024));
  check('compressed allocation matches an independent Windows metadata API',!r.compressedMarked||r.compressedProbe.allocatedBytes===r.compressedActual);
  check('sparse allocation matches an independent Windows metadata API',!r.sparseMarked||r.sparseProbe.allocatedBytes===r.sparseActual);
  const compressedRow=r.bulk.folders.find(f=>f.path===root);
  check('known allocation includes independently measured compression footprint',!r.compressedMarked||compressedRow.allocatedBytes>=r.compressedActual);
  check('depth-1 probes precede largest-observed-first descendant work',r.order.slice(0,4).every(p=>p===root||path.dirname(p)===root)&&r.order[4]===path.join(root,'big','leaf'));
  const big=r.partial.folders.find(f=>f.path===path.join(root,'big')),small=r.partial.folders.find(f=>f.path===path.join(root,'small'));
  check('a completed large branch survives an interrupted remaining walk',big.complete&&!small.complete&&!r.partial.complete&&r.partial.pending>0);
  check('native walk-cut state is local and survives returned row snapshots',r.partial.folders.find(f=>f.path===root).walkUnfinished===true&&r.bulk.folders.find(f=>f.path===root).walkUnfinished===false);
  check('partial native results retain not-read paths and pending counts',r.partial.reason==='deadline'&&r.partial.notRead.length>0&&r.partial.folders.some(f=>f.pending>0));
  check('the file cap remains a hard global stop under parallel readers',r.fileCap.files===3&&!r.fileCap.complete&&r.fileCap.pending>0&&r.fileCap.reason.includes('file cap'));
  check('the global queue cap retains unread directories instead of losing them',r.queueCap.files<8&&!r.queueCap.complete&&r.queueCap.pending>0&&r.queueCap.notRead.some(s=>s.includes('queue cap')));
  check('malformed bulk record bounds fail closed with no invented empty directory',!r.badRecord.complete&&r.badRecord.files===0&&r.badRecord.errorCount>0&&r.badRecord.notRead.some(s=>s.includes('record bounds')));
  check('cloud/reparse records ignore supplied allocation and never query files',r.cloud.files===1&&r.cloud.placeholderFiles===1&&r.cloud.logicalBytes===500000000000&&r.cloud.allocatedBytes===0&&r.cloud.allocationQueries===0&&r.cloud.unknownAllocationFiles===1);
  check('reparse directory record cannot enqueue or follow its target',r.link.children.length===0&&r.link.skippedReparse===1&&r.link.files===0);
 }else console.log('Native Windows matrix unavailable; only synthetic adapter controls ran.');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log(failed?`\n${failed} check(s) failed`:'\nall checks passed');process.exitCode=failed?1:0;
