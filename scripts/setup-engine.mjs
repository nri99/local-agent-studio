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

// Unzipping on Windows (2026-12-07, found testing the one-line installer). Expand-Archive in powershell.exe failed
// when setup ran from PowerShell 7: the child inherited PS7's PSModulePath, loaded PS7's Archive module ("Cannot find
// an overload for ExtractToDirectory"), and setup still said "Installed" with engine/ empty. Windows 10+ ships bsdtar,
// which reads zips; it's called by full path because Git's GNU tar on PATH can't. Without it, powershell.exe runs
// with PSModulePath removed so it loads its own modules.
export function zipExtractCommand(archive, dest, env = process.env, exists = fs.existsSync) {
  const tar = path.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', 'tar.exe');
  if (exists(tar)) return { file: tar, args: ['-xf', archive, '-C', dest], env };
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => k.toLowerCase() !== 'psmodulepath'));
  return { file: 'powershell.exe', args: ['-NoProfile', '-Command', `Expand-Archive -LiteralPath ${psQuote(archive)} -DestinationPath ${psQuote(dest)} -Force`], env: clean };
}

// A model to start with (2026-12-07). A new user had to find a GGUF and download it by hand before anything worked.
// `node scripts/setup-engine.mjs --model 8b|small|none` picks one (the one-line installers pass it); in a terminal setup asks.
export const STARTER_MODELS = {
  '8b': { file: 'Qwen3-8B-Q4_K_M.gguf', url: 'https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf', size: '5 GB', fits: 'a graphics card with 8 GB or more' },
  small: { file: 'Qwen3-1.7B-Q8_0.gguf', url: 'https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q8_0.gguf', size: '2 GB', fits: 'no graphics card or a smaller one (runs on the CPU)' },
};

/** The --model choice from the command line: '8b', 'small', 'none', or '' when not given. Throws on an unknown one. */
export function modelArg(argv = []) {
  let v = '';
  argv.forEach((a, i) => {
    if (a === '--model') v = String(argv[i + 1] ?? '');
    else if (a.startsWith('--model=')) v = a.slice(8);
  });
  v = v.trim().toLowerCase();
  if (!v) return '';
  if (['none', 'no', 'n', 'skip'].includes(v)) return 'none';
  if (['1', '8b', 'gpu'].includes(v)) return '8b';
  if (['2', 'small', 'cpu', '1.7b'].includes(v)) return 'small';
  throw new Error(`Unknown --model "${v}": use 8b, small or none.`);
}

/** Streams a starter model into dir via a .part file, so a broken download never looks like a model. Returns the path. */
export async function downloadModel(key, dir, { fetchImpl = fetch, log = console.log } = {}) {
  const m = STARTER_MODELS[key];
  if (!m) throw new Error(`Unknown model "${key}".`);
  const dest = path.join(dir, m.file);
  if (fs.existsSync(dest)) { log(`${m.file} is already in ${dir}.`); return dest; }
  const res = await fetchImpl(m.url, { headers: { 'user-agent': 'ruvo' } });
  if (!res.ok || !res.body) throw new Error(`Failed to download ${m.file} (HTTP ${res.status}).`);
  const total = Number(res.headers.get('content-length')) || 0;
  fs.mkdirSync(dir, { recursive: true });
  const part = `${dest}.part`;
  const out = fs.createWriteStream(part);
  let got = 0, shown = -1;
  try {
    for await (const chunk of res.body) {
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => { out.once('drain', r); });
      const pct = total ? Math.floor((got / total) * 20) * 5 : -1;
      if (pct > shown) { shown = pct; log(`  ${m.file}: ${pct}% of ${(total / 1e9).toFixed(1)} GB`); }
    }
    await new Promise((resolve, reject) => { out.end((e) => (e ? reject(e) : resolve())); });
    if (total && got !== total) throw new Error(`The download of ${m.file} stopped early (${got} of ${total} bytes). Run setup again.`);
  } catch (e) {
    out.destroy();
    fs.rmSync(part, { force: true });
    throw e;
  }
  fs.renameSync(part, dest);
  return dest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const wantedModel = modelArg(process.argv.slice(2));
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
    const cmd = zipExtractCommand(archive, DEST);
    execFileSync(cmd.file, cmd.args, { stdio: 'inherit', env: cmd.env });
    if (!fs.existsSync(path.join(DEST, 'llama-server.exe'))) throw new Error(`llama-server.exe is missing after unpacking ${asset.name} into ${DEST}. Run npm run setup-engine again.`);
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
  if (!fs.readdirSync(MODELS).some((f) => f.endsWith('.gguf'))) {
    let choice = wantedModel;
    if (!choice && process.stdin.isTTY) {
      const { createInterface } = await import('node:readline/promises');
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      console.log('\nNo model yet. Download one to start with?');
      console.log(`  1) Qwen3 8B, ${STARTER_MODELS['8b'].size}: for ${STARTER_MODELS['8b'].fits}`);
      console.log(`  2) Qwen3 1.7B, ${STARTER_MODELS.small.size}: for ${STARTER_MODELS.small.fits}`);
      console.log('  n) Not now');
      const a = (await rl.question('Choice [1]: ')).trim();
      rl.close();
      try { choice = modelArg(['--model', a || '1']); } catch { choice = 'none'; }
    }
    if (choice && choice !== 'none') {
      console.log(`\nDownloading ${STARTER_MODELS[choice].file} (${STARTER_MODELS[choice].size}) into ${MODELS}…`);
      await downloadModel(choice, MODELS);
      console.log('Model ready. Start Ruvo with start.bat (Windows) or ./start.sh (Linux).');
    } else {
      console.log(`\nNext: put a GGUF model in ${MODELS} (or run node scripts/setup-engine.mjs --model 8b), then start Ruvo.`);
    }
  }
}
