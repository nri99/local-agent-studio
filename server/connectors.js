// App connectors (the owner, 2026-11-19: "add a bunch of connectors, gmail etc, like n8n Nod" — both direct servers and
// Composio). A catalog of ready-made MCP server setups. "Add" in Settings → Connectors only fills in an MCP server
// (mcp.js setServer): it starts NOT allowed, like any server, and agents can use it only after the owner allows it;
// each call still asks unless the owner turns that off. Tokens and keys are never stored here: a connector names the
// environment variables it needs, and services with a browser sign-in (Notion, Linear, Atlassian) sign in through
// mcp-remote on first use, in the PC's browser.
// Direct servers keep data between this PC and the app. Composio (what Nod uses) reaches ~225 apps with one account,
// but Composio holds those sign-ins and sees the data passing through: the card says so.
export const CONNECTORS = [
  {
    id: 'google', name: 'Google Workspace (Gmail, Calendar, Drive, Docs, Sheets)', kind: 'direct',
    command: 'uvx', args: ['workspace-mcp', '--tools', 'gmail', 'calendar', 'drive', 'docs', 'sheets', '--tool-tier', 'core'],
    env: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'USER_GOOGLE_EMAIL'],
    needs: 'uv (Python) installed, and a free Google Cloud OAuth client (Desktop app) whose ID and secret are in the Windows environment variables GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET (optional USER_GOOGLE_EMAIL). On first use it opens a Google sign-in in your browser.',
    docs: 'https://workspacemcp.com/quick-start',
  },
  {
    id: 'notion', name: 'Notion', kind: 'direct',
    command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.notion.com/mcp'], env: [],
    needs: 'Node.js (already installed). Notion\'s official hosted server: on first use a Notion sign-in opens in your browser; no token to create.',
    docs: 'https://developers.notion.com/guides/mcp/get-started-with-mcp',
  },
  {
    id: 'github', name: 'GitHub', kind: 'direct',
    command: 'npx', args: ['-y', 'mcp-remote', 'https://api.githubcopilot.com/mcp/', '--header', 'Authorization:Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}'],
    env: ['GITHUB_PERSONAL_ACCESS_TOKEN'],
    needs: 'A GitHub personal access token (GitHub → Settings → Developer settings) in the Windows environment variable GITHUB_PERSONAL_ACCESS_TOKEN. GitHub\'s official server.',
    docs: 'https://github.com/github/github-mcp-server',
  },
  {
    id: 'linear', name: 'Linear', kind: 'direct',
    command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.linear.app/mcp'], env: [],
    needs: 'Node.js. Linear\'s official hosted server: a Linear sign-in opens in your browser on first use.',
    docs: 'https://linear.app/docs/mcp',
  },
  {
    id: 'atlassian', name: 'Jira and Confluence (Atlassian)', kind: 'direct',
    command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.atlassian.com/v1/sse'], env: [],
    needs: 'Node.js. Atlassian\'s official hosted server: an Atlassian sign-in opens in your browser on first use.',
    docs: 'https://support.atlassian.com/rovo/docs/getting-started-with-the-atlassian-remote-mcp-server/',
  },
  {
    id: 'composio', name: 'Composio (~225 apps: Slack, Outlook, Dropbox, HubSpot, Trello...)', kind: 'cloud', needsUrl: true,
    command: 'npx', args: ['-y', 'mcp-remote', '{URL}', '--header', 'x-api-key:${COMPOSIO_API_KEY}'], env: ['COMPOSIO_API_KEY'],
    needs: 'A free Composio account: connect the apps you want there, copy your MCP server URL into the box, and put your Composio API key in the Windows environment variable COMPOSIO_API_KEY. Composio holds those app sign-ins and sees the data passing through it.',
    docs: 'https://docs.composio.dev',
  },
];

// The MCP server settings for a catalog entry (for mcp.setServer). url: the owner's Composio MCP URL.
export function connectorServer(id, { url = '' } = {}) {
  const c = CONNECTORS.find((x) => x.id === id);
  if (!c) throw new Error(`No connector "${id}".`);
  let args = c.args;
  if (c.needsUrl) {
    let u;
    try { u = new URL(String(url).trim()); } catch { throw new Error(`${c.name} needs your MCP server URL (https://...) from its dashboard.`); }
    if (u.protocol !== 'https:') throw new Error('The connector URL must use https.');
    if (/[&|<>^%!"`()\s]/.test(u.href)) throw new Error('That URL has characters that can\'t be passed safely; copy the plain https link.');
    args = args.map((a) => (a === '{URL}' ? u.href : a));
  }
  return { id: c.id, name: c.name, command: c.command, args, env: c.env };
}

// What Settings shows: the catalog, and which entries are already added (and allowed).
export function catalog(servers = {}) {
  return CONNECTORS.map((c) => ({ id: c.id, name: c.name, kind: c.kind, needs: c.needs, docs: c.docs, needsUrl: !!c.needsUrl, env: c.env, added: !!servers[c.id], allowed: !!servers[c.id]?.allowed }));
}
