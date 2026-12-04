// 2026-11-09: discover only directly connected private IPv4 targets; never sweep an arbitrary subnet.
import net from 'node:net';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const runFile=promisify(execFile);
const CONFIG="Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object InterfaceAlias,InterfaceIndex,@{Name='Address';Expression={$_.IPv4Address.IPAddress}},@{Name='PrefixLength';Expression={$_.IPv4Address.PrefixLength}},@{Name='Gateway';Expression={$_.IPv4DefaultGateway.NextHop}} | ConvertTo-Json -Depth 4 -Compress";
export const privateV4=ip=>net.isIP(String(ip))===4&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const integer=ip=>ip.split('.').reduce((a,n)=>(a*256+Number(n))>>>0,0);
const sameSubnet=(a,b,prefix)=>Math.floor(integer(a)/2**(32-prefix))===Math.floor(integer(b)/2**(32-prefix));
export function networkPlan(config,arp='') {
  const interfaces=[],targets=[];let active='';const neighbors=[];
  for(const line of String(arp).split('\n')){const h=line.match(/(\d+(?:\.\d+){3})\s+---\s+0x/i);if(h){active=h[1];continue;}const ip=line.match(/^\s*(\d+(?:\.\d+){3})\s+\S+\s+(?:dynamic|static)\s*$/i)?.[1];if(ip)neighbors.push({interface:active,ip});}
  for(const c of (Array.isArray(config)?config:[config]).filter(Boolean)) {
    if(/vpn|virtual|wsl|hyper-v|wireguard|tailscale|zerotier|docker|\btap\b|\btun\b/i.test(c.InterfaceAlias||''))continue;
    const addresses=Array.isArray(c.Address)?c.Address:[c.Address],gateways=Array.isArray(c.Gateway)?c.Gateway:[c.Gateway];
    for(const [index,address] of addresses.entries()) {
      const prefix=Number(Array.isArray(c.PrefixLength)?c.PrefixLength[index]:c.PrefixLength),gateway=gateways.find(g=>privateV4(g)&&privateV4(address)&&prefix>=8&&prefix<=30&&sameSubnet(address,g,prefix));
      if(!gateway)continue;interfaces.push({name:c.InterfaceAlias,address,prefix,gateway});
      const proposed=[gateway,...neighbors.filter(n=>n.interface===address).map(n=>n.ip)];
      const size=2**(32-prefix),base=Math.floor(integer(address)/size)*size;
      for(const ip of proposed)if(privateV4(ip)&&sameSubnet(address,ip,prefix)&&ip!==address&&integer(ip)!==base&&integer(ip)!==base+size-1&&!targets.includes(ip))targets.push(ip);
    }
  }
  return {interfaces,discovered:targets.length,targets:targets.slice(0,8)};
}
export async function discoverLocalNetwork({run,signal}={}) {
  const execute=run|| (async(file,args)=>{const r=await runFile(file,args,{windowsHide:true,encoding:'utf8',timeout:8000,maxBuffer:1024*1024,signal});return r.stdout;});
  signal?.throwIfAborted();const raw=await execute('powershell.exe',['-NoProfile','-NonInteractive','-Command',CONFIG]);
  signal?.throwIfAborted();const arp=await execute('arp.exe',['-a']);
  return networkPlan(JSON.parse(String(raw).replace(/^\uFEFF/,'')),arp);
}
export function homeNetworkActionNote(request,args={}) {
  if(!/\b(?:home network|(?:my|our|own) (?:local )?network)\b/i.test(request))return '';
  const action=String(args.action||'').toLowerCase();let target=String(args.target||'').toLowerCase();
  if(action==='ports'&&(!target||target==='localhost'||target==='::1'||/^127\./.test(target)))return 'Not run: a loopback scan checks only this PC, not the home network. Use security action "network" with no target to discover the connected private gateway and known neighbors.';
  try{target=new URL(target.includes('://')?target:'https://'+target).hostname;}catch{}
  if(['dns','site','whois','subdomains'].includes(action)&&target&&!privateV4(target)&&!String(request).toLowerCase().includes(target))return 'Not run: an unrelated public domain does not describe the home network. Use security action "network". Check a public domain only if the user explicitly asks for it.';
  return '';
}
export function networkScopeClaims(answer,records) {
  const scans=records.filter(r=>r.name==='security'&&['ports','network'].includes(r.args.action));
  if(!scans.length||scans.some(r=>r.args.action==='network'||!/^127\.|^::1$|^localhost$/i.test(r.args.target||'127.0.0.1')))return [];
  const wrong=String(answer).split(/\n|(?<=[.!])\s+/).some(s=>{
    if(/[?]|\b(?:only localhost|just localhost|loopback only|according to)\b|\bby\s+\w+\s*(?:ISP|provider|technician)\b/i.test(s))return false;
    if(/\bno (?:full |complete )?(?:home|own|local) network (?:scan|check)\b|\b(?:home|own|local) network\b[^.]{0,20}\b(?:not|never|wasn't|weren't)\b[^.]{0,15}\b(?:scanned|checked|audited|done|completed)\b|\b(?:not|never)\s+(?:scanned|checked|audited)\b[^.]{0,30}\b(?:home|own|local) network\b/i.test(s))return false;
    return /\b(?:scanned|checked|audited)\b[^.]{0,35}\b(?:home|own|local) network\b|\b(?:home|own|local) network\b[^.]{0,30}\b(?:scan|scanned|checked|secure)\b/i.test(s);
  });
  return wrong?[{kind:'network scope',value:'home network',actual:'Only a loopback target appears in the tool record; it does not establish a scan of any home-network device or subnet.'}]:[];
}
