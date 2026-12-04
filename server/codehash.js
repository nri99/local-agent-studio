// A fingerprint of Agent Studio's server code (every server/*.js file). The server takes it once at
// startup and sends it with each page's first message; the release check (scripts/eval/run.mjs)
// takes it from the files on disk and refuses to run if they differ. A fix made after the server
// started isn't in the running process: a rerun "tested" a job_hunt fix the agents never ran
// (2026-10-21).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));

export function serverCodeHash() {
  const h = crypto.createHash('sha256');
  for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.js')).sort()) h.update(`${f}\0${fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\r\n/g, '\n')}\0`);
  return h.digest('hex').slice(0, 12);
}
