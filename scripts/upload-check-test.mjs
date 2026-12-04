// After an upload, Agent Studio reports what each upload box holds and warns about a file in the
// wrong box. Run: node scripts/upload-check-test.mjs  (a local test page; no website is visited)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { AgentBrowser, uploadReport } from '../server/browser.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info && !ok ? ` (${info})` : ''}`); if (!ok) failed++; };

check('a cover letter in the résumé box is warned about', /WARNING: Alex_Doe_Cover_Letter\.docx is in the Resume box/.test(uploadReport([{ label: 'Resume', file: 'Alex_Doe_Cover_Letter.docx' }, { label: 'Cover letter', file: '' }])));
check('a résumé in the cover letter box is warned about', /WARNING: Alex_Doe_Resume\.docx is in the Cover letter box/.test(uploadReport([{ label: 'Resume', file: '' }, { label: 'Cover letter', file: 'Alex_Doe_Resume.docx' }])));
check('the right files in the right boxes: no warning', !/WARNING/.test(uploadReport([{ label: 'Résumé', file: 'Alex_Doe_Resume.docx' }, { label: 'Cover letter', file: 'Alex_Doe_Cover_Letter.docx' }])));
check('no upload boxes: nothing', uploadReport([]) === '');

// Aerwave's layout (2026-10-19): one section naming both, a box under each heading.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'up-'));
fs.writeFileSync(path.join(dir, 'Alex_Doe_Resume.docx'), 'r');
fs.writeFileSync(path.join(dir, 'Alex_Doe_Cover_Letter.docx'), 'c');
fs.writeFileSync(path.join(dir, 'form.html'), `<!doctype html><body><section><p>Upload your Résumé and Cover letter below.</p>
<h3>Résumé *</h3><div><input type="file" id="r"></div>
<h3>Cover letter</h3><div><input type="file" id="c"></div>
<h3>Portfolio</h3><div><span>Attached: Alex_Doe_Resume.docx</span></div></section></body>`);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`file://${path.join(dir, 'form.html')}`);
const agentBrowser = Object.create(AgentBrowser.prototype);
agentBrowser.getPage = async () => page;
await page.locator('#r').setInputFiles(path.join(dir, 'Alex_Doe_Cover_Letter.docx'));
let state = await agentBrowser.uploadState();
check('each box is named by its own heading', state.map((b) => b.label.toLowerCase()).join() === 'résumé,cover letter', JSON.stringify(state));
check('the file the browser holds is read', state[0].file === 'Alex_Doe_Cover_Letter.docx' && state[1].file === '', JSON.stringify(state));
check('the misplaced cover letter is warned about', /WARNING: Alex_Doe_Cover_Letter\.docx is in the Résumé box/i.test(uploadReport(state)));
await page.locator('#r').setInputFiles(path.join(dir, 'Alex_Doe_Resume.docx'));
await page.locator('#c').setInputFiles(path.join(dir, 'Alex_Doe_Cover_Letter.docx'));
state = await agentBrowser.uploadState();
check('fixed: both right, no warning', !/WARNING/.test(uploadReport(state)) && state[0].file === 'Alex_Doe_Resume.docx', uploadReport(state));
// A site that swaps the box for a file-name label once a file is attached.
await page.setContent(`<!doctype html><body><h3>Resume/CV</h3><input type="file" id="r" style="display:none"><span class="chip">Alex_Doe_Cover_Letter.docx</span><h3>Cover Letter</h3><input type="file" id="c"></body>`);
state = await agentBrowser.uploadState();
check('a file name the page shows after the box counts', state[0].file === 'Alex_Doe_Cover_Letter.docx' && state[1].file === '', JSON.stringify(state));
check('...and is warned about when it is in the wrong box', /WARNING/.test(uploadReport(state)));
await browser.close();

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
