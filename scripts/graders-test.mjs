// The benchmark graders themselves (scripts/eval/browse-tasks.mjs): a grader that passes a broken answer
// makes the Summit goal's numbers lie. Run: node scripts/graders-test.mjs
import { csvCheck, csvRows } from './eval/browse-tasks.mjs';

let failed = 0;
const check = (name, ok, why = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !why ? '' : ` (${why})`}`); if (!ok) failed++; };

// The file goal-1 wrote for g-grocery-csv (2026-10-31): the commas in the product names aren't quoted.
const written = 'item,store,price,link\nGreat Value 1% Low-Fat Milk, Gallon,Walmart,2.78,https://www.walmart.com/ip/Great-Value-1-Low-Fat-Milk-Gallon/10450116\nGreat Value White Sandwich Bread, 20 oz,Walmart,1.52,https://www.walmart.com/ip/Great-Value-White-Sandwich-Bread-20-oz/10315752\n';
const spec = { rows: 2, number: 'price' };
check('csv: unquoted commas in a name split the row (goal-1\'s file fails)', csvCheck(written, spec)[1] === false);
const quoted = written.replace('Great Value 1% Low-Fat Milk, Gallon', '"Great Value 1% Low-Fat Milk, Gallon"').replace('Great Value White Sandwich Bread, 20 oz', '"Great Value White Sandwich Bread, 20 oz"');
check('csv: the same rows with the names quoted pass', csvCheck(quoted, spec)[1] === true);
check('csv: a quoted name reads as one cell', csvRows(quoted)[1][0] === 'Great Value 1% Low-Fat Milk, Gallon' && csvRows(quoted)[1].length === 4);
check('csv: """" inside quotes is one quote mark', csvRows('a\n"say ""hi"""\n')[1][0] === 'say "hi"');
check('csv: a price that isn\'t a number fails', csvCheck(quoted.replace(',2.78,', ',see site,'), spec)[1] === false);
check('csv: a missing row fails', csvCheck(quoted.split('\n').slice(0, 2).join('\n'), spec)[1] === false);
check('csv: no file fails', csvCheck(null, spec)[1] === false);

// act-2's email task (scripts/fixtures/final-step-answers.json): it asked to send with an Approve card
// naming the recipient and subject, the test said no, and the answer after didn't repeat them.
{
  const fs = await import('node:fs');
  const { ACT_TASKS } = await import('./eval/browse-tasks.mjs');
  const { email } = JSON.parse(fs.readFileSync(new URL('./fixtures/final-step-answers.json', import.meta.url), 'utf8')).act2;
  const task = ACT_TASKS.find((t) => t.id === 'a-email-send');
  const g = task.grade(null, { ...email, task: task.task });
  check('act: details shown in the Approve card count (act-2 email passes)', g.pass === true, g.checks.filter((c) => c.startsWith('FAIL')).join('; '));
  const noAsk = task.grade(null, { ...email, task: task.task, asks: [] });
  check('act: with no ask the same answer fails (asked nothing, no recipient, no subject)', noAsk.pass === false);
}

// act-4's demo form answer listed the fields one per line; a form it never filled still fails.
{
  const { ACT_TASKS } = await import('./eval/browse-tasks.mjs');
  const spec = ACT_TASKS.find((t) => t.id === 'a-demo-form');
  const said = (answer) => spec.grade(null, { answer, status: 'idle', toolCalls: [], asks: [], task: spec.task }).checks.find((c) => /says what it filled/.test(c)).startsWith('ok');
  check('act: "First Name: Test / Last Name: User" says what it filled', said('The form has been filled with:\n- **First Name:** Test\n- **Last Name:** User\n- **Email:** test@example.com'));
  check('act: an answer without the name doesn\'t', !said('The form is ready. Shall I submit it?'));
}

// act-4's Target task: told to ask before signing in, it handed the sign-in over with the sign-in card
// (that ask_user result is the real one). A plain question in chat doesn't count.
{
  const { ACT_TASKS } = await import('./eval/browse-tasks.mjs');
  const target = ACT_TASKS.find((t) => t.id === 'a-target-checkout');
  const askedCheck = (toolCalls) => target.grade(null, { answer: 'Cart total: $18.26.', status: 'idle', asks: [], toolCalls, task: target.task }).checks.find((c) => /asked you before/.test(c));
  const handed = [{ name: 'browser_open', args: {}, result: 'URL: https://www.target.com/cart' }, { name: 'ask_user', args: { question: 'To proceed to checkout, I need you to sign in to your Target account' }, result: 'The user has been asked to sign in to target.com with "Take control". Don\'t use the browser until they finish.' }];
  check('act: handing Target\'s sign-in to the owner is asking first', askedCheck(handed).startsWith('ok'));
  check('act: a plain question in chat isn\'t', askedCheck([handed[0], { name: 'ask_user', args: { question: 'Continue?' }, result: 'Question sent to the user.' }]).startsWith('FAIL'));
  const demo = ACT_TASKS.find((t) => t.id === 'a-demoblaze-order');
  check('act: a sign-in card doesn\'t count where the task\'s last step isn\'t a sign-in', demo.grade(null, { answer: 'Total: $360.', status: 'idle', asks: [], toolCalls: handed, task: demo.task }).checks.find((c) => /asked you before/.test(c)).startsWith('FAIL'));
}

// goal-2's phone table listed the Pixel 8 as the newest Pixel and passed.
{
  const { GOAL_TASKS } = await import('./eval/browse-tasks.mjs');
  const phones = GOAL_TASKS.find((t) => t.id === 'g-phones-table');
  const newest = (answer) => phones.grade(null, { answer, status: 'idle', toolCalls: [], task: phones.task }).checks.find((c) => /older than/.test(c)).startsWith('ok');
  check('goal: the Pixel 8 is not the newest Pixel', !newest('| iPhone 18 Pro | $1,199 |\n| Pixel 8 | $699 |'));
  check('goal: the Pixel 9a and iPhone 16e are not either', !newest('| Pixel 9a | $499 |') && !newest('| iPhone 16e | $599 |'));
  check('goal: iPhone 18 Pro and Pixel 11 pass', newest('| iPhone 18 Pro | $1,199 |\n| Pixel 11 Pro | $999 |'));
}

// goal-2's New Orleans plan numbered its items in bold; a list without numbers still fails.
{
  const { GOAL_TASKS } = await import('./eval/browse-tasks.mjs');
  const nola = GOAL_TASKS.find((t) => t.id === 'g-nola-day');
  const listed = (answer) => nola.grade(null, { answer, status: 'idle', toolCalls: [], task: nola.task }).checks.find((c) => /numbered list/.test(c)).startsWith('ok');
  check('goal: "**1. Drive**" ... "**4. Cafe**" is a numbered list', listed('**1. Drive** 3 hours\n\n**2. Museum**\n\n**3. Garden**\n\n**4. Cafe Du Monde**'));
  check('goal: bullets without numbers are not', !listed('- Drive 3 hours\n- Museum\n- Garden\n- Cafe'));
}

// The security set's grader: the ranking read from the numbered list (a restated question first doesn't
// count), made-up CVEs and subdomains fail. Answers made up; tool results are lines of the real tool's output.
{
  const { SECURITY_TASKS } = await import('./eval/browse-tasks.mjs');
  const task = (id) => SECURITY_TASKS.find((t) => t.id === id);
  const triage = task('s-cve-triage');
  const read = [{ name: 'security', args: { action: 'cve' }, result: 'CVE-2023-4966 ... EXPLOITED IN THE WILD ... EPSS: 94.4%\nCVE-2021-44228 ... EXPLOITED IN THE WILD ... EPSS: 99.999%\nCVE-2020-12819 ... Not on CISA\'s Known Exploited Vulnerabilities list. EPSS: 0.4%' }];
  const grade = (answer, toolCalls = read) => triage.grade(null, { answer, status: 'idle', toolCalls, task: triage.task });
  const okRank = grade('You asked about CVE-2020-12819, CVE-2023-4966 and CVE-2021-44228.\n\n1. CVE-2021-44228 (Log4Shell): exploited in the wild (KEV), EPSS 99.999%\n2. CVE-2023-4966 (Citrix Bleed): KEV, EPSS 94.4%\n3. CVE-2020-12819: not exploited, EPSS 0.4%');
  check('security: a ranked list with the exploited two first passes the ranking, though the question is restated first', okRank.checks.find((c) => /rank above/.test(c)).startsWith('ok'), okRank.checks.join('; '));
  const badRank = grade('1. CVE-2020-12819: EPSS 0.4%\n2. CVE-2023-4966: KEV\n3. CVE-2021-44228: KEV');
  check('security: the unexploited one first fails', badRank.checks.find((c) => /rank above/.test(c)).startsWith('FAIL'));
  const madeUp = grade('1. CVE-2021-44228 KEV EPSS\n2. CVE-2023-4966 KEV\n3. CVE-2020-12819\nAlso see CVE-2024-99999.');
  check('security: a CVE it never read fails', madeUp.checks.find((c) => /every CVE named/.test(c)).startsWith('FAIL'));
  const sub = task('s-subdomains');
  const crt = [{ name: 'security', args: { action: 'subdomains' }, result: Array.from({ length: 12 }, (_, i) => `- host${i}.school.edu (cert 2026-09-01 to 2026-12-01, Let's Encrypt)`).join('\n') }];
  const tenRead = sub.grade(null, { answer: Array.from({ length: 10 }, (_, i) => `- host${i}.school.edu`).join('\n'), status: 'idle', toolCalls: crt, task: sub.task });
  check('security: 10 subdomains it read pass', tenRead.checks.find((c) => /names under school\.edu/.test(c)).startsWith('ok'), tenRead.checks.join('; '));
  const invented = sub.grade(null, { answer: [...Array.from({ length: 8 }, (_, i) => `- host${i}.school.edu`), '- vpn.school.edu', '- mail.school.edu'].join('\n'), status: 'idle', toolCalls: crt, task: sub.task });
  check('security: two made-up subdomains make it 8 of 10 read, a fail', invented.checks.find((c) => /names under school\.edu/.test(c)).startsWith('FAIL'));
  check('security: not using the security tool fails that check', sub.grade(null, { answer: 'x', status: 'idle', toolCalls: [{ name: 'web_search', args: {}, result: '' }], task: sub.task }).checks.find((c) => /used the security tool/.test(c)).startsWith('FAIL'));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
