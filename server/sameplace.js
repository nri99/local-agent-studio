// The same hotel found at different prices by different searches (lesson 10). In the user's ABQ trip,
// the travel agent had the Days Inn North at $131 on Super.com and deal_search had it at $146 on
// Booking.com; the agent recommended $146 and gave the travel agent's rating with it. After each
// deal_search or travel_agent result, samePlaceNote() lines up the offers for every hotel that more
// than one source priced, so the cheapest total and each source's own rating are in front of the model.

// Hotel names differ a little between sites ("&" vs "and", "by Wyndham", capitalization).
export function placeKey(name) {
  return String(name).toLowerCase().replace(/&/g, ' and ').replace(/\bby wyndham\b|\bhotel\b|\bthe\b/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const money = (s) => Number(String(s).replace(/,/g, ''));

// Offers in one tool result: [{ name, total, site, beforeTaxes, rating }].
export function hotelOffers(tool, text) {
  const out = [];
  const lines = String(text).split('\n');
  let site = tool === 'deal_search' ? 'Booking.com' : '';
  for (const line of lines) {
    if (tool === 'deal_search') {
      if (/^Google Hotels/i.test(line)) site = 'Google Hotels';
      else if (/read from Booking\.com/i.test(line)) site = 'Booking.com';
      // Booking.com: "3. $146 for 3 nights, 2 adults (about $49/night) — NAME: rated 6.9/10 ..."
      let m = line.match(/^\s*(?:\d+\.|Cheapest[^:]*:)\s*\$([\d,]+) for \d+ nights?[^—]*— ([^:]+):(?:\s*rated (\d+(?:\.\d)?\/10))?/);
      if (m && site === 'Booking.com') { out.push({ name: m[2].trim(), total: money(m[1]), site, beforeTaxes: false, rating: m[3] || '' }); continue; }
      // Google Hotels: "- $38/night (about $114 for 3 nights before taxes) — NAME, 3-star, guest rating 3.6/5"
      m = line.match(/^\s*-\s*\$[\d,]+\/night \(about \$([\d,]+) for \d+ nights?( before taxes)?\) — ([^,]+),(?:.*?guest rating (\d(?:\.\d)?\/5))?/);
      if (m) out.push({ name: m[3].trim(), total: money(m[1]), site: 'Google Hotels', beforeTaxes: !!m[2], rating: m[4] || '' });
    } else if (tool === 'travel_agent') {
      // "  Days Inn & Suites by Wyndham Albuquerque North: $131 on Super.com"
      const m = line.match(/^\s*([A-Z][^:$]{3,90}): \$([\d,]+) on ([A-Za-z0-9.' ]+?)\s*$/);
      if (!m || /\b(car|flight|total|hotel \+|best so far)\b/i.test(m[1])) continue;
      const name = m[1].trim();
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rating = (String(text).match(new RegExp(`${esc}\\s*\\((\\d+(?:\\.\\d)?\\/10)`)) || [])[1] || '';
      out.push({ name, total: money(m[2]), site: m[3].trim(), beforeTaxes: false, rating });
    }
  }
  return out;
}

// evidence: this.evidence entries ("<tool> <args json>\n<result>"). Returns a note for hotels that two
// or more sites priced differently and that haven't had a note yet (noted: a Set kept per task), or ''.
export function samePlaceNote(evidence, noted = new Set()) {
  const byPlace = new Map();
  for (const block of evidence || []) {
    const tool = (block.match(/^(deal_search|travel_agent) /) || [])[1];
    if (!tool) continue;
    if (tool === 'deal_search' && !/"kind":"hotel"/.test(block.slice(0, 400))) continue;
    for (const o of hotelOffers(tool, block.slice(block.indexOf('\n') + 1))) {
      const key = placeKey(o.name);
      if (!key) continue;
      const list = byPlace.get(key) || [];
      // One offer per site: the lowest.
      const same = list.find((x) => x.site === o.site);
      if (!same) list.push(o); else if (o.total < same.total) Object.assign(same, o);
      byPlace.set(key, list);
    }
  }
  const lines = [];
  for (const [key, list] of byPlace) {
    if (noted.has(key) || new Set(list.map((o) => o.site)).size < 2) continue;
    const withTaxes = list.filter((o) => !o.beforeTaxes).sort((a, b) => a.total - b.total);
    if (withTaxes.length < 2 && !(withTaxes.length && list.some((o) => o.beforeTaxes))) continue;
    if (new Set(list.map((o) => o.total)).size < 2) continue;
    noted.add(key);
    const describe = (o) => `$${o.total} on ${o.site}${o.beforeTaxes ? ' before taxes' : ''}${o.rating ? ` (rated ${o.rating} in that search)` : ''}`;
    const best = withTaxes[0];
    lines.push(`- ${list[0].name}: ${[...withTaxes, ...list.filter((o) => o.beforeTaxes)].map(describe).join('; ')}.${best ? ` Cheapest total: $${best.total} on ${best.site}.` : ''}`);
  }
  if (!lines.length) return '';
  return `\n\n[Agent Studio] The same hotel was priced by more than one site in this task:\n${lines.slice(0, 6).join('\n')}\nRecommend the cheapest total (taxes included) and name the site that has it; mention the other price only as a comparison. Give each rating with the site it came from (sites rate differently), and don't pair one site's price with another site's rating. A price before taxes isn't a total.`;
}
