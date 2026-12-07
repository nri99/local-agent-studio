// Tests for scripts/setup-engine.mjs in Ruvo, offline: GitHub release lookup errors (rate limits, bad HTTP status,
// unexpected JSON), token headers, archive download error handling, and PowerShell path quoting.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { githubHeaders, psQuote, fetchLlamaAsset, downloadArchive, downloadModel, modelArg, STARTER_MODELS, zipExtractCommand } from './setup-engine.mjs';

let failed = 0;
const check = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
};
const checkAsync = async (name, fn) => {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
};

check('githubHeaders: default user-agent without auth, adds Bearer for GITHUB_TOKEN or GH_TOKEN', () => {
  assert.deepEqual(githubHeaders({}), { 'user-agent': 'ruvo' });
  assert.deepEqual(githubHeaders({ GITHUB_TOKEN: 'tok1' }), { 'user-agent': 'ruvo', authorization: 'Bearer tok1' });
  assert.deepEqual(githubHeaders({ GH_TOKEN: 'tok2' }), { 'user-agent': 'ruvo', authorization: 'Bearer tok2' });
});

check('psQuote: escapes single quotes cleanly for PowerShell -LiteralPath', () => {
  assert.equal(psQuote('C:\\tools\\llama.zip'), "'C:\\tools\\llama.zip'");
  assert.equal(psQuote("C:\\Users\\O'Connor\\ruvo\\engine\\a'b.zip"), "'C:\\Users\\O''Connor\\ruvo\\engine\\a''b.zip'");
});

await checkAsync('fetchLlamaAsset: returns matching release and asset', async () => {
  let seenHeaders;
  const fetchImpl = async (_url, opts) => {
    seenHeaders = opts.headers;
    return new Response(JSON.stringify([
      { tag_name: 'b999', assets: [{ name: 'llama-b999-bin-win-vulkan-x64.zip', browser_download_url: 'https://example.invalid/a.zip', size: 1234 }] },
    ]), { status: 200 });
  };
  const { release, asset } = await fetchLlamaAsset(/bin-win-vulkan-x64\.zip$/, { fetchImpl, env: { GITHUB_TOKEN: 't' } });
  assert.equal(release.tag_name, 'b999');
  assert.equal(asset.name, 'llama-b999-bin-win-vulkan-x64.zip');
  assert.equal(seenHeaders.authorization, 'Bearer t');
});

await checkAsync('fetchLlamaAsset: 403 rate-limit JSON throws actionable rate-limit message', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ message: 'API rate limit exceeded for 1.2.3.4.' }), { status: 403 });
  await assert.rejects(
    () => fetchLlamaAsset(/bin-win-vulkan-x64\.zip$/, { fetchImpl, env: {} }),
    /rate limit.*GITHUB_TOKEN/i,
  );
});

await checkAsync('fetchLlamaAsset: 500 error includes HTTP status instead of crashing on releases.find', async () => {
  const fetchImpl = async () => new Response('Bad Gateway', { status: 502 });
  await assert.rejects(
    () => fetchLlamaAsset(/bin-win-vulkan-x64\.zip$/, { fetchImpl, env: {} }),
    /HTTP 502/,
  );
});

await checkAsync('fetchLlamaAsset: non-array 200 JSON throws unexpected response error', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ message: 'weird' }), { status: 200 });
  await assert.rejects(
    () => fetchLlamaAsset(/bin-win-vulkan-x64\.zip$/, { fetchImpl, env: {} }),
    /unexpected response/,
  );
});

await checkAsync('fetchLlamaAsset: throws clear error when no matching build exists', async () => {
  const fetchImpl = async () => new Response(JSON.stringify([{ tag_name: 'b1', assets: [{ name: 'other.zip' }] }]), { status: 200 });
  await assert.rejects(
    () => fetchLlamaAsset(/bin-win-vulkan-x64\.zip$/, { fetchImpl, env: {} }),
    /No .* build found/,
  );
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-engine-test-'));
try {
  await checkAsync('downloadArchive: writes archive on 200 and throws without writing on 404', async () => {
    const good = path.join(tmp, 'sub', 'good.zip');
    await downloadArchive('https://example.invalid/good.zip', good, {
      fetchImpl: async () => new Response('zip-bytes', { status: 200 }),
      env: {},
    });
    assert.equal(fs.readFileSync(good, 'utf8'), 'zip-bytes');

    const bad = path.join(tmp, 'sub', 'bad.zip');
    await assert.rejects(
      () => downloadArchive('https://example.invalid/bad.zip', bad, { fetchImpl: async () => new Response('missing', { status: 404 }), env: {} }),
      /HTTP 404/,
    );
    assert.equal(fs.existsSync(bad), false);
  });
  // Starter model (2026-12-07): setup downloads one so a new user can start without hunting for a GGUF.
  const body = (parts) => new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
  await checkAsync('downloadModel: streams the whole file into models/ under its real name, no .part left', async () => {
    const dir = path.join(tmp, 'models');
    let url = '';
    const logs = [];
    const p = await downloadModel('small', dir, {
      fetchImpl: async (u) => { url = u; return new Response(body(['abc', 'defg', 'hij']), { status: 200, headers: { 'content-length': '10' } }); },
      log: (s) => logs.push(s),
    });
    assert.equal(p, path.join(dir, 'Qwen3-1.7B-Q8_0.gguf'));
    assert.equal(fs.readFileSync(p, 'utf8'), 'abcdefghij');
    assert.equal(url, STARTER_MODELS.small.url);
    assert.deepEqual(fs.readdirSync(dir), ['Qwen3-1.7B-Q8_0.gguf']);
    assert.ok(logs.some((l) => /100%/.test(l)), logs.join('|'));
  });
  await checkAsync('downloadModel: a download cut short leaves no model file (it would look like a broken model)', async () => {
    const dir = path.join(tmp, 'models-short');
    await assert.rejects(
      () => downloadModel('8b', dir, { fetchImpl: async () => new Response(body(['abc']), { status: 200, headers: { 'content-length': '10' } }), log: () => {} }),
      /stopped early/,
    );
    assert.deepEqual(fs.readdirSync(dir), []);
  });
  await checkAsync('downloadModel: HTTP error writes nothing; an existing model is kept, not downloaded again', async () => {
    const dir = path.join(tmp, 'models-err');
    await assert.rejects(() => downloadModel('8b', dir, { fetchImpl: async () => new Response('no', { status: 404 }), log: () => {} }), /HTTP 404/);
    assert.equal(fs.existsSync(path.join(dir, 'Qwen3-8B-Q4_K_M.gguf')), false);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'Qwen3-8B-Q4_K_M.gguf'), 'mine');
    let called = false;
    await downloadModel('8b', dir, { fetchImpl: async () => { called = true; return new Response('x'); }, log: () => {} });
    assert.equal(called, false);
    assert.equal(fs.readFileSync(path.join(dir, 'Qwen3-8B-Q4_K_M.gguf'), 'utf8'), 'mine');
  });
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

check('modelArg: --model 8b / --model=small / none, nothing when absent, error on an unknown name', () => {
  assert.equal(modelArg([]), '');
  assert.equal(modelArg(['--model', '8b']), '8b');
  assert.equal(modelArg(['--model=small']), 'small');
  assert.equal(modelArg(['--model', 'CPU']), 'small');
  assert.equal(modelArg(['--model', '1']), '8b');
  assert.equal(modelArg(['--model', 'none']), 'none');
  assert.equal(modelArg(['--model', 'n']), 'none');
  assert.throws(() => modelArg(['--model', '70b']), /Unknown --model/);
});
check('zipExtractCommand: Windows tar.exe by full path when present; else powershell.exe without PS7\'s PSModulePath', () => {
  const env = { SystemRoot: 'C:\\Windows', PSModulePath: 'C:\\program files\\powershell\\7\\Modules', PATH: 'x' };
  const tarCmd = zipExtractCommand('C:\\r\\a.zip', 'C:\\r\\out', env, (p) => p === path.join('C:\\Windows', 'System32', 'tar.exe'));
  assert.equal(tarCmd.file, path.join('C:\\Windows', 'System32', 'tar.exe'));
  assert.deepEqual(tarCmd.args, ['-xf', 'C:\\r\\a.zip', '-C', 'C:\\r\\out']);
  const ps = zipExtractCommand('C:\\r\\a.zip', 'C:\\r\\out', { ...env, psmodulepath: 'lower' }, () => false);
  assert.equal(ps.file, 'powershell.exe');
  assert.ok(!Object.keys(ps.env).some((k) => k.toLowerCase() === 'psmodulepath'), JSON.stringify(ps.env));
  assert.equal(ps.env.PATH, 'x');
  assert.match(ps.args.at(-1), /Expand-Archive -LiteralPath 'C:\\r\\a\.zip' -DestinationPath 'C:\\r\\out'/);
});
check('STARTER_MODELS: both are Qwen3 GGUFs from Hugging Face whose file name matches the URL', () => {
  for (const m of Object.values(STARTER_MODELS)) {
    assert.match(m.file, /^Qwen3-.*\.gguf$/);
    assert.ok(m.url.startsWith('https://huggingface.co/Qwen/') && m.url.endsWith(`/${m.file}`), m.url);
  }
});

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
