// Pages that say they don't exist (2026-11-15 weather task: timeanddate.com/sun/us/fl/springfield answered "Unknown address
// us/fl/springfield – Please try to search below", and the agent still gave "Sunrise: 06:47 AM" from that link). A tool
// result whose title or opening says so gets a warning on top, so the agent looks for the right page instead.
const NOT_FOUND = /\b(page not found|404\b|not found \(404\)|unknown address|page (?:does not|doesn't|cannot be) (?:exist|found)|no longer (?:exists|available)|we couldn'?t find (?:that|the|this) page|the page you (?:requested|are looking for) (?:could not|cannot|can't|was not|wasn't)|this page isn'?t available|nothing (?:was )?found for)\b/i;

/** '' or a warning line for a page text (the "URL:/Title:" header and the start of the page are checked). */
export function notFoundNote(text) {
  const s = String(text || '');
  const title = (s.match(/^Title: (.*)$/m) || [])[1] || '';
  const start = s.replace(/^(URL|Title|Characters)[^\n]*\n/gm, '').slice(0, 400);
  if (!NOT_FOUND.test(title) && !NOT_FOUND.test(start)) return '';
  const url = (s.match(/^URL: (\S+)/m) || [])[1] || 'this address';
  return `[Agent Studio] ${url} says the page doesn't exist (wrong or old address). Nothing on it can be quoted: find the right page (search for it, or open the site's own search) before answering.\n`;
}
