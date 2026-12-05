// Which local model to use when nobody named one (ask.mjs, the improver). Found on a fresh Linux install: both fell back
// to the owner's model name, which another PC doesn't have, so the first task failed with "model not found".
// Never a cloud model or Best available: cloud is never a default (CLAUDE.md).

/**
 * wanted if it is listed, else the same choice the New agent form makes (app.js defaultModel): a Qwen3.5 IQ4_XS, any
 * Qwen3.5, any Qwen3, then the first local model that can call tools. '' when there is none.
 */
export function preferredLocalModel(models = [], wanted = '') {
  const local = models.filter((m) => m?.name && !/^(cloud|auto):/i.test(m.name));
  if (wanted && local.some((m) => m.name === wanted)) return wanted;
  const tools = local.filter((m) => m.tools);
  for (const re of [/qwen3\.5.*iq4_xs/i, /qwen3\.5/i, /^qwen3/i]) {
    const m = tools.find((x) => re.test(x.name));
    if (m) return m.name;
  }
  return tools[0]?.name || '';
}
