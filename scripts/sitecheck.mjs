// Checks every travel site agents use (and the site recipes waiting for review) with a sample search,
// and records which work in data/site-health.json. The weekly self-test runs this too.
// Usage: node scripts/sitecheck.mjs
import { closeAllBrowsers } from '../server/browser.js';
import { loadReview, saveReview } from '../server/improver.js';
import { runSiteCheck } from '../server/sitecheck.js';

const review = loadReview();
const candidates = review.filter((x) => x.type === 'recipe');
const results = await runSiteCheck({ log: (l) => console.log(l), candidates });
if (candidates.length) saveReview(review);
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} sites work.`);
await closeAllBrowsers();
process.exit(0);
