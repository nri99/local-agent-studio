// Expert review (llm.js reviewModelFor, agent.js reviewWork): a bigger model writes the final review while
// the agent's own model does the work. Big brain, fast hands (2026-11-12). Run: node scripts/expert-review-test.mjs
import fs from 'node:fs';
import { reviewModelFor, settings } from '../server/llm.js';

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const saved = settings.reviewModel;
try {
  delete settings.reviewModel;
  check('no reviewer set: the agent reviews its own work', reviewModelFor('Qwen3.5-9B-IQ4_XS') === 'Qwen3.5-9B-IQ4_XS');
  settings.reviewModel = 'Qwen3.8-Flash-Next-P256-UD-IQ1_S';
  check('a reviewer set: the 9B\'s work is reviewed by the big model', reviewModelFor('Qwen3.5-9B-IQ4_XS') === 'Qwen3.8-Flash-Next-P256-UD-IQ1_S');
  check('the big model itself reviews its own work (no swap to itself)', reviewModelFor('Qwen3.8-Flash-Next-P256-UD-IQ1_S') === 'Qwen3.8-Flash-Next-P256-UD-IQ1_S');
  settings.reviewModel = '   ';
  check('a blank setting counts as none', reviewModelFor('Qwen3.5-9B-IQ4_XS') === 'Qwen3.5-9B-IQ4_XS');
} finally {
  if (saved === undefined) delete settings.reviewModel; else settings.reviewModel = saved;
}
// Model tiers (2026-11-14): an agent on the everyday model gets its role's tier model; a picked model stays.
{
  const { tierModelFor } = await import('../server/llm.js');
  const savedTiers = settings.tiers;
  try {
    settings.tiers = { everyday: 'Qwen3.5-9B-IQ4_XS', coder: 'Qwen3.6-35B-A3B-UD-IQ3_S' };
    check('tiers: a Coder agent on the everyday model uses the coding tier model', tierModelFor('Qwen3.5-9B-IQ4_XS', 'coder') === 'Qwen3.6-35B-A3B-UD-IQ3_S');
    check('tiers: roles without a tier keep the everyday model', tierModelFor('Qwen3.5-9B-IQ4_XS', 'researcher') === 'Qwen3.5-9B-IQ4_XS');
    check('tiers: an agent put on another model (or a --model benchmark) keeps it', tierModelFor('Some-Other-Model', 'coder') === 'Some-Other-Model');
    delete settings.tiers;
    check('tiers: no setting changes nothing', tierModelFor('Qwen3.5-9B-IQ4_XS', 'coder') === 'Qwen3.5-9B-IQ4_XS');
  } finally { if (savedTiers === undefined) delete settings.tiers; else settings.tiers = savedTiers; }
}
// reviewWork: running it needs a model, so its wiring is checked in the source.
const src = ['agent.js', 'agentprompt.js'].map((f) => fs.readFileSync(new URL('../server/' + f, import.meta.url), 'utf8')).join('\n'); // the prompt moved to agentprompt.js
const body = src.slice(src.indexOf('  reviewPacket(turnStart, finalAnswer'), src.indexOf('// Hands a subtask to a new helper agent'));
check('reviewWork asks the reviewer model, thinking allowed for an expert', /const reviewer = reviewModelFor\(this\.model\)/.test(body) && /await ask\(reviewer, expert\)/.test(body));
check('an expert that cannot run falls back to the agent\'s own self-check', /await ask\(this\.model, false\)/.test(body) && /unavailable/.test(body));
check('the notice names the expert reviewer', /Expert review \(\$\{reviewer\}\)/.test(body));
// Expert planning: complex requests only.
const { needsExpertPlan } = await import('../server/agent.js');
const car = 'I\'m 23 and have USAA. Find the cheapest rental car at the Albuquerque airport (ABQ), picking up January 23, 2027 at 5:00 PM and returning January 26, 2027 at 7:00 AM, counting the under-25 fee and whether booking through USAA waives it. Give the total and where to book.';
check('a cheapest-total rental search gets an expert plan', needsExpertPlan(car));
check('a 3-day itinerary gets one too', needsExpertPlan('Plan my 3 days in Albuquerque with the flight times I gave you, including food and a budget for each day'));
check('short lookups do not (planning costs a model swap)', !needsExpertPlan('What will the weather be in Springfield tomorrow?') && !needsExpertPlan('What is 2+2? Answer with just the number.') && !needsExpertPlan('Find the cheapest flight to ABQ'));
check('the plan goes into the agent\'s task context, once per request', /const plan = ctx\.expertPlan \?/.test(src) && /\$\{playbooks\}\$\{plan\}/.test(src) && /this\.expertPlanFor === request/.test(src) && /await this\.expertPlan\(abort\.signal\)/.test(src));
check('no expert plan for helpers, lessons or practice runs, or when the agent already is the big model', /planner === this\.model \|\| this\.parentId \|\| !\(coding \? /.test(src) && /needsExpertPlan\(request\)\)\) return/.test(src) && /workspaces\[\\\\\/\]\(eval\|practice\)/.test(src));
check('coding tasks get an expert plan even with the setting off, with coding instructions (2026-11-14)', /const coding = this\.role === 'coder';/.test(src) && /settings\.expertPlan !== true && !coding/.test(src) && /This is a coding task\. Your plan must name/.test(src) && /!coding && \/\^\(eval\|practice:\) \//.test(src));
// Denials: an expert reviewer still reviews, told what was denied.
check('after a denied action an expert reviewer still reviews', /reviewModelFor\(this\.model\) !== this\.model \|\| !turn\.some\(\(m\) => m\.role === 'tool' && m\.content\.startsWith\('The user denied'\)\)/.test(src));
check('the review packet lists denied actions and forbids asking for them again', /ACTIONS THE USER DENIED \(never mark anything missing because of these/.test(body));
// 2026-11-12: the fact check's send-back and the fix limit ended a task before the review; now the expert goes first.
const factAt = src.indexOf('if (worthChecking(claims) && !factChecked) {'), earlyReview = src.lastIndexOf('const missing = await this.reviewWork(turnStart(), content, abort.signal);', factAt);
check('an expert reviewer reviews before the fact check can send the answer back', earlyReview > 0 && factAt - earlyReview < 3000 && /!checked && expertOn\(\) && \(turnCalls\.length/.test(src));
check('small lookups get the expert review too (the user, 2026-11-12: always check)', /\(turnCalls\.length \|\| content\.length > 400\)/.test(src) && !/const smallLookup/.test(src));
check('the planner warns about whole-rental totals vs per-day prices', /a total for the whole rental or stay, or a price per day or night/.test(src));
// 2026-11-14 c-write-tests: the review saw the first drafts of a test file, never the final one.
{
  const { Agent } = await import('../server/agent.js');
  const os = await import('node:os'); const path = await import('node:path');
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-'));
  fs.writeFileSync(path.join(ws, 'cart.test.js'), 'FINAL VERSION: assert.equal(total(it(50)), 53.5);');
  const call = (content) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name: 'write_file', arguments: JSON.stringify({ path: 'cart.test.js', content }) } }] });
  const fake = Object.assign(Object.create(Agent.prototype), { workspace: ws, evidence: [], messages: [{ role: 'user', content: 'Write cart.test.js covering exactly $50' }, call('draft 1'), { role: 'tool', tool_name: 'write_file', content: 'Created' }, call('draft 2'), { role: 'tool', tool_name: 'write_file', content: 'Updated' }] });
  let packet = '';
  try { packet = Agent.prototype.reviewPacket.call(fake, 0, 'Done: tests written.', true); } catch (e) { packet = 'ERROR ' + e.message; }
  check('the review packet shows the final file from disk, once', /FILES THE AGENT WROTE, AS THEY ARE NOW/.test(packet) && /FINAL VERSION: assert\.equal\(total\(it\(50\)\)/.test(packet) && packet.split('--- cart.test.js').length === 2, packet.slice(0, 300));
  fs.rmSync(ws, { recursive: true, force: true });
}
check('the final check keeps a fixed reply shape: no correction that breaks it, no note under it (g-phones-table, 2026-11-15)', src.includes("if (fixed && fixedEnding(req) && (fixed.includes('**Expert check:**') || (wrongLineCount(req, fixed) && !wrongLineCount(req, finalAnswer)))) fixed = null;"));
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
