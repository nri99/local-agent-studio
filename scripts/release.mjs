// Frozen releases (scripts/release-lib.mjs).
//   node scripts/release.mjs install v0.23.1   build a tag into %USERPROFILE%\AgentStudio\releases\v0.23.1;
//                                              kept only if the release check passes there
//   node scripts/release.mjs use v0.23.1|dev   run that version (restarts Agent Studio)
//   node scripts/release.mjs list              installed versions and the one running
//   node scripts/release.mjs verify [v0.23.1]  are its code files exactly as installed?
//   node scripts/release.mjs check             (run-forever.ps1) prints the folder to start: the
//                                              current version if it verifies; otherwise, or after a
//                                              self-test regression, the previous one (or dev)
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CURRENT, RELEASES, SHARED, loadCurrent, manifestFor, readRelease, rollBackIfRegressed, saveCurrent, startupCheck, verify } from './release-lib.mjs';

const DEV = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, arg] = process.argv.slice(2);
const sh = (file, args, opts = {}) => execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const dirOf = (v) => path.join(RELEASES, v);

function restart() {
  // run-forever.ps1 starts the version current.json names when the server exits.
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'server[\\\\/]index\\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"], { encoding: 'utf8' });
  if (r.status) console.log(r.stderr);
  console.log('Agent Studio is restarting into the chosen version (about 10 seconds).');
}

if (cmd === 'install') {
  const tag = arg;
  if (!/^v\d+\.\d+\.\d+$/.test(tag || '')) throw new Error('Give a version tag, e.g. v0.23.1');
  sh('git', ['-C', DEV, 'rev-parse', '--verify', `${tag}^{commit}`]);
  const dest = dirOf(tag);
  if (fs.existsSync(dest)) throw new Error(`${dest} already exists (remove it first to reinstall)`);
  fs.mkdirSync(dest, { recursive: true });
  try {
    console.log(`Extracting ${tag}...`);
    const tar = path.join(RELEASES, `${tag}.tar`);
    sh('git', ['-C', DEV, 'archive', '--format=tar', '-o', tar, tag]);
    // Windows' own tar: Git's GNU tar reads "C:" as a remote host.
    try { sh(process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', tar, '-C', dest]); } finally { fs.rmSync(tar, { force: true }); }
    // Shared folders: the extracted tag's own playbooks/ and knowledge/ make way for the live ones.
    for (const name of SHARED) {
      const link = path.join(dest, name);
      fs.rmSync(link, { recursive: true, force: true });
      fs.mkdirSync(path.join(DEV, name), { recursive: true });
      sh('cmd.exe', ['/c', 'mklink', '/J', link, path.join(DEV, name)]);
    }
    console.log('Installing exact dependencies (npm ci)...');
    sh(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: dest, shell: process.platform === 'win32' });
    // The release check, run in the release itself: every taught lesson must have passed on exactly
    // this code (its fingerprint), or it isn't installed.
    console.log('Release check...');
    const guard = spawnSync(process.execPath, ['scripts/eval/guard.mjs'], { cwd: dest, encoding: 'utf8' });
    process.stdout.write(guard.stdout);
    if (guard.status !== 0) throw new Error('the release check failed for this code, so it was not installed');
    const commit = sh('git', ['-C', DEV, 'rev-list', '-n', '1', tag]).trim();
    const version = JSON.parse(fs.readFileSync(path.join(dest, 'package.json'), 'utf8')).version;
    fs.writeFileSync(path.join(dest, 'RELEASE.json'), `${JSON.stringify({ version, tag, commit, installedAt: new Date().toISOString(), files: manifestFor(dest) }, null, 1)}\n`);
    // Read-only, so nothing edits it by accident (startup checks the hashes anyway).
    for (const f of ['server', 'public', 'scripts']) spawnSync('attrib', ['+R', `${path.join(dest, f)}\\*`, '/S'], { shell: true });
    console.log(`Installed ${tag} at ${dest}. Run it with: node scripts/release.mjs use ${tag}`);
  } catch (e) {
    fs.rmSync(dest, { recursive: true, force: true });
    console.error(`Not installed: ${e.message}`);
    process.exit(1);
  }
} else if (cmd === 'use') {
  const cur = loadCurrent() || {};
  if (arg === 'dev') {
    saveCurrent({ version: 'dev', path: DEV, previous: cur.version !== 'dev' ? { version: cur.version, path: cur.path } : cur.previous, dev: DEV });
  } else {
    const dest = dirOf(arg || '');
    const v = verify(dest);
    if (!v.ok) throw new Error(`${arg} isn't a verified release (${v.reason || 'its files changed'}); install it first`);
    const previous = cur.version && cur.version !== 'dev' && cur.version !== arg ? { version: cur.version, path: cur.path } : cur.previous || null;
    saveCurrent({ version: arg, path: dest, previous, dev: DEV });
  }
  console.log(`Now using ${arg}${loadCurrent().previous ? ` (previous: ${loadCurrent().previous.version})` : ''}.`);
  restart();
} else if (cmd === 'list') {
  const cur = loadCurrent();
  const dirs = fs.existsSync(RELEASES) ? fs.readdirSync(RELEASES).filter((d) => readRelease(dirOf(d))) : [];
  for (const d of dirs) console.log(`${cur?.version === d ? '*' : ' '} ${d}  ${verify(dirOf(d)).ok ? 'verified' : 'CHANGED'}  installed ${readRelease(dirOf(d)).installedAt}`);
  console.log(`${cur?.version === 'dev' || !cur ? '*' : ' '} dev  ${DEV}`);
  if (cur?.refused) console.log(`Refused at startup: ${cur.refused.version} (${cur.refused.why})`);
  if (cur?.rolledBackFrom) console.log(`Rolled back from ${cur.rolledBackFrom.version} (regressions: ${cur.rolledBackFrom.regressions.join(', ')})`);
  console.log(`(${CURRENT})`);
} else if (cmd === 'verify') {
  const dest = arg ? dirOf(arg) : loadCurrent()?.path;
  const v = verify(dest);
  console.log(v.ok ? `${v.version}: every code file is exactly as installed.` : `${dest}: ${v.reason || `changed ${v.changed.join(', ')} missing ${v.missing.join(', ')} added ${v.added.join(', ')}`}`);
  process.exit(v.ok ? 0 : 1);
} else if (cmd === 'check') {
  // Never throws: the launcher must always get a folder to start.
  const log = (m) => { try { fs.appendFileSync(path.join(DEV, 'data', 'logs', 'release.log'), `${new Date().toISOString()} ${m}\n`); } catch { /* best effort */ } };
  try {
    const back = rollBackIfRegressed(DEV);
    if (back) log(`self-test found regressions in ${back.from} (${back.regressions.join(', ')}): switched back to ${back.to}`);
    const cur = loadCurrent();
    if (cur?.path && cur.version !== 'dev') {
      const refused = startupCheck(cur.path);
      if (refused) log(`refused ${refused.refused}: ${refused.why}; starting ${refused.next}`);
    }
    const now = loadCurrent();
    const dir = now?.path && fs.existsSync(path.join(now.path, 'server', 'index.js')) ? now.path : DEV;
    console.log(dir);
  } catch (e) {
    log(`check failed (${e.message}); starting dev`);
    console.log(DEV);
  }
} else {
  console.log('Usage: node scripts/release.mjs install <tag> | use <tag|dev> | list | verify [tag]');
}
