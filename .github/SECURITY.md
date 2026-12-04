# Security policy

Agent Studio runs AI agents that can browse the web, read files and run code, so security reports are
very welcome.

## Reporting a vulnerability

Please **don't open a public issue** for security problems. Report them privately through GitHub:
**Security → Report a vulnerability** on this repository. You'll get a reply within a few days.

Helpful details: what you found, how to reproduce it, and what an attacker could do with it.

## What counts

Anything that gets around Agent Studio's safety boundaries is in scope, for example:
- **Prompt injection:** a web page, email, file or MCP result that makes an agent take a risky action
  without asking the owner.
- **Secret exposure:** agents reading or leaking API keys, OAuth tokens or the login password.
- **Cloud consent bypass:** data reaching a cloud model provider the owner hasn't allowed, or financial
  data reaching any cloud model.
- **Server exposure:** the server becoming reachable beyond 127.0.0.1 without the owner setting it up.
- **MCP:** the MCP server exposing a personal, file, command or browser tool.

## Supported versions

Only the latest version on `main` gets fixes.
