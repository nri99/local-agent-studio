<img src="public/icon.svg" alt="Ruvo logo" width="88" align="left">

# Ruvo: your private AI employee
<br clear="left">


[![tests](https://github.com/nri99/local-agent-studio/actions/workflows/tests.yml/badge.svg)](https://github.com/nri99/local-agent-studio/actions/workflows/tests.yml)

*Formerly Agent Studio.*

**A private AI agent platform that runs entirely on your own PC.** Agents write and run code, drive a
real browser, work with your files and carry out tasks on the internet end to end, on local models
through llama.cpp. No cloud account is needed. Cloud models are an optional extra you can switch on
when a task needs more power.

![Demo: a Ruvo researcher agent on a local 9B model researches high-yield savings accounts, reads the top pages in its own browser, writes a cited Word report, then corrects the numbers its checks flagged](docs/media/ruvo-demo.gif)

*Above, sped up: a researcher agent on a local Qwen 9B model (llama.cpp, Vulkan), about 5 minutes of
real time. It searches several sources at once, reads the top pages in its own browser (right), and
writes a cited Word report. Its checks then flag numbers that didn't match the sources, and it fixes
them.*

## About this project

I built Ruvo to have my own agentic platform that is completely local and can do any task on
the internet for me: research, shopping and deals, travel, job hunting, paperwork, coding and PC
maintenance. Small local models make more mistakes than big cloud ones, so most of the work went into
the parts around the model:
- **Safety:** the agent can't be talked into harmful actions.
- **Checking:** answers get fact-checked against the pages the agent read.
- **No regressions:** a release only ships if everything the agent has learned still works.

## Highlights

- **Local first.** It runs on a consumer GPU with GGUF models (Qwen 9B and Qwen MoE) through
  llama.cpp. Your data stays in `data/` on your machine, and the server listens on 127.0.0.1 only.
- **Optional cloud models.** Cloud models can be added for hard tasks, either with your own API keys
  (OpenAI, Anthropic, Google and others) or with Sign in with ChatGPT. They're off by default. Each
  provider receives data only after you allow it in Settings, and you can mix local and cloud models
  per agent. Financial data never leaves the local models.
- **Safety enforced in code, not by the model.**
  - A page, email or file can try to hijack the agent (prompt injection). Even then, risky tool calls
    always ask the owner first. That covers running downloaded programs, persistence, uploading files
    and leaking personal data in a link.
  - Sending email, paying and booking always need approval.
  - API keys and OAuth tokens are encrypted (Windows DPAPI, or AES-256-GCM with a keyring-held key on Linux), and
    agents can't read them.
  - Cloud models are off by default, and each provider needs the owner's consent.
  - Financial data is only seen by local models.
- **Answers are checked.** Numbers and facts are matched against the pages the agent actually read.
  Anything unsupported sends the agent back to verify.
- **Release-gated against regressions.**
  - Every agent behavior that gets fixed becomes a graded lesson.
  - An autopilot tests new code when the PC is idle.
  - It releases only if every lesson still passes, and otherwise keeps the last good version.
- **Tests that prove themselves.** There are 200+ test files. A mutation tool plants bugs in the code,
  and a test counts only if it catches some.
- **Learns from mistakes.** Failed tasks become lessons and memory, and an improvement queue turns
  real mistakes into fixes.
- **One toolset everywhere.** About 65 tools (browser, files, code, cited research, travel, deals,
  job search, PC health, MCP), used the same way by the web UI, the CLI (`node scripts/tool.mjs`) and
  the agents.

## Coding agent and benchmark

Ruvo includes a coding agent, and a CLI for it (`asc`). Its benchmark of hard tasks is built
so the scores can be trusted:
- Each grader is proven to fail on the starting code and to pass on a reference solution.
- Tasks run in an isolated folder, so the agent can't read the graders.

The table below is a check of the harness, run with a strong cloud model. It shows the tool loop,
file editing and testing hold up on long, hard tasks.

| Tier | Tasks | Passed |
|---|---|---|
| Extreme | regex engine without backtracking, Lisp with proper tail calls, Myers diff on 200k lines, spreadsheet with cycles | 4/4 |
| Insane | Hindley-Milner type inference, text CRDT under hostile message delivery, SAT solver near the hardness threshold | 3/3 |
| Codebase | bug hunt from user reports, and a refunds feature across a 25-file app, graded by hidden tests | 2/2 |

Run it with any model: `node scripts/eval/coder-index.mjs --run "<model>"`.

## How it works

```mermaid
flowchart LR
  UI[Web UI / CLI] --> S[Node server]
  S --> A[Agent loop]
  A --> M[llama.cpp local model]
  A -. optional, with consent .-> C[Cloud models]
  A --> G[Safety layer: approvals, injection guard]
  G --> T[Tools: browser, files, code, web, ...]
  A --> F[Fact check + self-check]
  A --> L[Lessons + memory]
  L --> R[Release gate: every lesson must pass]
```

More detail: [docs/architecture.md](docs/architecture.md).

## Getting started

Runs on **Windows 10/11 and Linux** (x64 or arm64). You need Node.js 22.19+ and, for the default model, a GPU with about
8 GB of VRAM. Vulkan works on AMD, NVIDIA and Intel. Without a GPU it runs on the CPU at a smaller context.
Python 3 is needed for the agents' Python tasks. Every push is tested on Ubuntu and Windows (the badge above).

```
npm install && npm run setup   # downloads Chromium and the llama.cpp engine; on Linux it also
                               # names any system packages to install
npm start                      # http://localhost:4777 (or start.bat on Windows, ./start.sh on Linux)
```

1. Put a GGUF model in `models/` and choose it in Settings → Engines and models.
2. On first start, a random password is written to `data/initial-password.txt`. Sign in with it, then
   change it.

- Full guide to every feature and setting: [docs/guide.md](docs/guide.md)
- Using it and its tools: [docs/using-agent-studio.md](docs/using-agent-studio.md)

## Tech

Node.js (ES modules, Express), a plain HTML/JS web UI, llama.cpp (Vulkan), Playwright and Patchright
(Chromium), WebSockets. Keys are encrypted with Windows DPAPI on Windows and with AES-256-GCM and the system
keyring on Linux.

## License

MIT. See [LICENSE](LICENSE).
