// Security hardening checks for server/auth.js, server/safety.js, and server/index.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenFromCookie } from '../server/auth.js';
import { isReadOnlyCommand } from '../server/safety.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };

// 1. Malformed percent-encoding in cookie header must not throw URIError.
let cookieErr = false, tok = null;
try { tok = tokenFromCookie('as_session=%ZZbad%cookie; other=1'); } catch { cookieErr = true; }
check('tokenFromCookie handles malformed percent-encoding without throwing', !cookieErr && tok === null, String(tok));

// 2. Read-only command classifier blocks Tee-Object file writes and dangerous git diff flags while preserving read-only commands.
check('isReadOnlyCommand rejects Tee-Object', !isReadOnlyCommand('Get-Process | Tee-Object out.txt'));
check('isReadOnlyCommand rejects git --output, --ext-diff, --textconv, and -c',
  !isReadOnlyCommand('git diff --output pwn.txt')
  && !isReadOnlyCommand('git diff --ext-diff')
  && !isReadOnlyCommand('git show --textconv HEAD:foo')
  && !isReadOnlyCommand('git -c core.fsmonitor=calc.exe status'));
check('isReadOnlyCommand keeps normal git status/diff/log working',
  isReadOnlyCommand('git status --short') && isReadOnlyCommand('git diff HEAD~1') && isReadOnlyCommand('Get-Process | Select-Object -First 5'));

// 3. Server HTTP security headers, CSRF Origin gate, and /api/password rate limiting.
const indexSrc = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
check('server/index.js sets X-Content-Type-Options, Permissions-Policy, COOP, and HTTPS HSTS',
  /X-Content-Type-Options',\s*'nosniff'/.test(indexSrc)
  && /Permissions-Policy/.test(indexSrc)
  && /Cross-Origin-Opener-Policy',\s*'same-origin-allow-popups'/.test(indexSrc)
  && /Strict-Transport-Security/.test(indexSrc));
check('server/index.js enforces ALLOWED_ORIGINS on state-changing HTTP methods',
  /Forbidden origin/.test(indexSrc) && /ALLOWED_ORIGINS\.has\(req\.headers\.origin\)/.test(indexSrc));
check('/api/password checks loginBlockedFor() before verifying password',
  /app\.post\('\/api\/password'[\s\S]{0,220}loginBlockedFor\(\)/.test(indexSrc));

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
