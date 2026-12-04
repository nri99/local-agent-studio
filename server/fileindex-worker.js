// Background indexer for search_my_files (see fileindex.js): walks the user's document folders,
// extracts text from changed files and saves the index. Runs in a worker thread so PDF parsing never
// blocks the server.
import fs from 'node:fs/promises';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

const { roots, exclude, indexFile, maxFiles } = workerData;
// pdf.js logs a warning for every malformed PDF; keep them out of the server log.
console.log = () => {};
console.warn = () => {};
const DOC_EXT = new Set(['.pdf', '.docx', '.xlsx', '.pptx']);
const TEXT_EXT = new Set(['.txt', '.md', '.csv', '.html', '.htm', '.rtf']);
const MAX_TEXT = 40000; // characters kept per file
const MAX_DOC_BYTES = 40 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;
const excludeRe = exclude.length ? new RegExp(`^(${exclude.map((p) => p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')).join('|')})$`, 'i') : null;

async function* walk(dir, depth = 0) {
  if (depth > 12) return;
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name.startsWith('~$') || excludeRe?.test(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full, depth + 1);
    else if (e.isFile()) yield full;
  }
}

async function extract(file, ext) {
  if (ext === '.pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(await fs.readFile(file)));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  if (ext === '.docx') return (await mammoth.extractRawText({ path: file })).value;
  if (ext === '.xlsx') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    const out = [];
    for (const ws of wb.worksheets) {
      out.push(`Sheet ${ws.name}`);
      ws.eachRow({ includeEmpty: false }, (row) => { if (out.length < 3000) out.push(row.values.slice(1).map((v) => (v && typeof v === 'object' ? v.result ?? v.text ?? '' : v ?? '')).join(' | ')); });
    }
    return out.join('\n');
  }
  if (ext === '.pptx') {
    const zip = await JSZip.loadAsync(await fs.readFile(file));
    const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    const out = [];
    for (const s of slides) out.push((await zip.file(s).async('string')).replace(/<a:p>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' '));
    return out.join('\n');
  }
  const raw = await fs.readFile(file, 'utf8');
  return /\.html?$/.test(ext) ? raw.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ') : raw;
}

let old = {};
try { old = JSON.parse(await fs.readFile(indexFile, 'utf8')).files || {}; } catch { /* first run */ }
const files = {};
let scanned = 0;
let extracted = 0;
let failed = 0;
const save = async (done) => {
  await fs.mkdir(path.dirname(indexFile), { recursive: true });
  await fs.writeFile(`${indexFile}.tmp`, JSON.stringify({ updated: Date.now(), complete: done, roots, files: done ? files : { ...old, ...files } }));
  await fs.rename(`${indexFile}.tmp`, indexFile);
};

for (const root of roots) {
  for await (const file of walk(root)) {
    const ext = path.extname(file).toLowerCase();
    if (!DOC_EXT.has(ext) && !TEXT_EXT.has(ext)) continue;
    if (++scanned > maxFiles) break;
    let st;
    try { st = await fs.stat(file); } catch { continue; }
    if (st.size > (DOC_EXT.has(ext) ? MAX_DOC_BYTES : MAX_TEXT_BYTES) || st.size === 0) continue;
    const prev = old[file];
    if (prev && prev.mtime === st.mtimeMs) { files[file] = prev; continue; }
    try {
      const text = String(await extract(file, ext)).replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT);
      files[file] = { mtime: st.mtimeMs, size: st.size, text };
      extracted++;
    } catch {
      files[file] = { mtime: st.mtimeMs, size: st.size, text: '', error: true };
      failed++;
    }
    if (extracted && extracted % 100 === 0) {
      parentPort.postMessage({ progress: { scanned, extracted } });
      await save(false);
    }
  }
}
await save(true);
parentPort.postMessage({ done: { files: Object.keys(files).length, extracted, failed } });
