// Downloads the latest llama.cpp Vulkan build into ./engine/llama.cpp: the Windows zip, or on Linux
// (2026-12-04) the Ubuntu tarball for x64 or arm64. Vulkan runs on AMD, NVIDIA and Intel GPUs.
// Usage: npm run setup-engine
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = path.join(ROOT, 'engine', 'llama.cpp');
const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
const PATTERN = process.platform === 'win32' ? new RegExp(`bin-win-vulkan-${arch}\\.zip$`)
  : process.platform === 'linux' ? new RegExp(`bin-ubuntu-vulkan-${arch}\\.tar\\.gz$`) : null;

export function githubHeaders(env = process.env) {
  const token = env.GITHUB_TOKEN || env.GH_TOKEN;
  return { 'user-agent': 'ruvo', ...(token ? { authorization: `Bearer ${token}` } : {}) };
}

export const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;

export async function fetchLlamaAsset(pattern, { fetchImpl = fetch, env = process.env } = {}) {
  const res = await fetchImpl('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10', { headers: githubHeaders(env) });
  const text = await res.text();
  if (!res.ok) {
    let msg = '';
    try { msg = JSON.parse(text)?.message || ''; } catch { /* non-JSON body */ }
    if (res.status === 403 || res.status === 429 || /rate limit/i.test(`${msg} ${text}`)) {
      throw new Error(`GitHub API rate limit reached while looking up llama.cpp (${res.status}${msg ? `: ${msg}` : ''}). Wait a few minutes or set GITHUB_TOKEN, then re-run npm run setup-engine.`);
    }
    throw new Error(`Could not list llama.cpp releases from GitHub (HTTP ${res.status}${msg ? `: ${msg}` : ''}).`);
  }
  let releases;
  try { releases = JSON.parse(text); } catch { throw new Error('GitHub returned invalid JSON while listing llama.cpp releases.'); }
  if (!Array.isArray(releases)) throw new Error('GitHub returned an unexpected response while listing llama.cpp releases.');
  const release = releases.find((r) => r.assets?.some((a) => pattern.test(a.name)));
  if (!release) throw new Error(`No ${pattern.source} build found in recent llama.cpp releases.`);
  const asset = release.assets.find((a) => pattern.test(a.name));
  return { release, asset };
}

export async function downloadArchive(url, dest, { fetchImpl = fetch, env = process.env } = {}) {
  const res = await fetchImpl(url, { headers: githubHeaders(env) });
  if (!res.ok) throw new Error(`Failed to download ${url} (HTTP ${res.status}).`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (!PATTERN) {
    console.log('Automatic setup covers Windows and Linux. Install llama.cpp yourself (e.g. `brew install llama.cpp`) and set AGENT_STUDIO_LLAMA_SERVER to llama-server.');
    process.exit(0);
  }

  const { release, asset } = await fetchLlamaAsset(PATTERN);
  console.log(`Downloading ${asset.name} (${(asset.size / 1e6).toFixed(0)} MB)…`);

  const archive = path.join(ROOT, 'engine', asset.name);
  await downloadArchive(asset.browser_download_url, archive);
  fs.rmSync(DEST, { recursive: true, force: true });
  if (process.platform === 'win32') {
    fs.mkdirSync(DEST, { recursive: true });
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath ${psQuote(archive)} -DestinationPath ${psQuote(DEST)} -Force`], { stdio: 'inherit' });
  } else {
    // The tarball keeps llama-server and its shared libraries in a subfolder: move that folder into place.
    const tmp = path.join(ROOT, 'engine', '.unpack');
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    execFileSync('tar', ['-xzf', archive, '-C', tmp], { stdio: 'inherit' });
    const find = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isFile() && e.name === 'llama-server') return dir;
        if (e.isDirectory()) { const hit = find(p); if (hit) return hit; }
      }
      return null;
    };
    const bin = find(tmp);
    if (!bin) throw new Error('llama-server not found in the download.');
    fs.renameSync(bin, DEST);
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.chmodSync(path.join(DEST, 'llama-server'), 0o755);
  }
  fs.rmSync(archive);
  // Context sizes were fitted with the old build; re-measure with the new one.
  fs.rmSync(path.join(ROOT, 'data', 'fit-cache.json'), { force: true });
  console.log(`Installed llama.cpp ${release.tag_name} to ${DEST}`);

  // Linux: a minimal install (a server, a fresh Debian or Fedora) lacks libraries the engine and Chromium load at
  // start, and then they fail later with a bare "cannot open shared object file". Say what to install now.
  if (process.platform === 'linux') {
    const { lddMissing, linuxLibHint } = await import('../server/environment.js');
    const ldd = (file) => { try { return execFileSync('ldd', [file], { encoding: 'utf8' }); } catch (e) { return String(e.stdout || ''); } };
    let osRelease = '';
    try { osRelease = fs.readFileSync('/etc/os-release', 'utf8'); } catch { /* unknown distro: generic advice */ }
    const engineFiles = fs.readdirSync(DEST).filter((f) => f === 'llama-server' || f.endsWith('.so')).map((f) => path.join(DEST, f));
    const hints = [linuxLibHint('engine', [...new Set(engineFiles.flatMap((f) => lddMissing(ldd(f))))], osRelease)];
    try {
      const { chromium } = await import('playwright');
      if (fs.existsSync(chromium.executablePath())) hints.push(linuxLibHint('browser', lddMissing(ldd(chromium.executablePath())), osRelease));
    } catch { /* Playwright not installed yet: npm install comes first */ }
    const todo = hints.filter(Boolean);
    console.log(todo.length ? `\n${todo.join('\n\n')}` : 'System libraries for the engine and the browser: all present.');
  }

  // A fresh clone has no models/ folder (it's git-ignored), and `curl -o models/x.gguf` fails without it (found
  // following the README as a new user on Debian). Make it and say what goes there.
  const MODELS = path.join(ROOT, 'models');
  fs.mkdirSync(MODELS, { recursive: true });
  if (!fs.readdirSync(MODELS).some((f) => f.endsWith('.gguf'))) console.log(`\nNext: put a GGUF model in ${MODELS} (the README names one), then start Ruvo.`);
}
