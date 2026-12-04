// Command safety for run_command.
// - isReadOnlyCommand: commands that only look at things run without asking, which removes most
//   approval prompts from inspection work. Anything the classifier isn't sure about still asks.
// - highImpactReason: commands that are hard to undo or weaken the machine's protection always ask,
//   even when the agent has auto-approve on.

// PowerShell verbs that only read or reshape data.
const READ_VERBS = new Set(['get', 'select', 'where', 'sort', 'measure', 'format', 'group', 'test', 'resolve', 'convertto', 'convertfrom', 'compare', 'find', 'search', 'join', 'split']);
const READ_CMDLETS = new Set(['out-string', 'out-null', 'out-host', 'write-output', 'write-host', 'foreach-object']);
// Native programs and aliases that only read (some only with certain subcommands).
const READ_PROGRAMS = {
  dir: true, ls: true, gci: true, cat: true, type: true, gc: true, echo: true, pwd: true, cd: true, sl: true, gl: true, gps: true, ps: true, gsv: true, gal: true, gcm: true, select: true, where: true, sort: (a) => !/(^|\s)(-o|--output)\b/.test(a), ft: true, fl: true, '%': true, '?': true,
  whoami: true, hostname: true, ipconfig: (a) => !/\/(release|renew|flushdns|registerdns)/i.test(a), systeminfo: true, tasklist: true, netstat: true, nslookup: true, ping: true, tracert: true, pathping: true, findstr: true, 'where.exe': true, ver: true, tree: true, getmac: true, arp: (a) => !/-d|-s/i.test(a), route: (a) => /^\s*print\b/i.test(a), driverquery: true, wmic: (a) => !/\b(call|delete|create|set)\b/i.test(a),
  git: (a) => /^\s*(status|log|diff|show|branch|remote|rev-parse|ls-files|blame|describe|tag\s*$|config\s+--get)/i.test(a) && !/(^|\s)(--output(=|\s|$)|--ext-diff\b|--textconv\b|-c\s)/i.test(a),
  python: (a) => /^\s*(--version|-V)\s*$/.test(a), py: (a) => /^\s*(--version|-V)\s*$/.test(a), node: (a) => /^\s*(-v|--version)\s*$/.test(a),
  pip: (a) => /^\s*(list|show|freeze|--version)\b/i.test(a), npm: (a) => /^\s*(ls|list|view|outdated|-v|--version)\b/i.test(a),
  winget: (a) => /^\s*(list|search|show|--version)\b/i.test(a), choco: (a) => /^\s*(list|search|info|--version)\b/i.test(a),
  dotnet: (a) => /^\s*(--info|--version|--list-sdks|--list-runtimes)\b/i.test(a), nmap: false, wsl: (a) => /^\s*(-l|--list|--status)\b/i.test(a),
  // Linux/macOS inspections (2026-12-04). Nothing that can write: no sort -o, uniq, tee, find (-exec/-delete), sed -i.
  uname: true, lsb_release: true, uptime: true, free: true, df: true, nproc: true, lscpu: true, lsblk: true, id: true,
  head: true, tail: true, wc: true, stat: true, file: true, which: true, grep: true, egrep: true, cut: true, du: true, ss: true, sw_vers: true,
  date: (a) => !/(^|\s)(-s|--set)\b/.test(a), ip: (a) => /^\s*(-\w+\s+)*(a|addr|address|r|route|l|link)(\s+(show|list))?\s*$/i.test(a),
};
// Method calls allowed inside read-only commands (formatting values, not acting on objects).
const SAFE_METHODS = /^(tostring|substring|trim|trimstart|trimend|split|replace|tolower|toupper|contains|startswith|endswith|padleft|padright|indexof|getvalue|round|floor|ceiling|abs|join|format|tostringfixed|getfiles|count|adddays|addhours|addminutes|addseconds|addmonths)$/i;

// Splits on | ; && || and newlines, but not inside { } or ( ) (hashtables, script blocks, calls).
function splitTopLevel(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{' || ch === '(') depth++;
    if (ch === '}' || ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === '|' || ch === ';' || ch === '\n' || (ch === '&' && s[i + 1] === '&'))) {
      out.push(cur);
      cur = '';
      if ((ch === '|' && s[i + 1] === '|') || ch === '&') i++;
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function stripStrings(cmd) {
  return cmd.replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""');
}

export function isReadOnlyCommand(command) {
  const cmd = String(command || '').trim();
  if (!cmd || cmd.length > 2000) return false;
  const bare = stripStrings(cmd);
  // Things that can run or write arbitrary code/data, or hide it.
  if (/[>]|`|\$\(|@\(|\biex\b|invoke-expression|invoke-command|invoke-item|start-process|\bsaps?\b|&\s*['"$]|^\s*\.\s|\[(io\.|system\.io|diagnostics|reflection|net\.|activator|runtime)/i.test(bare)) return false;
  if (/::/.test(bare.replace(/\[math\]::\w+/gi, ''))) return false; // .NET static calls other than [math]
  for (const m of bare.matchAll(/\.(\w+)\s*\(/g)) if (!SAFE_METHODS.test(m[1])) return false;
  // Every Verb-Noun cmdlet anywhere (including inside { } blocks) must be read-only.
  // A hyphenated name inside a path or file name (/etc/os-release, notes-2026.md) is not a cmdlet.
  for (const m of bare.matchAll(/(?<![\w./-])([A-Za-z]+)-([A-Za-z]+)\b(?![./])/g)) {
    const name = `${m[1]}-${m[2]}`.toLowerCase();
    if (READ_CMDLETS.has(name)) continue;
    if (!READ_VERBS.has(m[1].toLowerCase())) return false;
    if (name === 'tee-object') return false;
  }
  // Each pipeline/statement segment must start with a read-only command.
  for (const seg of splitTopLevel(bare)) {
    const s = seg.trim().replace(/^[({\s]+/, '');
    if (!s) continue;
    const [first, ...rest] = s.split(/\s+/);
    const head = first.toLowerCase().replace(/\.exe$/, (x) => (first.toLowerCase() === 'where.exe' ? x : ''));
    if (/^[a-z]+-[a-z]+$/.test(head)) continue; // already vetted above
    if (/^\$[\w:]+$/.test(head) || /^\$_/.test(head)) continue; // variable reference / property access
    if (/^[\d"'@[\]{}()+-]/.test(head) || head === "''" || head === '""') continue; // literals, hashtables, script blocks
    const rule = READ_PROGRAMS[head];
    if (rule === true) continue;
    if (typeof rule === 'function' && rule(rest.join(' '))) continue;
    return false;
  }
  return true;
}

const HIGH_IMPACT = [
  [/\bformat-volume\b|(?<![\w-])format(\.com)?\s+[a-z]:|\b(diskpart|clear-disk|initialize-disk|remove-partition)\b/i, 'formats or repartitions a disk'],
  [/\b(remove-item|rm|ri|del|erase|rd|rmdir)\b[^|;]*(-r(ecurse)?\b|\/s\b)/i, 'deletes a folder and everything in it'],
  [/\b(stop-computer|restart-computer|shutdown(\.exe)?|logoff)\b/i, 'shuts down, restarts or logs off the computer'],
  [/\b(bcdedit|bootrec|bcdboot)\b/i, 'changes how Windows boots'],
  [/\breg(\.exe)?\s+(delete|import|add)\b|\b(remove|set|new)-itemproperty\b[^|;]*hk(lm|cu)|\bremove-item\b[^|;]*hk(lm|cu):/i, 'changes or deletes registry entries'],
  [/set-mppreference\b[^|;]*-(disable|exclusion)|add-mppreference\b[^|;]*-exclusion|set-netfirewallprofile\b[^|;]*-enabled\s+(\$?false|0)|netsh\b[^|;]*(firewall|advfirewall)[^|;]*\b(off|disable)/i, 'turns off or weakens Microsoft Defender or the firewall'],
  [/\b(vssadmin|wbadmin)\b[^|;]*\bdelete\b|\bwevtutil\b[^|;]*\b(cl|clear-log)\b|\bclear-eventlog\b/i, 'deletes backups, restore points or event logs'],
  [/\bcipher\b[^|;]*\/w\b|\bsdelete\b/i, 'securely wipes data'],
  [/\b(remove-localuser|disable-localuser|remove-localgroupmember)\b|\bnet\s+(user|localgroup)\b[^|;]*\/(add|delete)\b/i, 'changes user accounts or group membership'],
  [/\bset-executionpolicy\b|\btakeown\b|\bicacls\b[^|;]*\/(grant|reset|setowner|remove)\b/i, 'changes system security permissions or policy'],
  [/\b(uninstall-package|winget\s+uninstall|choco\s+uninstall|msiexec\b[^|;]*\/x)\b/i, 'uninstalls software'],
];

// Returns a reason string when the command is high-impact, else null.
export function highImpactReason(command) {
  const cmd = String(command || '');
  for (const [re, why] of HIGH_IMPACT) if (re.test(cmd)) return why;
  return null;
}
