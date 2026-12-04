// General or personal? Knowledge Agent Studio learns is sorted so what helps anyone can ship with
// Agent Studio (playbooks/, knowledge/) while what's about this user stays in data/, which is never
// shared. Personal: it names something from the user's memory notes (their bank, employer, city,
// people), or holds contact details, account numbers, balances or an address.
import { listNotes, readNote } from './memory.js';

// Capitalized words that are just English or common tech names, not something about the user.
const COMMON = new Set(('the this that when what where which with from your their there these those then than they them have will would could should about after before into over under also only just more most some such very each every other first last next new old good best free open read write file files user agent agents studio note notes memory learned about environment '
  + 'january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday '
  + 'windows linux python google microsoft excel word outlook teams chrome brave edge firefox github kayak expedia booking turo hotwire priceline airbnb amazon walmart target '
  + 'remote email phone usa united states america american pdf csv api url http https').split(' '));

let cache = { at: 0, words: [] };
// Distinctive words from the user's memory notes (names, places, companies), refreshed every 10 minutes.
export function personalWords() {
  if (Date.now() - cache.at < 10 * 60000) return cache.words;
  const words = new Set();
  try {
    for (const n of listNotes()) {
      const text = readNote(n.name || n) || '';
      // Names are capitalized in mid-sentence ("flies Southwest to Albuquerque", "State Farm"), kept
      // as whole phrases; capitals that only start a line or sentence ("Flights: ...") aren't names.
      for (const line of text.split('\n')) {
        for (const m of line.matchAll(/(?<=[a-z,;(] )((?:[A-Z][a-z]{2,}|[A-Z]{3,6})(?: (?:[A-Z][a-z]{2,}|[A-Z]{3,6})){0,2})\b/g)) {
          const phrase = m[1].toLowerCase();
          const parts = phrase.split(' ');
          if (parts.every((p) => COMMON.has(p))) continue;
          if (parts.length === 1 && phrase.length < 4) continue;
          words.add(phrase);
        }
      }
    }
  } catch { /* no memory yet */ }
  cache = { at: Date.now(), words: [...words] };
  return cache.words;
}

const PII = /[\w.+-]+@[\w-]+\.[a-z]{2,}|\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b|\b\d{8,}\b|\bbalance of \$|\b\d{2,5}\s+[A-Z][a-z]+\s+(St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Blvd|Ln|Lane|Ct|Way)\b|\b127\.0\.0\.1\b|\blocalhost:\d+/i;

// A named bank, insurer or payment service: knowledge about it is about someone's own accounts.
const INSTITUTIONS = /\b(usaa|navy federal|bank of america|chase|wells fargo|citi(bank)?|capital one|pnc|truist|us bank|regions bank|ally bank|discover bank|state farm|geico|progressive|allstate|liberty mutual|nationwide|fidelity|vanguard|schwab|robinhood|paypal|venmo|cash app|zelle)\b/i;

// True when the text is about this user (so it must stay in data/).
export function isPersonal(text) {
  const s = String(text || '');
  if (PII.test(s) || INSTITUTIONS.test(s)) return true;
  const lower = s.toLowerCase();
  return personalWords().some((w) => new RegExp(`\\b${w}\\b`).test(lower));
}
