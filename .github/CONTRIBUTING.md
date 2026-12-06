# Contributing to Ruvo

Thanks for your interest! Bug reports, ideas and pull requests are all welcome.

## Reporting bugs and ideas

Open an issue using the bug report or feature request template. For agent mistakes, the most useful
details are:
- The task you gave it.
- The model you used.
- What it did instead.

Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Pull requests

1. Fork the repo and create a branch from `main`.
2. Set up (Node.js 22.19+): `npm install && npm run setup`, then `npm start`.
3. Keep changes focused. New abilities become tools in `server/tools.js`, with their logic in a
   `server/*.js` module, rather than standalone scripts.
4. Every fix gets a quick test in `scripts/*-test.mjs`.
5. Run the unit suite (`npm test` or `node scripts/eval/unit.mjs`) and linter (`npm run lint`). Both must pass.
6. Don't weaken the safety checks:
   - approvals
   - the prompt-injection guard
   - cloud consent
   - the keystore
   - the finance guard
   - their tests
7. Open the pull request with a short description of what changed and why.

`docs/architecture.md` explains how a task runs and what each server file does. Read it before larger
changes.

## Code style

The code uses plain Node.js ES modules with no build step. Match the style of the file you're editing,
and use example names and cities in tests, never real personal data.
