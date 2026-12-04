// A big MCP server's tools can all be found (2026-11-19: REA has 255 tools and only the first 60 were ever listed,
// so its PE import and hardening inspectors were unreachable). Uses a stand-in server program and a temp config.
import fs from 'fs';
import os from 'os';
import path from 'path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-list-'));
process.env.AGENT_STUDIO_MCP_FILE = path.join(tmp, 'mcp.json');
const m = await import('../server/mcp.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };

// 100 filler tools, then the two the task needs near the end (as in REA's catalog order).
const tools = [
  ...Array.from({ length: 100 }, (_, i) => ({ name: `procedure_tool_${i}`, description: `Reads procedure detail number ${i} from an open document.`, inputSchema: { properties: { address: { type: 'string' } } } })),
  { name: 'inspect_pe_imports', description: 'List the DLL imports of a Windows PE executable.', inputSchema: { properties: { path: { type: 'string' } } } },
  { name: 'inspect_binary_hardening', description: 'Report ASLR, DEP and CFG flags of a binary.', inputSchema: { properties: { path: { type: 'string' } } } },
];

// Pure listing
const all = m.toolListing('rea', 'REA', tools, '');
check('without a query, every tool name is listed (also past the first 60)', all.includes('inspect_pe_imports') && all.includes('inspect_binary_hardening') && all.includes('procedure_tool_99'));
check('...and it says how to see arguments', /list again with query/.test(all));
check('...and stays compact (names only)', all.length < 4000, String(all.length));
const q = m.toolListing('rea', 'REA', tools, 'pe imports');
check('a query lists the matching tool with its arguments', /- inspect_pe_imports: .*\n  arguments: \{"path"/.test(q), q.slice(0, 300));
check('the best match comes first', q.indexOf('inspect_pe_imports') < q.indexOf('procedure_tool_') || !q.includes('procedure_tool_'));
check('query hits are capped', (m.toolListing('rea', 'REA', tools, 'procedure').match(/^- /gm) || []).length === m.QUERY_HITS);
check('no match says so', /no tool matches "zzzz"/.test(m.toolListing('rea', 'REA', tools, 'zzzz')));
const small = m.toolListing('s', 'Small', tools.slice(0, 5), '');
check('a small server is still listed in full with arguments', (small.match(/^- /gm) || []).length === 5 && small.includes('arguments:'));

// Through a real stand-in server program
const fake = path.join(tmp, 'big-server.mjs');
// Long descriptions make the tools/list answer one ~5 MB line, like REA's 4.6 MB catalog (the old 4 MB line limit
// dropped it and listing timed out).
fs.writeFileSync(fake, `
const tools = ${JSON.stringify(tools)}.map((t) => ({ ...t, description: t.description + ' ' + 'x'.repeat(50000) }));
let buf = '';
const send = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const msg = JSON.parse(line);
  if (msg.method === 'initialize') send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'big' } } });
  else if (msg.method === 'tools/list') send({ jsonrpc: '2.0', id: msg.id, result: { tools } });
} });
`);
m.setServer('rea', { name: 'REA', command: process.execPath, args: [fake] });
m.setServer('rea', { allowed: true });
try {
  const listed = await m.listForAgent();
  check('listForAgent: all names from the running server', listed.includes('inspect_binary_hardening') && listed.includes('102 tools'), listed.slice(0, 200));
  const found = await m.listForAgent({ query: 'hardening' });
  check('listForAgent with query: the tool and its arguments', /- inspect_binary_hardening: .*\n  arguments: \{"path"/.test(found), found.slice(0, 300));
} finally {
  m.closeAllClients();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
