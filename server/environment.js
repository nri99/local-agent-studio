// Describes this computer to the agents: installed tools, apps, folders and permission limits.
// Small models waste many steps guessing at what exists; telling them up front avoids that.
// Detected once per server start (a few seconds) and kept stable so the prompt cache stays valid.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = promisify(execFile);

// Parses "<gpuName>|<vramGb>" lines from Windows display registry output, skipping virtual adapters.
export function parseGpuVramOutput(text) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const [rawName = '', rawGb = ''] = line.split('|');
    const name = rawName.trim();
    if (!name || /Basic|Virtual|Remote|Parsec|Mirage/i.test(name)) continue;
    const gb = Number(rawGb.trim());
    const label = Number.isFinite(gb) && gb > 0 ? `${name} (${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB VRAM)` : name;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out.join(', ');
}

// Discovers existing local AI model directories (configured modelDirs + default Ruvo/LM Studio/Ollama paths).
export function discoverModelDirs(settingsFile = path.join(ROOT, 'data', 'settings.json'), homeDir = os.homedir()) {
  let configured = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    if (Array.isArray(parsed?.modelDirs)) configured = parsed.modelDirs.filter((d) => typeof d === 'string' && d.trim());
  } catch { /* no settings file or unreadable */ }
  const defaults = [
    path.join(ROOT, 'models'),
    homeDir ? path.join(homeDir, '.lmstudio', 'models') : '',
    homeDir ? path.join(homeDir, '.ollama', 'models') : '',
  ].filter(Boolean);
  const seen = new Set();
  const found = [];
  for (const rawDir of [...configured, ...defaults]) {
    const resolved = path.resolve(rawDir.trim());
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    try { if (fs.existsSync(resolved)) found.push(resolved); } catch { /* ignore inaccessible path */ }
  }
  return found;
}

const CLI_TOOLS = [
  'python', 'node', 'npm', 'git', 'gh', 'code', 'wsl', 'docker', 'nmap', 'tshark', 'curl', 'ssh',
  'az', 'aws', 'gcloud', 'kubectl', 'terraform', 'ffmpeg', '7z', 'java', 'dotnet', 'go', 'sqlite3',
  'openssl', 'pwsh', 'winget', 'choco', 'sigcheck', 'autorunsc', 'yara',
];
const APP_PATTERN = 'Microsoft (365|Office)|LibreOffice|Wireshark|Nmap|VirtualBox|VMware Workstation|Burp|Sysinternals|Visual Studio Code|Docker Desktop|PuTTY|WinSCP|KeePass|Obsidian';
const PY_PACKAGES = ['pandas', 'numpy', 'matplotlib', 'requests', 'beautifulsoup4', 'pypdf', 'openpyxl', 'python-docx', 'pefile', 'scapy', 'dnspython'];

async function ps(script) {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30000, maxBuffer: 4 << 20 });
  return stdout.trim();
}

let cached = null;

/** "Debian GNU/Linux 12 (bookworm)" from /etc/os-release text, or ''. */
export function osReleaseName(text) {
  const m = /^PRETTY_NAME=(["']?)(.*)\1\s*$/m.exec(String(text || ''));
  return m ? m[2].trim() : '';
}

/** Graphics card names from `lspci` output (VGA, 3D and display controllers). */
export function lspciGpus(text) {
  return String(text || '').split(/\r?\n/)
    .map((l) => /(?:VGA compatible controller|3D controller|Display controller):\s*(.+)$/i.exec(l)?.[1]?.replace(/\s*\(rev [\da-f]+\)\s*$/i, '').trim())
    .filter((g) => g && !/Basic|Virtual|Microsoft Corporation Basic Render/i.test(g));
}

/** Libraries `ldd` output says are missing ("libgomp.so.1 => not found"). */
export function lddMissing(text) {
  return [...new Set([...String(text || '').matchAll(/^\s*(\S+)\s+=>\s+not found/gm)].map((m) => m[1]))];
}

/** apt, dnf, pacman or zypper, from /etc/os-release text (ID and ID_LIKE); '' when unknown. */
export function packageManager(osRelease) {
  const ids = [...String(osRelease || '').matchAll(/^(?:ID|ID_LIKE)=["']?([^"'\n]*)/gm)].flatMap((m) => m[1].split(/\s+/));
  if (ids.some((i) => /^(debian|ubuntu)$/.test(i))) return 'apt';
  if (ids.some((i) => /^(fedora|rhel|centos)$/.test(i))) return 'dnf';
  if (ids.some((i) => /^(arch|manjaro)$/.test(i))) return 'pacman';
  if (ids.some((i) => /^(suse|opensuse)/.test(i))) return 'zypper';
  return '';
}

// System packages the llama.cpp engine (OpenMP, the Vulkan loader and drivers) and Playwright's Chromium need.
const LINUX_PACKAGES = {
  engine: {
    apt: 'sudo apt install libgomp1 libvulkan1 mesa-vulkan-drivers',
    dnf: 'sudo dnf install libgomp vulkan-loader mesa-vulkan-drivers',
    pacman: 'sudo pacman -S gcc-libs vulkan-icd-loader',
    zypper: 'sudo zypper install libgomp1 libvulkan1',
  },
  browser: {
    apt: 'sudo npx playwright install-deps chromium',
    dnf: 'sudo dnf install alsa-lib atk at-spi2-atk at-spi2-core cairo cups-libs dbus-libs libdrm libxkbcommon mesa-libgbm nspr nss pango libXcomposite libXdamage libXext libXfixes libXrandr',
    pacman: 'sudo pacman -S alsa-lib at-spi2-core cairo libcups libdrm libxkbcommon mesa nss pango libxcomposite libxdamage libxrandr',
    zypper: 'sudo npx playwright install-deps chromium',
  },
};

/** What to tell the user when the engine ('engine') or the browser ('browser') is missing libraries; '' if none. */
export function linuxLibHint(kind, missing, osRelease) {
  if (!missing?.length) return '';
  const what = kind === 'engine' ? 'The llama.cpp engine' : "The agents' browser (Chromium)";
  const cmd = LINUX_PACKAGES[kind]?.[packageManager(osRelease)];
  return `${what} is missing system libraries: ${missing.join(', ')}.\n  ${cmd ? `Install them with: ${cmd}` : 'Install them with your package manager.'}`;
}

// Linux and macOS: the same facts the Windows branch gathers, from standard commands.
async function detectPosix(info) {
  const sh = (cmd) => run('sh', ['-c', cmd], { timeout: 20000, maxBuffer: 4 << 20 }).then(({ stdout }) => stdout.trim()).catch(() => ''); // a missing command just leaves that fact out
  try { info.os = osReleaseName(fs.readFileSync('/etc/os-release', 'utf8')) || info.os; } catch { /* not Linux, or no os-release */ }
  info.admin = typeof process.getuid === 'function' && process.getuid() === 0;
  const tools = CLI_TOOLS.map((t) => (t === 'python' ? 'python3' : t));
  const jobs = [
    sh(`for t in ${tools.join(' ')}; do command -v "$t" >/dev/null 2>&1 && echo "$t"; done`).then((v) => (info.tools = v.split('\n').filter(Boolean))),
    sh('lspci 2>/dev/null; nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | sed "s/^/3D controller: /"').then((v) => {
      const gpus = [...new Set(lspciGpus(v))];
      const cpu = os.cpus()[0]?.model?.trim() || 'CPU unknown';
      info.hardware = `${cpu}; graphics ${gpus.join(', ') || 'none found (models run on the CPU)'}; ${Math.round(os.totalmem() / 1073741824)} GB RAM`;
    }),
    sh('python3 -m pip list --format=freeze 2>/dev/null').then((v) => {
      const have = new Set(v.split('\n').map((l) => l.split('==')[0].toLowerCase()));
      info.python = PY_PACKAGES.filter((p) => have.has(p));
    }),
  ];
  await Promise.allSettled(jobs);
}

export async function detectEnvironment() {
  if (cached) return cached;
  const info = { os: `${os.type()} ${os.release()}`, user: os.userInfo().username, home: os.homedir(), tools: [], apps: [], python: [], wsl: [], folders: [], admin: null };
  if (process.platform === 'win32') {
    const jobs = [
      ps(`(Get-CimInstance Win32_OperatingSystem | ForEach-Object { $_.Caption + ' build ' + $_.BuildNumber })`).then((v) => (info.os = v)),
      ps(`$t = @(${CLI_TOOLS.map((t) => `'${t}'`).join(',')}); foreach ($n in $t) { if (Get-Command $n -ErrorAction SilentlyContinue) { $n } }`).then((v) => (info.tools = v.split(/\r?\n/).filter(Boolean))),
      ps(`Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match '${APP_PATTERN}' } | ForEach-Object { $_.DisplayName -replace '\\s*\\(.*\\)$','' -replace ' - [a-z]{2}-[a-z]{2}$','' } | Sort-Object -Unique`).then((v) => (info.apps = v.split(/\r?\n/).filter(Boolean))),
      // Hardware, including true 64-bit VRAM from the display class registry key (Win32_VideoController caps at 4 GB).
      ps(`$c = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name.Trim(); $reg = (Get-ItemProperty 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\00*' -ErrorAction SilentlyContinue | Where-Object { $_.DriverDesc -and $_.DriverDesc -notmatch 'Basic|Virtual|Remote|Parsec|Mirage' } | ForEach-Object { $v = $_.'HardwareInformation.qwMemorySize'; if (-not $v) { $v = $_.'HardwareInformation.MemorySize' }; if ($v -is [byte[]]) { $v = [BitConverter]::ToUInt32($v, 0) }; "$($_.DriverDesc)|$(if ($v) { [math]::Round([double]$v / 1073741824, 1) } else { '' })" }) -join "\`n"; $wmi = (Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Basic|Virtual|Remote|Parsec|Mirage' } | ForEach-Object { $_.Name }) -join ', '; "$c\t$wmi\t$reg"`).then(async (v) => {
        const [cpu = '', wmiGpu = '', regRaw = ''] = v.split('\t');
        let gpu = parseGpuVramOutput(regRaw) || wmiGpu;
        // The video-controller query once came back empty at startup, so the prompt said "graphics
        // unknown" and l2-pc couldn't name the card (2026-10-23). Plug and Play's display list is the
        // second source; if both fail, the result isn't kept (detected again next time).
        if (!gpu) gpu = await ps(`(Get-PnpDevice -Class Display -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.FriendlyName -notmatch 'Basic|Virtual|Remote|Parsec|Mirage' } | ForEach-Object { $_.FriendlyName }) -join ', '`).catch(() => '');
        if (!gpu) info.incomplete = true;
        info.hardware = `${cpu}; graphics ${gpu || 'unknown'}; ${Math.round(os.totalmem() / 1073741824)} GB RAM`;
      }),
      ps('([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)').then((v) => (info.admin = v === 'True')),
      run('wsl.exe', ['-l', '-q'], { windowsHide: true, timeout: 10000, encoding: 'utf16le' }).then(({ stdout }) => (info.wsl = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))).catch(() => {}),
      run('python', ['-m', 'pip', 'list', '--format=freeze'], { windowsHide: true, timeout: 30000 }).then(({ stdout }) => {
        const have = new Set(stdout.split(/\r?\n/).map((l) => l.split('==')[0].toLowerCase()));
        info.python = PY_PACKAGES.filter((p) => have.has(p));
      }).catch(() => {}),
    ];
    await Promise.allSettled(jobs);
  } else {
    await detectPosix(info);
  }
  const candidates = ['Desktop', 'Documents', 'Downloads', 'OneDrive', 'dev', 'source', 'pentest-homelab'];
  info.folders = candidates.filter((f) => fs.existsSync(path.join(os.homedir(), f))).map((f) => path.join(os.homedir(), f));
  info.modelDirs = discoverModelDirs();
  if (!info.incomplete) cached = info; // an incomplete detection is tried again by the next agent
  return info;
}

// Compact text for the system prompt.
export function environmentText(info) {
  if (!info) return '';
  const lines = [
    `- Computer: ${info.os}; user "${info.user}" (${info.admin ? 'administrator' : 'standard user, not elevated: no admin-only actions such as the Security event log, installing services or changing system settings'})`,
    info.hardware ? `- Hardware: ${info.hardware}` : null,
    info.tools.length ? `- Command-line tools available: ${info.tools.join(', ')}` : null,
    info.apps.length ? `- Installed apps: ${info.apps.join(', ')}` : null,
    info.python.length ? `- Python packages: ${info.python.join(', ')}` : null,
    info.wsl.length ? `- WSL distros: ${info.wsl.join(', ')} (run Linux commands with: wsl -d <distro> -- <command>)` : null,
    info.folders.length ? `- User folders: ${info.folders.join(', ')}` : null,
    info.modelDirs?.length ? `- Local AI model folders: ${info.modelDirs.join(', ')}` : null,
  ];
  return lines.filter(Boolean).join('\n');
}
