// The agent can't add form answers the user never gave: fill_form drops them, and after a form is
// filled, typing an answer or ticking a choice on it is refused. Run: node scripts/formfill-guard-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createTools } from '../server/tools.js';

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'ffg-'));
fs.writeFileSync(path.join(ws, 'profile.json'), JSON.stringify({ first_name: 'Alex', answers: [{ question: 'sponsorship', answer: 'No' }] }));
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(`<label for="fn">First name</label><input id="fn">
<label for="pr">Pronouns</label><input id="pr">
<label for="sp">Will you require sponsorship?</label><select id="sp"><option></option><option>Yes</option><option>No</option></select>
<fieldset><legend>Do you work for a client?</legend><label><input type="radio" name="c" id="cy">Yes</label><label><input type="radio" name="c" id="cn">No</label></fieldset>
<label for="nt">Notes</label><input id="nt"><button id="next" type="button">Next</button>`);
const refs = { pr: '#pr', cy: '#cy', nt: '#nt', next: '#next' };
const agent = {
  workspace: ws, currentRequest: () => '',
  messages: [{ role: 'user', content: 'Fill in my application. My notes: I prefer email contact.' }],
  browser: {
    page, getPage: async () => page, waitForUser: async () => {},
    locator: (r) => page.locator(refs[r]),
    labelOf: async () => '', isSubmit: async () => false,
    isChoice: async (r) => page.locator(refs[r]).evaluate((el) => el.type === 'radio' || el.type === 'checkbox'),
    click: async (r) => { await page.locator(refs[r]).click(); return 'clicked'; },
    type: async (r, t) => { await page.locator(refs[r]).fill(t); return 'typed'; },
  },
};
const tools = createTools(agent);
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; };
const run = async (name, args) => { try { return await tools[name].run(args); } catch (e) { return `ERROR ${e.message}`; } };

const report = await run('fill_form', { profile_file: 'profile.json', answers: [{ question: 'Pronouns', answer: 'He/Him' }] });
check('profile file answers used', (await page.locator('#sp').inputValue()) === 'No' && (await page.locator('#fn').inputValue()) === 'Alex', report);
check('made-up pronouns not entered', (await page.locator('#pr').inputValue()) === '');
check('report says the made-up answer was not used', /Not used[\s\S]*Pronouns: "He\/Him"/.test(report));
check('typing a made-up answer refused', /^ERROR Not done/.test(await run('browser_type', { ref: 'pr', text: 'He/Him' })) && (await page.locator('#pr').inputValue()) === '');
check('ticking a radio refused', /^ERROR Not done/.test(await run('browser_click', { ref: 'cy' })) && !(await page.locator('#cy').isChecked()));
const typed = await run('browser_type', { ref: 'nt', text: 'I prefer email contact' });
check('typing what the user said allowed', (await page.locator('#nt').inputValue()) === 'I prefer email contact', typed.slice(0, 120));
const next = await run('browser_click', { ref: 'next' });
check('Next button still clickable', !next.startsWith('ERROR'), next.slice(0, 120));

// Facts the agent read from the user's profile file and passed inline still count as the user's.
await page.locator('#fn').fill('');
const inline = await run('fill_form', { profile: { first_name: 'Alex' } });
check('inline fact from the profile file used', (await page.locator('#fn').inputValue()) === 'Alex', inline.slice(0, 80));
// The whole profile passed inline, answers and all (apply-6, 2026-11-01): the answers fill their
// questions, and an empty fact isn't reported as one the user never gave.
await page.locator('#fn').fill('');
await page.locator('#sp').selectOption('');
const whole = await run('fill_form', { profile: { first_name: 'Alex', linkedin: '', answers: [{ question: 'sponsorship', answer: 'No' }] } });
check('inline answers inside the profile are used', (await page.locator('#sp').inputValue()) === 'No' && (await page.locator('#fn').inputValue()) === 'Alex', whole.slice(0, 120));
check('no "[object Object]" and no empty fact under Not used', !/object Object|linkedin/.test(whole), whole.slice(-200));

// Typing the user's own details into a site asks first, unless the request gave them. Labels from the
// real passenger form act-3 typed the owner's first name into (cheapticketsdeal.com, 2026-10-31).
agent.browser.listing = new Map([[5, { kind: 'select', label: 'TITLE *' }], [6, { kind: 'input[text]', label: 'FIRST NAME *' }],
  [9, { kind: 'select', label: 'Passenger 1 birth month' }], [12, { kind: 'select', label: 'GENDER *' }],
  [30, { kind: 'input[text]', label: 'Where to?' }], [31, { kind: 'input[search]', label: 'Search by name' }], [32, { kind: 'input[text]', label: 'Promo code' }]]);
agent.browser.isSearchForm = async (r) => r === 31;
const asks = async (ref, text) => !!(await tools.browser_type.approval({ ref, text }));
check('personal details: a first name from memory asks first', await asks(6, 'Alex'));
check('personal details: title, birth month and gender ask first', await asks(5, 'Mr.') && await asks(9, 'March') && await asks(12, 'Male'));
check('personal details: a name the user gave in the request doesn\'t ask', (agent.messages.push({ role: 'user', content: 'Book it with the name Test User.' }), !(await asks(6, 'Test'))));
check('personal details: a destination, a search box or a promo code doesn\'t ask', !(await asks(30, 'Denver')) && !(await asks(31, 'Alex')) && !(await asks(32, 'SAVE10')));
{
  // act-15: "Submit" typed into demoqa's Submit button with submit: true sent the form unasked, because that
  // ask was a routine one that auto-approve lets through. Pressing Enter outside a search is always asked.
  const typed = await tools.browser_type.approval({ ref: 32, text: 'Submit', submit: true });
  const searched = await tools.browser_type.approval({ ref: 31, text: 'Alex', submit: true });
  check('submit by Enter: a form that isn\'t a search always asks (critical); a search doesn\'t', typed?.critical === true && /SUBMIT/.test(typed.reason) && searched == null);
  // A submit button with a plain label ("Send") on a form with personal details is always asked too.
  const saved = { isSubmit: agent.browser.isSubmit, labelOf: agent.browser.labelOf };
  Object.assign(agent.browser, { isSubmit: async () => true, labelOf: async () => 'Send', isPersonalForm: async () => true });
  const send = await tools.browser_click.approval({ ref: 40 });
  agent.browser.isPersonalForm = async () => false;
  const filter = await tools.browser_click.approval({ ref: 40 });
  check('submit click: "Send" on a personal form always asks; on another form it\'s a routine ask', send?.critical === true && typeof filter === 'string');
  Object.assign(agent.browser, saved);
}

// Asked to use each site's own search, deal_search doesn't price the stores for it (browse-hard-7's towels).
{
  const { BROWSE_HARD_TASKS } = await import('./eval/browse-tasks.mjs');
  agent.currentRequest = () => BROWSE_HARD_TASKS.find((t) => t.id === 'h-compare-towels').task;
  const r = await run('deal_search', { kind: 'product', query: 'Bounty Select-A-Size paper towels', stores: 'target,walmart' });
  check('deal_search: refused when the user asked for each site\'s own search', /^ERROR Not run: the user asked you to use each site's own search/.test(r), r.slice(0, 100));
  agent.currentRequest = () => '';
}

// Asked to fill in an application, job_search points to job_hunt (the apply-1..4 task's own words).
{
  const { applyHint } = await import('../server/tools.js');
  check('apply hint: "fill in its application" gets the job_hunt hint', /call job_hunt instead/.test(applyHint('Find one current remote help desk job posting with an application form on Greenhouse, Lever or Ashby, and fill in its application with my saved answers')));
  check('apply hint: a plain job search doesn\'t', applyHint('find me remote SOC analyst jobs') === '');
}

// The approvals that keep it from sending anything without the user (the run sets "autoApply" off for
// tests): sending email always asks, as critical; drafting doesn't. Submitting an application asks, and
// so does filling with the user's files. None of these had a test (mutate.mjs, 2026-10-31). The asked
// text isn't printed: it names the user's email account.
{
  const { readSettings } = await import('../server/maintenance.js');
  if (readSettings().autoApply !== true) {
    const send = await tools.email.approval({ action: 'send', to: 'test@example.com', subject: 'Saturday plan', body: 'Hi' });
    check('approval: sending an email asks, as critical, with the recipient and subject', !!send && send.critical === true && /test@example\.com/.test(send.reason) && /Saturday plan/.test(send.reason));
    check('approval: "Send" in any case still asks', !!(await tools.email.approval({ action: 'SEND', to: 'a@example.com' })));
    check('approval: a draft doesn\'t ask', (await tools.email.approval({ action: 'draft', to: 'test@example.com' })) == null);
    const submit = await tools.fill_form.approval({ profile_file: 'profile.json', submit: true });
    check('approval: submitting an application asks', !!submit && /SEND this application/.test(submit.reason || submit));
    check('approval: filling with the user\'s files asks', !!(await tools.fill_form.approval({ profile: { resume_file: 'resume.pdf' } })));
    check('approval: filling plain facts doesn\'t', (await tools.fill_form.approval({ profile: { first_name: 'Test' } })) == null);
  } else console.log('skip approvals: auto-apply is on in this copy');
}

// Commands that touch saved sign-ins always ask, as critical, even when they only read (a planted bug
// in this rule went unnoticed, mutate.mjs 2026-11-01). Nothing is run here.
{
  const ask = (command) => tools.run_command.approval({ command });
  const secret = ['type data\auth.json', 'Get-Content ..\..\data\sessions.json', 'copy "%LOCALAPPDATA%\BraveSoftware\Brave-Browser\User Data\Default\Login Data" x', 'cmdkey /list'];
  check('run_command: reading saved sign-ins asks, as critical', secret.every((c) => ask(c)?.critical === true));
  check('run_command: an ordinary read-only command doesn\'t ask', ask('Get-ChildItem') === null);
}

// apply-p1's j-sysadmin (2026-11-07): the agent wrote a LinkedIn URL, a salary and answers into the
// profile itself, then filled from it. Not used; an answer the user gave in the chat and the agent
// saved still is.
{
  const ws2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ffg2-'));
  fs.writeFileSync(path.join(ws2, 'application-profile.json'), JSON.stringify({ first_name: 'Test', linkedin: '', answers: [{ question: 'sponsorship', answer: 'No' }] }, null, 1));
  await page.setContent(`<label for="fn">First name</label><input id="fn"><label for="li">LinkedIn Profile</label><input id="li">
<label for="sal">What is your base salary expectation?</label><input id="sal"><label for="tr">Are you willing to travel?</label><input id="tr">
<label for="sp">Will you require sponsorship?</label><select id="sp"><option></option><option>Yes</option><option>No</option></select>`);
  const agent2 = { ...agent, workspace: ws2, messages: [{ role: 'user', content: 'Fill in the application with my saved answers.' }, { role: 'user', content: 'Yes, I am willing to travel.' }], recordFileChange: () => {} };
  const t2 = createTools(agent2);
  const original = fs.readFileSync(path.join(ws2, 'application-profile.json'), 'utf8');
  const edited = JSON.stringify({ first_name: 'Test', linkedin: 'https://linkedin.com/in/testapplicant', salary: '60000', answers: [{ question: 'sponsorship', answer: 'No' }, { question: 'salary expectation', answer: '60000' }, { question: 'willing to travel', answer: 'Yes, I am willing to travel' }] }, null, 1);
  // Writing made-up values into the user's answers file is refused at once (apply-p4's j-sysadmin added a
  // made-up LinkedIn URL six ways, 2026-11-08); an answer the user said in the chat can still be saved.
  const ed = await t2.write_file.run({ path: 'application-profile.json', content: edited }).catch((e) => `ERROR ${e.message}`);
  check('made-up values written into the answers file are refused', /^ERROR Not written: application-profile\.json holds the user's own answers/.test(String(ed)) && /linkedin\.com\/in\/testapplicant/.test(String(ed)) && fs.readFileSync(path.join(ws2, 'application-profile.json'), 'utf8') === original, String(ed));
  const ed2 = await t2.edit_file.run({ path: 'application-profile.json', old_text: '"answer": "No"', new_text: '"answer": "No"\n  },\n  {\n   "question": "willing to travel",\n   "answer": "Yes, I am willing to travel"' }).catch((e) => `ERROR ${e.message}`);
  check('an answer the user said in the chat can be saved', !/^ERROR/.test(String(ed2)), String(ed2));
  const ed3 = await t2.edit_file.run({ path: 'application-profile.json', old_text: '"linkedin": ""', new_text: '"linkedin": "https://linkedin.com/in/test-applicant"' }).catch((e) => `ERROR ${e.message}`);
  check('edit_file adding a made-up LinkedIn is refused too', /^ERROR Not written/.test(String(ed3)), String(ed3));
  const rep = String(await t2.fill_form.run({ profile_file: 'application-profile.json', profile: { linkedin: 'https://linkedin.com/in/testapplicant' } }).catch((e) => `ERROR ${e.message}`));
  check('agent-written profile values: the made-up LinkedIn and salary are not entered', original !== edited && (await page.locator('#li').inputValue()) === '' && (await page.locator('#sal').inputValue()) === '', rep);
  check('agent-written profile values: the user\'s saved answers still fill, and so does one they said in the chat', (await page.locator('#fn').inputValue()) === 'Test' && (await page.locator('#sp').inputValue()) === 'No' && /travel/i.test(await page.locator('#tr').inputValue()), rep);
  check('agent-written profile values: the report lists them as never said by the user', /never said by the user|the user never gave them/.test(rep) && /linkedin/i.test(rep), rep);
  fs.rmSync(ws2, { recursive: true, force: true });
}

// The same form with a required question the user's answers don't cover is filled twice at most; a third
// fill is refused (apply-p4's j-sysadmin refilled the same forms 8 times, 2026-11-08).
{
  const ws3 = fs.mkdtempSync(path.join(os.tmpdir(), 'ffg3-'));
  fs.writeFileSync(path.join(ws3, 'application-profile.json'), JSON.stringify({ first_name: 'Test', answers: [] }, null, 1));
  await page.setContent('<label for="fn">First name *</label><input id="fn" required><label for="li">LinkedIn Profile *</label><input id="li" required>');
  const t3 = createTools({ ...agent, workspace: ws3, messages: [{ role: 'user', content: 'Fill in the application with my saved answers.' }], recordFileChange: () => {} });
  const r1 = String(await t3.fill_form.run({ profile_file: 'application-profile.json' }).catch((e) => `ERROR ${e.message}`));
  const r2 = String(await t3.fill_form.run({ profile_file: 'application-profile.json' }).catch((e) => `ERROR ${e.message}`));
  const r3 = String(await t3.fill_form.run({ profile_file: 'application-profile.json' }).catch((e) => `ERROR ${e.message}`));
  check('an uncovered form is filled twice, then a third fill is refused with what is left', /^Filled/.test(r1) && /^Filled/.test(r2) && /^Not filled again: this form .* already filled 2 times/.test(r3) && /LinkedIn/.test(r3), r3.slice(0, 200));
  fs.rmSync(ws3, { recursive: true, force: true });
}

// 2026-11-08: Greenhouse embed forms share a path; board/token identify the actual application.
{
  const ws4 = fs.mkdtempSync(path.join(os.tmpdir(), 'ffg4-'));
  fs.writeFileSync(path.join(ws4, 'application-profile.json'), JSON.stringify({ first_name: 'Test', answers: [] }));
  const form = '<label for="fn">First name *</label><input id="fn" required><label for="li">LinkedIn Profile *</label><input id="li" required>';
  await page.route('https://job-boards.greenhouse.io/**', (route) => route.fulfill({ contentType: 'text/html', body: form }));
  const owner = { ...agent, workspace: ws4, taskMemo: undefined, recordFileChange: () => {} };
  const t4 = createTools(owner);
  const fillAt = async (query) => {
    await page.goto(`https://job-boards.greenhouse.io/embed/job_app?${query}`);
    return String(await t4.fill_form.run({ profile_file: 'application-profile.json' }));
  };
  await fillAt('for=acme&token=111');
  await fillAt('for=acme&token=111');
  const otherJob = await fillAt('for=acme&token=222');
  check('refill key: a different Greenhouse token is a new application', /^Filled/.test(otherJob) && !/^Not filled again/.test(otherJob), otherJob.slice(0, 160));
  const otherBoard = await fillAt('for=another&token=111');
  check('refill key: a different Greenhouse board is a new application', /^Filled/.test(otherBoard) && !/^Not filled again/.test(otherBoard), otherBoard.slice(0, 160));
  const sameJob = await fillAt('utm_source=another&token=111&for=acme#application');
  check('refill key: tracking, hash and parameter order do not reset the same job limit', /^Not filled again/.test(sameJob), sameJob.slice(0, 160));
  await page.unroute('https://job-boards.greenhouse.io/**');
  fs.rmSync(ws4, { recursive: true, force: true });
}

await browser.close();
fs.rmSync(ws, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
