// Connectors (server/connectors.js): every catalog entry becomes a valid MCP server that starts NOT allowed, names
// only environment variable names (no secrets), passes cmd.exe's argument check, and Composio needs an https URL.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'conn-'));
process.env.AGENT_STUDIO_MCP_FILE = path.join(tmp, 'mcp.json');
const { CONNECTORS, connectorServer, catalog } = await import('../server/connectors.js');
const mcp = await import('../server/mcp.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
check('ids are unique', new Set(CONNECTORS.map((c) => c.id)).size === CONNECTORS.length);
check('Gmail/Calendar/Drive, Notion, GitHub and Composio are in the catalog', ['google', 'notion', 'github', 'composio'].every((id) => CONNECTORS.some((c) => c.id === id)));
for (const c of CONNECTORS) {
  const cfg = connectorServer(c.id, { url: 'https://backend.composio.dev/v3/mcp/abc123/mcp?user_id=me' });
  const saved = mcp.setServer(cfg.id, { name: cfg.name, command: cfg.command, args: cfg.args, env: cfg.env });
  check(`${c.id}: added NOT allowed`, saved.allowed === false && saved.autoApprove === false, JSON.stringify(saved));
  check(`${c.id}: env lists names only`, (cfg.env || []).every((e) => /^[A-Z_][A-Z0-9_]*$/.test(e)));
  const plan = (() => { try { return mcp.spawnPlan(saved, 'win32'); } catch (e) { return e.message; } })();
  check(`${c.id}: passes the cmd.exe argument check`, typeof plan === 'object', String(plan));
  check(`${c.id}: has a setup note and a guide`, c.needs.length > 20 && /^https:\/\//.test(c.docs));
}
const bad = (u) => { try { connectorServer('composio', { url: u }); return ''; } catch (e) { return e.message; } };
check('Composio needs a URL', /needs your MCP server URL/.test(bad('')));
check('Composio URL must be https', /https/.test(bad('http://x.example/mcp')));
check('a URL with & is refused (cmd.exe)', /characters/.test(bad('https://x.example/mcp?a=1&b=2')));
check('the catalog shows which are added and allowed', catalog({ notion: { allowed: true }, google: { allowed: false } }).find((c) => c.id === 'notion').allowed === true && catalog({ google: {} }).find((c) => c.id === 'google').added === true);
check('Composio is marked as a cloud service', catalog().find((c) => c.id === 'composio').kind === 'cloud');
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
