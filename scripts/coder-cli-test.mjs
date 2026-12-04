// Unit checks for scripts/coder-cli.mjs: argument parsing, slash commands, ANSI formatting,
// plan/approval renderers, and --help subprocess execution.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatApprovalBox, formatBanner, formatPlan, formatToolCall,
  parseCliArgs, parseSlashCommand, stripAnsi,
} from './coder-cli.mjs';

let failed = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${info})`}`);
  if (!ok) failed++;
};

// 1. parseCliArgs flags and positional prompt
const p1 = parseCliArgs(['-m', 'Qwen3.5-9B-IQ4_XS', '-w', '.', '--auto', '--think', 'off', '--no-selfcheck', '--keep', '--resume', 'abc123', '--no-color', '-p', 'Fix bug']);
check('parseCliArgs parses all CLI options cleanly',
  p1.model === 'Qwen3.5-9B-IQ4_XS'
  && p1.autoApprove === true
  && p1.think === 'off'
  && p1.selfCheck === false
  && p1.keep === true
  && p1.resume === 'abc123'
  && p1.color === false
  && p1.prompt === 'Fix bug'
  && path.isAbsolute(p1.workspace),
  JSON.stringify(p1));

const p2 = parseCliArgs(['Refactor', 'utils.js']);
check('parseCliArgs joins positional prompt words', p2.prompt === 'Refactor utils.js' && p2.autoApprove === false && p2.selfCheck === true);

// 2. parseSlashCommand
check('parseSlashCommand parses commands and skips normal prompts',
  parseSlashCommand('/model Qwen3.5-9B')?.cmd === 'model'
  && parseSlashCommand('/model Qwen3.5-9B')?.arg === 'Qwen3.5-9B'
  && parseSlashCommand('/auto')?.cmd === 'auto'
  && parseSlashCommand('/think off')?.arg === 'off'
  && parseSlashCommand('/diff')?.cmd === 'diff'
  && parseSlashCommand('/exit')?.cmd === 'exit'
  && parseSlashCommand('fix invoice.js') === null);

// 3. formatBanner
const bLocal = stripAnsi(formatBanner({ version: '0.28.0', model: 'Qwen3.5-9B-IQ4_XS', workspace: 'C:\\demo', branch: 'main', dirtyCount: 2, autoApprove: true, port: 4778, selfCheck: false, color: true }));
const bCloud = formatBanner({ version: '0.28.0', model: 'cloud:chatgpt/gpt-6.1-terra', workspace: '/app', branch: 'feat', dirtyCount: 0, autoApprove: false, port: 4778, selfCheck: true, color: false });
check('formatBanner renders local/cloud badges, git metadata, and respects color: false',
  bLocal.includes('Agent Studio Coder') && bLocal.includes('local · private') && bLocal.includes('main *2') && bLocal.includes('auto-approve ON')
  && bCloud.includes('(cloud)') && bCloud.includes('feat clean') && !/\x1b\[/.test(bCloud),
  bLocal);

// 4. formatToolCall
const tRead = formatToolCall({ name: 'read_file', status: 'done', args: { path: 'invoice.js' }, result: 'File: invoice.js\nexport function calc() {}' }, { color: false });
const tEdit = formatToolCall({ name: 'edit_file', status: 'done', args: { path: 'invoice.js' }, result: 'Updated invoice.js' }, { color: false });
const tCmd = formatToolCall({ name: 'run_command', status: 'error', args: { command: 'node invoice.test.mjs' }, result: '[exit code 1]\nAssertionError' }, { color: false });
check('formatToolCall renders Read/Edit/Bash labels, status icons, and result preview',
  tRead.startsWith('✓ Read(invoice.js)') && tRead.includes('⎿  export function calc() {}')
  && tEdit.startsWith('✓ Edit(invoice.js)')
  && tCmd.startsWith('✗ Bash(node invoice.test.mjs)'),
  [tRead, tEdit, tCmd].join(' | '));

// 5. formatPlan & formatApprovalBox
const planTxt = formatPlan([{ step: 'Read bug', status: 'done' }, { step: 'Run tests', status: 'in_progress' }], { color: false });
const appTxt = formatApprovalBox({ name: 'run_command', args: { command: 'npm test' }, approval: 'Run npm test' }, { color: false });
check('formatPlan & formatApprovalBox format checklist and interactive confirmation',
  planTxt.includes('☑ Read bug') && planTxt.includes('◐ Run tests')
  && appTxt.includes('Approval required: run_command') && appTxt.includes('[y]es / [a]lways / [n]o'));

// 6. --help CLI exit 0
const cliPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'coder-cli.mjs');
const helpOut = execFileSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' });
check('--help prints usage and slash commands', helpOut.includes('Usage: asc') && helpOut.includes('/diff'));

assert.equal(failed, 0);
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
