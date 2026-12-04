// 2026-11-09: unattended reads need nested-body validation, not a ban on every calculated property.
import {isReadOnlyCommand,highImpactReason} from './safety.js';
const HEADS=new Set(('get-childitem get-item get-itemproperty get-content get-process get-computerinfo get-volume get-psdrive get-netipconfiguration get-netipaddress get-netroute get-netneighbor get-nettcpconnection get-netudpendpoint get-service get-date get-acl get-filehash get-ciminstance get-wmiobject get-winevent get-location select-object where-object sort-object measure-object group-object format-table format-list format-wide format-custom foreach-object out-string convertto-json convertfrom-json dir ls gci cat type gc pwd whoami hostname systeminfo tasklist netstat tree ipconfig arp uname lsb_release uptime free df nproc lscpu lsblk id head tail wc stat file which grep egrep cut du ss sw_vers date ip').split(' ')); // Linux/macOS heads: safety.js READ_PROGRAMS vets their arguments
function strings(s) {
  let out='';
  for(let i=0;i<s.length;i++) {
    const q=s[i];if(q!=="'"&&q!=='"'){out+=q;continue;}
    let closed=false;
    for(i++;i<s.length;i++){if(s[i]===q){if(s[i+1]===q){i++;continue;}closed=true;break;}}
    if(!closed)throw Error('unclosed string');out+='0';
  }
  return out;
}
function split(s,separator) {
  const out=[];let start=0,depth=0;
  for(let i=0;i<s.length;i++){if('({['.includes(s[i]))depth++;if(')}]'.includes(s[i]))depth--;if(depth<0)throw Error('unbalanced');if(!depth&&separator.includes(s[i])){out.push(s.slice(start,i));start=i+1;}}
  if(depth)throw Error('unbalanced');out.push(s.slice(start));return out;
}
function expression(s) {
  if(/=|\+\+|--/.test(s))return false;
  const rest=s.replace(/\$(?:_|PSItem|true|false|null)\b(?:\.[a-z_]\w*)*/gi,'0').replace(/\b\d+(?:\.\d+)?(?:KB|MB|GB|TB)?\b/gi,'0').replace(/\.(?:[a-z_]\w*)/gi,'').replace(/-(?:eq|ne|lt|le|gt|ge|like|notlike|match|notmatch|contains|in|notin|and|or|not|f|replace|split|join)\b/gi,'');
  return /^[\d\s.+*/%(),!<>=-]*$/.test(rest)&&!/[a-z_$]/i.test(rest);
}
function pipeline(s) {
  if(split(s,';\r\n').length!==1)return false;
  for(const rawPart of split(s,'|')) {
    const part=rawPart.replace(/\[math\]::(?:round|floor|ceiling|abs|min|max)\s*\(/gi,'(');
    let reduced='',blocks=0;
    for(let i=0;i<part.length;i++) {
      const open=part[i];if(!'({['.includes(open)){reduced+=open;continue;}
      const close={'(':')','{':'}','[':']'}[open];let depth=1,end=i+1;
      for(;end<part.length&&depth;end++){if(part[end]===open)depth++;if(part[end]===close)depth--;}
      if(depth)return false;const body=part.slice(i+1,end-1);
      if(open==='['){if(!/^(?:math|int|long|double|string|decimal|\d+)$/i.test(body))return false;}
      else if(open==='{'&&part[i-1]==='@') {
        for(const item of split(body,';,').filter(x=>x.trim())){const m=item.match(/^\s*(?:[a-z_]\w*|0)\s*=([\s\S]+)$/i);if(!m||!pipeline(m[1]))return false;}
      } else {if(!pipeline(body))return false;if(open==='{')blocks++;}
      reduced+='0';i=end-1;
    }
    const clean=reduced.trim().replace(/^@0$/,'0');if(!clean)return false;
    if(/^\.\s+/.test(clean))return false; // dot-sourcing a quoted file is execution, not a literal expression
    const head=clean.split(/\s+/)[0].toLowerCase();
    if(HEADS.has(head)) {
      if(head==='foreach-object'&&(!blocks||!/^foreach-object\s+(?:-process\s+)?0\s*$/i.test(clean)))return false;
      continue;
    }
    if(!expression(clean))return false;
  }
  return true;
}
export function isReadOnlyInspection(command) {
  const raw=String(command||'').trim();
  if(!raw||raw.length>4000||/`|\$\(|[&>]|\\\\|\/\/|\b(?:credential|authentication|cimsession|computername|session)\b|\s-(?:c|cn|comp\w*|cred\w*|cim\w*|sess\w*|auth\w*)\b/i.test(raw)||highImpactReason(raw))return false;
  try{strings(raw);}catch{return false;}
  // cmd's dir is a read operation; allow no second command, variable expansion or shell metacharacter.
  if(/^cmd(?:\.exe)?\s+\/(?:d\s+\/)?c\s+dir\b/i.test(raw))return !/[|;<>%^!\r\n()]/.test(raw)&&/^cmd(?:\.exe)?\s+\/(?:d\s+\/)?c\s+dir(?:\s+[^&|;<>%^!\r\n()]+)?$/i.test(raw);
  if(!isReadOnlyCommand(raw)||/#|\b(?:tee-object|out-file|export-\w+|invoke-\w+|send-\w+|set-\w+|new-\w+|remove-\w+|start-\w+|stop-\w+)\b/i.test(raw))return false;
  try{return pipeline(strings(raw));}catch{return false;}
}

// 2026-11-09: approving a local calculation does not make typed literals measurements.
// Only real inspection producers qualify; every computed property must depend on a read object.
export function isMeasurementCommand(command) {
  const raw=String(command||'');if(!isReadOnlyInspection(raw))return false;
  if(!/^\s*(?:Get-(?:PSDrive|Volume|CimInstance|WmiObject|ChildItem|Item|Process|ComputerInfo|Net\w+)|cmd(?:\.exe)?\s+\/c\s+dir|dir)\b/i.test(raw))return false;
  if(/\bGet-(?:Content|ItemProperty)\b|\b(?:Write-Output|echo|Out-Host)\b/i.test(raw))return false;
  for(const m of raw.matchAll(/\{([^{}]*)\}/g)) {
    const body=m[1];
    if(/^\s*(?:Name|Label|Expression|[NE])\s*=/i.test(body))continue;
    if(!/\$(?:_|PSItem)\b|\bGet-(?:PSDrive|Volume|CimInstance|WmiObject|ChildItem|Item|Process|ComputerInfo|Net\w+)\b/i.test(body))return false;
    // A literal output label may not smuggle policy/price text into a real measurement's output.
    const literals=[...body.matchAll(/(['"])(.*?)\1/g)].map(m=>m[2]);
    if(literals.some(s=>!/^\{[0-9]:[nfg]\d*\}(?:\s*(?:B|KB|MB|GB|TB|%))?$/i.test(s)))return false;
  }
  return true;
}
// 2026-11-09: a real "what is using my disk" run spent 300 of its 392 seconds on three commands
// like `Get-ChildItem C:\ -Recurse | Measure-Object`, each killed at its timeout with no output.
// A shell walk of a whole drive (millions of files) never finishes in a task's time; the usage walk
// of search_files does it in seconds. Returns the drive root the command would walk, or ''.
export function driveWalk(command) {
  const c=String(command||'');
  const recursive=/(?:^|[\s|;({])(?:Get-ChildItem|gci|ls|dir)\b[^|;]*\s-(?:Recurse|r)\b/i.test(c)||/\bdir\b[^|;&]*\s\/s\b/i.test(c)||/(?:^|[\s|;(])(?:tree|du)(?:\.exe)?\s/i.test(c)||/\[(?:System\.)?IO\.Directory\]::(?:Enumerate|Get)\w+\([^)]*AllDirectories/i.test(c);
  if(!recursive)return '';
  // A drive root as a whole argument: C:\ or C:/ or C: or C:\* (not C:\some\folder).
  const root=c.match(/(?:^|[\s'"(=,])([A-Za-z]):(?:[\\/]\*?)?(?=$|[\s'"|;),])/);
  if(root)return root[1].toUpperCase()+':\\';
  if(/\$env:(?:SystemDrive|HOMEDRIVE)\b(?:[\\/]\*?)?(?=$|[\s'"|;),])/i.test(c))return 'C:\\';
  return '';
}
export const DRIVE_WALK_REFUSAL=root=>`Not run: this would walk every file on ${root} in the shell, which takes many minutes and is killed at the timeout with nothing to show. For folder sizes (what is using the space) call search_files {"mode":"usage","path":"${root.replace(/\\/g,'\\\\')}","depth":2}: it measures a whole drive in under a minute, and can be called again on the largest folder it reports. To find a file by name, call search_my_files. To list one folder, give its own path.`;
export function inspectionTimeout(command,requested) {
  const cap=isReadOnlyInspection(command)&&/-Recurse\b/i.test(command)?90:1800;
  return Math.min(Math.max(Number(requested)||120,1),cap)*1000;
}
