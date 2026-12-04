// The model pickers (New agent and the agent header), 2026-11-20: the owner started a task thinking it ran on ChatGPT
// while the form had the local 9B selected. Each choice now says where it runs: grouped under "This PC" and "Cloud",
// a cloud model named with its provider, and a hint saying where the task's data goes. Pure (tested by
// scripts/model-picker-test.mjs); app.js renders it.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const isCloud = (m) => m?.source === 'cloud' || /^cloud:/.test(String(m?.name || m || ''));
// Best available (llm.js AUTO_MODEL): picks among the owner's allowed models at every step.
export const isAuto = (m) => /^auto:/.test(String(m?.name || m || ''));

// Free / Plan / Paid (2026-11-22), each with its evidence from the server (billing.js); a model on this PC is free by
// where it runs; a cloud model without evidence gets no tag, never a guess.
export function billingOf(m) {
  if (!m || isAuto(m)) return { tag: '', why: '' };
  if (!isCloud(m)) return { tag: 'free', why: 'Runs on this PC: no provider, no charge' };
  return m.billing?.tag ? m.billing : { tag: '', why: m.billing?.why || 'No evidence about its price yet' };
}
const TAG = { free: 'Free', plan: 'Plan', paid: 'Paid' };
export const billingTag = (m) => TAG[billingOf(m).tag] || '';
export const billingWhy = (m) => { const b = billingOf(m); return b.why ? `${b.why}${b.at ? ` (checked ${String(b.at).slice(0, 10)})` : ''}` : ''; };

// How a model is named, without its tag.
function baseLabel(m) {
  if (!m) return '';
  if (isAuto(m)) return 'Best available (switches models on its own when one fails)';
  if (isCloud(m)) {
    const provider = m.provider || (String(m.name).match(/^cloud:([^/]+)\//) || [, 'cloud'])[1];
    const name = m.label || String(m.name).replace(/^cloud:[^/]+\//, '');
    return `${name} (cloud: ${provider})`;
  }
  const gb = m.size ? ` · ${(m.size / 1e9).toFixed(1)} GB` : '';
  return `${m.name}${gb}${m.vision ? ' · vision' : ''}${m.tools ? '' : ' (no tool support)'}`;
}
// How a model is named everywhere the user picks or sees it: the tag first, so a narrow picker that cuts the end of
// the name still shows it (2026-11-22: the owner didn't see the tags at the end).
export function modelLabel(m) {
  const tag = billingTag(m);
  return `${tag ? `[${tag}] ` : ''}${baseLabel(m)}`;
}

// A model's name for a message, from its id alone (the list may not be loaded).
export function modelShortName(name, models = []) {
  const m = models.find((x) => x.name === name);
  if (isAuto(name)) return 'Best available';
  return m ? baseLabel(m).replace(/ · .*$/, '') : (isCloud(name) ? `${String(name).replace(/^cloud:[^/]+\//, '')} (cloud)` : String(name || ''));
}

// <option>s grouped by where the model runs; a selected model that isn't listed (gone or not loaded yet) stays shown.
export function modelOptionsHtml(models = [], selected = '') {
  const opt = (m) => `<option value="${esc(m.name)}"${m.name === selected ? ' selected' : ''}${m.tools ? '' : ' disabled'} title="${esc(billingWhy(m))}">${esc(modelLabel(m))}</option>`;
  const auto = models.filter(isAuto);
  const local = models.filter((m) => !isCloud(m) && !isAuto(m));
  const cloud = models.filter((m) => isCloud(m) && !isAuto(m));
  const out = [];
  if (selected && !models.some((m) => m.name === selected)) out.push(`<option value="${esc(selected)}" selected>${esc(modelShortName(selected))} (not available now)</option>`);
  if (auto.length) out.push(`<optgroup label="Automatic">${auto.map(opt).join('')}</optgroup>`);
  if (local.length) out.push(`<optgroup label="This PC">${local.map(opt).join('')}</optgroup>`);
  if (cloud.length) out.push(`<optgroup label="Cloud (sends your task to the provider)">${cloud.map(opt).join('')}</optgroup>`);
  return out.join('');
}

// The line under the New agent picker.
export function modelHint(m) {
  if (isAuto(m)) return 'Uses the strongest model you have allowed (your ChatGPT plan first, then your other cloud models), and when one hits a limit or fails it moves to the next on its own, ending on this PC. Each provider still needs your permission.';
  if (!m) return 'No tool-capable models found. Put a .gguf in the models folder or pull one with Ollama.';
  if (isCloud(m)) {
    const who = m.provider || 'the provider';
    if (m.blocked) return `Cloud: ${who}. Not usable yet: ${m.blocked}`;
    const tag = billingTag(m);
    return `Cloud: ${who}. Your task and what the agent reads are sent to ${who}.${tag ? ` ${tag}: ${billingWhy(m)}.` : ''}`;
  }
  return ['Runs on this PC', m.thinking ? 'supports thinking' : 'no thinking mode', m.vision ? 'can see screenshots' : null, m.contextLength ? `trained for ${Math.round(m.contextLength / 1024)}K context` : null].filter(Boolean).join(' · ');
}
