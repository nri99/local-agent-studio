// search_my_files: full-text search over the user's own documents (Google Drive folder, Documents,
// Desktop, Downloads, OneDrive), so agents can answer "what does my lease say about pets?" without
// being told where to look. Text is extracted in a background worker (fileindex-worker.js) and kept
// in data/file-index.json on this PC only. Ranking is BM25 over passages, plus file-name matches.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {gzipSync} from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 2026-11-09: batch directory records avoid per-file handle opens. Ordinary file sizes remain
// explicitly logical; allocation is reported from directory metadata, never inferred from length.
// Never open file contents or follow reparse points. Cloud logical size is not local allocation.
const diskExec=promisify(execFile);
const DRIVE_PS=String.raw`$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
$logical=@{};try {Get-CimInstance Win32_LogicalDisk -OperationTimeoutSec 3 -ErrorAction Stop | ForEach-Object {$logical[$_.DeviceID]=$_}} catch {}
$all=@([IO.DriveInfo]::GetDrives() | ForEach-Object {
 $d=$_;$r=[ordered]@{root=$d.Name;type=$d.DriveType.ToString().ToLower();size=$null;used=$null;free=$null;label='';format='';provider='';error=''}
 try {if($d.IsReady){$r.size=$d.TotalSize;$r.free=$d.TotalFreeSpace;$r.used=$r.size-$r.free;$r.label=$d.VolumeLabel;$r.format=$d.DriveFormat}else{$r.error='not ready'}}catch{$r.error=$_.Exception.Message}
 $c=$logical[$d.Name.TrimEnd('\')];if($c){$r.provider=$c.ProviderName}
 [pscustomobject]$r
})
ConvertTo-Json -InputObject $all -Depth 4 -Compress`;
const USAGE_PS=String.raw`$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:AGENT_STUDIO_USAGE)) | ConvertFrom-Json
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
public class UsageFolder {
 public int depth;
 public string path;public long logicalBytes,allocatedBytes,files,unknownAllocationFiles,pending;
 // 2026-11-10: unread/access-denied directories are pending too; only a local cut-short walk
 // should stop its dominant chain, even when another branch caused a global deadline.
 public bool complete,incomplete,walkUnfinished;
 internal long activeWork=1;internal bool published;internal UsageFolder parent;
 internal List<UsageFolder> children=new List<UsageFolder>();internal UsageSummary largest;
}
public class UsageSummary {public UsageFolder row;public List<UsageFolder> children;public UsageSummary largest;}
public class UsageScan {
 public List<UsageFolder> folders=new List<UsageFolder>();public List<string> notRead=new List<string>();
 public long files,logicalBytes,allocatedBytes,unknownAllocationFiles,placeholderFiles,placeholderLogicalBytes,skippedReparse,errorCount,directories,pending;
 public long ordinaryFiles,ordinaryLogicalBytes,allocationQueries,directoryQueries,fallbackDirectories;
 public long droppedRows,trackedRows,maxDroppedAllocated,minRankedAllocated,minKeptAllocated,peakActiveRows;
 public long depthOneComplete;public bool dropBoundVerified;public string reason="";public bool complete,reportLimited;public double seconds;public int workers;
}
public class UsageWork {public string path;public int depth;public List<UsageFolder> parents;}
public class UsageDir {
 public List<string> children=new List<string>(),notRead=new List<string>();
 public long files,logicalBytes,allocatedBytes,unknownAllocationFiles,placeholderFiles,placeholderLogicalBytes,skippedReparse,errorCount,directories;
 public long ordinaryFiles,ordinaryLogicalBytes,allocationQueries,directoryQueries,fallbackDirectories,omitted;
 public bool complete;public string reason="";
}
public class UsageBranch {public long observed;public Queue<UsageWork> queue=new Queue<UsageWork>();}
public static class UsageNative {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct FindData {
  public uint attrs;public System.Runtime.InteropServices.ComTypes.FILETIME created,accessed,written;
  public uint high,low,reserved0,reserved1;
  [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string name;
  [MarshalAs(UnmanagedType.ByValTStr,SizeConst=14)] public string alternate;
 }
 [StructLayout(LayoutKind.Sequential)] struct StandardInfo {public long allocation,end;public uint links;[MarshalAs(UnmanagedType.U1)]public bool deleted;[MarshalAs(UnmanagedType.U1)]public bool directory;}
 [StructLayout(LayoutKind.Sequential)] struct TagInfo {public uint attrs,tag;}
 [StructLayout(LayoutKind.Explicit,Size=16)] struct CompressionInfo {[FieldOffset(0)]public long bytes;}
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr FindFirstFileExW(string name,int level,out FindData data,int search,IntPtr filter,int flags);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool FindNextFileW(IntPtr find,out FindData data);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool FindClose(IntPtr find);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFileAttributesW(string name);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateFileW(string name,uint access,uint share,IntPtr security,uint creation,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(IntPtr file,int kind,out StandardInfo info,uint size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(IntPtr file,int kind,out TagInfo info,uint size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(IntPtr file,int kind,out CompressionInfo info,uint size);
 [DllImport("kernel32.dll",EntryPoint="GetFileInformationByHandleEx",SetLastError=true)] static extern bool DirectoryInfo(IntPtr file,int kind,IntPtr info,uint size);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr file);
 const uint Cloud=4096|262144|4194304,Reparse=1024,Special=512|2048;
 static long Seen,Waiting;
 // 2026-11-09: only live subtree accumulators plus bounded immutable rankings survive. Discovery
 // order cannot evict a later large folder, and completed small subtrees release their row graph.
 const int RankRows=4000,RequestedRows=50,TrackDepth=5;
 static int ReportDepth;static long Tracked,Rejected,Peak,DepthOneComplete;
 static HashSet<UsageFolder> Active;
 static SortedSet<UsageFolder> Ranked,Requested;
 static int Compare(UsageFolder a,UsageFolder b){int c=a.allocatedBytes.CompareTo(b.allocatedBytes);if(c==0)c=a.logicalBytes.CompareTo(b.logicalBytes);return c!=0?c:-StringComparer.Ordinal.Compare(a.path,b.path);}
 static UsageFolder Copy(UsageFolder p){return new UsageFolder{path=p.path,depth=p.depth,files=p.files,logicalBytes=p.logicalBytes,allocatedBytes=p.allocatedBytes,unknownAllocationFiles=p.unknownAllocationFiles,pending=p.pending,complete=p.pending==0&&!p.incomplete,incomplete=p.incomplete,walkUnfinished=p.walkUnfinished||p.activeWork>0};}
 static void Keep(SortedSet<UsageFolder> set,UsageFolder row,int cap,bool trackDrop){
  if(set.Count<cap){set.Add(row);return;}var min=set.Min;
  if(Compare(row,min)>0){set.Remove(min);set.Add(row);if(trackDrop)Rejected=Math.Max(Rejected,min.allocatedBytes);}
  else if(trackDrop)Rejected=Math.Max(Rejected,row.allocatedBytes);
 }
 static void Retain(UsageFolder row){if(row.depth==0)return;Keep(Ranked,row,RankRows,true);if(row.depth<=ReportDepth)Keep(Requested,row,RequestedRows,false);}
 static UsageSummary Summary(UsageFolder p){return new UsageSummary{row=Copy(p),children=new List<UsageFolder>(p.children),largest=p.largest};}
 static void Merge(UsageFolder parent,UsageSummary s){
  if(parent==null)return;parent.children.Add(s.row);parent.children.Sort((a,b)=>Compare(b,a));if(parent.children.Count>5)parent.children.RemoveAt(5);
  if(parent.largest==null||Compare(s.row,parent.largest.row)>0)parent.largest=s;
 }
 static void Publish(UsageFolder p){if(p.published)return;p.published=true;p.complete=p.pending==0&&!p.incomplete;if(p.depth==1&&p.complete)DepthOneComplete++;Retain(Copy(p));Merge(p.parent,Summary(p));Active.Remove(p);}
 static long Now(){return (DateTime.UtcNow.Ticks-621355968000000000L)/10000;}
 static string Native(string p){return p.StartsWith(@"\\?\")?p:@"\\?\"+p;}
 static bool Allocation(string file,bool compressed,out long bytes) {
  bytes=0;IntPtr h=CreateFileW(Native(file),128,7,IntPtr.Zero,3,0x00300000,IntPtr.Zero);
  if(h==new IntPtr(-1))return false;
  try {
   if(compressed){CompressionInfo info;if(!GetFileInformationByHandleEx(h,8,out info,16))return false;bytes=info.bytes;}
   else {StandardInfo info;if(!GetFileInformationByHandleEx(h,1,out info,(uint)Marshal.SizeOf(typeof(StandardInfo))))return false;bytes=info.allocation;}
   return bytes>=0;
  }
  finally{CloseHandle(h);}
 }
 static void Miss(UsageDir r,string p,string why){r.errorCount++;if(r.notRead.Count<8)r.notRead.Add(p+": "+why);}
 static bool Expired(UsageDir r,long until){if(Now()<until)return false;r.reason="deadline";return true;}
 static bool Entry(UsageDir r,string parent,string name,uint attrs,long logical,long directoryAllocation) {
  bool dir=(attrs&16)!=0,reparse=(attrs&Reparse)!=0,cloud=(attrs&Cloud)!=0;
  if(dir) {
   if(name=="."||name=="..")return true;
   string full=Path.Combine(parent,name);
   if(reparse||cloud){r.skippedReparse++;if(r.notRead.Count<8)r.notRead.Add(full+": reparse/offline/recall directory skipped");}
   else if(r.children.Count<50000)r.children.Add(full);else {r.omitted++;r.reason="50,000 child-directory cap";}
   return true;
  }
  if(Interlocked.Increment(ref Seen)>8000000){r.reason="8,000,000-file cap";return false;}
  long allocated=0;bool known=false;
  if(!reparse&&!cloud) {
   if((attrs&Special)!=0){r.allocationQueries++;known=Allocation(Path.Combine(parent,name),(attrs&2048)!=0,out allocated);}
   else {r.ordinaryFiles++;r.ordinaryLogicalBytes+=logical;known=directoryAllocation>=0;if(known)allocated=directoryAllocation;}
  }
  r.files++;r.logicalBytes+=logical;r.allocatedBytes+=allocated;if(!known)r.unknownAllocationFiles++;
  if(cloud){r.placeholderFiles++;r.placeholderLogicalBytes+=logical;}if(reparse)r.skippedReparse++;
  return true;
 }
 static UsageDir FindFallback(string dir,long until) {
  var r=new UsageDir{fallbackDirectories=1};FindData d;IntPtr h=FindFirstFileExW(Native(Path.Combine(dir,"*")),1,out d,0,IntPtr.Zero,2);
  if(h==new IntPtr(-1)&&Marshal.GetLastWin32Error()==87)h=FindFirstFileExW(Native(Path.Combine(dir,"*")),1,out d,0,IntPtr.Zero,0);
  if(h==new IntPtr(-1)){int e=Marshal.GetLastWin32Error();if(e==2||e==18){r.complete=true;r.directories=1;}else Miss(r,dir,"enumeration error "+e);return r;}
  r.directories=1;int n=0;
  try {while(true){if((n++&127)==0&&Expired(r,until))break;if(!Entry(r,dir,d.name,d.attrs,((long)d.high<<32)|d.low,-1))break;
    if(!FindNextFileW(h,out d)){int e=Marshal.GetLastWin32Error();if(e==18)r.complete=true;else Miss(r,dir,"enumeration error "+e);break;}
  }}finally{FindClose(h);}return r;
 }
 static UsageDir Read(string dir,long until) {
  var r=new UsageDir();if(Expired(r,until))return r;
  // Open the directory itself without following a reparse point or recalling its data.
  IntPtr h=CreateFileW(Native(dir),129,7,IntPtr.Zero,3,0x02300000,IntPtr.Zero);
  if(h==new IntPtr(-1)){Miss(r,dir,"directory open error "+Marshal.GetLastWin32Error());return r;}
  IntPtr buffer=IntPtr.Zero;bool fallback=false;
  try {
   TagInfo tag;if(!GetFileInformationByHandleEx(h,9,out tag,8)){Miss(r,dir,"directory attributes unavailable");return r;}
   if((tag.attrs&(Reparse|Cloud))!=0){r.skippedReparse++;r.notRead.Add(dir+": reparse/offline/recall directory skipped");return r;}
   buffer=Marshal.AllocHGlobal(65536);bool first=true;r.directories=1;
   while(!Expired(r,until)) {
    r.directoryQueries++;
    if(!DirectoryInfo(h,first?15:14,buffer,65536)) {
     int e=Marshal.GetLastWin32Error();if(e==18){r.complete=true;break;}
     // Unsupported providers use WIN32_FIND_DATA logical sizes, never per-file opens for ordinary files.
     if(first&&(e==1||e==50||e==87)){fallback=true;break;}
     Miss(r,dir,"bulk enumeration error "+e);break;
    }
    first=false;int at=0,n=0;
    while(true) {
     if((n++&127)==0&&Expired(r,until))return r;
     if(at<0||at>65536-68){Miss(r,dir,"invalid directory record");return r;}
     int next=Marshal.ReadInt32(buffer,at),length=Marshal.ReadInt32(buffer,at+60);uint attrs=(uint)Marshal.ReadInt32(buffer,at+56);
     if(length<=0||(length&1)!=0||length>65536-at-68||next!=0&&(next<72||next<68+length||(next&7)!=0||next>65536-at)){Miss(r,dir,"invalid directory record bounds");return r;}
     bool needName=(attrs&(16|Special))!=0;
     string name=needName?Marshal.PtrToStringUni(IntPtr.Add(buffer,at+68),length/2):null;
     if(!Entry(r,dir,name,attrs,Marshal.ReadInt64(buffer,at+40),Marshal.ReadInt64(buffer,at+48)))return r;
     if(next==0)break;at+=next;
    }
   }
  }finally{if(buffer!=IntPtr.Zero)Marshal.FreeHGlobal(buffer);CloseHandle(h);}
  return fallback?FindFallback(dir,until):r;
 }
 static UsageDir[] Batch(List<UsageWork> work,long until,int workers) {
  var results=new UsageDir[work.Count];
  if(workers>1&&work.Count>1)Parallel.For(0,work.Count,new ParallelOptions{MaxDegreeOfParallelism=workers},i=>results[i]=Read(work[i].path,until));
  else for(int i=0;i<work.Count;i++)results[i]=Read(work[i].path,until);
  return results;
 }
 static List<UsageWork> Apply(UsageScan r,UsageWork w,UsageDir d,int depth) {
  r.files+=d.files;r.logicalBytes+=d.logicalBytes;r.allocatedBytes+=d.allocatedBytes;r.unknownAllocationFiles+=d.unknownAllocationFiles;
  r.placeholderFiles+=d.placeholderFiles;r.placeholderLogicalBytes+=d.placeholderLogicalBytes;r.skippedReparse+=d.skippedReparse;r.errorCount+=d.errorCount;r.directories+=d.directories;
  r.ordinaryFiles+=d.ordinaryFiles;r.ordinaryLogicalBytes+=d.ordinaryLogicalBytes;r.allocationQueries+=d.allocationQueries;r.directoryQueries+=d.directoryQueries;r.fallbackDirectories+=d.fallbackDirectories;
  if(d.reason!="")r.reason=d.reason;foreach(string p in d.notRead)if(r.notRead.Count<8)r.notRead.Add(p);
  if(!d.complete&&r.notRead.Count<8)r.notRead.Add(w.path+": enumeration unfinished");
  foreach(var p in w.parents){p.files+=d.files;p.logicalBytes+=d.logicalBytes;p.allocatedBytes+=d.allocatedBytes;p.unknownAllocationFiles+=d.unknownAllocationFiles;p.activeWork--;if(d.reason!=""||d.omitted>0)p.walkUnfinished=true;if(d.complete)p.pending--;p.pending+=d.omitted;if(!d.complete||d.skippedReparse>0||d.errorCount>0||d.omitted>0)p.incomplete=true;}
  var children=new List<UsageWork>();
  foreach(string child in d.children) {
   var parents=new List<UsageFolder>(w.parents);foreach(var p in parents)p.pending++;
   if(Waiting>=50000){r.reason="50,000-directory queue cap";foreach(var p in parents){p.incomplete=true;p.walkUnfinished=true;}if(r.notRead.Count<8)r.notRead.Add(child+": queue cap; not read");continue;}
   Waiting++;
   foreach(var p in parents)p.activeWork++;
   if(w.depth<TrackDepth){var row=new UsageFolder{path=child,pending=1,depth=w.depth+1,parent=parents[parents.Count-1]};Active.Add(row);Tracked++;Peak=Math.Max(Peak,Active.Count);parents.Add(row);}
   children.Add(new UsageWork{path=child,depth=w.depth+1,parents=parents});
  }
  for(int i=w.parents.Count-1;i>=0;i--)if(w.parents[i].activeWork==0)Publish(w.parents[i]);return children;
 }
 static long Priority(UsageBranch b){return b.observed;}
 static void Finish(UsageScan r,UsageBranch branch,int depth,long until) {
  // Keep workers alive for a whole branch. A Parallel.For/barrier for every four directories
  // costs more than the I/O on directory-heavy trees. Only merging totals/queue changes is locked.
  object gate=new object();int active=0;bool done=false;
  Action worker=()=>{
   while(true) {
    UsageWork w;
    lock(gate) {
     while(!done&&branch.queue.Count==0&&active>0&&Now()<until)Monitor.Wait(gate,50);
     if(done||Now()>=until||Seen>8000000||branch.queue.Count==0){done=true;Monitor.PulseAll(gate);return;}
     w=branch.queue.Dequeue();Waiting--;active++;
    }
    UsageDir d;try{d=Read(w.path,until);}catch(Exception e){d=new UsageDir();Miss(d,w.path,"metadata error: "+e.GetType().Name);}
    lock(gate) {
     foreach(var child in Apply(r,w,d,depth))branch.queue.Enqueue(child);
     active--;if(active==0&&branch.queue.Count==0)done=true;Monitor.PulseAll(gate);
    }
   }
  };
  if(r.workers==1)worker();else Parallel.For(0,r.workers,new ParallelOptions{MaxDegreeOfParallelism=r.workers},i=>worker());
 }
 public static UsageScan Scan(string root,int depth,long until,int workers) {
  // 2026-11-09: track five levels for four dominant descents plus their children, but release
  // completed accumulators. The global top 4000 and requested-depth top 50 use the report's basis.
  ReportDepth=depth;Tracked=1;Rejected=0;Peak=1;DepthOneComplete=0;Active=new HashSet<UsageFolder>();
  Ranked=new SortedSet<UsageFolder>(Comparer<UsageFolder>.Create(Compare));Requested=new SortedSet<UsageFolder>(Comparer<UsageFolder>.Create(Compare));
  long start=Now();Seen=0;Waiting=0;var r=new UsageScan{workers=Math.Min(8,Math.Max(1,workers))};
  for(string ancestor=root;ancestor!=null;ancestor=Path.GetDirectoryName(ancestor.TrimEnd('\\'))) {
   var a=GetFileAttributesW(Native(ancestor));if(a!=uint.MaxValue&&(a&(Reparse|Cloud))!=0){r.errorCount++;r.notRead.Add(ancestor+": source ancestor is a reparse/offline/recall point; not followed");return r;}
   if(ancestor.TrimEnd('\\')==Path.GetPathRoot(root).TrimEnd('\\'))break;
  }
  var baseRow=new UsageFolder{path=root,pending=1};Active.Add(baseRow);
  var rootWork=new UsageWork{path=root,depth=0,parents=new List<UsageFolder>{baseRow}};
  var heads=Apply(r,rootWork,Read(root,until),depth);var branches=new List<UsageBranch>();
  // Probe each depth-1 folder once, then finish branches largest-observed-first. A shallow zero is
  // labelled pending, never empty. Completed branches remain useful even when the deadline hits.
  for(int i=0;i<heads.Count;i+=r.workers) {
   if(Now()>=until||Seen>8000000)break;var batch=heads.GetRange(i,Math.Min(r.workers,heads.Count-i));Waiting-=batch.Count;var results=Batch(batch,until,r.workers);
   for(int j=0;j<batch.Count;j++){var b=new UsageBranch{observed=Math.Max(results[j].logicalBytes,results[j].allocatedBytes)};foreach(var child in Apply(r,batch[j],results[j],depth))b.queue.Enqueue(child);branches.Add(b);heads[i+j]=null;}
  }
  branches.Sort((a,b)=>Priority(b).CompareTo(Priority(a)));
  foreach(var branch in branches)if(branch.queue.Count>0&&Now()<until&&Seen<=8000000)Finish(r,branch,depth,until);
  var live=new List<UsageFolder>(Active);live.Sort((a,b)=>b.depth.CompareTo(a.depth));
  foreach(var row in live){row.complete=row.pending==0&&!row.incomplete;Retain(Copy(row));Merge(row.parent,Summary(row));if(row.pending>0&&r.notRead.Count<8)r.notRead.Add(row.path+": "+row.pending+" known directories unfinished");}
  baseRow.complete=baseRow.pending==0&&!baseRow.incomplete;
  r.pending=baseRow.pending;if(r.pending>0&&r.reason=="")r.reason=Now()>=until?"deadline":"unread directories";
  r.complete=baseRow.complete&&r.unknownAllocationFiles==0;
  var kept=new Dictionary<string,UsageFolder>(StringComparer.Ordinal);kept[root]=Copy(baseRow);
  foreach(var row in Ranked)kept[row.path]=row;foreach(var row in Requested)kept[row.path]=row;
  // Preserve the largest child's five siblings and descendants as a compact dominant-path synopsis.
  // Top-k output trimming therefore cannot sever the path, even when the requested depth is one.
  var summary=Summary(baseRow);for(int step=0;summary!=null&&step<=4;step++,summary=summary.largest)foreach(var row in summary.children)kept[row.path]=row;
  r.depthOneComplete=DepthOneComplete;
  r.folders=new List<UsageFolder>(kept.Values);r.trackedRows=Tracked;r.droppedRows=Tracked-kept.Count;r.peakActiveRows=Peak;
  r.maxDroppedAllocated=Rejected;r.minRankedAllocated=Ranked.Count>0?Ranked.Min.allocatedBytes:0;
  r.minKeptAllocated=long.MaxValue;foreach(var row in kept.Values)if(row.depth>0)r.minKeptAllocated=Math.Min(r.minKeptAllocated,row.allocatedBytes);
  r.dropBoundVerified=r.droppedRows>0&&Rejected<=r.minRankedAllocated;
  r.seconds=(Now()-start)/1000.0;return r;
 }
}
'@
[UsageNative]::Scan([string]$p.root,[int]$p.depth,[long]$p.until,[int]$p.workers) | ConvertTo-Json -Depth 6 -Compress`;
async function diskPowerShell(script,{timeout=45000,signal,payload,execute=diskExec}={}) {
  const exe=path.join(process.env.WINDIR||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  // 2026-11-09: compress only our fixed program to stay below Windows' command-line limit;
  // user paths remain separate JSON data, never part of the executable program. No script file is written.
  let code='';
  if(Buffer.byteLength(script,'utf16le')*4/3>20000){code=gzipSync(Buffer.from(script,'utf8')).toString('base64');script="$m=[IO.MemoryStream]::new([Convert]::FromBase64String($env:AGENT_STUDIO_USAGE_CODE));$g=[IO.Compression.GZipStream]::new($m,[IO.Compression.CompressionMode]::Decompress);$r=[IO.StreamReader]::new($g,[Text.Encoding]::UTF8);try { & ([scriptblock]::Create($r.ReadToEnd())) } finally {$r.Dispose();$g.Dispose();$m.Dispose()}";}
  const r=await execute(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout,maxBuffer:8*1024*1024,encoding:'utf8',signal,env:{...process.env,...(code?{AGENT_STUDIO_USAGE_CODE:code}:{}),...(payload?{AGENT_STUDIO_USAGE:Buffer.from(JSON.stringify(payload)).toString('base64')}:{})}});
  return JSON.parse(String(r.stdout).replace(/^\uFEFF/,'').trim());
}
export function diskDriveType(d) {
  if(/google\s*drive|drivefs|cloud[- ]?sync|cloud drive|dokan|winfsp/i.test([d.label,d.format,d.provider].join(' ')))return 'virtual/cloud-sync (detected; quota/logical usage is not local allocation)';
  return ({removable:'removable',network:'network',fixed:'fixed',cdrom:'optical',ram:'virtual/RAM'})[d.type]||d.type||'unknown';
}
export async function listDiskDrives({platform=process.platform,execute,signal,timeout=6000}={}) {
  if(platform!=='win32')return {drives:[],error:'Windows drive inventory unavailable on this platform'};
  try {const rows=await diskPowerShell(DRIVE_PS,{timeout,execute,signal});return {drives:(Array.isArray(rows)?rows:[rows]).map(d=>({...d,type:diskDriveType(d)})),error:''};}
  catch(e){return {drives:[],error:'Drive inventory unavailable: '+(e.code||e.message)};}
}
export async function diskUsage(root,{depth=1,limit=10,timeoutMs=45000,signal,drives,platform=process.platform,execute,scopeAll=false}={}) {
  const started=Date.now(),budget=Math.min(120000,Math.max(100,Number(timeoutMs)||45000));
  const inventory=signal?.aborted?{drives:[],error:'stopped; inventory not measured'}:drives?{drives:drives.map(d=>({...d,type:diskDriveType(d)})),error:''}:await listDiskDrives({platform,execute,signal,timeout:Math.min(6000,budget)});
  const result={root:(/^([A-Za-z]:|\\\\)/.test(String(root))?path.win32:path).resolve(root),inventory,scopeAll,depth:Math.min(4,Math.max(1,Math.floor(Number(depth)||1))),limit:Math.min(50,Math.max(1,Math.floor(Number(limit)||10))),scan:null};
  if(signal?.aborted){result.error='stopped; no folder sizes measured';return result;}
  if(platform!=='win32'||/^\\\\/.test(result.root)){result.error='Native usage scan supports local Windows paths only; network folders were not measured';return result;}
  const drive=inventory.drives.filter(d=>result.root.toLowerCase().startsWith(String(d.root).toLowerCase())).sort((a,b)=>b.root.length-a.root.length)[0];
  if(drive&&/network|virtual\/cloud-sync|virtual\/RAM|optical/.test(drive.type)){result.error=drive.type+': folder allocation not measured as local physical storage; used/free may be remote quota/logical figures';return result;}
  const remaining=budget-(Date.now()-started);if(remaining<1){result.error='deadline during inventory; no folders measured';return result;}
  try {result.scan=await diskPowerShell(USAGE_PS,{timeout:remaining,signal,execute,payload:{root:result.root,depth:result.depth,workers:4,until:started+budget-Math.min(750,budget/4)}});}
  catch(e){result.error='Scan stopped/unavailable; no folder totals retained: '+String(e.code||e.message).slice(0,160);}
  result.seconds=(Date.now()-started)/1000;return result;
}
export function formatDiskUsage(r) {
  // Windows roots (C:\, \\server) keep Windows path rules on any OS.
  const P=/^([A-Za-z]:|\\\\)/.test(String(r.root||''))?path.win32:path;
  const s=r.scan,fmt=n=>n==null?'not measured':`${Number(n).toLocaleString('en-US')} B (${(n/1024**3).toFixed(3)} GiB)`;
  const drive=r.inventory.drives.filter(d=>r.root.toLowerCase().startsWith(String(d.root).toLowerCase())).sort((a,b)=>b.root.length-a.root.length)[0];
  const allocated=s?.allocatedBytes||0;
  // 2026-11-10: inventory is context, not missed work outside an explicitly requested path.
  const other=r.inventory.drives.filter(d=>d!==drive),stopLabel=/deadline|timeout|ETIMEDOUT/i.test((s?.reason||'')+' '+(r.error||''))?'THE SCAN STOPPED AT ITS TIME LIMIT':'THE SCAN HAS UNREAD ITEMS';
  const lines=[`${s?.complete&&!r.inventory.error?'COMPLETE':'PARTIAL'} enumeration within the stated scope; PARTIAL physical-storage accounting. Read-only disk usage.`,
    `COUNTS: ${r.scopeAll?'DRIVES NOT SCANNED='+r.inventory.drives.filter(d=>d!==drive||!s).length+'; ':''}INVENTORY FAILURES=${r.inventory.error?1:0}; FOLDERS NOT READ=${s?.pending||0}; ACCESS ERRORS=${s?.errorCount||0}; LINKS OR OFFLINE ITEMS SKIPPED=${s?.skippedReparse||0}; FILES WHOSE SIZE ON DISK IS UNKNOWN=${s?.unknownAllocationFiles||0}; ${stopLabel}=${s&&!s.complete||r.error?1:0}`,
    `SCOPE: ${r.root}${!r.scopeAll&&other.length?' (other drives not part of this call: '+other.map(d=>String(d.root).replace(/[\r\n]/g,' ').replace(/[\\/]+$/,'')).join(', ')+')':''}`,
    `DRIVES (${r.inventory.drives.length}; inventory only; folder scope is stated above):`,...r.inventory.drives.map(d=>`- ${d.root} | ${d.type}${String(d.label||'').replace(/[^\w .()-]/g,'').trim()?' | volume label "'+String(d.label).replace(/[^\w .()-]/g,'').trim().slice(0,40)+'"':' | no volume label (provider/product not identified)'} | size ${fmt(d.size)}; used ${fmt(d.used)}; free ${fmt(d.free)}${d.size>0&&d.free!=null?' = '+(d.free/d.size*100).toFixed(1)+'% free':''}${d.error?' | '+d.error:''}${r.scopeAll&&d!==drive?'; folders not measured; unexplained used '+fmt(d.used):''}`),r.inventory.error,
    `MEASURED ROOT: ${r.root}; report depth ${r.depth}; elapsed ${r.seconds??0}s.`,r.error];
  if(s) {
    const low=p=>String(p).toLowerCase().replace(/[\\/]+$/,'');
    // 2026-11-09: mixing logical and allocated maxima makes sparse children look dominant.
    // Use one basis throughout, and never extrapolate a partial branch into a whole-drive claim.
    const basis=s.allocatedBytes>0?'allocatedBytes':'logicalBytes',size=f=>f[basis]||0;
    const level=f=>f.depth||P.relative(r.root,f.path).split(/[\\/]/).filter(Boolean).length;
    const every=(s.folders||[]).filter(f=>low(f.path)!==low(r.root)).sort((a,b)=>b.allocatedBytes-a.allocatedBytes||b.logicalBytes-a.logicalBytes);
    // Rows are tracked deeper than the report depth so the dominant path below can be followed.
    const rows=every.filter(f=>level(f)<=r.depth);
    // 2026-11-09: on a real drive one folder held 84% of the bytes and the report stopped at its name.
    // While one child holds at least 40% of its parent, show that child's own largest folders.
    const kids=new Map();for(const f of every){const k=low(P.dirname(f.path));if(!kids.has(k))kids.set(k,[]);kids.get(k).push(f);}
    const dominant=[];let at={path:r.root,allocatedBytes:s.allocatedBytes,logicalBytes:s.logicalBytes,complete:s.complete};
    for(let step=0;step<4;step++){const list=(kids.get(low(at.path))||[]).sort((a,b)=>size(b)-size(a));const top=list[0];if(!top||!size(at)||size(top)<size(at)*0.4)break;
      const inner=(kids.get(low(top.path))||[]).sort((a,b)=>size(b)-size(a)).slice(0,5);if(!inner.length)break;
      if(list[1]&&size(list[1])===size(top))break;
      dominant.push(`${top.path} holds ${Math.round(size(top)/size(at)*100)}% of the MEASURED ${basis==='allocatedBytes'?'allocated':'logical'} bytes in ${at.path} (${fmt(size(top))}); ${top.complete===true&&at.complete===true?'COMPLETE traversal':'PARTIAL traversal; not a share of the whole folder'}. Its largest measured folders:`,...inner.map(f=>`  - ${f.path} | ${f.complete===true?'COMPLETE':'PARTIAL'} | ${fmt(size(f))}`));/* 2026-11-10, a real system drive: every large folder has a few unreadable sub-folders (119 of 387,510), so stopping at any PARTIAL folder ended the chain at C:/Users. Unreadable folders also count as unfinished directories, so stop only where the walk itself was cut short (deadline or cap). */if(top.walkUnfinished===true||top.walkUnfinished!==false&&top.complete!==true&&top.pending>0&&s.reason&&s.reason!=='unread directories')break;at=top;}
    lines.push(`Measured ${s.files} file entries in ${s.directories} directories: logical ${fmt(s.logicalBytes)}; directory-reported/queried allocated ${fmt(s.allocatedBytes)}.`,
      `Ordinary files: ${s.ordinaryFiles??'not reported'}; ordinary LOGICAL size ${fmt(s.ordinaryLogicalBytes)}. No ordinary file is opened for allocation. Bulk directory records supply allocation when available; fallback ordinary allocation stays unknown. Sparse/compressed allocation queries: ${s.allocationQueries??'not reported'}; bulk directory queries: ${s.directoryQueries??'not reported'}; fallback directories: ${s.fallbackDirectories??'not reported'}.`,
      // 2026-11-09, a real system drive: the folders added up to 60 GiB MORE than the drive uses (hard-linked
      // system files and cloud-synced folders are counted once per name). A negative remainder says nothing useful.
      drive?.used!=null&&allocated>drive.used?`MEASURED EXCEEDS DRIVE USED by ${fmt(allocated-drive.used)}: some files are counted more than once (hard links, e.g. Windows system files) or are not fully stored on this drive (cloud-synced/compressed). Folder sizes are UPPER BOUNDS; the drive's used/free figures above are the true totals.`:
      `UNEXPLAINED DRIVE USED (drive used minus known measured allocation): ${drive?.used!=null?fmt(drive.used-allocated):'not measured; drive used unavailable'}. Includes outside this root, unread/pending/skipped data, allocation uncertainty and filesystem overhead; not a proven reclaimable amount.`,
      `Cloud/offline/recall files detected: ${s.placeholderFiles}; logical ${fmt(s.placeholderLogicalBytes)}. Their local allocation was NOT queried (avoid hydration). Allocation unknown for ${s.unknownAllocationFiles} entries.`,
      `Not read: ${s.pending} pending/unfinished directories; ${s.errorCount} access/enumeration errors; ${s.skippedReparse} reparse entries skipped/not followed.${s.reason?' Stop: '+s.reason+'.':''}`,
      `Depth-1 folders with COMPLETE traversal: ${s.depthOneComplete??rows.filter(f=>P.dirname(f.path).toLowerCase()===r.root.toLowerCase()&&f.complete===true).length}. Each was probed once, then branches finish largest-observed-first; shallow sizes do not predict full subtree size.`,
      `LARGEST MEASURED FOLDERS (${Math.min(r.limit,rows.length)} shown of ${rows.length}; nested rows overlap, do NOT add them):`,...rows.slice(0,r.limit).map(f=>`- ${f.path} | ${f.complete===true?'COMPLETE traversal':'PARTIAL traversal'}${f.pending!=null?'; '+f.pending+' known directories unfinished':''} | directory-reported/queried allocated ${fmt(f.allocatedBytes)}; LOGICAL ${fmt(f.logicalBytes)}; ${f.files} entries; ${f.unknownAllocationFiles} allocations unknown`),...(s.notRead||[]).map(p=>'NOT READ: '+p));
    if(dominant.length)lines.push('DOMINANT PATH (where most of the bytes are; each level is inside the one above, do NOT add levels together; to go deeper call usage on the last folder named):',...dominant);
    if(s.droppedRows>0&&!s.reportLimited)lines.push(s.dropBoundVerified?`${s.droppedRows} equal-or-smaller folder rows are not listed (allocated bytes <= ${fmt(s.maxDroppedAllocated)}, ranked-pool floor ${fmt(s.minRankedAllocated)}). Protected shallow/dominant rows may be smaller; ties are possible.`:`${s.droppedRows} folder rows are not listed; no strict smaller-than-kept claim is available.`);
    if(s.reportLimited)lines.push('PARTIAL folder ranking: reporting-folder cap; largest means largest KEPT records, not global top folders. File totals are retained; inspect a named subroot for more detail.');
    if(s.pending>0||s.reason)lines.push(/deadline/.test(s.reason)?'No resumable cursor: directory positions change as files change. For more coverage call usage with timeout_ms:120000 (fresh snapshot; NEVER add the two results), or inspect a named partial folder.':'Caps/unread paths are not empty folders. Inspect a named partial root; a longer deadline does not remove caps or access errors. No resumable cursor or additive merge is provided.');
  } else lines.push('No folder bytes were measured; every drive used byte remains unexplained by this call.');
  lines.push(`Limits: partial-walk totals cover only visited entries, never a whole-drive explanation. No contents opened; no files changed. Reparse directories/junctions/symlinks are not followed. Hard links are not deduplicated, so known allocation can overcount; the remainder may be negative. Directory records can be stale and this is not an atomic snapshot. Ordinary sizes are logical; allocation comes from directory records where available, with separate queries only for sparse/compressed files. Metadata races, filesystem metadata/reserved space and unreported cloud providers prevent exact reconciliation. Virtual/cloud volume used/free can be quota/logical usage; never describe it as local disk use or mostly empty. Only detected cloud labels/formats/providers are classified; other virtual drives may appear fixed. Zero counters on a failed/partial walk are not proof of an empty drive. To explain another fixed drive, call search_files mode usage on its root; ${r.scopeAll?'keep every inventoried drive in the answer, marking unmeasured roots.':'other drives are inventory context, outside this requested path.'}`);
  return lines.filter(Boolean).join('\n');
}

// 2026-11-10: planning is a read-only operation. EXIF dates are local camera times, never an
// inferred UTC instant; without a capture tag the fallback is explicitly filesystem mtime in UTC.
export function exifCaptureDate(buffer) {
  if(buffer.length<4||buffer.readUInt16BE(0)!==0xffd8)return {reason:'EXIF reader supports JPEG only'};
  try {
    let pos=2;
    while(pos+4<=buffer.length) {
      if(buffer[pos]!==0xff)break;const marker=buffer[pos+1];if(marker===0xda||marker===0xd9)break;
      if(marker===0x01||marker>=0xd0&&marker<=0xd7){pos+=2;continue;}
      const length=buffer.readUInt16BE(pos+2);if(length<2||pos+2+length>buffer.length)return {reason:'JPEG metadata exceeds the bounded header or is invalid'};
      if(marker===0xe1&&buffer.subarray(pos+4,pos+10).toString('ascii')==='Exif\0\0') {
        const b=buffer.subarray(pos+10,pos+2+length),le=b.toString('ascii',0,2)==='II';
        if(!le&&b.toString('ascii',0,2)!=='MM')throw Error('invalid TIFF byte order');
        const u16=p=>le?b.readUInt16LE(p):b.readUInt16BE(p),u32=p=>le?b.readUInt32LE(p):b.readUInt32BE(p);
        if(u16(2)!==42)throw Error('invalid TIFF header');
        const seen=new Set(),fields=new Map();
        const ifd=offset=>{
          if(seen.has(offset)||seen.size>4||offset<8||offset+2>b.length)throw Error('invalid EXIF directory');seen.add(offset);
          const count=u16(offset);if(count>512||offset+2+count*12>b.length)throw Error('invalid EXIF bounds');
          for(let i=0;i<count;i++){const at=offset+2+i*12,tag=u16(at),type=u16(at+2),n=u32(at+4);
            if(tag===0x8769&&type===4){ifd(u32(at+8));continue;}
            if([0x9003,0x9004,0x9011,0x9012].includes(tag)&&type===2&&n>0&&n<=64){const start=n<=4?at+8:u32(at+8);if(start+n>b.length)throw Error('invalid EXIF string');fields.set(tag,b.toString('ascii',start,start+n).replace(/\0.*$/s,''));}
          }
        };ifd(u32(4));
        for(const tag of [0x9003,0x9004]) {
          const value=fields.get(tag);if(!value)continue;const m=value.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
          if(!m)continue;const [,y,mo,d,h,mi,s]=m,dt=new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
          if(!Number.isFinite(+dt)||dt.toISOString().slice(0,19)!==`${y}-${mo}-${d}T${h}:${mi}:${s}`)continue;
          const offset=fields.get(tag===0x9003?0x9011:0x9012);return {date:`${y}-${mo}-${d}T${h}:${mi}:${s}`,year:y,month:mo,source:tag===0x9003?'EXIF DateTimeOriginal':'EXIF DateTimeDigitized',zone:offset&&/^[+-]\d\d:\d\d$/.test(offset)?offset:'camera local; timezone not listed'};
        }
        return {reason:'No valid EXIF capture date'};
      }
      pos+=2+length;
    }
  }catch(e){return {reason:'Unreadable EXIF: '+e.message};}
  return {reason:'No EXIF capture date in bounded JPEG header'};
}
export async function fileBatchPlan(root,destination,{maxFiles=1000,signal}={}) {
  root=path.resolve(root);destination=path.resolve(destination||path.join(root,'organized'));
  const st=await fs.promises.lstat(root);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Plan source must be a real directory.');
  maxFiles=Math.min(10000,Math.max(1,Math.floor(Number(maxFiles)||1000)));
  const entries=[],errors=[],targets=new Map();let skipped=0,reason='',dirs=0;const deadline=Date.now()+30000;
  const stop=()=>{if(signal?.aborted)reason='stopped';else if(Date.now()>deadline)reason='time limit';return !!reason;};
  const visit=async dir=>{
    if(stop())return;if(++dirs>10000){reason='directory limit';return;}
    let list;try{list=await fs.promises.readdir(dir,{withFileTypes:true});}catch(e){errors.push(`${path.relative(root,dir)||'.'}: ${e.code}`);return;}
    for(const item of list) {
      if(stop())return;const file=path.join(dir,item.name);
      if(destination!==root&&file.toLowerCase()===destination.toLowerCase()){skipped++;continue;}
      if(item.isSymbolicLink()){skipped++;continue;}if(item.isDirectory()){await visit(file);continue;}if(!item.isFile())continue;
      if(entries.length>=maxFiles){reason='file limit';return;}
      try {
        const before=await fs.promises.lstat(file);if(!before.isFile()||before.isSymbolicLink()){skipped++;continue;}
        let metadata={reason:'EXIF reader supports JPEG only'};
        if(/\.jpe?g$/i.test(item.name)){const handle=await fs.promises.open(file,'r');try{const buffer=Buffer.alloc(Math.min(before.size,262144));await handle.read(buffer,0,buffer.length,0);metadata=exifCaptureDate(buffer);}finally{await handle.close();}}
        const after=await fs.promises.lstat(file);if(after.size!==before.size||after.mtimeMs!==before.mtimeMs){errors.push(`${path.relative(root,file)}: changed during read`);continue;}
        const fallback=before.mtime.toISOString(),date=metadata.date||fallback;
        const target=path.join(destination,metadata.year||fallback.slice(0,4),metadata.month||fallback.slice(5,7),path.basename(file));
        const rel=path.relative(destination,target);if(rel.startsWith('..')||path.isAbsolute(rel))throw Error('destination escaped');
        let collision='';
        if(file.toLowerCase()!==target.toLowerCase()) {
          let ancestor=path.dirname(target);
          while(ancestor===destination||!path.relative(destination,ancestor).startsWith('..')) {
            const parent=await fs.promises.lstat(ancestor).catch(e=>{if(e.code==='ENOENT'||e.code==='ENOTDIR')return null;throw e;});
            if(parent?.isSymbolicLink()){collision='destination ancestor is a symlink';break;}
            if(parent&&!parent.isDirectory()){collision='destination parent is not a directory';break;}
            if(ancestor===destination)break;ancestor=path.dirname(ancestor);
          }
          const existing=collision?[]:await fs.promises.readdir(path.dirname(target)).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
          if(existing.some(n=>n.toLowerCase()===path.basename(target).toLowerCase()))collision='destination already exists';
        }
        const entry={source:path.relative(root,file),target:rel,date,dateSource:metadata.source||'filesystem mtime (UTC fallback)',zone:metadata.zone||'UTC',note:metadata.date?'':metadata.reason,collision,unchanged:file.toLowerCase()===target.toLowerCase()};
        const key=target.toLowerCase();if(targets.has(key)){entry.collision=[entry.collision,'multiple inputs target the same name'].filter(Boolean).join('; ');targets.get(key).collision=[targets.get(key).collision,'multiple inputs target the same name'].filter(Boolean).join('; ');}else targets.set(key,entry);
        entries.push(entry);
      }catch(e){errors.push(`${path.relative(root,file)}: ${e.code||e.message}`);}
    }
  };await visit(root);
  entries.sort((a,b)=>a.source.localeCompare(b.source,'en'));
  return {root,destination,complete:!reason&&!errors.length,reason,entries,errors,skipped,collisions:entries.filter(e=>e.collision).length,fallbacks:entries.filter(e=>e.dateSource.startsWith('filesystem')).length};
}
export function formatBatchPlan(r,{offset=0,limit=25}={}) {
  const start=Math.max(0,Math.floor(Number(offset)||0)),cap=Math.min(100,Math.max(1,Math.floor(Number(limit)||25)));let used=0,shown=0;const lines=[];
  for(const row of r.entries.slice(start,start+cap)) {
    const line=`${row.source} -> ${row.target} | ${row.date} | ${row.dateSource}; ${row.zone}${row.note?'; '+row.note:''}${row.collision?' | COLLISION: '+row.collision:''}${row.unchanged?' | already in place':''}`;
    if(used+line.length>7500)break;lines.push(line);used+=line.length;shown++;
  }
  return [`${r.complete?'COMPLETE':'PARTIAL'} planning scan; DRY RUN ONLY. Source: ${r.root}`,
    `COUNTS: PLANNED=${r.entries.length}; COLLISIONS=${r.collisions}; UNREAD PATHS=${r.errors.length}; NOT SHOWN=${r.entries.length-shown}; DATE FALLBACKS=${r.fallbacks}; SCAN LIMITED=${r.reason?1:0}`,
    `SCOPE: ${r.root}`,`Proposed root: ${r.destination}`,
    `${r.entries.length} files planned; ${r.fallbacks} filesystem-date fallbacks; ${r.collisions} colliding inputs; ${r.skipped} symlink/output paths skipped; ${r.errors.length} unread/error paths.`,
    ...lines,`Displayed ${shown} rows from offset ${start}.`,start+shown<r.entries.length?`PARTIAL display: continue search_files mode plan with the same inputs and offset=${start+shown}.`:'End of displayed plan.',
    r.reason?'Scan stopped: '+r.reason:'',...r.errors.slice(0,5).map(e=>'Not read: '+e),
    'No files or directories were created, moved, renamed or deleted. Capture time/zone can be missing or wrong; review all collisions before any future action.'].filter(Boolean).join('\n');
}

// 2026-11-09: duplicate detection reads bytes and never offers deletion. Equal names/sizes alone
// are not duplicates; hard links share an inode and must not inflate recoverable-copy estimates.
export async function duplicateFiles(root,{maxFiles=10000,maxBytes=2*1024**3,timeoutMs=30000,signal,statFile=fs.promises.lstat}={}) {
  root=path.resolve(root);const initial=await statFile(root);
  if(!initial.isDirectory()||initial.isSymbolicLink())throw new Error('Give a real directory, not a file or symlink.');
  maxFiles=Math.min(50000,Math.max(1,Math.floor(Number(maxFiles)||10000)));
  maxBytes=Math.min(8*1024**3,Math.max(1,Number(maxBytes)||2*1024**3));
  const deadline=Date.now()+Math.min(60000,Math.max(1,Number(timeoutMs)||30000));
  const sizes=new Map(),inodes=new Set(),errors=[],skipped={symlinks:0,hardlinks:0};let files=0,hashedBytes=0,dirs=0,reason='';
  const stopped=()=>{if(signal?.aborted)reason='stopped';else if(Date.now()>deadline)reason='time limit';return !!reason;};
  const walk=async dir=>{
    if(stopped())return;if(++dirs>10000){reason='directory limit';return;}
    let entries;try{entries=await fs.promises.readdir(dir,{withFileTypes:true});}catch(e){errors.push(`${path.relative(root,dir)||'.'}: ${e.code||'unreadable'}`);return;}
    for(const entry of entries) {
      if(stopped())break;const file=path.join(dir,entry.name);
      if(entry.isSymbolicLink()){skipped.symlinks++;continue;}
      if(entry.isDirectory()){await walk(file);continue;}
      if(!entry.isFile())continue;
      if(files>=maxFiles){reason='file limit';break;}files++;
      try {
        const stat=await statFile(file,{bigint:true});
        if(!stat.isFile()||stat.isSymbolicLink()){skipped.symlinks++;continue;}
        const inode=stat.ino?`${stat.dev}:${stat.ino}`:file;
        if(inodes.has(inode)){skipped.hardlinks++;continue;}inodes.add(inode);
        const size=Number(stat.size);if(!Number.isSafeInteger(size)){errors.push(`${path.relative(root,file)}: size is outside the safe numeric range`);continue;}
        if(!sizes.has(size))sizes.set(size,[]);sizes.get(size).push({file,size,mtime:stat.mtimeNs,ino:stat.ino});
      }catch(e){errors.push(`${path.relative(root,file)}: ${e.code||'unreadable'}`);}
    }
  };
  await walk(root);const traversalReason=reason;
  if(['file limit','directory limit'].includes(reason))reason='';
  const groups=[];
  if(!reason)for(const [size,candidates] of sizes) {
    if(candidates.length<2)continue;const hashes=new Map();
    for(const item of candidates) {
      if(stopped())break;if(hashedBytes+size>maxBytes){reason='hash-byte limit';break;}
      try {
        const hash=createHash('sha256');let bytes=0;
        for await(const chunk of fs.createReadStream(item.file,{signal})) {
          bytes+=chunk.length;if(hashedBytes+bytes>maxBytes){reason='hash-byte limit';break;}if(stopped())break;hash.update(chunk);
        }
        hashedBytes+=bytes;if(reason)break;
        const after=await statFile(item.file,{bigint:true});
        if(bytes!==size||after.mtimeNs!==item.mtime||after.ino!==item.ino){errors.push(`${path.relative(root,item.file)}: changed during scan`);continue;}
        const digest=hash.digest('hex');if(!hashes.has(digest))hashes.set(digest,[]);hashes.get(digest).push(path.relative(root,item.file));
      }catch(e){if(signal?.aborted){reason='stopped';break;}errors.push(`${path.relative(root,item.file)}: ${e.code||'unreadable'}`);}
    }
    for(const paths of hashes.values())if(paths.length>1)groups.push({size,paths,extraBytes:size*(paths.length-1)});
    if(reason)break;
  }
  reason ||= traversalReason;
  groups.sort((a,b)=>b.extraBytes-a.extraBytes);
  return {root,complete:!reason&&!errors.length,reason,files,hashedBytes,groups,extraBytes:groups.reduce((n,g)=>n+g.extraBytes,0),errors,skipped};
}
export function formatDuplicates(r) {
  return [`${r.complete?'COMPLETE':'PARTIAL'} content-hash duplicate scan: ${r.root}`,
    `COUNTS: UNREAD PATHS=${r.errors.length}; SCAN LIMITED=${r.reason?1:0}; GROUPS NOT SHOWN=${Math.max(0,r.groups.length-10)}; PATHS NOT SHOWN=${r.groups.slice(0,10).reduce((n,g)=>n+Math.max(0,g.paths.length-10),0)}; SKIPPED SYMLINKS=${r.skipped.symlinks}; HARD LINK ALIASES=${r.skipped.hardlinks}`,
    `SCOPE: ${r.root}`,
    `Inspected ${r.files} files; hashed ${r.hashedBytes} bytes. Confirmed redundant-copy logical bytes: ${r.extraBytes}.`,
    ...r.groups.slice(0,10).flatMap((g,i)=>[`${i+1}. ${g.paths.length} equal-content files, ${g.size} bytes each; redundant-copy bytes ${g.extraBytes}:`,...g.paths.slice(0,10).map(p=>'  - '+p),...(g.paths.length>10?[`  (${g.paths.length-10} more paths)`]:[])]),
    !r.groups.length?'No duplicate groups confirmed in the scanned portion.':'',r.groups.length>10?`${r.groups.length-10} more groups not displayed.`:'',
    `Skipped ${r.skipped.symlinks} symlinks and ${r.skipped.hardlinks} extra hard-link paths.`,
    r.reason?`Stopped at ${r.reason}; this is not a complete-folder result.`:'',...r.errors.slice(0,5).map(e=>'Not read: '+e),
    'Nothing was modified or deleted. Logical bytes are not guaranteed physical disk space (compression/deduplication can differ).'].filter(Boolean).join('\n');
}
const INDEX_FILE = path.join(ROOT, 'data', 'file-index.json');
const SETTINGS_FILE = path.join(ROOT, 'data', 'settings.json');
const REFRESH_MS = 6 * 60 * 60 * 1000;
const DEFAULT_EXCLUDE = ['node_modules', 'site-packages', 'venv', '__pycache__', 'dist', 'build', 'AppData', '$RECYCLE.BIN', 'workspaces', 'agent-studio'];
const STOP = new Set('the and for with that this from what does about into your have has are was were how who which when where why can will would should my me our its it'.split(' '));

// settings.json "fileIndex": { "roots": [...], "exclude": [...] } overrides the defaults.
export function indexConfig() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')).fileIndex || {}; } catch { /* defaults */ }
  const home = os.homedir();
  let drive = [];
  try { drive = fs.readdirSync(home).filter((n) => /^My Drive/i.test(n) || /^Google Drive/i.test(n)).map((n) => path.join(home, n)); } catch { /* none */ }
  const roots = (s.roots?.length ? s.roots : [...drive, ...['Documents', 'Desktop', 'Downloads', 'OneDrive'].map((n) => path.join(home, n))]).filter((p) => fs.existsSync(p));
  return { roots, exclude: [...DEFAULT_EXCLUDE, ...(s.exclude || [])], maxFiles: s.maxFiles || 20000 };
}

// Word lists and data dumps (password wordlists, dictionaries, ID lists) contain every query word and
// would top every search: many very short lines.
export function looksLikeList(text) {
  const lines = text.slice(0, 20000).split('\n').filter((l) => l.trim());
  if (lines.length < 200) return false;
  const avg = lines.reduce((n, l) => n + l.length, 0) / lines.length;
  return avg < 18;
}

const state = { running: false, progress: null, lastRun: 0, loadedAt: 0, data: null };

export function indexStatus() {
  return { running: state.running, progress: state.progress, files: state.data ? Object.keys(state.data.files).length : null, updated: state.data?.updated || null };
}

export function buildIndex() {
  if (state.running) return;
  state.running = true;
  state.lastRun = Date.now();
  const cfg = indexConfig();
  const worker = new Worker(new URL('./fileindex-worker.js', import.meta.url), { workerData: { ...cfg, indexFile: INDEX_FILE } });
  worker.on('message', (m) => { if (m.progress) state.progress = m.progress; if (m.done) state.progress = m.done; });
  const finish = () => { state.running = false; state.loadedAt = 0; };
  worker.on('exit', finish);
  worker.on('error', (e) => { console.error('File index:', e.message); finish(); });
}

// Builds the index a minute after start, then refreshes it every few hours (only changed files are re-read).
export function scheduleIndexing() {
  setTimeout(buildIndex, 60000).unref();
  setInterval(() => { if (Date.now() - state.lastRun > REFRESH_MS) buildIndex(); }, 15 * 60 * 1000).unref();
}

// Passages of ~1200 characters, lowercased once for matching. data: { files: { path: { text, mtime, size } } }.
export function withPassages(data) {
  data.passages = [];
  for (const [file, f] of Object.entries(data.files)) {
    if (!f.text || looksLikeList(f.text)) continue;
    for (let i = 0; i < f.text.length; i += 1100) data.passages.push({ file, start: i, low: f.text.slice(i, i + 1200).toLowerCase() });
  }
  return data;
}
function load() {
  try {
    const mtime = fs.statSync(INDEX_FILE).mtimeMs;
    if (state.data && state.loadedAt === mtime) return state.data;
    const data = withPassages(JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')));
    state.data = data;
    state.loadedAt = mtime;
    return data;
  } catch {
    return null;
  }
}

const words = (q) => [...new Set(String(q).toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) || [])].filter((w) => w.length > 1 && !STOP.has(w));
// Occurrences of w at the start of a word: "pet" matches "pets", but "rent" doesn't match "current".
const countOf = (text, w) => {
  let n = 0;
  let i = -1;
  while ((i = text.indexOf(w, i + 1)) !== -1) if (!i || !/[\p{L}\p{N}]/u.test(text[i - 1])) n++;
  return n;
};

// index: a ready index for tests (the saved one is loaded otherwise).
export function searchFiles(query, limit = 8, { index, now: nowMs } = {}) {
  const data = index || load();
  if (!data) {
    if (!state.running) buildIndex();
    return `Your files haven't been indexed yet; indexing just started in the background (${indexConfig().roots.join(', ')}). Try again in a few minutes, or use search_files on a specific folder meanwhile.`;
  }
  const terms = words(query).slice(0, 10);
  if (!terms.length) throw new Error('Give a few keywords to search for.');
  // Light stemming: "pets" also matches "pet", "renting" matches "rent".
  const variants = terms.map((t) => [...new Set([t, t.replace(/(ies)$/, 'y'), t.replace(/(es|s)$/, ''), t.replace(/(ing|ed)$/, '')])].filter((v) => v.length > 2 || v === t));
  const N = data.passages.length || 1;
  const df = variants.map((vs) => data.passages.reduce((n, p) => n + (vs.some((v) => p.low.includes(v)) ? 1 : 0), 0));
  const idf = df.map((d) => Math.log(1 + (N - d + 0.5) / (d + 0.5)));
  const best = new Map(); // file -> { score (best passage), p, covered (query words found anywhere in the file) }
  for (const p of data.passages) {
    let score = 0;
    const hit = [];
    variants.forEach((vs, i) => {
      const tf = Math.max(...vs.map((v) => countOf(p.low, v)));
      if (tf) { hit.push(i); score += idf[i] * ((tf * 2.2) / (tf + 1.2)); }
    });
    if (!hit.length) continue;
    score *= 1 + hit.length / terms.length; // passages matching more of the query rank higher
    const prev = best.get(p.file) || { score: 0, covered: new Set() };
    hit.forEach((i) => prev.covered.add(i));
    if (score > prev.score) { prev.score = score; prev.p = p; }
    best.set(p.file, prev);
  }
  for (const [file, f] of Object.entries(data.files)) {
    const name = path.basename(file).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); // "Résumé" matches "resume"
    const hits = variants.map((vs, i) => (vs.some((v) => name.includes(v)) ? i : -1)).filter((i) => i >= 0);
    if (!hits.length) continue;
    const prev = best.get(file) || { score: 0, covered: new Set(), p: { file, start: 0, low: (f.text || '').slice(0, 1200).toLowerCase() } };
    // A whole word of the file's name says what the file is: "resume" ranked "resume.pdf" and "Alex_Doe_Resume.docx"
    // below 5 pages that only used the verb (a music library's "audiooutput_method_resumenotes.html", "testing will
    // resume"), with +3 for any name hit (2026-11-19 tool tour). A whole name word counts 25, part of one 3.
    const tokens = new Set(name.replace(/\.[a-z0-9]+$/, '').split(/[^a-z0-9]+/).map((t) => t.replace(/\d+$/, '')).filter(Boolean));
    for (const i of hits) prev.score += variants[i].some((v) => tokens.has(v)) ? 25 : 3;
    hits.forEach((i) => prev.covered.add(i));
    best.set(file, prev);
  }
  // Files that contain every word of the query (in the text or the name) beat files that match one word often.
  // A file changed this year counts up to 25% more, fading over a year: "resume" should bring this year's résumé before a
  // 2022 class assignment with the same word in its name.
  const now = nowMs ?? Date.now();
  const fresh = (file) => 1 + 0.25 * Math.max(0, 1 - (now - (data.files[file]?.mtime || 0)) / (365 * 86400000));
  const rank = ([file, x]) => x.score * (0.4 + 0.6 * (x.covered.size / terms.length)) * fresh(file);
  const top = [...best.entries()].sort((a, b) => rank(b) - rank(a)).slice(0, limit);
  const status = state.running ? `\n(Indexing is still running: ${state.progress?.extracted ?? 0} files read so far, so results may be incomplete.)` : '';
  if (!top.length) return `No matches in ${Object.keys(data.files).length} indexed files. Try other words (synonyms, a name, a number), or search_files with mode "names".${status}`;
  return `${top.map(([file, { p }], i) => {
    const f = data.files[file];
    const text = f.text || '';
    const hit = Math.max(0, ...terms.map((t) => p.low.indexOf(t)).filter((x) => x >= 0).slice(0, 1));
    const from = Math.max(0, p.start + hit - 150);
    const snippet = text.slice(from, from + 380).replace(/\s+/g, ' ').trim();
    return `${i + 1}. ${file}\n   modified ${new Date(f.mtime).toISOString().slice(0, 10)}, ${Math.round(f.size / 1024)} KB\n   …${snippet}…`;
  }).join('\n')}\n\nRead a file with read_document (or read_file for plain text) for the full content.${status}`;
}
