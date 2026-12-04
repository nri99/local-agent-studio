// Who reviews whom (the owner, 2026-11-20: "Qwen shouldn't review models work that is smarter than it"): the local
// expert reviewer checks local models' work, never a cloud model's (cloud:<provider>/<model>), which checks itself.
import { reviewModelFor, isCloudModel, settings } from '../server/llm.js';
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + info}`); if (!ok) failed++; };
const saved = settings.reviewModel;
settings.reviewModel = 'Qwen3.8-Flash-Next-P192-UD-IQ1_S';
check('a local 9B is reviewed by the local expert', reviewModelFor('Qwen3.5-9B-Q4_K_M') === 'Qwen3.8-Flash-Next-P192-UD-IQ1_S');
check('the expert reviewing itself means no separate review', reviewModelFor('Qwen3.8-Flash-Next-P192-UD-IQ1_S') === 'Qwen3.8-Flash-Next-P192-UD-IQ1_S');
for (const m of ['cloud:chatgpt/gpt-6.2-sol', 'cloud:chatgpt/gpt-5.6-luna', 'cloud:openrouter/some-model']) {
  check(`${m} is not reviewed by the local model`, reviewModelFor(m) === m, reviewModelFor(m));
}
check('isCloudModel tells cloud from local', isCloudModel('cloud:chatgpt/gpt-6.2-sol') && !isCloudModel('Qwen3.5-9B-Q4_K_M') && !isCloudModel('') && !isCloudModel(undefined));
settings.reviewModel = '';
check('no reviewer set: every model reviews itself', reviewModelFor('Qwen3.5-9B-Q4_K_M') === 'Qwen3.5-9B-Q4_K_M');
settings.reviewModel = saved;
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
