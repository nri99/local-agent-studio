// Windows desktop apps: list windows, read, click, type, keys, launch, look.
// Moved unchanged from tools.js's createToolList (2026-11-20, one area per file); ctx carries the helpers and imports
// these tools share (built in tools.js). Keep each tool's text as it is: its name, description and inputs are what
// the model sees (scripts/tool-list-test.mjs).
export default function desktopTools(ctx) {
  const { DESKTOP_RISK, SECRET_MENTION, agent, desktop, fn, highImpactReason, path, sandboxWindow } = ctx;
  return {
    // ---- Windows apps (desktop.ps1): controls listed as text with [number] refs, like the browser
    desktop_windows: {
      schema: fn('desktop_windows', 'List the open windows on the Windows desktop (title, process, window number).'),
      run: () => desktop().run('windows'),
    },

    desktop_read: {
      schema: fn('desktop_read', 'Read a Windows app window: its buttons, fields, menus, lists and on-screen text, numbered [1], [2]... for desktop_click and desktop_type. Call again after anything changes; refs come from the latest read only.', {
        window: { type: 'string', description: 'Window title (part of it), process name (e.g. "excel"), or window number from desktop_windows. Default: the last window used' },
        max: { type: 'number', description: 'Maximum number of controls to list (default 150)' },
      }),
      run: ({ window, max }) => desktop().run('read', { window, max: Number(max) || undefined }),
    },

    desktop_click: {
      schema: fn('desktop_click', 'Click (press, toggle, select or expand) a control in a Windows app by its [number] ref from the latest desktop_read.', {
        ref: { type: 'number', description: 'Element ref number' },
        right: { type: 'boolean', description: 'Right-click instead (opens context menus)' },
      }, ['ref']),
      approval: async ({ ref }) => {
        const what = await desktop().run('describe', { ref }).catch(() => `element ${ref}`);
        return DESKTOP_RISK.test(what) ? { reason: `Click ${what} in a Windows app`, critical: true } : `Click ${what} in a Windows app`;
      },
      run: ({ ref, right }) => desktop().run('click', { ref, right: !!right }),
    },

    desktop_type: {
      schema: fn('desktop_type', 'Type text into a field or document in a Windows app (by ref), replacing its contents. Set submit=true to press Enter afterwards.', {
        ref: { type: 'number', description: 'Element ref number' },
        text: { type: 'string', description: 'Text to enter' },
        submit: { type: 'boolean', description: 'Press Enter after typing' },
      }, ['ref', 'text']),
      approval: async ({ ref }) => `Type into ${await desktop().run('describe', { ref }).catch(() => `element ${ref}`)} in a Windows app`,
      run: ({ ref, text, submit }) => desktop().run('type', { ref, text: String(text ?? ''), submit: !!submit }),
    },

    desktop_keys: {
      schema: fn('desktop_keys', 'Send keyboard shortcuts or keys to a Windows app, e.g. "^s" (Ctrl+S), "%{F4}" (Alt+F4), "{ENTER}", "{TAB}", "^a", "%f" (Alt+F). Syntax: ^ Ctrl, % Alt, + Shift, keys in braces like {DOWN} {ESC} {F5}.', {
        keys: { type: 'string', description: 'Keys in SendKeys syntax' },
        window: { type: 'string', description: 'Window to focus first (title, process name or window number). Default: the active window' },
      }, ['keys']),
      approval: ({ keys, window }) => `Press ${keys} in ${window || 'the active window'}`,
      run: ({ keys, window }) => desktop().run('keys', { keys: String(keys ?? ''), window }),
    },

    desktop_launch: {
      schema: fn('desktop_launch', 'Start a Windows app or open a file or settings page: e.g. "excel", "outlook", "notepad", "mspaint", "C:\\\\path\\\\report.xlsx", "ms-settings:display".', {
        app: { type: 'string', description: 'Program name, file path or URI' },
      }, ['app']),
      approval: ({ app }) => `Start ${app}`,
      run: ({ app }) => desktop().run('launch', { app: String(app ?? '') }),
    },

    desktop_look: {
      schema: fn('desktop_look', 'Look at a screenshot of a Windows app window (or the whole screen). Use when desktop_read does not show what you need (images, charts, canvas apps).', {
        window: { type: 'string', description: 'Window title, process name or number. Default: the last window used' },
      }),
      available: () => agent.visionEnabled(),
      async run({ window }) {
        const image = await desktop().run('look', { window });
        return { text: 'Screenshot attached below.', images: [image] };
      },
    },

    sandbox_window: {
      schema: fn('sandbox_window', 'Run and test a GUI/game or local web/canvas app in an isolated window without touching your screen: mode "web" (localhost or workspace file) or "native" (hidden Windows desktop). Actions: open, look, input, logs, close.', {
        action: { type: 'string', enum: ['open', 'look', 'input', 'logs', 'close'] },
        mode: { type: 'string', enum: ['web', 'native'], description: 'open: preview engine' },
        url: { type: 'string', description: 'open(web): http://localhost/... or workspace file' },
        command: { type: 'string', description: 'open(native): executable or interpreter (e.g. python)' },
        args: { type: 'array', items: { type: 'string' }, description: 'open(native): arguments' },
        cwd: { type: 'string', description: 'open(native): working directory' },
        width: { type: 'number' },
        height: { type: 'number' },
        keys: { type: 'array', items: { type: 'string' }, description: 'input: keys to press/hold (e.g. ArrowUp, Space, w)' },
        hold_ms: { type: 'number', description: 'input: key hold duration ms (0-5000)' },
        click: { type: 'object', description: 'input: { x, y, button }' },
        eval_js: { type: 'string', description: 'input(web): JS expression to inspect state' },
      }, ['action']),
      approval: ({ action, mode, command, args }) => {
        if (action !== 'open' || (mode !== 'native' && !(!mode && command))) return null;
        const full = [command, ...(Array.isArray(args) ? args : [])].join(' ');
        if (SECRET_MENTION.test(full)) return { reason: 'Native sandbox command touches saved sign-ins or passwords', critical: true };
        const danger = highImpactReason(full);
        return danger ? { reason: `Native sandbox command ${danger}`, critical: true } : 'Open a native app in an isolated hidden desktop';
      },
      async run(params = {}) {
        const mgr = sandboxWindow();
        const act = String(params.action || '').toLowerCase();
        if (act === 'open') return mgr.open(params);
        if (act === 'look') return mgr.look();
        if (act === 'input') return mgr.input(params);
        if (act === 'logs') return mgr.logs();
        if (act === 'close') return mgr.close();
        throw new Error('action must be open, look, input, logs, or close.');
      },
    },
  };
}
