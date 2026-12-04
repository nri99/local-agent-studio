# Tuned settings: what is fastest and smartest on this PC, and how it was measured

The settings themselves live in `data/settings.json` (local, not in git: it also holds personal settings). This file
records the **best values, what each one is worth, and how to re-measure** them, so they survive a lost settings file,
a new model or new hardware. Update it whenever a setting changes; keep the numbers honest (what was measured, on what).

Hardware: Ryzen 7 3700X, 32 GB RAM, Radeon RX 6650 XT 8 GB (Vulkan), llama.cpp build 12098 (`engine/llama.cpp-big`).

## Models and roles (`tiers`, `reviewModel`, `gamingModel`)

| Setting | Value | Why |
|---|---|---|
| `tiers.everyday` | `Qwen3.5-9B-IQ4_XS` | fits fully on the GPU; best on real everyday tasks (7/8 vs the 35B's 6/8, 2026-11-14) |
| `tiers.coder` | `Qwen3.6-35B-A3B-UD-IQ3_S` | coder benchmark 9/9 vs the 9B's 8/9 (2026-11-14) |
| `reviewModel` | `Qwen3.8-Flash-Next-P192-UD-IQ1_S` | the big reviewer: corrected 17 of 30 answers in one audit; ~8 tok/s writing |
| `gamingModel` | `Qwen3.6-35B-A3B-UD-IQ3_S`, CPU-only | runs beside a game (8.4 tok/s); `gameProcesses` lists the games |

## Coder model speed (`moeTuning`)

```json
"moeTuning": {}
```

**Current: the automatic split** (Agent Studio's own fit, 29 expert layers in RAM, no expert cache, no DFlash). Both
tunings below won a single-prompt test and lost in real agent tasks, where reading new context each step matters:

| Real coder runs (hard bug hunt, per-step model stats) | Writes | Reads new context |
|---|---|---|
| automatic split (2 runs) | 15.1 / 19.0 tok/s | 337 / 317 tok/s |
| 34 layers in RAM + 2 GB expert cache (1 run) | 15.9 | 218 |
| + DFlash draft length 4 (2 runs) | 18.6 / 19.3 | 121 / 141 |

Moving more expert layers to RAM slows prompt reading, and flash attention (needed by DFlash) slows it more. Small
samples; re-test with several real runs each before turning either back on. The options stay supported:
`"moeTuning": { "<model>": { "cpuMoe": 34, "cacheMib": 2048, "dflash": { "draft": "<draft .gguf>", "nMax": 4 } } }`.

Measured 2026-11-17 on a single coding prompt (writing speed, tokens/s):

| Setup | Writing | VRAM |
|---|---|---|
| Automatic split: 29 expert layers in RAM, no cache (before) | 16.0 | 5.8 GB |
| 34 layers in RAM + 2 GB GPU expert cache (`--moe-cache-mib`) | 18.1-18.3 | 6.4 GB |
| 34 + 2.5 GB cache | 19.2 | 7.0 GB (too close to 8 GB: compute errors seen at ~7.2 with other apps) |
| 34 + 1.5 GB cache + DFlash draft length 4 | 26.1 | 7.2 GB |
| DFlash draft length 3 / 5 / 8 / 15 | 20.4 / 24.3 / 10.7 / 8.5 | |

- A small cache on top of the old split was *slower* (15.4): the gain comes from trading GPU expert layers for cache.
- At a 23K-token context DFlash writes 16.6 -> 20.4 and reads 142 -> 118 tok/s: the gain shrinks with long contexts.
- DFlash needs flash attention; on this build flash attention costs nothing at short context and ~17% reading at
  23K (the old "5-10x slower on Vulkan/RDNA2" warning in `flashAttn` no longer holds here).
- llama.cpp retries a "Compute error" before output (`transientEngineError`), which covers the tight VRAM.
- **Real agent tasks overturned DFlash** (coder benchmark, both hard tasks, per-step model stats): writing 17.9-19.0
  tok/s without it vs 18.6-19.3 with it (agent output is tool calls and short reasoning, where drafts rarely land), and
  reading new context 312-317 vs 121-141 tok/s (flash attention, which DFlash needs, costs far more on real multi-step
  contexts than on one prompt). Net loss, so off. Lesson: decide speed settings on real tasks, not one prompt.
- **CPU threads: leave llama.cpp's default (8).** On an 18K-token prompt: default 8 read 281 / wrote 15.3 tok/s,
  16 threads 290 / 15.0, 8 writing + 16 reading 290 / 15.4: within noise. The work is bound by moving expert weights
  between RAM and the GPU, not by CPU threads (2026-11-17).

**Re-measure:** stop Agent Studio's engine, then run each candidate with `llama-server` on a spare port and a fixed
coding prompt, reading `timings.predicted_per_second` from `/completion` twice (the second run counts). Change one
thing at a time. Use a realistic prompt: repetitive text flatters caches and speculative decoding.

## Everyday model (Qwen3.5-9B, fully on the GPU)

- **Keep Agent Studio's defaults: 256-token prompt chunks, flash attention off.** At a 24K-token prompt it reads
  570 tok/s and writes 31.8. 512-token chunks spilled out of VRAM (read 159, write 16.0). **Flash attention on crashed
  the GPU** ("vk::Queue::submit: ErrorDeviceLost") at 512, 1024 and 2048-token chunks (2026-11-17); the driver
  recovered. Flash attention only looked safe on the 35B coder.

- **DFlash: no.** With the official 9B draft (z-lab, Q5_K_M GGUF) it wrote 15.7 tok/s at draft length 3 and 14.2 at 4,
  against 44.9 without; only 42% of drafted tokens were accepted (2026-11-17). A model that already fits on the GPU
  gains nothing from a draft.

## Decision helper (OpenJEV)

- **No.** Judging 80 graded answers "is this correct and complete?" (40 right, 40 wrong, exact graders as truth),
  OpenJEV 27B Q4_K_M ranked them a little better than the 9B (AUC 0.69 vs 0.62) but both flagged more than half the
  right answers as wrong, at 6.4 s vs 2.0 s per decision and ~16 GB RAM vs GPU-only (2026-11-17). The big reviewer,
  which sees the sources, stays the checker.

## Page reading (`browserEngine`, `aerolithPort`)

| Setting | Value | Notes |
|---|---|---|
| `browserEngine` | `aerolith` | optional; the standalone Aerolith Agent reads pages, falls back to the built-in browser |
| `aerolithPort` | `18765` | Windows reserves 8762-8861 here, so Aerolith's default 8765 fails (error 10013) |

Start Aerolith with `aerolith-agent serve --port 18765`; the token is the user variable `AEROLITH_AGENT_TOKEN`.
Not yet proven better: on one test article Aerolith kept the menu and footer the built-in reader strips. A side-by-side
comparison (speed, key facts kept, tokens) decides whether it stays on.

## Not worth it here (checked 2026-11-17)

KTransformers (needs Intel AMX), CUDA-only research (Ostinato, ProMoE), activation sparsity (no llama.cpp version),
1-bit weights (research only), SSD expert streaming (a llama.cpp proposal, not merged). Biggest remaining lever:
64 GB of RAM.

**InferSSD 0.1.5 (SSD expert streaming, Windows Vulkan build), measured 2026-11-19:** 2.7x *slower* than the
current engine for the reviewer. Same model (Qwen3.8-Flash-Next-P192 UD-IQ1_S, 42 GB, on the SATA drive A:), same
three prompts, 200 tokens each: InferSSD wrote 2.86 tok/s and read prompts at 4-5 tok/s; stock llama.cpp
(`-ngl 99 --n-cpu-moe 99`, experts in RAM through mmap) wrote 7.86 tok/s and read at 9-21 tok/s. InferSSD streams
experts from the drive (its own log: `drive_gbps=0.556`, the SATA limit) while llama.cpp keeps most of the 42 GB in
the 32 GB of RAM. Its published speedups come from NVMe drives and 16-32 GB GPUs. Worth retrying only with the model
on NVMe (C: has 6 GB free) or for a model several times bigger than RAM. Its "telemetry" is a local file only.
Uninstalled after the test (owner, 2026-11-19); the Windows Vulkan zip is on its GitHub releases page if a retry is worth it.
