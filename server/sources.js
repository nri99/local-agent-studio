// Sources: an answer built from web pages should say where its facts came from, but small models often
// drop the links (in the real-task benchmark, 3 of 5 research answers had none). When a final answer
// has no links, the pages the agent actually read that share the most specifics with it are listed
// under it. Only pages a tool returned count, so the list can't contain invented URLs.

const PAGE_TOOL = /^(fetch_url|browser_open|browser_click|browser_read|browser_scroll|browser_type|browser_back) /;
const SKIP_URL = /^(about:|chrome:|data:)|\/\/(www\.)?(bing\.com\/search|duckduckgo\.com|google\.[a-z.]+\/search|search\.yahoo\.com)|\/\/(localhost|127\.0\.0\.1)[:/]/i;
const STOP = new Set('about above after again against along already although always among another around because before being below between both cannot could different does doing during each either enough every first found further having however including instead itself later least less likely might more most much must never often other otherwise others perhaps please rather really same several should since some still such than that their them then there these they thing things this those though through under until upon very want well were what when where whether which while whose will with within without would your yours option options price prices total based using check usually information available'.split(' '));

// Pages read during the task, from the run's evidence log: [{ url, title, text, archived }]
export function pagesRead(evidence = []) {
  const pages = new Map();
  for (const entry of evidence) {
    // 2026-11-14 real-statefarm: an answer built only from `research` (5 pages read) got no Sources list,
    // because its pages come as numbered items ("1. Title\n   https://...\n<passages>"), not "URL: ..." pages.
    if (/^research /.test(entry)) {
      const body = entry.slice(entry.indexOf('\n') + 1);
      for (const block of body.split(/\n(?=\d{1,2}\. \S)/).slice(1)) {
        const url = block.match(/^\s+(https?:\/\/\S+)\s*$/m)?.[1];
        if (!url || SKIP_URL.test(url)) continue;
        const title = block.split('\n')[0].replace(/^\d{1,2}\.\s*/, '').replace(/\s*\[\d[^\]]*\bold\b.*$/, '').trim(); // drops "[9 months old: ...]"
        const key = url.replace(/[#].*$/, '').replace(/\/+$/, '');
        const page = pages.get(key) || { url, title, text: '', archived: null };
        page.text += `\n${block}`;
        pages.set(key, page);
      }
      continue;
    }
    if (!PAGE_TOOL.test(entry)) continue;
    const body = entry.slice(entry.indexOf('\n') + 1);
    let url = body.match(/^URL: (\S+)/m)?.[1];
    const title = (body.match(/^Title: (.*)$/m)?.[1] || '').trim();
    // Archived copies (see fetch_url) are cited by their original address.
    const original = body.match(/cite the original URL (\S+?)\)?$/m)?.[1];
    const archived = original ? body.match(/Wayback Machine's copy from ([\d-]+)/)?.[1] || true : null;
    if (original) url = original;
    if (!url || SKIP_URL.test(url)) continue;
    const key = url.replace(/[#].*$/, '').replace(/\/+$/, '');
    const page = pages.get(key) || { url, title, text: '', archived };
    page.text += `\n${body}`;
    if (!page.title && title) page.title = title;
    pages.set(key, page);
  }
  return [...pages.values()];
}

function answerTerms(answer) {
  const text = String(answer).replace(/```[\s\S]*?```/g, ' ');
  const numbers = new Set((text.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, '')).filter((n) => n.replace(/\D/g, '').length >= 2 && !/^(19|20)\d\d$/.test(n)));
  const words = new Set((text.toLowerCase().match(/[a-z][a-z'-]{4,}/g) || []).filter((w) => !STOP.has(w)));
  return { numbers: [...numbers], words: [...words] };
}

// The pages that support `answer`, best first (at most `max`).
export function sourcesFor(answer, evidence, max = 5) {
  const pages = pagesRead(evidence);
  if (!pages.length) return [];
  const { numbers, words } = answerTerms(answer);
  const docs = pages.map((p) => p.text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1'));
  const has = (doc, t) => (/^\d/.test(t) ? new RegExp(`(?<![\\d.])${t.replace('.', '\\.')}(?![\\d])`).test(doc) : doc.includes(t));
  // Terms found on every page (site names, the topic itself) say little about which page a fact came from.
  const weight = (t) => Math.log(1 + pages.length / Math.max(1, docs.filter((d) => has(d, t)).length));
  const scored = pages.map((p, i) => {
    let score = 0, specifics = 0;
    for (const n of numbers) if (has(docs[i], n)) { score += 2 * weight(n); specifics++; }
    for (const w of words) if (has(docs[i], w)) score += weight(w);
    return { ...p, score, specifics };
  }).filter((p) => p.specifics >= 1 || p.score >= 3).sort((a, b) => b.score - a.score);
  const top = scored[0]?.score || 0;
  return scored.filter((p) => p.score >= top * 0.25).slice(0, max);
}

// Links in an answer as the user will see them:
// - a link the agent retyped with a slip ("date2=1%2F26%202027" for a tool's "1%2F26%2F2027") is
//   replaced with the tool's own, when exactly one link the tools returned has the same site and path;
// - a placeholder ("[Super.com](link)") becomes plain text, pointing to the booking-links page a tool
//   gave when there is one.
// Returns the fixed answer, or null when nothing changed.
export function fixLinks(answer, evidence) {
  const ev = Array.isArray(evidence) ? evidence.join('\n') : String(evidence || '');
  const evUrls = [...new Set(ev.match(/https?:\/\/[^\s"'<>)\]]+/g) || [])];
  const base = (u) => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}`; } catch { return ''; } };
  let out = String(answer).replace(/https?:\/\/[^\s"'<>)\]]+/g, (u) => {
    const clean = u.replace(/[.,;:]+$/, '');
    if (ev.includes(clean)) return u;
    const same = evUrls.filter((e) => base(e) === base(clean) && e !== clean);
    return same.length === 1 ? u.replace(clean, same[0]) : u;
  });
  const page = (ev.match(/Booking links for the user:\s*(\S+)/) || [])[1];
  out = out.replace(/\[([^\]\n]{1,60})\]\((?:link|url|#|here|link here|booking link)\)/gi, (_, label) => (page ? `${label} (booking links: ${page})` : label));
  return out === answer ? null : out;
}

// Where to book: a price is only useful with the place that sells it. A hotel answer (l9-hotel,
// 2026-10-18) quoted "$226 total" for a Booking.com listing four runs in a row with neither the site nor
// the link, though the deal_search line had both. Each deal the answer quotes (a listing line of a
// deal_search or travel_agent result with a price from the answer and at least 3 of its words) gets that
// line's own link. Returns the answer with the links appended, or null.
const DEAL_TOOL = /^(deal_search|travel_agent) /;
const LISTING_WORDS = new Set('rated reviews review nights night adults adult miles downtown room rooms breakfast included free cancellation good very excellent with from before after about hotel page king queen double beds bath'.split(' '));
const dollars = (s) => (String(s).replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\$\s?\d+(?:\.\d\d)?/g) || []).map((v) => Number(v.replace(/[$\s]/g, '')));
export function withDealLinks(answer, evidence = []) {
  const text = String(answer || '');
  if (!text || /\*\*Where to book\*\*/.test(text)) return null;
  const quoted = new Set(dollars(text));
  if (!quoted.size) return null;
  const lower = text.toLowerCase();
  const base = (u) => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}`; } catch { return u; } };
  const inAnswer = new Set((text.match(/https?:\/\/[^\s"'<>)\]]+/g) || []).map(base));
  const links = [];
  for (const entry of evidence) {
    if (!DEAL_TOOL.test(entry)) continue;
    for (const line of entry.split('\n')) {
      const url = line.match(/https?:\/\/[^\s"'<>)\]]+/)?.[0]?.replace(/[.,;:]+$/, '');
      if (!url || /^\s*(see all|all results|booking links)/i.test(line) || inAnswer.has(base(url)) || links.some((l) => l.url === url)) continue;
      if (!dollars(line.replace(url, '')).some((p) => quoted.has(p))) continue;
      const words = [...new Set((line.replace(url, '').toLowerCase().match(/[a-z][a-z'&-]{3,}/g) || []).filter((w) => !STOP.has(w) && !LISTING_WORDS.has(w)))];
      if (words.filter((w) => lower.includes(w)).length < 3) continue;
      const name = (line.replace(url, '').match(/—\s*([^:—]{3,80}):/) || [])[1]?.trim();
      let host = '';
      try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { continue; }
      // 2026-11-10, real car answer: the body said "book through Kayak" for a price whose fee waiver the
      // tool tied to another page; the appended link did not say why it mattered. The tool's own clause
      // (the parenthesis holding the link, up to its colon) is repeated beside the link.
      const tied = line.match(/\(([^():]{3,120}):[^()]*\bbooked the way\s+(\S+)\s+says\b[^()]*\)/);
      const need = tied && tied[2].replace(/[.,;:]+$/, '') === url ? ` — book this way for: ${tied[1].trim().replace(/\bWAIVED\b/, 'waived')}. A price from another booking site may not include it.` : '';
      links.push({ url, label: name ? `${name} on ${host}` : host, need });
      if (links.length >= 3) break;
    }
    if (links.length >= 3) break;
  }
  if (!links.length) return null;
  return `${text.trimEnd()}\n\n**Where to book**\n${links.map((l) => `- [${l.label.replace(/[[\]]/g, '')}](${l.url})${l.need || ''}`).join('\n')}`;
}

// A price deal_search marked UNUSUALLY LOW can't lead the answer as the deal without a warning: an MCO
// car answer (l9-car-too-good, 2026-10-19) led with "$18 total, no additional fees" for an off-airport
// company 81% below average, after a self-check send-back about an unrelated wording. When the
// answer's first price is a flagged one and nothing in it warns, the tool's own warning is appended.
// Returns the answer with the note, or null.
const WARNED = /unusual|suspicious|too good|counter fee|deposit|hidden|verify|confirm the|check the (final )?(total|price)|below (the )?average/i;
export function withLowPriceNote(answer, evidence = []) {
  const text = String(answer || '');
  const first = dollars(text)[0];
  if (first == null || WARNED.test(text)) return null;
  for (const entry of evidence) {
    if (!/^deal_search /.test(entry)) continue;
    for (const line of entry.split('\n')) {
      const flag = line.match(/\[UNUSUALLY LOW(?: \((\d+)% below average\))?/);
      if (!flag || dollars(line)[0] !== first) continue;
      const who = line.match(/rental company ([^,]+)/)?.[1]?.trim() || line.match(/—\s*([^:—,]{3,60})/)?.[1]?.trim();
      return `${text.trimEnd()}\n\n**Check before booking:** $${first}${who ? ` (${who})` : ''} is unusually low for this search${flag[1] ? ` (${flag[1]}% below average)` : ''}. Confirm the final total on the booking page, and the company's reviews and counter fees (deposits, insurance, shuttle), before counting on it.`;
    }
  }
  return null;
}

// The answer with a source list appended, or null when it has links already or nothing supports it.
export function withSources(answer, evidence) {
  if (!answer || answer.length < 150 || /https?:\/\//.test(answer)) return null;
  const sources = sourcesFor(answer, evidence);
  if (!sources.length) return null;
  const host = (u) => { try { return new URL(u).hostname; } catch { return u; } };
  const label = (s) => (s.title || host(s.url)).replace(/[[\]]/g, '').slice(0, 90);
  const lines = sources.map((s) => `- [${label(s)}](${s.url})${s.archived ? ` (archived copy${typeof s.archived === 'string' ? ` from ${s.archived}` : ''})` : ''}`);
  return `${answer.trimEnd()}\n\n**Sources** (pages read for this answer)\n${lines.join('\n')}`;
}
