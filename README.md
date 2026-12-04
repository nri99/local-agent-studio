# Agent Studio

**A private AI agent that runs on your own PC.** It writes and runs code, browses the web, works with
your files and does real errands end to end, on a local model (llama.cpp) with no cloud required. It also
improves itself, and a release only ships if every lesson it has ever learned still passes.

![Agent Studio home screen](docs/media/screenshot.png)

## Why it's interesting

- **Local first.** Runs on a consumer GPU (Qwen MoE / 9B GGUF models via llama.cpp Vulkan). Data stays in
  `data/` on your machine; the server listens on 127.0.0.1 only.
- **Safety by design.**
  - Risky actions (sending email, paying, booking) need the owner's approval.
  - A prompt-injection guard checks web pages and tool output.
  - API keys and OAuth tokens are DPAPI-encrypted, and agents can't read them or see them in their environment.
  - Cloud models are off by default; each provider needs explicit consent.
  - Financial data is only ever seen by local models.
- **Never regresses.** Every fix gets a test and every agent behavior a graded lesson. An autopilot
  releases new code when the PC is idle, only if every taught lesson still passes, and otherwise keeps
  the last good version.
- **Tests that prove themselves.** A mutation tool plants bugs in the code; a test counts only if it
  catches some.
- **Self-improvement.** Agents learn lessons from failed tasks, and an improvement queue turns real
  mistakes into fixes and new tests.
- **One unified tool.** About 65 tools (browser, files, code, research with fact-checking, travel, deals,
  job search, PC health, MCP), all available in the web UI, the CLI (`node scripts/tool.mjs`) and to
  agents.

## Coder benchmark

Agent Studio includes a coding agent and a benchmark of hard tasks. Each grader is checked to fail on
the starting code and pass on a reference solution, and tasks run in an isolated folder so the agent
can't see the graders.

| Tier | Tasks | Result (Agent Studio harness + GPT-6.2) |
|---|---|---|
| Extreme | regex engine without backtracking, Lisp with tail calls, Myers diff on 200k lines, spreadsheet with cycles | 4/4 |
| Insane | Hindley-Milner type inference, text CRDT under hostile delivery, CDCL-class SAT solver | 3/3 |
| Codebase | bug hunt from user reports, and a cross-cutting refunds feature, in a 25-file app | 2/2 |

Run it yourself: `node scripts/eval/coder-index.mjs --run "<model>"`.

## How it works

```mermaid
flowchart LR
  UI[Web UI / CLI] --> S[Node server]
  S --> A[Agent loop]
  A --> T[Tools: browser, files, code, web, ...]
  A --> M[llama.cpp local model]
  A -.optional, with consent.-> C[Cloud models]
  T --> G[Safety: approvals, injection guard, keystore]
  A --> L[Lessons + memory]
  L --> R[Release gate: every lesson must pass]
```

Details: [docs/architecture.md](docs/architecture.md).

## Getting started

Needs Windows 10/11, Node.js 20+, and a GPU with about 8 GB VRAM for the default model.

```
npm install && npm run setup   # downloads Chromium and the llama.cpp engine
npm start                      # http://localhost:4777
```

Put a GGUF model in `models/` and pick it in Settings → Engines and models. On first start a random
password is written to `data/initial-password.txt`; sign in, then change it.

- Full guide (every feature and setting): [docs/guide.md](docs/guide.md)
- Using it and its tools: [docs/using-agent-studio.md](docs/using-agent-studio.md)

## Tech

Node.js (ES modules), vanilla JS web UI, llama.cpp (Vulkan), Playwright/Chromium, Windows DPAPI.

## License

MIT. See [LICENSE](LICENSE).
