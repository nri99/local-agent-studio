// Free / Plan / Paid tags and their evidence (2026-11-22). The page snippets are copied from the real pages read that day
// (Google's and Cloudflare's pricing pages, OpenRouter's model list); the expected tags were read off those pages by hand.
// Temp evidence file; no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'billing-'));
process.env.AGENT_STUDIO_BILLING_FILE = path.join(tmp, 'billing.json');
const b = await import('../server/billing.js');
const { modelLabel, modelHint, modelOptionsHtml } = await import('../public/modellist.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };

const googleHtml = '<h2>Gemini 4 Hydrogen</h2><code>gemini-4-hydrogen</code><p>Brings intelligence to everyone.</p><table><tr><td>Input price</td><td>* Free of charge</td><td>* $1.50</td></tr><tr><td>Output price (including thinking tokens)</td><td>* Free of charge</td><td>* $7.50</td></tr></table>'
  + '<h2>Gemini 4 Argon</h2><code>gemini-4-argon</code><p>Our most capable model.</p><table><tr><td>Input price</td><td>* Not available</td><td>* $2.00 through November 30, 2026.</td></tr><tr><td>Output price</td><td>* Free of charge</td></tr></table><script>var x = "Free of charge";</script>';
const cfHtml = '<p>Free 10,000 Neurons per day Paid 10,000 Neurons per day $0.011 / 1,000 Neurons</p><aside>Note Some models require a paid billing method. This applies to <code>@cf/moonshotai/kimi-k2.6</code> , <code>@cf/zai-org/glm-5.3</code> , <code>@cf/deepseek-ai/deepseek-v4-pro-0813</code> , and <code>@cf/thinkingmachines/inkling-2-small</code>. You need a Workers Paid plan.</aside><p>@cf/openai/gpt-oss-120b 31,818 neurons</p>';
const orList = { data: [{ id: 'inclusionai/ling-3.2-flash:free', pricing: { prompt: '0', completion: '0' } }, { id: 'openai/gpt-oss-120b', pricing: { prompt: '0.00000009', completion: '0.00000036' } }] };
const fetchImpl = async (url) => {
  const u = String(url);
  if (u === b.SOURCES.openrouter) return new Response(JSON.stringify(orList), { status: 200 });
  if (u === b.SOURCES.google) return new Response(googleHtml, { status: 200 });
  if (u === b.SOURCES.cloudflare) return new Response(cfHtml, { status: 200 });
  return new Response('', { status: 404 });
};
const names = ['cloud:google/gemini-4-hydrogen', 'cloud:google/gemini-4-argon', 'cloud:google/gemini-flash-latest', 'cloud:openrouter/inclusionai/ling-3.2-flash:free', 'cloud:openrouter/openai/gpt-oss-120b', 'cloud:cloudflare/@cf/openai/gpt-oss-120b', 'cloud:cloudflare/@cf/moonshotai/kimi-k2.6', 'cloud:cloudflare/@cf/thinkingmachines/inkling-2-small'];
const r = await b.checkBilling(names, { fetchImpl, now: new Date('2026-11-22T12:00:00Z') });
const ev = b.loadEvidence();
const tag = (n, host) => b.billingFor(n, { evidence: ev, providerHost: host });
check('the background check reads each source with no errors', r.errors.length === 0, JSON.stringify(r));
check('Google: a model whose input price row says "Free of charge" in the free tier is Free, citing the page and the date', tag(names[0]).tag === 'free' && tag(names[0]).source === b.SOURCES.google && tag(names[0]).at.startsWith('2026-11-22'));
check('Google: "Not available" in the free tier is Paid (a later "Free of charge" row or a script doesn\'t count)', tag(names[1]).tag === 'paid', JSON.stringify(tag(names[1])));
check('Google: an alias not on the page gets no tag, not a guess', tag(names[2]).tag === '');
check('Google: a model only mentioned far from any price row gets no tag', b.googleTag('gemini-9-x is coming soon. ' + 'x'.repeat(3200) + ' Input price Free of charge', 'gemini-9-x') === null && b.googleTag('gemini-9-x Input price Free of charge', 'gemini-9-x')?.tag === 'free');
check('Cloudflare: the paid list is exactly the models named in that note', JSON.stringify([...b.cloudflarePaidList(b.pageText(cfHtml))]) === JSON.stringify(['@cf/moonshotai/kimi-k2.6', '@cf/zai-org/glm-5.3', '@cf/deepseek-ai/deepseek-v4-pro-0813', '@cf/thinkingmachines/inkling-2-small']), JSON.stringify([...b.cloudflarePaidList(b.pageText(cfHtml))]));
check('OpenRouter: $0 in and out is Free; a priced model is Paid with its price per million', tag(names[3]).tag === 'free' && tag(names[4]).tag === 'paid' && /\$0\.09 in \/ \$0\.36 out/.test(tag(names[4]).why), tag(names[4]).why);
check('Cloudflare: a model on the page\'s "paid billing method" list is Paid, including the last one ("and ...")', tag(names[6]).tag === 'paid' && tag(names[7]).tag === 'paid', JSON.stringify([tag(names[6]), tag(names[7])]));
check('Cloudflare: a model not on that list is Free (daily neurons)', tag(names[5]).tag === 'free');
check('this PC is Free; ChatGPT is Plan; Best available has none', tag('Qwen3.5-9B-IQ4_XS').tag === 'free' && tag('cloud:chatgpt/gpt-6.2-sol').tag === 'plan' && tag('auto:best').tag === '');
check('Anthropic and OpenAI API keys are Paid; an unknown provider with no evidence has no tag', tag('cloud:anthropic/claude-haiku-5-5', 'api.anthropic.com').tag === 'paid' && tag('cloud:groq/x', 'api.groq.com').tag === '');
// What the provider said wins, but only words that say payment is needed.
check('a free tier\'s quota message isn\'t taken as "paid"', !b.recordObserved(names[0], 'You exceeded your current quota, please check your plan and billing details.'));
check('a refusal saying a paid plan is needed turns the tag to Paid, quoting the provider', b.recordObserved(names[5], 'AiError: This model requires a paid billing method (402)') && /requires a paid billing method/.test(b.billingFor(names[5]).why) && b.billingFor(names[5]).tag === 'paid');
await b.checkBilling(names, { fetchImpl });
check('...and the daily page check doesn\'t overwrite what the provider said', b.billingFor(names[5]).tag === 'paid');
check('a broken source is reported, the others still checked', (await b.checkBilling(names, { fetchImpl: async (u) => (String(u) === b.SOURCES.google ? new Response('', { status: 500 }) : fetchImpl(u)) })).errors.length === 1);
// The pickers show the tag and the evidence.
const m = { name: 'cloud:cloudflare/@cf/moonshotai/kimi-k2.6', source: 'cloud', provider: 'Cloudflare Workers AI', tools: true, billing: tag(names[6]) };
check('the picker shows the tag in the model\'s name and the evidence when hovered', /^\[Paid\] @cf\/moonshotai\/kimi-k2\.6 \(cloud: /.test(modelLabel(m)) && /title="Cloudflare&#39;s pricing page says @cf\/moonshotai\/kimi-k2\.6 requires a paid billing method \(checked 2026-11-22\)"/.test(modelOptionsHtml([m])), modelOptionsHtml([m]));
check('the hint under the picker gives the evidence', /Paid: Cloudflare's pricing page says/.test(modelHint(m)));
check('no evidence: no tag in the name', !/\[(Free|Paid|Plan)\]/.test(modelLabel({ name: 'cloud:groq/x', source: 'cloud', provider: 'Groq', tools: true })));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
