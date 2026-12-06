// Tests for scripts/setup-engine.mjs in Ruvo, offline: GitHub release lookup errors (rate limits, bad HTTP status,
// unexpected JSON), token headers, archive download error handling, and PowerShell path quoting.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { githubHeaders, psQuote, fetchLlamaAsset, downloadArchive } from './setup-engine.mjs';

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
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
