// The llama-server engine (server/llamacpp.js LlamaServer), offline: how it starts llama-server, fits the
// context into video memory, warms up the vision encoder and changes slots. llama-server is replaced
// by a stand-in on a local port (answers /health, /props and chat), and PowerShell's VRAM counter and
// `--list-devices` by canned readings of this PC's 8 GB RX 6650 XT, so nothing is loaded on the GPU.
// Run: node scripts/llama-engine-test.mjs
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { createRequire, syncBuiltinESMExports } from 'node:module';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` (${String(detail).slice(0, 400)})` : ''}`); if (!ok) failed++; };

process.env.AGENT_STUDIO_LLAMA_SERVER = process.execPath; // any file that exists: it is never run
process.env.AGENT_STUDIO_LLAMA_PORT = '48188'; // not the real engine's port
process.env.AGENT_STUDIO_DRM_DIR = '/nonexistent-drm-for-tests'; // Linux: VRAM comes from the nvidia-smi stand-in
for (const k of ['AGENT_STUDIO_SPEC', 'AGENT_STUDIO_FLASH_ATTN', 'AGENT_STUDIO_UBATCH', 'AGENT_STUDIO_MMPROJ_OFFLOAD', 'AGENT_STUDIO_LOAD_MODE', 'AGENT_STUDIO_CACHE_RAM']) delete process.env[k];
// The real engine/llama.cpp-big (installed 2026-11-12) would otherwise be picked for big models: same stand-in.
process.env.AGENT_STUDIO_BIG_LLAMA_SERVER = process.execPath;

const TOTAL_MIB = 8176; // RX 6650 XT, as llama-server --list-devices prints it
let usedMiB = () => 0; // dedicated VRAM in use for the running stand-in's arguments
let running = null; // { args, server } of the stand-in llama-server
const spawned = []; // every program started: { cmd, args }
const chats = []; // chat requests the stand-in received (the vision warm-up)
const trims = []; // working-set trims asked of PowerShell
let noGpu = false; // --list-devices finds no GPU (a PC without one, WSL)
let ramCtxLimit = 0; // the stand-in fails to load above this context (not enough RAM)
let gpuCrash = false; // the stand-in exits while loading whenever layers go to the GPU (a broken driver)

const fakeProc = () => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); return p; };
const cp = createRequire(import.meta.url)('node:child_process');
const realSpawn = cp.spawn;
cp.spawn = (cmd, args = [], opts = {}) => {
  spawned.push({ cmd, args, opts });
  const p = fakeProc();
  if (args[0] === '--list-devices') {
    setImmediate(() => { p.stdout.emit('data', noGpu ? 'Available devices:\n  (none)\n' : `Available devices:\n  Vulkan0: AMD Radeon RX 6650 XT (${TOTAL_MIB} MiB, 7400 MiB free)\n`); p.emit('close', 0); });
  } else if (cmd === 'powershell.exe' && args.join(' ').includes('EmptyWorkingSet')) {
    trims.push(args.join(' '));
    setImmediate(() => { p.stdout.emit('data', 'True\r\n'); p.emit('close', 0); });
  } else if (cmd === 'powershell.exe') {
    setImmediate(() => { p.stdout.emit('data', running ? String(usedMiB(running.args) * 1048576) : '0'); p.emit('close', 0); });
  } else if (cmd === 'nvidia-smi') { // Linux reads VRAM in use in MiB (no AMD sysfs here: AGENT_STUDIO_DRM_DIR below)
    setImmediate(() => { p.stdout.emit('data', running ? `${usedMiB(running.args)}\n` : '0\n'); p.emit('close', 0); });
  } else { // llama-server itself
    p.pid = 40000 + spawned.length;
    const port = Number(args[args.indexOf('--port') + 1]);
    const arg = (k) => args[args.indexOf(k) + 1];
    if (gpuCrash && arg('-ngl') !== '0') { // the driver takes the engine down mid-load, with no error line
      p.kill = () => {};
      setImmediate(() => { p.stderr.emit('data', 'init: llama threadpool init, n_threads = 8\n'); p.emit('exit', null); p.emit('close', null); });
      return p;
    }
    if (ramCtxLimit && Number(arg('-c')) > ramCtxLimit) { // llama.cpp gives up: the context doesn't fit in RAM
      p.kill = () => {};
      setImmediate(() => { p.stderr.emit('data', 'common_fit_params: failed to fit params to free device memory: was unable to fit model into system memory by reducing context, abort\n'); p.emit('exit', 1); p.emit('close', 1); });
      return p;
    }
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        if (req.url === '/health') return res.end('{"status":"ok"}');
        if (req.url === '/props') return res.end(JSON.stringify({ default_generation_settings: { n_ctx: Number(arg('-c')) / Number(arg('-np')) } }));
        if (req.url === '/v1/chat/completions') { chats.push(JSON.parse(body)); return res.end('{"choices":[{"message":{"content":"OK"}}]}'); }
        res.statusCode = 404; res.end('{}');
      });
    });
    server.listen(port, '127.0.0.1');
    running = { args, server };
    p.kill = () => { server.close(); if (running?.server === server) running = null; setImmediate(() => p.emit('exit', 0)); };
  }
  return p;
};
// The RAM of the PC these readings come from (32 GB), so "bigger than RAM" and batch sizes don't depend on the test machine.
createRequire(import.meta.url)('node:os').totalmem = () => 34308243456;
syncBuiltinESMExports();

const { llamaServer } = await import('../server/llamacpp.js');
const eng = llamaServer;
const arg = (args, k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const llamaRuns = () => spawned.filter((s) => s.cmd === process.execPath && s.args[0] !== '--list-devices');

try {
  // A dense 9B: 32K context overflows the card's 8 GB (minus the 650 MiB kept free), 24K fits.
  const dense = { name: 'Qwen3.5-9B-IQ4_XS', path: 'C:\\models\\Qwen3.5-9B-IQ4_XS.gguf', size: 5.2 * 2 ** 30, contextLength: 262144, blockCount: 32 };
  usedMiB = (args) => 4600 + Number(arg(args, '-c')) / 1024 * 100 + (args.includes('--mmproj') && !args.includes('--no-mmproj-offload') ? 600 : 0);
  const plan = await eng.fit(dense, false);
  check('fit: the largest context that leaves 650 MiB of VRAM free (24K: 32K would use 7,800 of 8,176 MiB)', plan.ctx === 24576 && plan.gpuVision === false && plan.perSlot === 24576, JSON.stringify(plan));
  check('fit: the card\'s size is asked once (llama-server --list-devices), not per try', spawned.filter((s) => s.args[0] === '--list-devices').length === 1);
  const first = llamaRuns()[0].args;
  check('start: speculative decoding from n-grams is on by default', arg(first, '--spec-type') === 'ngram-mod', first.join(' '));
  check('start: flash attention off (5-10x slower prompts on Vulkan/RDNA2), all layers on the GPU, local only', arg(first, '-fa') === 'off' && arg(first, '-ngl') === '99' && arg(first, '--host') === '127.0.0.1', first.join(' '));
  check('start: no vision encoder for a text request', first.includes('--no-mmproj') && !first.includes('--mmproj'));
  check('start: llama-server runs hidden (no console window)', llamaRuns()[0].opts.windowsHide === true);
  await eng.stop();
  check('stop: the engine is gone afterwards', eng.proc === null && running === null);
  const again = await eng.fit(dense, false);
  check('fit: the card\'s size is remembered for the next fit', again.ctx === 24576 && spawned.filter((s) => s.args[0] === '--list-devices').length === 1);
  await eng.stop();

  // Vision: the encoder on the GPU first (2.3 s a screenshot instead of 13.9 s), warmed up with an image
  // before VRAM is measured, since it only allocates its buffers on the first image.
  const vlm = { ...dense, projector: 'C:\\models\\mmproj-Qwen3.5-9B-F16.gguf' };
  chats.length = 0;
  const vplan = await eng.fit(vlm, true);
  check('vision fit: encoder on the GPU at the largest context that still fits (16K)', vplan.ctx === 16384 && vplan.gpuVision === true, JSON.stringify(vplan));
  check('vision fit: each GPU-encoder try is warmed up with one image first', chats.length === 3 && chats.every((c) => c.messages[0].content.some((x) => x.type === 'image_url')), chats.length);
  check('vision warm-up: one token, no thinking (the reasoning budget isn\'t spent on "OK?")', chats.every((c) => c.max_tokens === 1 && c.chat_template_kwargs?.enable_thinking === false), JSON.stringify(chats[0]?.chat_template_kwargs));
  await eng.stop();

  // A mixture-of-experts model bigger than the card: experts of some layers stay in system RAM, and the
  // vision encoder stays on the CPU (VRAM goes to expert layers).
  const moe = { name: 'Qwen3.5-35B-A3B', path: 'C:\\models\\Qwen3.5-35B-A3B.gguf', size: 20 * 2 ** 30, contextLength: 262144, blockCount: 40, moe: true, projector: 'C:\\models\\mmproj-35B.gguf' };
  const perLayer = (moe.size * 0.92) / 40 / 1048576; // ~471 MiB of experts per layer
  usedMiB = (args) => 3000 + (40 - Number(arg(args, '--n-cpu-moe'))) * perLayer;
  spawned.length = 0;
  const mplan = await eng.fitMoe(moe, true);
  const runs = llamaRuns();
  check('moe fit: as many expert layers on the GPU as fit (9 of 40), 32K context', mplan.ctx === 32768 && mplan.cpuMoe === 31 && mplan.gpuVision === false, JSON.stringify(mplan));
  check('moe fit: the first try keeps every layer\'s experts in RAM', arg(runs[0].args, '--n-cpu-moe') === '40', runs[0]?.args.join(' '));
  check('moe fit: the vision encoder stays on the CPU in every try', runs.length === 2 && runs.every((r) => r.args.includes('--mmproj') && r.args.includes('--no-mmproj-offload')), runs.map((r) => r.args.join(' ')).join(' | '));
  check('moe fit: large batches (experts stream from RAM once per batch)', arg(runs[0].args, '-ub') === '2048' && arg(runs[0].args, '-b') === '4096');
  check('moe fit: a model that fits in RAM is still copied in, flash attention off', arg(runs[0].args, '--load-mode') === 'none' && arg(runs[0].args, '-fa') === 'off');
  await eng.stop();

  // A model bigger than RAM (Qwen3.8-Flash-Next 1-bit: three files, 62 GB, on 32 GB + 8 GB VRAM, 2026-11-12):
  // mapped from disk, every expert layer in RAM, no trial loads, flash attention for its sparse attention.
  const huge = { name: 'Qwen3.8-Flash-Next-UD-IQ1_S', path: 'A:\\m\\q\\Qwen3.8-Flash-Next-UD-IQ1_S-00001-of-00003.gguf', size: 66 * 2 ** 30, contextLength: 1048576, blockCount: 48, moe: true, architecture: 'qwen4exp' };
  spawned.length = 0;
  usedMiB = () => 3700;
  const noSpill = { spilledMiB: async () => 300 };
  const hp = await eng.fitBig(huge, noSpill);
  const hr = llamaRuns();
  check('bigger than RAM, expert sizes unknown: loaded once, every expert layer in RAM', hr.length === 1 && hp.cpuMoe === 48, JSON.stringify(hp));
  const ha = hr[0]?.args || [];
  check('bigger than RAM: mapped from disk, not copied into memory', arg(ha, '--load-mode') === 'mmap', ha.join(' '));
  check('bigger than RAM: 512-token batches', arg(ha, '--n-cpu-moe') === '48' && arg(ha, '-ub') === '512' && arg(ha, '-b') === '2048', ha.join(' '));
  // 2026-11-13: the pruned model (20.7 GB resident of 32) read a 6,144-token prompt at 156 tok/s with 2048
  // batches vs 100 with 512; a model that pages its experts keeps 512.
  { const { bigUbatch } = await import('../server/llamacpp.js'); const G = 2 ** 30;
    check('a big model whose resident part fits RAM reads in 2048-token batches', bigUbatch({ size: 49.5 * G, lazyBytes: 28.8 * G }, 32 * G) === '2048');
    check('a big model that pages its experts keeps 512', bigUbatch({ size: 66 * G, lazyBytes: 28.8 * G }, 32 * G) === '512'); }
  check('bigger than RAM: 32K context, the first split file is the one loaded', arg(ha, '-c') === '32768' && arg(ha, '-m') === huge.path);
  check('qwen4exp: flash attention on (its sparse attention needs it on Vulkan)', arg(ha, '-fa') === 'on');
  check('bigger than RAM: thinking capped at 512 tokens per step (it writes ~7 tok/s)', arg(ha, '--reasoning-budget') === '512' && arg(llamaRuns().length ? hr[0].args : [], '--reasoning-budget') === '512');
  if (process.platform === 'win32') check('bigger than RAM: the loaded server\'s working set is emptied (pages it read while loading)', trims.length === 1 && trims[0].includes(`Get-Process -Id ${40000 + 1}`) && eng.trimmed === true, trims.join(' | '));
  await eng.stop();
  // The 320-expert prune (2026-11-12): 21.3 GB of experts over 48 layers (~433 MiB each); the rest of the
  // model holds ~3,700 MiB of the 8,176. Free VRAM (2,976 MiB after the 1,500 MiB big-model margin) takes 7.
  const pruned = { ...huge, name: 'Qwen3.8-Flash-Next-REAP320-UD-IQ1_S', size: 53.8e9, lazyBytes: 28.8e9, expertBytes: 21.3e9 };
  spawned.length = 0;
  usedMiB = (args) => 3700 + (48 - Number(arg(args, '--n-cpu-moe'))) * (21.3e9 / 48 / 1048576);
  const pp = await eng.fitBig(pruned, noSpill);
  const pr = llamaRuns();
  check('bigger than RAM: free VRAM filled with expert layers after one measuring load', pr.length === 2 && arg(pr[0].args, '--n-cpu-moe') === '48' && pp.cpuMoe === 41 && arg(pr[1].args, '--n-cpu-moe') === '41', `${pr.map((r) => arg(r.args, '--n-cpu-moe')).join(',')} ${JSON.stringify(pp)}`);
  await eng.stop();
  spawned.length = 0;
  usedMiB = (args) => (Number(arg(args, '--n-cpu-moe')) < 48 ? 9000 : 3700); // the GPU layers overflowed after all
  const po = await eng.fitBig(pruned, noSpill);
  check('bigger than RAM: an overflowing guess falls back to every expert layer in RAM', po.cpuMoe === 48 && llamaRuns().length === 3, JSON.stringify(po));
  await eng.stop();
  spawned.length = 0;
  usedMiB = (args) => 3700 + (48 - Number(arg(args, '--n-cpu-moe'))) * (21.3e9 / 48 / 1048576);
  const ps = await eng.fitBig(pruned, { spilledMiB: async () => 1414 }); // fits on paper, but spilled once warmed up
  check('bigger than RAM: a spill into shared memory after the warm-up falls back to every expert layer in RAM', ps.cpuMoe === 48 && llamaRuns().length === 3, JSON.stringify(ps));
  await eng.stop();
  // With an MTP draft head (2026-11-12: 11.1 tok/s vs 7.65), 3 tokens ahead, n-gram drafting kept.
  spawned.length = 0;
  usedMiB = () => 3700;
  await eng.fitBig({ ...huge, draft: 'D:\\m\\mtp-Qwen3.8-Flash-Next-Q4_K_M.gguf' }, noSpill);
  const da = llamaRuns()[0]?.args || [];
  check('a model with a draft head drafts with it 3 tokens ahead, n-gram drafting kept', arg(da, '--spec-type') === 'draft-mtp,ngram-mod' && arg(da, '-md') === 'D:\\m\\mtp-Qwen3.8-Flash-Next-Q4_K_M.gguf' && arg(da, '--spec-draft-n-max') === '3', da.join(' '));
  check('the draft head keeps its experts in RAM (the whole head on the GPU spilled 1.9 GB)', da.includes('--cpu-moe-draft'));
  await eng.stop();
  // 2026-11-12: with the draft head the model spilled into shared memory and a real prompt crawled.
  spawned.length = 0;
  const nd = await eng.fitBig({ ...huge, draft: 'D:\\m\\mtp-Qwen3.8-Flash-Next-Q4_K_M.gguf' }, { spilledMiB: async () => (llamaRuns().at(-1)?.args.includes('-md') ? 1948 : 800) });
  const ndRuns = llamaRuns();
  check('a draft head that makes the model spill is dropped after the warm-up, and the choice is kept', ndRuns.length === 2 && ndRuns[0].args.includes('-md') && !ndRuns[1].args.includes('-md') && nd.noDraft === true, `${ndRuns.length} ${JSON.stringify(nd)}`);
  check('a model without one keeps n-gram drafting only', arg(ha, '--spec-type') === 'ngram-mod' && !ha.includes('-md'));
  await eng.stop();
  // A separate engine build for models bigger than RAM (one with the Vulkan top-k mask, PR #31544).
  const bigBin = new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'); // any existing file: never run
  process.env.AGENT_STUDIO_BIG_LLAMA_SERVER = bigBin;
  spawned.length = 0;
  await eng.fitBig(huge, noSpill);
  const viaBig = spawned.filter((s) => s.args.includes('-m')).at(-1)?.cmd;
  await eng.stop();
  spawned.length = 0;
  await eng.spawn({ name: 'Qwen3.5-9B', path: 'C:\\m\\9b.gguf', size: 5e9, blockCount: 32 }, { ctx: 8192, vision: false });
  const viaMain = spawned.filter((s) => s.args.includes('-m')).at(-1)?.cmd;
  await eng.stop();
  process.env.AGENT_STUDIO_BIG_LLAMA_SERVER = process.execPath;
  check('a bigger-than-RAM model runs on the separate big-model engine when there is one; others keep the main engine', viaBig === bigBin && viaMain === process.execPath, `${viaBig} | ${viaMain}`);
  // Gaming mode (2026-11-14): while a game runs, the model loads CPU-only and leaves the graphics card alone.
  {
    process.env.AGENT_STUDIO_FORCE_GAMING = '1';
    spawned.length = 0;
    await eng.load({ name: 'Qwen3.5-9B', path: 'C:\\m\\9b.gguf', size: 5e9, blockCount: 32 }, false);
    const ga = llamaRuns().at(-1)?.args || [];
    const keyKept = eng.key === 'Qwen3.5-9B|0' && eng.cpuOnly === true;
    await eng.stop();
    delete process.env.AGENT_STUDIO_FORCE_GAMING;
    check('gaming mode: the model loads CPU-only (-ngl 0), once, with no expert-layer or draft flags, thinking capped at 512', arg(ga, '--reasoning-budget') === '512' && arg(ga, '-ngl') === '0' && !ga.includes('--n-cpu-moe') && !ga.includes('-md') && llamaRuns().length === 1, ga.join(' '));
    check('gaming mode: the agent\'s model key is kept, so agents are served without reloading', keyKept, `${eng.key} ${eng.cpuOnly}`);
    const { gamingModelName } = await import('../server/llamacpp.js');
    const fs = (await import('node:fs')).default, os = (await import('node:os')).default, path = (await import('node:path')).default;
    const sf = path.join(os.tmpdir(), `gm-${Date.now()}.json`); fs.writeFileSync(sf, JSON.stringify({ gamingModel: 'Qwen3.6-35B-A3B-UD-IQ3_S' }));
    check('gaming mode: the model to use comes from settings "gamingModel"', gamingModelName(sf) === 'Qwen3.6-35B-A3B-UD-IQ3_S' && gamingModelName(sf + '.none') === '');
    fs.rmSync(sf, { force: true });
  }
  const { biggerThanRam, flashAttn, splitPart, gpuExpertLayers, residentSize, draftHead } = await import('../server/llamacpp.js');
  const dir = ['Qwen3.8-Flash-Next-REAP256-UD-IQ1_S-00001-of-00003.gguf', 'mtp-Qwen3.8-Flash-Next-Q4_K_M.gguf', 'mtp-Qwen3.8-Flash-Next-shared-Q4_K_M.gguf', 'Qwen3.5-9B-IQ4_XS.gguf'];
  check('draft head: the self-contained head of the same family, never a "shared" one or another family', draftHead('Qwen3.8-Flash-Next-REAP256-UD-IQ1_S', dir) === 'mtp-Qwen3.8-Flash-Next-Q4_K_M.gguf' && draftHead('Qwen3.5-9B-IQ4_XS', dir) === null && draftHead('Qwen3.8-Flash-Next-UD-IQ1_S', ['mtp-Qwen3.8-Flash-Next-shared-Q8_0.gguf']) === null);
  check('bigger than RAM means over 0.65 of it (22 GB of 32 GB): the 35B MoE and Gemma 26B are not', biggerThanRam({ size: 25 * 2 ** 30 }, 32 * 2 ** 30) && !biggerThanRam({ size: 16.8e9 }, 32 * 2 ** 30) && !biggerThanRam({ size: 14.4e9 }, 32 * 2 ** 30));
  check('a table read from disk on demand does not count as resident, but needs the file mapped', Math.abs(residentSize(pruned) - 25e9) < 1e6 && biggerThanRam(pruned, 32 * 2 ** 30) && biggerThanRam({ size: 30e9, lazyBytes: 28.8e9 }, 32 * 2 ** 30) && biggerThanRam({ size: 23e9 }, 32 * 2 ** 30) && !biggerThanRam({ size: 20 * 2 ** 30 }, 32 * 2 ** 30) && !biggerThanRam({ size: 17.3e9 }, 32 * 2 ** 30));
  check('GPU expert layers: none when sizes or VRAM readings are unknown, never more than the layers', gpuExpertLayers(huge, { totalMiB: 8176, usedMiB: 3700 }) === 0 && gpuExpertLayers(pruned, { totalMiB: null, usedMiB: 3700 }) === 0 && gpuExpertLayers({ ...pruned, expertBytes: 1e6 }, { totalMiB: 8176, usedMiB: 0 }) === 48);
  check('flash attention: off for other architectures, the setting still overrides', flashAttn({ architecture: 'gemma4' }, undefined) === 'off' && flashAttn({ architecture: 'qwen35moe' }, undefined) === 'off' && flashAttn({ architecture: 'qwen4exp' }, 'off') === 'off');
  check('split files: first part names the model, later parts are recognised', JSON.stringify(splitPart('Qwen3.8-Flash-Next-UD-IQ1_S-00001-of-00003.gguf')) === JSON.stringify({ name: 'Qwen3.8-Flash-Next-UD-IQ1_S', index: 1, count: 3 }) && splitPart('x-00003-of-00003.gguf').index === 3 && splitPart('Qwen3.5-9B-Q4_K_M.gguf') === null && splitPart('model-1-of-3.gguf') === null);

  // Changing the number of slots restarts an idle engine (it applies on the next load), never one that
  // is answering a request.
  const stops = [];
  eng.stop = async () => { stops.push(eng.active); };
  eng.proc = { kill() {} };
  eng.active = 1;
  eng.setSlots(2);
  check('slots: busy engine keeps running', stops.length === 0 && eng.slots === 2);
  eng.active = 0;
  eng.setSlots(3);
  check('slots: idle engine is restarted', stops.join() === '0' && eng.slots === 3);
  eng.setSlots(9);
  check('slots: at most 4', eng.slots === 4);
  delete eng.stop;
  eng.proc = null;
  // No GPU (a PC without one, WSL; 2026-12-04): CPU only (-ngl 0), stepping down until the context fits in RAM.
  {
    noGpu = true; ramCtxLimit = 8192;
    const { llamaServer: cpuEng } = await import('../server/llamacpp.js?nogpu'); // fresh module: no remembered card size
    const before = spawned.length;
    const cplan = await cpuEng.fit(dense, false);
    const runs = spawned.slice(before).filter((s) => s.cmd === process.execPath && s.args[0] !== '--list-devices');
    check('no GPU: runs on the CPU (-ngl 0, every device hidden) at the largest context that fits in RAM, remembered as CPU', cplan.ctx === 8192 && cplan.cpuOnly === true && runs.length > 1 && runs.every((s) => arg(s.args, '-ngl') === '0' && arg(s.args, '--device') === 'none'), JSON.stringify({ ctx: cplan.ctx, tries: runs.map((s) => arg(s.args, '-c')) }));
    await cpuEng.stop().catch(() => {});
    noGpu = false; ramCtxLimit = 0;
  }
  // The engine's "request exceeds the available context" 400 becomes advice, with the numbers (2026-12-04, Debian 4 GB).
  {
    const { engineErrorMessage } = await import('../server/llamacpp.js?errors');
    const m = engineErrorMessage(400, '{"error":{"code":400,"message":"request (8394 tokens) exceeds the available context size (8192 tokens), try increasing it","type":"exceed_context_size_error","n_prompt_tokens":8394,"n_ctx":8192}}');
    check('context overflow: plain advice with both numbers', /8394 tokens for 8192/.test(m) && /16K/.test(m) && !/llama-server error/.test(m), m);
    check('other engine errors keep the status and body', engineErrorMessage(500, 'boom') === 'llama-server error 500: boom');
  }
  // A GPU that is listed but crashes the engine at every size with no memory error (Mesa's Dozen under WSL,
  // 2026-12-04): after the GPU sizes, the CPU (-ngl 0) from the largest context; never "could not load".
  {
    gpuCrash = true;
    const { llamaServer: crashEng } = await import('../server/llamacpp.js?gpucrash');
    const before = spawned.length;
    const kplan = await crashEng.fit(dense, false);
    const runs = spawned.slice(before).filter((s) => s.cmd === process.execPath && s.args[0] !== '--list-devices');
    const gpuRuns = runs.filter((s) => arg(s.args, '-ngl') !== '0'), cpuRuns = runs.filter((s) => arg(s.args, '-ngl') === '0');
    check('GPU crashes the engine: falls back to the CPU at the largest context, after trying the GPU',
      kplan.cpuOnly === true && cpuRuns.length === 1 && arg(cpuRuns[0].args, '--device') === 'none' && gpuRuns.every((s) => !s.args.includes('--device')) && gpuRuns.length > 1 && runs.at(-1) === cpuRuns[0] && Number(arg(cpuRuns[0].args, '-c')) === Math.max(...gpuRuns.map((s) => Number(arg(s.args, '-c')))),
      JSON.stringify({ plan: kplan.cpuOnly, tries: runs.map((s) => `${arg(s.args, '-c')}/${arg(s.args, '-ngl')}`) }));
    await crashEng.stop().catch(() => {});
    gpuCrash = false;
  }
  // Device signatures ignore volatile free VRAM and invalidate stale cpuOnly/GPU fit-cache plans when hardware or driver changes.
  {
    const { deviceSignature, fitCacheValid } = await import('../server/llamacpp.js?fitcache');
    const rxSig = deviceSignature('Available devices:\n  Vulkan0: AMD Radeon RX 6650 XT (8176 MiB, 7400 MiB free)\n');
    const rxLessFree = deviceSignature('Available devices:\n  Vulkan0: AMD Radeon RX 6650 XT (8176 MiB, 5100 MiB free)\n');
    const dozenSig = deviceSignature('Available devices:\n  Vulkan0: Microsoft Direct3D12 (Dozen) (4096 MiB, 4096 MiB free)\n');
    const noneSig = deviceSignature('Available devices:\n  (none)\n');
    check('deviceSignature: strips volatile free VRAM and maps empty/none to "none"',
      rxSig === 'Vulkan0: AMD Radeon RX 6650 XT (8176 MiB)' && rxSig === rxLessFree && noneSig === 'none' && deviceSignature('') === 'none', rxSig);
    check('fitCacheValid: keeps valid GPU/legacy entries and auto-recovers cpuOnly when GPU or driver changes',
      fitCacheValid({ ctx: 24576, gpuVision: false }, { device: rxSig })
      && fitCacheValid({ ctx: 16384, gpuVision: false, cpuOnly: true }, { device: 'none' })
      && !fitCacheValid({ ctx: 16384, gpuVision: false, cpuOnly: true }, { device: rxSig })
      && fitCacheValid({ ctx: 16384, gpuVision: false, cpuOnly: true, device: dozenSig }, { device: dozenSig })
      && !fitCacheValid({ ctx: 16384, gpuVision: false, cpuOnly: true, device: dozenSig }, { device: rxSig })
      && !fitCacheValid({ ctx: 24576, gpuVision: false, device: rxSig }, { device: 'none' }));
  }
} finally {
  cp.spawn = realSpawn;
  syncBuiltinESMExports();
  running?.server.close();
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
