// fetch_url repeat reads (2026-11-15 real-ai-rumors: one page read 3 times, two others twice; the task timed out):
// a 2nd read of the same page gets a short excerpt, a 3rd is refused; another part of the page still reads.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createTools } from '../server/tools.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const body = '<html><head><title>AI rumors</title></head><body>' + '<p>Rumor: a new model is coming soon, according to several reports. '.repeat(300) + '</p></body></html>';
const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(body); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/rumors`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-'));
try {
  const tools = createTools({ workspace: tmp, messages: [], browser: { page: null, readUrl: async (u, offset = 0) => `URL: ${u}
Title: AI rumors
${body.replace(/<[^>]+>/g, '').slice(offset, offset + 5000)}` }, currentRequest: () => 'latest AI model rumors' });
  const first = String(await tools.fetch_url.run({ url }));
  const second = String(await tools.fetch_url.run({ url }));
  const third = String(await tools.fetch_url.run({ url }));
  const other = String(await tools.fetch_url.run({ url, offset: 5000 }));
  check('the first read is the full page', first.length > 3000 && !/already read/.test(first), String(first.length));
  check('a second read is a short excerpt with a note', /already read this page/.test(second) && second.length < 2200, String(second.length));
  check('a third read is refused', /^Not read: you have read this exact page twice/.test(third), third.slice(0, 80));
  check('another part of the page still reads', !/^Not read/.test(other) && other.length > 500, other.slice(0, 80));
} finally { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
