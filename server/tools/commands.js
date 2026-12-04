// Commands and code on this PC, saved tools, helpers and PC upkeep.
// Moved unchanged from tools.js's createToolList (2026-11-20, one area per file); ctx carries the helpers and imports
// these tools share (built in tools.js). Keep each tool's text as it is: its name, description and inputs are what
// the model sees (scripts/tool-list-test.mjs).
import { triageCommandFailure } from '../coderintel.js';

export default function commandsTools(ctx) {
  const { DRIVE_WALK_REFUSAL, EXT, NAME_RE, PARAM_TYPES, SECRET_MENTION, agent, checkWorkbook, commandHint, driveWalk, fn, fs, highImpactReason, inspectionTimeout, isPortScan, isReadOnlyCommand, listCustomTools, path, readPlaybook, resolve, runShell, runToolScript, saveCustomTool, security, truncateMiddle, workspaceFiles, writeScript } = ctx;
  return {
    run_command: {
      schema: fn('run_command',
        `Run a shell command and return its combined output. ${process.platform === 'win32' ? 'The shell is Windows PowerShell 5.1: use PowerShell syntax (Get-ChildItem, Select-String, $env:VAR, `;` to chain).' : 'The shell is bash.'} Use for running code, installing packages, git, builds, tests. Commands must be non-interactive.`,
        {
          command: { type: 'string', description: 'The command to run' },
          cwd: { type: 'string', description: 'Working directory (default: the workspace)' },
          timeout_seconds: { type: 'number', description: 'Kill after this many seconds (default 120, max 1800)' },
          background: { type: 'boolean', description: 'Start a long-running command (dev server, watcher, long build) and return at once with a job_id and its first output; keep working and read it later' },
          job_id: { type: 'string', description: 'A background job: returns its new output since the last read (no command needed)' },
          stop: { type: 'boolean', description: 'With job_id: stop that background command' },
          minutes: { type: 'number', description: 'background: stop it after this many minutes (default 30, max 120)' },
        }, []),
      // Read-only commands run without asking; high-impact ones ask even with auto-approve on.
      approval: ({ command, job_id }) => {
        if (!command && job_id) return null;
        if (SECRET_MENTION.test(String(command))) return { reason: 'This command touches saved sign-ins or passwords (Agent Studio\'s data folder, your browsers\' saved logins or Windows Credential Manager)', critical: true };
        const danger = highImpactReason(command);
        if (danger) return { reason: `High-impact command: it ${danger}`, critical: true };
        return isReadOnlyCommand(command) ? null : 'Run a shell command';
      },
      async run({ command, cwd, timeout_seconds, background, job_id, stop, minutes }, ctx) {
        if (job_id && !command) {
          const bg = await import('../bgjobs.js');
          if (stop) { bg.stopJob(job_id); await new Promise((r) => setTimeout(r, 1500)); }
          return bg.readJob(job_id);
        }
        if (!command) throw new Error('command is required (or job_id to read a background command).');
        if (isPortScan(command)) return 'Not run: port scans go through the security tool, action "ports" with target (an address on this computer or the home network, e.g. 127.0.0.1 or 192.168.1.1). It asks the user first and only checks their own devices.';
        const walked = process.platform === 'win32' ? driveWalk(command) : '';
        if (walked) return DRIVE_WALK_REFUSAL(walked);
        const dir = resolve(cwd);
        await fs.mkdir(dir, { recursive: true }).catch(() => {});
        // 2026-11-09: a recursive folder measurement stays read-only but must not traverse forever.
        if (background === true || background === 'true') {
          const bg = await import('../bgjobs.js');
          const job = bg.startJob(runShell, command, { cwd: dir, minutes });
          await bg.firstOutput(job);
          return `Started in the background as ${job.id}. Read new output with run_command {"job_id":"${job.id}"}; stop it with {"job_id":"${job.id}","stop":true}.\n${bg.readJob(job.id)}`;
        }
        const timeoutMs = inspectionTimeout(command, timeout_seconds);
        const { code, out, killedFor } = await runShell(command, { cwd: dir, timeoutMs, signal: ctx.signal, onOutput: ctx.onOutput });
        const status = killedFor === 'timeout' ? `killed after ${timeoutMs / 1000}s timeout` : killedFor === 'stopped' ? 'stopped by user' : `exit code ${code}`;
        const rawOut = out.trim() || '(no output)';
        const { compactCommandOutput } = await import('../modeltext.js');
        const digest = agent.role === 'coder' && code !== 0 ? triageCommandFailure(rawOut, dir, command) : '';
        const shown = compactCommandOutput(rawOut, digest ? 7200 : 8000);
        return `[${status}]\n${digest ? `${digest}\n\n` : ''}${shown}${commandHint(out, command)}`;
      },
    },

    run_python: {
      schema: fn('run_python', 'Run a Python 3 script and return its output. Use it for any calculation, data analysis (pandas, numpy), parsing files, or charts (matplotlib: save with plt.savefig). Print the results you need. Runs in the workspace folder.', {
        code: { type: 'string', description: 'Complete Python code to run' },
        timeout_seconds: { type: 'number', description: 'Kill after this many seconds (default 120, max 900)' },
      }, ['code']),
      approval: ({ code }) => (SECRET_MENTION.test(String(code)) ? { reason: 'This code touches saved sign-ins or passwords (Agent Studio\'s data folder, your browsers\' saved logins or Windows Credential Manager)', critical: true } : 'Run Python code'),
      async run({ code, timeout_seconds }, ctx) {
        if (typeof code !== 'string' || !code.trim()) throw new Error('code is required');
        const dir = path.join(agent.workspace, '.agent');
        await fs.mkdir(dir, { recursive: true });
        const file = path.join(dir, `script_${Date.now()}.py`);
        await fs.writeFile(file, code, 'utf8');
        const timeoutMs = Math.min(Math.max(Number(timeout_seconds) || 120, 1), 900) * 1000;
        const cmd = process.platform === 'win32'
          ? `$env:MPLBACKEND='Agg'; $env:PYTHONIOENCODING='utf-8'; $env:PYTHONDONTWRITEBYTECODE='1'; & python -X utf8 '${file.replace(/'/g, "''")}'; exit $LASTEXITCODE`
          : `MPLBACKEND=Agg PYTHONDONTWRITEBYTECODE=1 python3 '${file.replace(/'/g, "'\\''")}'`;
        const before = await workspaceFiles(agent.workspace);
        let exit, out, killedFor;
        try {
          ({ code: exit, out, killedFor } = await runShell(cmd, { cwd: agent.workspace, timeoutMs, signal: ctx.signal, onOutput: ctx.onOutput }));
        } finally {
          await fs.unlink(file).catch(() => { /* temp script cleanup */ });
          await fs.rmdir(dir).catch(() => { /* keep .agent if non-empty */ });
        }
        const status = killedFor === 'timeout' ? `killed after ${timeoutMs / 1000}s timeout` : killedFor === 'stopped' ? 'stopped by user' : `exit code ${exit}`;
        // Files the script created or changed: show them in the Files panel, and check any Excel
        // formulas (the same check create_document does).
        const notes = [];
        for (const [abs, mtime] of await workspaceFiles(agent.workspace)) {
          if (before.get(abs) === mtime) continue;
          const rel = path.relative(agent.workspace, abs);
          agent.recordFileChange({ path: abs, display: rel, created: !before.has(abs), added: 0, removed: 0, diff: `--- ${rel}\n+++ ${rel}\n(written by run_python)` });
          if (/\.xlsx$/i.test(abs)) notes.push(await checkWorkbook(abs).catch((e) => `Could not check ${rel}: ${e.message}`));
          else notes.push(`Wrote ${rel}`);
        }
        const { compactCommandOutput } = await import('../modeltext.js');
        const digest = agent.role === 'coder' && exit !== 0 ? triageCommandFailure(out, agent.workspace, 'python') : '';
        return `[${status}]\n${digest ? `${digest}\n\n` : ''}${compactCommandOutput(out.trim() || '(no output; use print() to show results)', digest ? 7200 : 8000)}${notes.length ? `\n\n${notes.join('\n')}` : ''}`;
      },
    },

    save_tool: {
      schema: fn('save_tool', 'Save code you have already run successfully as a reusable tool, so you and every other agent can call it later as my_<name> (for example a price checker, a log parser, a report formatter). It is tested once with example_args before saving. The script reads its inputs from the dict `args` (Python) or the object $ToolArgs (PowerShell) and must print its result: for example parameters {\"values\": \"list of numbers\"}, code: values = args[\"values\"]; print(sum(values)). A file that only defines a function is rejected.', {
        name: { type: 'string', description: 'snake_case name, 3-40 characters, e.g. "kayak_car_prices"' },
        description: { type: 'string', description: 'What it does and returns, in one or two sentences (other agents choose tools by this)' },
        language: { type: 'string', enum: ['python', 'powershell'] },
        code: { type: 'string', description: 'The script. Read inputs from args["name"] (Python) or $ToolArgs.name (PowerShell); print the result' },
        parameters: { type: 'object', description: 'Inputs: { "airport": "IATA code, e.g. ABQ", "days": "number of days" }' },
        example_args: { type: 'object', description: 'Inputs for the test run, e.g. { "airport": "ABQ", "days": 3 }' },
      }, ['name', 'description', 'language', 'code']),
      approval: ({ name, language, code }) => {
        const danger = language === 'powershell' && highImpactReason(code || '');
        return danger ? { reason: `Save tool ${name}: its code ${danger}`, critical: true } : `Save a reusable tool "${name}" (its code runs once as a test)`;
      },
      async run({ name, description, language, code, parameters, example_args }, ctx) {
        name = String(name || '').trim().toLowerCase().replace(/^my_/, '');
        if (!NAME_RE.test(name)) throw new Error('name must be snake_case: 3-40 lowercase letters, digits or _ starting with a letter.');
        if (!['python', 'powershell'].includes(language)) throw new Error('language must be python or powershell.');
        if (!code || String(code).trim().length < 20) throw new Error('code is required.');
        if (!description || String(description).trim().length < 15) throw new Error('Describe what the tool does and returns.');
        const params = Object.fromEntries(Object.entries(parameters && typeof parameters === 'object' ? parameters : {}).slice(0, 10)
          .map(([k, v]) => {
            // The input's type comes from its example value when given (a list stays a list).
            const ex = example_args?.[k];
            const inferred = Array.isArray(ex) ? 'array' : typeof ex === 'number' ? 'number' : typeof ex === 'boolean' ? 'boolean' : ex && typeof ex === 'object' ? 'object' : null;
            const declared = typeof v === 'object' && v ? v.type : null;
            return [k, { type: inferred || (PARAM_TYPES.includes(declared) ? declared : 'string'), description: typeof v === 'string' ? v : String(v?.description || '') }];
          }));
        const test = path.join(agent.workspace, '.agent', `tool_test_${Date.now()}${EXT[language]}`);
        await writeScript(test, language, String(code));
        const { code: exit, out, killedFor } = await runToolScript(language, test, example_args || {}, { cwd: agent.workspace, timeoutMs: 120000, signal: ctx.signal, onOutput: ctx.onOutput });
        await fs.rm(test, { force: true });
        if (exit !== 0 || killedFor) throw new Error(`The test run failed (${killedFor || `exit code ${exit}`}), so the tool was not saved. Fix the code and try again.\n${truncateMiddle(out.trim(), 3000)}`);
        // A tool that only defines a function does nothing when called: it must use its inputs and print a result.
        if (!out.trim()) throw new Error('The test run printed nothing, so the tool was not saved. The script itself must read its inputs and print the result, e.g. for Python:\nvalues = args["values"]\nprint([round((v - 32) * 5 / 9, 1) for v in values])\n(Defining a function is not enough; call it and print.)');
        // A saved tool is only useful if callers can give it inputs; one that runs a built-in example ignores them.
        const readsInputs = language === 'python' ? /\bargs\s*(\[|\.get\()/.test(code) : /\$ToolArgs\.\w/i.test(code);
        if (!Object.keys(params).length || !readsInputs) {
          throw new Error(`Not saved: the tool must take its inputs from the caller. Declare parameters, e.g. { "values": "list of Fahrenheit temperatures" }, read each one in the code with ${language === 'python' ? 'args["values"]' : '$ToolArgs.values'} (not a hard-coded example), and pass matching example_args for the test run.`);
        }
        const existed = listCustomTools().some((t) => t.name === name);
        await saveCustomTool({ name, description: String(description).trim().slice(0, 400), language, parameters: params, created: new Date().toISOString().slice(0, 10), by: agent.name }, String(code));
        return `${existed ? 'Updated' : 'Saved'} tool my_${name}. It is available to every agent from the next step.\nTest output:\n${truncateMiddle(out.trim() || '(no output)', 2000)}`;
      },
    },

    delegate: {
      schema: fn('delegate', 'Hand a self-contained subtask to a helper agent that starts with a fresh, empty context, and wait for its report. Use it for big side jobs whose details you don\'t need in your own context, such as researching one topic of several. The helper cannot see your conversation, so describe the subtask completely: the goal, what to deliver, and any file names. It works in your workspace folder. Don\'t use it for small steps you can do in one or two tool calls.', {
        task: { type: 'string', description: 'Complete, standalone instructions for the helper' },
        role: { type: 'string', enum: ['general', 'researcher', 'coder', 'office', 'it'], description: 'Helper role (default general)' },
        name: { type: 'string', description: 'Short name for the helper, e.g. "Pricing research"' },
        isolate: { type: 'boolean', description: 'Run a coding helper in an isolated git worktree so parallel editing helpers merge back cleanly.' },
      }, ['task']),
      available: () => !agent.parentId, // helpers can't create helpers
      run: ({ task, role, name, isolate }, ctx) => agent.delegate({ task, role, name, isolate }, ctx.signal),
    },

    pc_health: {
      schema: fn('pc_health', 'Run all of this PC\'s health checks at once (disk space, memory and CPU, uptime, updates and antivirus, startup programs, recent system errors, CPU and GPU temperatures) and get the results with problems marked "<- NEEDS ATTENTION". Read-only. Use this instead of running the checks one by one.'),
      // The tested commands live in the pc-health-check playbook, so they stay in one place.
      async run(_args, ctx) {
        const text = await readPlaybook('pc-health-check');
        const checks = [];
        let title = '';
        for (const line of text.split('\n')) {
          const h = line.match(/^\d+\.\s+([^(:\n]+)/);
          if (h) title = h[1].trim();
          const c = line.match(/^\s+`([^`]+)`\s*$/);
          if (c) checks.push({ title, command: c[1] });
        }
        if (!checks.length) throw new Error('The pc-health-check playbook has no commands.');
        await fs.mkdir(agent.workspace, { recursive: true }).catch(() => {}); // a missing working folder makes every command fail
        const parts = [];let tried=0,failed=0;
        for (const { title: t, command } of checks) {
          if (ctx.signal?.aborted) break;
          const { out,code,killedFor } = await runShell(command, { cwd: agent.workspace, timeoutMs: 90000, signal: ctx.signal });tried++;if(code!==0||killedFor)failed++;
          parts.push(`## ${t}\n${truncateMiddle(out.trim() || '(no output)', 3500)}`);
        }
        try { const { cpuTemp, gpuTemps, temperatureReport } = await import('../temps.js'); parts.push(temperatureReport(cpuTemp(), await gpuTemps())); } catch { /* temperatures are optional */ } // here, not at the top: it belongs to this tool
        return `PC health check (${new Date().toLocaleString('en-US')}):\nCOUNTS: COMMANDS FAILED=${failed}; COMMANDS NOT RUN=${checks.length-tried}\nLIMIT: Counts describe command execution, not PC health.\n\n${parts.join('\n\n')}\n\nNext: write the report as the pc-health-check playbook describes (steps 8-9).`;
      },
    },

    // Maintenance jobs that used to be side scripts (maintenance.js): find better local models; back up.
    model_scout: {
      schema: fn('model_scout', 'Look up the best local AI models that would run on this PC (graphics memory and RAM checked), newest first, and compare them with the one in use. Read-only: downloads nothing. Use it when the user asks whether a better or newer model is available.'),
      async run() {
        const { runMaintenance } = await import('../maintenance.js'); // here, not at the top: it belongs to this tool
        const r = await runMaintenance('model_scout');
        return r.ok ? r.text : `Model scout failed: ${r.text}`;
      },
    },

    backup: {
      schema: fn('backup', 'Back up Agent Studio\'s data (memory, settings, playbooks, lessons; never sign-ins, passwords or financial records) to the backup folder set in Settings (the user\'s personal Google Drive). Asks the user first.'),
      approval: () => 'Copy Agent Studio\'s data to your backup folder (Settings: backupDir).',
      async run() {
        const { runMaintenance } = await import('../maintenance.js'); // here, not at the top: it belongs to this tool
        const r = await runMaintenance('backup');
        return r.ok ? r.text : `Backup failed: ${r.text}`;
      },
    },
  };
}
