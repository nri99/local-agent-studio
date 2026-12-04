// Offline verification for local privacy boundary, multi-traveler budget verification, verified local
// read-only fast-path, travel auto-repair & multi-month sweeps, inline web_search silo routing,
// local FTS5 cache pre-check, and background XHR/Fetch JSON capture. Run: node scripts/local-speed-privacy-test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'as-speed-priv-'));
process.env.AGENT_STUDIO_DATA = tmp;

let failed = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${info})`}`);
  if (!ok) failed++;
};

try {
  // 1. Privacy boundary in llm.js: local chats never route to cloud:* models
  const { settings, reviewModelFor, planModelFor, tierModelFor, fastModelFor } = await import('../server/llm.js');
  const savedReview = settings.reviewModel;
  const savedPlan = settings.planModel;
  const savedTiers = settings.tiers;
  try {
    settings.reviewModel = 'cloud:openai/gpt-5';
    settings.planModel = 'cloud:anthropic/opus-4';
    settings.tiers = { everyday: 'Qwen3.5-9B-IQ4_XS', coder: 'cloud:openai/gpt-5', coderPlan: 'cloud:anthropic/opus-4', fast: 'cloud:openai/gpt-5-mini' };

    check('privacy: reviewModelFor never sends local chat to cloud', reviewModelFor('Qwen3.5-9B-IQ4_XS') === 'Qwen3.5-9B-IQ4_XS');
    check('privacy: planModelFor never sends local coder/general to cloud',
      planModelFor('Qwen3.5-9B-IQ4_XS', 'coder') === 'Qwen3.5-9B-IQ4_XS'
      && planModelFor('Qwen3.5-9B-IQ4_XS', 'general') === 'Qwen3.5-9B-IQ4_XS');
    check('privacy: tierModelFor never switches local chat to cloud', tierModelFor('Qwen3.5-9B-IQ4_XS', 'coder') === 'Qwen3.5-9B-IQ4_XS');
    check('privacy: fastModelFor never switches local chat to cloud', fastModelFor('Qwen3.5-9B-IQ4_XS', 'general') === 'Qwen3.5-9B-IQ4_XS');
    check('cloud chat preserves cloud coderPlan', planModelFor('cloud:openai/gpt-5', 'coder') === 'cloud:anthropic/opus-4');

    settings.reviewModel = 'Qwen3.8-Flash-Next-P192-UD-IQ1_S';
    settings.tiers = { everyday: 'Qwen3.5-9B-IQ4_XS', coder: 'Qwen3.6-35B-A3B-UD-IQ3_S' };
    check('local tiers and local review still work for local chats',
      reviewModelFor('Qwen3.5-9B-IQ4_XS') === 'Qwen3.8-Flash-Next-P192-UD-IQ1_S'
      && tierModelFor('Qwen3.5-9B-IQ4_XS', 'coder') === 'Qwen3.6-35B-A3B-UD-IQ3_S');
  } finally {
    settings.reviewModel = savedReview;
    settings.planModel = savedPlan;
    settings.tiers = savedTiers;
  }

  // 2. Multi-traveler budget constraint verifier
  const { budgetMismatchIssues } = await import('../server/expertcheck.js');
  const { Agent } = await import('../server/agent.js');
  const req2Pax = 'find me a flight for 2 people to the west anytime next year for $300 or under';
  const badTotal = '1. Frontier MSY to DEN — $198/person ($396 total), Jan 10-13.';
  const badPerPerson = '1. Frontier MSY to PHX — $175/person roundtrip.';
  const goodTotal = '1. Frontier MSY to LAS — $115/person ($230 total), Jan 8-11.';
  const honestOver = 'Excluded / Over budget:\n- Frontier MSY to DEN — $198/person ($396 total)';
  const warnedOver = '1. Frontier MSY to DEN — $198/person ($396 total) — over your $300 budget.';
  const perPersonReq = 'find a flight for 2 people under $300 per person';

  check('budgetMismatchIssues catches $396 total against $300 cap for 2 people', budgetMismatchIssues(badTotal, req2Pax).length === 1);
  check('budgetMismatchIssues catches $175/person x 2 = $350 against $300 cap', budgetMismatchIssues(badPerPerson, req2Pax).length === 1);
  check('budgetMismatchIssues allows $230 total under $300 cap', budgetMismatchIssues(goodTotal, req2Pax).length === 0);
  check('budgetMismatchIssues skips excluded/over-budget section and warned lines',
    budgetMismatchIssues(honestOver, req2Pax).length === 0 && budgetMismatchIssues(warnedOver, req2Pax).length === 0);
  check('budgetMismatchIssues skips per-person budgets', budgetMismatchIssues(badTotal, perPersonReq).length === 0);

  const agentStub = { role: 'general', evidence: [], messages: [{ role: 'user', content: req2Pax }], files: [], currentRequest: () => req2Pax, factualContext: () => '' };
  const agentBudgetFlags = Agent.prototype.factClaims.call(agentStub, badTotal);
  check('Agent.factClaims includes budget mismatch flag', agentBudgetFlags.some((c) => c.kind === 'budget mismatch'));

  // 3. Verified research & read-only local fast-path
  const { canSkipExpertForVerifiedResearch, canSkipExpertForVerifiedReadOnlyTurn } = await import('../server/agent.js');
  const drRecord = { urls: ['https://example.com/a'], subQuestions: ['q1'], coveredSubQuestions: ['q1'] };
  check('canSkipExpertForVerifiedResearch allows markdown report write_file and still blocks code edits',
    canSkipExpertForVerifiedResearch({ deepResearch: drRecord, claims: [], turnCalls: [{ function: { name: 'research' } }, { function: { name: 'write_file', arguments: JSON.stringify({ path: 'report.md' }) } }], settings: {} }) === true
    && canSkipExpertForVerifiedResearch({ deepResearch: drRecord, claims: [], turnCalls: [{ function: { name: 'research' } }, { function: { name: 'write_file', arguments: JSON.stringify({ path: 'app.js' }) } }], settings: {} }) === false);

  const longLookupAns = 'According to the official repository documentation and release notes at https://github.com/org/repo/issues/42, the streamable timeout regression was fixed in v1.4.2 by resetting the keepalive timer cleanly.';
  const okTurnMsgs = [{ role: 'tool', tool_name: 'lookup', content: 'GitHub issue https://github.com/org/repo/issues/42 fixed timeout in v1.4.2 with full notes.' }];
  const failTurnMsgs = [{ role: 'tool', tool_name: 'travel_agent', content: 'Error: travel agent flight exited with code 2: missing duration' }];
  check('canSkipExpertForVerifiedReadOnlyTurn skips clean cited lookup turn',
    canSkipExpertForVerifiedReadOnlyTurn({ role: 'general', claims: [], turnCalls: [{ function: { name: 'lookup' } }], turnMessages: okTurnMsgs, answer: longLookupAns, request: 'Check issue 42 status', settings: {} }) === true);
  check('canSkipExpertForVerifiedReadOnlyTurn blocks errored tools, uncited lookup URLs, coder role, and disabled setting',
    canSkipExpertForVerifiedReadOnlyTurn({ role: 'general', claims: [], turnCalls: [{ function: { name: 'travel_agent' } }], turnMessages: failTurnMsgs, answer: longLookupAns, request: 'Find flight', settings: {} }) === false
    && canSkipExpertForVerifiedReadOnlyTurn({ role: 'general', claims: [], turnCalls: [{ function: { name: 'lookup' } }], turnMessages: okTurnMsgs, answer: 'The streamable timeout regression was fixed in v1.4.2 according to the issue tracker discussion.', request: 'Check issue 42', settings: {} }) === false
    && canSkipExpertForVerifiedReadOnlyTurn({ role: 'coder', claims: [], turnCalls: [{ function: { name: 'lookup' } }], turnMessages: okTurnMsgs, answer: longLookupAns, request: 'Check issue 42', settings: {} }) === false
    && canSkipExpertForVerifiedReadOnlyTurn({ role: 'general', claims: [], turnCalls: [{ function: { name: 'lookup' } }], turnMessages: okTurnMsgs, answer: longLookupAns, request: 'Check issue 42', settings: { fastVerifiedResearch: false } }) === false);

  // 4. Travel auto-repair & multi-month sweep
  const { buildArgs, expandTravelDestination, inferRegionDestination, repairTravelFields } = await import('../server/travelagent.js');
  const { default: travelTools } = await import('../server/tools/travel.js');
  check('expandTravelDestination expands west and leaves specific airport untouched',
    expandTravelDestination('west') === 'LAS,DEN,PHX,LAX,SFO,SEA' && expandTravelDestination('DEN') === 'DEN');
  check('inferRegionDestination extracts region from request when to is omitted and skips specific cities',
    inferRegionDestination('Find me a flight for 2 people to the west next year') === 'LAS,DEN,PHX,LAX,SFO,SEA'
    && inferRegionDestination('Find me a flight to Chicago') === '');
  const repaired = repairTravelFields('flight', { command: 'flight', from: 'MSY', to: 'west', return: '2027-01', travelers: 2 });
  check('repairTravelFields moves YYYY-MM in return to month, fills nights, and expands region',
    repaired.month === '2027-01' && repaired.return === undefined && repaired.nights === '3-4' && repaired.to === 'LAS,DEN,PHX,LAX,SFO,SEA');
  const built = buildArgs('flight', { from: 'MSY', to: 'LAS', depart: '2027-01', return: '2027-01', travelers: 2 });
  check('buildArgs handles YYYY-MM in depart/return without throwing',
    built.includes('--month') && built.includes('2027-01') && built.includes('--duration'));

  const sweptCalls = [];
  const tTools = travelTools({
    BOOKING_STEP: '', RETURN_TIMES: '', TRAVEL_COMMANDS: ['plan', 'flight', 'car', 'stay', 'deals', 'trip', 'doctor'],
    addWatch: () => {}, agent: { currentRequest: () => 'find flights', taskContext: {}, evidence: [] },
    asksForSiteControls: () => false, buildArgs, cheapestOf: () => {}, comparePrices: () => {}, dealKey: () => 'k',
    drive: () => {}, driverAge: () => null, fn: (name, description, properties, required) => ({ function: { name, description, parameters: { properties, required } } }),
    groceryStoreNote: () => '', hotelPlaces: () => [], loadWatches: () => [], memo: () => ({}), path,
    readWeb: async () => '', removeWatch: () => {}, runDealSearch: async () => '',
    runTravelAgent: async (cmd, args) => {
      sweptCalls.push(args);
      const dest = args[args.indexOf('--destination') + 1];
      const mo = args[args.indexOf('--month') + 1];
      return { code: 0, version: 'v1', out: `MSY -> ${dest} (${mo})\nCheapest: $220 total` };
    },
    sizesFrom: () => '', travelAgentExe: () => ({ exe: 'stub' }), truncateMiddle: (s) => s, wantsBookingStep: () => false, webSearch: async () => '',
  });
  const multiSweepOut = await tTools.travel_agent.run({ command: 'flight', from: 'MSY', to: 'LAS,DEN', month: '2027-01,2027-02', nights: '3', travelers: 2 }, {});
  check('travel_agent sweeps multiple months and destinations in one call',
    sweptCalls.length === 4
    && sweptCalls.some((a) => a.includes('2027-01') && a.includes('LAS'))
    && sweptCalls.some((a) => a.includes('2027-02') && a.includes('DEN'))
    && /Searched 4 combinations/.test(multiSweepOut));

  // 5. Inline web_search silo routing
  const { default: webTools } = await import('../server/tools/web.js');
  const lookupCalls = [];
  const searchCalls = [];
  const wTools = webTools({
    agent: { browser: null, messages: [], currentRequest: () => 'test', workspace: tmp },
    centuryNote: () => '', checkSearchUrl: () => '', couponSiteNote: () => '', deepResearch: async () => '',
    fn: (name, description, properties, required) => ({ function: { name, description, parameters: { properties, required } } }),
    freshYear: (q) => ({ query: q, from: null }), homeNetworkActionNote: () => '', hostOf: () => '',
    lookup: async (a) => {
      lookupCalls.push(a);
      if (a.kind === 'youtube') return 'Me at the zoo transcript: Alright, so here we are in front of the elephants.';
      if (a.kind === 'unpaywall') return 'Title: Open Paper\nOpen URL: https://arxiv.org/pdf/1706.03762.pdf';
      if (a.kind === 'arxiv') return 'arXiv:1706.03762 Attention Is All You Need';
      return '';
    },
    lookupKey: (a) => JSON.stringify(a),
    memo: () => ({ searches: new Set(), reads: new Set() }),
    notFoundNote: () => '', pageKey: (u) => u, parseResults: () => [], questionKeywords: (q) => q,
    readWeb: async () => '', researchPages: () => [], resolve: (x) => x, searchBudget: () => ({ stop: false, note: '' }),
    security: async () => '', securityLookups: () => [], securityRedirect: () => '', shouldUseDeep: () => false,
    webSearch: async (q) => { searchCalls.push(q); return 'web results'; },
  });

  const ytDirect = await wTools.web_search.run({ query: 'https://www.youtube.com/watch?v=jNQXAC9IVRw' });
  const doiDirect = await wTools.web_search.run({ query: '10.1038/s41586-021-03819-2' });
  const axDirect = await wTools.web_search.run({ query: 'arXiv:1706.03762' });
  const ghRedirect = await wTools.web_search.run({ query: 'site:github.com vercel/ai issues timeout' });
  check('web_search routes YouTube/DOI/arXiv directly to lookup without hitting webSearch',
    /Fetched YouTube transcript directly/.test(ytDirect)
    && /Resolved DOI directly/.test(doiDirect)
    && /Resolved arXiv paper directly/.test(axDirect)
    && searchCalls.length === 0
    && /kind="github_issues"/.test(ghRedirect));

  // 6. Cache pre-check & Omnisearch fan-out in deepresearch.js
  const { planOfficialLookups, deepResearch } = await import('../server/deepresearch.js');
  const { cachePut, closeWebCache } = await import('../server/webcache.js');
  try {
    const errPlan = planOfficialLookups('How do I fix TypeError: Cannot read properties of undefined in node?');
    const repoIssuePlan = planOfficialLookups('Check vercel/ai streamable timeout bug fix');
    const secPlan = planOfficialLookups('What did Apple quarterly revenue show in its earnings report?');
    check('planOfficialLookups routes exceptions, repo bugs, and earnings reports to official silos',
      errPlan.some((p) => p.kind === 'stackexchange')
      && repoIssuePlan.some((p) => p.kind === 'github_issues' && /repo:vercel\/ai/i.test(p.query))
      && secPlan.some((p) => p.kind === 'sec'));

    const cachedUrl = 'https://docs.example.org/sqlite-wal-tuning';
    await cachePut(cachedUrl, {
      title: 'SQLite WAL Mode Performance Guide',
      text: 'Enable PRAGMA journal_mode=WAL and synchronous=NORMAL for concurrent readers and faster writes in SQLite.',
    });
    const readUrls = [];
    const dossier = await deepResearch({
      question: 'How does SQLite WAL mode improve concurrent readers?',
      queries: ['sqlite wal concurrent readers'],
      maxSources: 2,
      maxHops: 1,
      search: async () => `1. Official Docs - https://sqlite.org/wal.html\n   WAL concurrency overview`,
      read: async (u) => {
        readUrls.push(u);
        return `URL: ${u}\nTitle: SQLite WAL\nWAL mode enables concurrent readers alongside a single writer in SQLite.`;
      },
      useCachePrecheck: true,
    });
    check('deepResearch pre-check recalls FTS5 cached page without re-fetching it',
      dossier.includes(cachedUrl) && !readUrls.includes(cachedUrl) && dossier.includes('(local cache)'));
  } finally {
    closeWebCache();
  }

  // 7. Background JSON capture helper in browser.js
  const { appendCapturedJson, recordsIn } = await import('../server/browser.js');
  const lists = recordsIn({
    flights: [
      { airline: 'Frontier', price: '$115', route: 'MSY-LAS' },
      { airline: 'Spirit', price: '$129', route: 'MSY-LAX' },
      { airline: 'Breeze', price: '$139', route: 'MSY-PHX' },
      { airline: 'Southwest', price: '$149', route: 'MSY-DEN' },
      { airline: 'United', price: '$169', route: 'MSY-SFO' },
    ],
  });
  const captured = lists.map((l) => ({ ...l, source: 'api.example.com/flights' }));
  const privCaptured = lists.map((l) => ({ ...l, source: 'auth.example.com/login' }));
  const appended = appendCapturedJson('Loading flights...', captured);
  const skippedPriv = appendCapturedJson('Loading flights...', privCaptured);
  const smallLists = recordsIn({ rows: [{ name: 'A', price: 1 }, { name: 'B', price: 2 }, { name: 'C', price: 3 }] }).map((l) => ({ ...l, source: 'shop.example.com/items' }));
  const richDom = 'X'.repeat(2200);
  check('appendCapturedJson appends background JSON on sparse/5+-row pages and skips auth URLs and small-on-rich DOM',
    appended.includes('Structured data loaded in background JSON:')
    && appended.includes('Frontier')
    && !skippedPriv.includes('Structured data loaded in background JSON:')
    && appendCapturedJson(richDom, smallLists) === richDom);

  assert.equal(failed, 0);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
