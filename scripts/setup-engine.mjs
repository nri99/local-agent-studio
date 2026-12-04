// Downloads the latest llama.cpp Windows Vulkan build into ./engine/llama.cpp.
// Usage: npm run setup-engine
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = path.join(ROOT, 'engine', 'llama.cpp');

if (process.platform !== 'win32') {
  console.log('Automatic setup is Windows-only. Install llama.cpp yourself and set AGENT_STUDIO_LLAMA_SERVER to llama-server.');
  process.exit(0);
}

const headers = { 'user-agent': 'agent-studio' };
const releases = await (await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10', { headers })).json();
const release = releases.find((r) => r.assets.some((a) => /bin-win-vulkan-x64\.zip$/.test(a.name)));
if (!release) throw new Error('No Windows Vulkan build found in recent llama.cpp releases.');
const asset = release.assets.find((a) => /bin-win-vulkan-x64\.zip$/.test(a.name));
console.log(`Downloading ${asset.name} (${(asset.size / 1e6).toFixed(0)} MB)…`);

const zip = path.join(ROOT, 'engine', asset.name);
fs.mkdirSync(path.dirname(zip), { recursive: true });
fs.writeFileSync(zip, Buffer.from(await (await fetch(asset.browser_download_url, { headers })).arrayBuffer()));
fs.rmSync(DEST, { recursive: true, force: true });
fs.mkdirSync(DEST, { recursive: true });
execFileSync('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${DEST}' -Force`], { stdio: 'inherit' });
fs.rmSync(zip);
// Context sizes were fitted with the old build; re-measure with the new one.
fs.rmSync(path.join(ROOT, 'data', 'fit-cache.json'), { force: true });
console.log(`Installed llama.cpp ${release.tag_name} to ${DEST}`);
