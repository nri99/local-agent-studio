// preferredLocalModel: the model ask.mjs and the improver use when none is named. A fresh install (Debian, Qwen3
// 1.7B only) failed its first task because both asked for the owner's Qwen3.5 9B.
import { preferredLocalModel } from '../server/modelpick.js';

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`); if (!ok) failed++; };

const owner = [
  { name: 'Qwen3.5-9B-Q4_K_M', tools: true }, { name: 'Qwen3.5-9B-IQ4_XS', tools: true }, { name: 'gemma-3-4b', tools: true },
];
const fresh = [{ name: 'Qwen3-1.7B-Q4_K_M', tools: true }];
const cloudFirst = [
  { name: 'auto:best', tools: true }, { name: 'cloud:chatgpt/gpt-6.2-sol', tools: true }, { name: 'Llama-3.2-3B', tools: true },
];
check('the owner\'s lesson model is kept where it exists', preferredLocalModel(owner, 'Qwen3.5-9B-IQ4_XS') === 'Qwen3.5-9B-IQ4_XS');
check('a fresh install gets its own model, not the owner\'s', preferredLocalModel(fresh, 'Qwen3.5-9B-IQ4_XS') === 'Qwen3-1.7B-Q4_K_M');
check('no wanted model: Qwen3.5 IQ4_XS first, as the New agent form picks', preferredLocalModel(owner) === 'Qwen3.5-9B-IQ4_XS');
check('never Best available or a cloud model, even listed first', preferredLocalModel(cloudFirst, 'Qwen3.5-9B-IQ4_XS') === 'Llama-3.2-3B');
check('a wanted cloud model is not picked by default', preferredLocalModel(cloudFirst, 'cloud:chatgpt/gpt-6.2-sol') === 'Llama-3.2-3B');
check('only cloud models: nothing', preferredLocalModel(cloudFirst.slice(0, 2)) === '');
check('a model that cannot call tools is skipped', preferredLocalModel([{ name: 'embed-small', tools: false }, { name: 'Mistral-7B', tools: true }]) === 'Mistral-7B');
check('no models: nothing', preferredLocalModel([]) === '' && preferredLocalModel() === '');

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
