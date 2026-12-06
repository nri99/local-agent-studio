# Ruvo — instructions for AI coding agents

Read this before changing anything. Ruvo is a local-first AI agent app (Node server in
`server/`, web UI in `public/`, llama.cpp + local GGUF models). Its goal: handle tasks locally, keep
getting smarter, and never regress. Keep contributions focused on Ruvo.

## Hard rules
- **One unified tool.** Every file must be used by Ruvo. New abilities become tools (in
  `server/tools.js`, with logic in a `server/*.js` module loaded by `await import()` inside the tool block)
  or Settings actions (`server/maintenance.js`) — never standalone scripts. `scripts/codebase-test.mjs`
  fails on unused scripts and stray top-level files. Nothing specific to one personal errand goes in code.
- **Use Ruvo to do things,** not throwaway scripts: `node scripts/tool.mjs <tool> '<json>'` runs any
  tool directly (`--list`), `node scripts/ask.mjs "task"` gives a task to an agent. Run one ask at a time.
- **Every fix gets a quick test** (`scripts/*-test.mjs`, all run by `node scripts/eval/unit.mjs`) and,
  for agent behavior, a graded lesson (`scripts/eval/lesson-tasks.mjs`). Measure new checks on saved
  answers (`data/eval/*.json`) for false positives before wiring them in.
- **Never regress.** Releases are gated: `node scripts/eval/guard.mjs` must say every taught lesson
  passed on this code; the pre-push hook enforces it for `v*` tags. Never bypass it (no
  `SKIP_LESSON_GUARD`) without the owner's OK. Don't hand-edit `scripts/eval/taught.json`.
- **Releases are continuous and automatic** (owner, 2026-10-24: "continuous improvements over time
  that don't regress"; this replaces the old night-only rule). The autopilot (`server/maintenance.js` (startAutopilot) +
  `scripts/eval/autopilot.mjs`) tests committed code whenever the PC is idle (no game, no user task for
  10 min), releases + pushes + backs up if every lesson passes, and otherwise keeps the last good
  version and logs the failure in `data/autopilot.json` / `data/autopilot.log`. Your job: commit
  finished, quick-tested work (it won't start on uncommitted code), check `data/autopilot.json` at the
  start of a session and fix any `failed` lessons first. Don't run `release.mjs use` or lesson runs
  yourself while its `phase` is `testing`. Changes to `server/agent.js`/`tools.js` core rerun every lesson; pure answer checks live in
  `server/answerchecks.js`/`factcheck.js` and are judged by replay (`scripts/eval/replay.mjs`) — keep
  `COVERED` in replay.mjs complete. Don't change code while a release run is going; batch fixes.
- **Tests must prove themselves** (owner, 2026-10-24): `node scripts/eval/mutate.mjs --only <file>.js`
  plants bugs; a new test counts only if it catches some. Expected answers are worked out
  independently (formulas, a calendar, the real page), never copied from the code's own output.
  answer-checks-test replays real saved answers (local `data/check-fixtures.json`); after an
  intended change to the checks, rerun it with `--update`. Don't edit `server/` while mutate runs.
  Tests never depend on today's date (pass a fixed `now`). Judge a test run by its exit code or its
  "all checks passed" line, never through `| tail` (a pipe hides the failure; it let one commit through).
- **Release steps** (when releasing by hand instead of autopilot): bump version + CHANGELOG,
  tag `vX.Y.Z`, `node scripts/release.mjs install vX.Y.Z` then `use vX.Y.Z`, push with the tag, and back
  up to your configured backup folder (`settings.backupDir`).
- **Track intelligence** (user, 2026-10-24): every release adds a measured snapshot to
  `INTELLIGENCE.md` (the autopilot runs `node scripts/eval/intelligence.mjs`); run it by hand at least
  weekly if no release happened. A "Worse" verdict comes before any new work. New real tasks
  (ask.mjs) are the main measure, so keep handing real tasks over, one at a time.
- **Guided loop** (user, 2026-10-30): `scripts/eval/guide.mjs` runs Claude headless once a night on the
  improvement queue (practice findings + what `server/improver.js` couldn't fix with knowledge). It may
  never change its `PROTECTED` files (graders, release check, lesson records, itself, safety files), and
  never sees the web-finding held-out questions (`WEBQA_HELDOUT`): judge web finding on those. It commits
  locally only; never push or release from it. Grader fixes are made in sessions with the user.

## Safety
- Never read or print: `data/auth.json`, `data/sessions.json`, `data/email.json`, `data/push.json`,
  `data/initial-password.txt`, `data/chatgpt-auth.dat`, `data/cloud-keys.dat`, `data/browser-state/**`, `data/agent-profile/**`, browser
  credential stores.
  Scripts may read the password file themselves to sign in; never echo it.
- Don't wipe or reset the Agent browser profile (`data/agent-profile`); never touch the owner's own
  browser profiles. Stealth browsing is on (the owner, 2026-10-29): the agents' browser hides automation
  tells (`withStealth` in server/browser.js) so it looks like an everyday Chrome. The agent never solves
  CAPTCHAs itself: the owner does them in the visible browser, or the site is skipped.
- Keep data local by default. Cloud models (owner, 2026-11-17) go only through `server/cloud.js`: off unless the owner
  turns them on, and a provider receives data only after the owner allows it in Settings → Cloud models
  (`data/cloud-consent.json`). Never let agents, scripts or defaults grant or widen that permission, and never make a cloud
  model a default. API keys (stored via `server/keystore.js` — encrypted with Windows DPAPI on Windows, or AES-256-GCM
  with a keyring/owner-only key on Linux — into `data/cloud-keys.dat`) are pasted in Settings → Cloud models; no agent
  tool can read them, they are never backed up and never sent back to a page; agents' code runs without any key variables
  (`agentEnv`) and reading keys another way asks first (`injectionguard.js`). Never let agents or scripts write or read keys. No GPU overclocking or driver changes.
  Sign in with ChatGPT (`server/chatgpt.js`, OpenAI's official open-source flow) stores its OAuth tokens encrypted in
  `data/chatgpt-auth.dat` (`server/keystore.js`), which no agent tool can read. It is still a cloud provider ("chatgpt"): off with cloud off,
  usable only with explicit consent, revoked by unticking it or by "Sign out and revoke" (revokes at OpenAI and
  deletes the tokens). Never sign in, consent or call it on the user's behalf; never weaken `chatgpt-signin-test`.
- Finances (owner, 2026-11-21; `server/finance.js`): transactions are seen only by local models (the tools.js guard refuses
  cloud and Best available on every call; `transactions.json`/`finance.json` are off-limits to agents' file tools and
  backups). Plaid only with the owner's keys and permission from Settings → Finances; keys and bank links live in the
  keystore. Never let agents link, sync or grant it, and never weaken `finance-test`.
- MCP (owner, 2026-11-17) lives in `server/mcp.js`, both directions off by default and changed only in Settings → MCP
  (`data/mcp.json`, which agents can't write). As a server (`node scripts/tool.mjs --mcp`, stdio only) it offers only
  tools on `EXPOSABLE` (public lookups): never add personal, file, command, browser, desktop or acting tools to it.
  As a client, servers start unallowed, each call asks unless the owner chose otherwise, and server programs get a
  minimal environment. Don't weaken these rules or the tests in `scripts/mcp-test.mjs`.
- Tests and asks never send email, book or pay (ask.mjs denies those approvals). Ask before
  creating scheduled tasks. Backups go only to the explicit folder configured in `settings.backupDir`.
- Don't delete or rewrite history (`git reset --hard`, force-push) or remove data files without the owner's OK.
  Never commit personal documents (résumés etc.).

## Before you start
- Read `docs/architecture.md` first: how a task runs, what each server file does, the data files and the safety
  boundaries. A new server file must be added there (`architecture-test` checks it).
- `git status` and `git log --oneline -10`; read `CHANGELOG.md` "Unreleased" for work in progress.
- Is a lesson run going? (`tasklist | findstr node` / data/eval newest file.) Don't restart the server
  (`node scripts/release.mjs use dev`) under a run.
- Run `node scripts/eval/unit.mjs` before committing; commit verified work with a clear message.
