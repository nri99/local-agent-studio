// Engine settings (llm.js) save only their own key into the settings file (2026-11-20): writing the whole in-memory
// copy, loaded at startup, overwrote what other code had saved since: cloud providers, prices, the monthly cap.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-merge-'));
const file = path.join(tmp, 'settings.json');
process.env.AGENT_STUDIO_SETTINGS_FILE = file;
fs.writeFileSync(file, JSON.stringify({ engine: 'llamacpp', autopilot: false, practice: true }));
const llm = await import('../server/llm.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
// After startup, other code saves cloud settings straight to the file (cloud.js, cost.js, keystore's provider).
const later = JSON.parse(fs.readFileSync(file, 'utf8'));
later.cloud = { enabled: true, providers: { google: { name: 'Google AI Studio', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', models: ['gemini-4-hydrogen'] } }, prices: { 'cloud:google/gemini-4-hydrogen': { in: 1.5, out: 7.5 } }, monthlyCapUsd: 20 };
later.memoryDir = 'D:/notes';
fs.writeFileSync(file, JSON.stringify(later));
llm.setOption('autopilot', true);
llm.setUnloadAfter(45);
llm.setSlots(2);
const now = JSON.parse(fs.readFileSync(file, 'utf8'));
check('turning the autopilot on keeps the cloud providers, prices and cap saved since startup', now.cloud?.providers?.google?.models?.[0] === 'gemini-4-hydrogen' && now.cloud.prices['cloud:google/gemini-4-hydrogen'].in === 1.5 && now.cloud.monthlyCapUsd === 20, JSON.stringify(now.cloud));
check('...and the memory folder', now.memoryDir === 'D:/notes');
check('the changed engine settings are saved', now.autopilot === true && now.unloadAfterMinutes === 45 && now.slots === 2, JSON.stringify(now));
check('settings nobody changed are left as they were', now.practice === true && now.engine === 'llamacpp');
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
