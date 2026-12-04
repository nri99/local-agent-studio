// Long-lived knowledge shared by all agents:
// - memory notes (memory.js): a folder of Markdown notes about the user, their environment and
//   preferences (an Obsidian vault works; editable in the UI; agents add with `remember`)
// - playbooks/*.md: written procedures for recurring jobs that agents can look up and follow
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoryForPrompt as notesForPrompt, migrateOldMemory, readNote, rememberFact, writeNote } from './memory.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// General playbooks ship with Agent Studio; ones about this user (their bank, employer, trips) live in
// data/playbooks, which is never shared. A personal playbook with the same name wins.
export const PLAYBOOK_DIR = path.join(ROOT, 'playbooks');
export const PERSONAL_PLAYBOOK_DIR = path.join(ROOT, 'data', 'playbooks');
async function playbookFiles() {
  const out = new Map();
  for (const [dir, scope] of [[PLAYBOOK_DIR, 'general'], [PERSONAL_PLAYBOOK_DIR, 'personal']]) {
    try { for (const f of (await fs.readdir(dir)).filter((x) => x.endsWith('.md'))) out.set(f, { file: path.join(dir, f), scope }); } catch { /* none */ }
  }
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
}
// The file a playbook lives in (personal first), or null.
export async function playbookPath(name) {
  const safe = String(name || '').replace(/[^\w-]/g, '');
  return (await playbookFiles()).find(([f]) => f === `${safe}.md`)?.[1].file || null;
}

// Memory is a folder of notes now (memory.js); these keep the old entry points working.
export async function memoryForPrompt(task = '') { return notesForPrompt(task); }
export async function remember(fact, topic, opts = {}) { return rememberFact(fact, topic, opts); }

// Adds facts the user stated about themselves to the "About me" note (skipping ones already there).
// Returns the facts actually added.
export async function addAboutMe(facts) {
  migrateOldMemory();
  let text = readNote('About me') || '# About me\n\n';
  const lower = text.toLowerCase();
  const fresh = facts.map((f) => String(f).replace(/\s+/g, ' ').trim()).filter((f) => f && f.length <= 200 && !lower.includes(f.toLowerCase()));
  if (!fresh.length) return [];
  const date = new Date().toISOString().slice(0, 10);
  text = `${text.trimEnd()}\n${fresh.map((f) => `- ${f} (${date})`).join('\n')}\n`;
  writeNote('About me', text);
  return fresh;
}

// [{ name, title, description }] from each playbook's first heading and first paragraph line.
export async function listPlaybooks() {
  const files = await playbookFiles();
  return Promise.all(files.map(async ([f, { file, scope }]) => {
    const text = await fs.readFile(file, 'utf8');
    const lines = text.split('\n').map((l) => l.trim());
    // "When: phrase, phrase" lists requests the playbook is for: a matching task gets its full text
    // up front (agents often didn't open a playbook that only appeared in the list).
    const when = lines.find((l) => /^when:/i.test(l))?.slice(5).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) || [];
    return {
      name: f.replace(/\.md$/, ''),
      title: lines.find((l) => l.startsWith('# '))?.slice(2) || f,
      description: lines.find((l) => l && !l.startsWith('#') && !/^when:/i.test(l)) || '',
      when,
      text,
      scope,
    };
  }));
}

export async function readPlaybook(name) {
  try {
    return await fs.readFile(await playbookPath(name) || '', 'utf8');
  } catch {
    const all = await listPlaybooks();
    throw new Error(`No playbook "${name}". Available: ${all.map((p) => p.name).join(', ') || 'none'}`);
  }
}
