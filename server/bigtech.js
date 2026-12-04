// Big tech companies' own hiring sites, for job_search and job_hunt. The user asked (2026-10-22) for
// "jobs at big tech companies that I can actually get with my resume"; the feeds and the Greenhouse /
// Lever boards had some (Cloudflare, Datadog, Okta, Stripe...) but none of Amazon, Google, Nvidia,
// Salesforce, Adobe, Intel, Cisco, HP, PayPal, Visa, Mastercard, Workday or Capital One, which run
// their own sites. These read those sites' public job searches:
//   - Workday's job search (POST .../wday/cxs/<tenant>/<site>/jobs), and each job's details for its
//     locations and full description (the list only says "3 Locations")
//   - Amazon's search JSON (title, city, basic qualifications)
//   - Google's results page (title, location, experience level, minimum qualifications)
// Microsoft's search answered 429 (rate-limited) when this was written, Apple's needs a session and
// Meta's is behind a login: not included. Applying on these sites needs an account, which the user
// creates themselves; each job carries its application link.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';

export const WORKDAY = [
  ['Nvidia', 'nvidia.wd5.myworkdayjobs.com', 'nvidia', 'NVIDIAExternalCareerSite'],
  ['Salesforce', 'salesforce.wd12.myworkdayjobs.com', 'salesforce', 'External_Career_Site'],
  ['Adobe', 'adobe.wd5.myworkdayjobs.com', 'adobe', 'external_experienced'],
  ['Intel', 'intel.wd1.myworkdayjobs.com', 'intel', 'External'],
  ['HP', 'hp.wd5.myworkdayjobs.com', 'hp', 'ExternalCareerSite'],
  ['PayPal', 'paypal.wd1.myworkdayjobs.com', 'paypal', 'jobs'],
  ['Visa', 'visa.wd5.myworkdayjobs.com', 'visa', 'Visa'],
  ['Mastercard', 'mastercard.wd1.myworkdayjobs.com', 'mastercard', 'CorporateCareers'],
  ['Workday', 'workday.wd5.myworkdayjobs.com', 'workday', 'Workday'],
  ['Capital One', 'capitalone.wd12.myworkdayjobs.com', 'capitalone', 'Capital_One'],
  ['Cisco', 'cisco.wd5.myworkdayjobs.com', 'cisco', 'Cisco_Careers'],
  // Large IT services and government contractors: they hire remote service desk, NOC and incident staff
  // in numbers, and none of their jobs reached job_hunt before (2026-10-24: Guidehouse had a remote
  // "IT Service Desk Specialist" no source listed).
  ['Guidehouse', 'guidehouse.wd1.myworkdayjobs.com', 'guidehouse', 'External'],
  ['Unisys', 'unisys.wd5.myworkdayjobs.com', 'unisys', 'External'],
  ['Leidos', 'leidos.wd5.myworkdayjobs.com', 'leidos', 'External'],
  ['CACI', 'caci.wd1.myworkdayjobs.com', 'caci', 'External'],
  ['ManTech', 'mantech.wd1.myworkdayjobs.com', 'mantech', 'External'],
  ['Booz Allen', 'bah.wd1.myworkdayjobs.com', 'bah', 'BAH_Jobs'],
  ['GDIT', 'gdit.wd5.myworkdayjobs.com', 'gdit', 'External_Career_Site'],
];

const strip = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
async function json(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { 'user-agent': UA, accept: 'application/json', ...(init.headers || {}) }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}
// n at a time.
async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => null); } }));
  return out.filter(Boolean);
}
const REMOTE = /\bremote\b|\bvirtual\b|work from home|telecommut/i;
// The sites write "USA", "US, Oregon, Hillsboro" and "Ashburn, Virginia, USA".
const US = /\b(us|usa|united states|u\.s\.)\b/i;
// Senior roles out early: the details below are only fetched for titles worth reading.
const SENIOR = /\b(senior|sr\.?|staff|principal|lead|manager|director|head|architect|vp|chief|distinguished|fellow|iii|iv|v|expert)\b/i;

async function workday([company, host, tenant, site], phrase) {
  const list = await json(`https://${host}/wday/cxs/${tenant}/${site}/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: phrase }) });
  return (list.jobPostings || []).filter((p) => p.title && !SENIOR.test(p.title)).map((p) => ({ company, host, tenant, site, path: p.externalPath, title: p.title, locationsText: p.locationsText, postedOn: p.postedOn }));
}
async function workdayDetails(p) {
  const d = (await json(`https://${p.host}/wday/cxs/${p.tenant}/${p.site}${p.path}`)).jobPostingInfo || {};
  const locs = [d.location, ...(d.additionalLocations || [])].filter(Boolean);
  const location = locs.join('; ') || p.locationsText || '';
  const desc = strip(d.jobDescription);
  const url = d.externalUrl || `https://${p.host}/en-US/${p.site}${p.path}`;
  return { title: p.title, company: p.company, location, url, apply: `${url.replace(/\/$/, '')}/apply`, ats: 'workday', posted: d.startDate || '', source: 'Big tech (Workday)', remote: REMOTE.test(`${location} ${p.title} ${d.remoteType || ''}`), desc };
}
async function amazon(phrase) {
  const d = await json(`https://www.amazon.jobs/en/search.json?base_query=${encodeURIComponent(phrase)}&result_limit=30&sort=recent&country%5B%5D=USA`);
  return (d.jobs || []).filter((j) => !SENIOR.test(j.title || '')).map((j) => {
    const url = `https://www.amazon.jobs${j.job_path}`;
    const location = j.normalized_location || j.location || '';
    return { title: j.title, company: 'Amazon', location, url, apply: url, ats: 'amazon', posted: j.posted_date ? new Date(j.posted_date).toISOString().slice(0, 10) : '', source: 'Big tech (Amazon)', remote: REMOTE.test(`${location} ${j.title}`), desc: strip(`${j.description} Basic qualifications: ${j.basic_qualifications} Preferred qualifications: ${j.preferred_qualifications}`) };
  });
}
// Google's results page, one card per job (title, location, Early/Mid/Advanced, minimum qualifications).
async function google(phrase) {
  const r = await fetch(`https://www.google.com/about/careers/applications/jobs/results/?q=${encodeURIComponent(phrase)}&location=United%20States`, { headers: { 'user-agent': UA, 'accept-language': 'en-US' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${r.status}`);
  return googleCards(await r.text());
}
export function googleCards(page) {
  const html = String(page).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
  const out = [];
  const seen = new Set();
  // One card per title heading (each card's qualifications are a list of their own, so cards can't be
  // split on list items): the title, then its level, location, qualifications and link.
  for (const part of html.split(/<h3\b/).slice(1)) {
    const title = strip((part.match(/^[^>]*>([\s\S]*?)<\/h3>/) || [])[1]);
    const chunk = part;
    const link = (chunk.match(/href="(?:\.\/)?(jobs\/results\/\d{6,}-[a-z0-9-]+)[^"]*"/) || [])[1];
    if (!link || !title || seen.has(link)) continue;
    seen.add(link);
    const text = strip(chunk);
    const level = (text.match(/\b(Early|Mid|Advanced|Director)\b(?= \| | [A-Z])/) || chunk.match(/aria-label="(Early|Mid|Advanced|Director)\b/) || [])[1] || '';
    // "... corporate_fare Google place Richmond, VA, USA bar_chart Early ...": after the "place" icon.
    const location = (text.match(/\bplace\s+(.+?)\s+(?:bar_chart|Minimum qualifications|Learn more)/) || [])[1] || '';
    const quals = (text.match(/Minimum qualifications\s+([\s\S]*?)(?:Learn more|$)/) || [])[1] || '';
    if (/^(Mid|Advanced|Director)$/.test(level) || SENIOR.test(title)) continue;
    const url = `https://www.google.com/about/careers/applications/${link}`;
    out.push({ title, company: 'Google', location: location.trim(), url, apply: url, ats: 'google', posted: '', source: 'Big tech (Google)', remote: REMOTE.test(`${location} ${title}`), level: level || '', desc: `Experience level: ${level || 'not stated'}. Minimum qualifications: ${quals}` });
  }
  return out;
}

// Oracle Recruiting (Navy Federal and many banks, hospitals and agencies): its public job search.
async function oracle([company, host, siteNumber], phrase) {
  const finder = `findReqs;siteNumber=${siteNumber},limit=25,keyword="${phrase.replace(/"/g, '')}",sortBy=POSTING_DATES_DESC`;
  const d = await json(`https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${encodeURIComponent(finder)}`);
  return (d.items?.[0]?.requisitionList || []).filter((j) => j.Title && !SENIOR.test(j.Title)).map((j) => {
    const url = `https://${host}/hcmUI/CandidateExperience/en/sites/${siteNumber}/job/${j.Id}`;
    const location = [j.PrimaryLocation, j.WorkplaceType].filter(Boolean).join(' · ');
    return { title: j.Title, company, location, url, apply: url, ats: 'oracle', posted: String(j.PostedDate || '').slice(0, 10), source: 'Employer site (Oracle)', remote: /remote/i.test(`${j.WorkplaceType || ''} ${location}`), desc: j.ShortDescriptionStr || '' };
  });
}

// An employer's own career site from its name: a web search for its Workday or Oracle job site, checked
// to answer, and remembered (data/career-sites.json, also when there's none) so each name is looked up
// once. Anyone's employers, not a fixed list: job_hunt's `companies` reached only Greenhouse and Lever.
const SITES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'career-sites.json');
const WORKDAY_URL = /https?:\/\/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/;
const ORACLE_URL = /https?:\/\/([a-z0-9.-]+)\/hcmUI\/CandidateExperience\/[a-z]{2}\/sites\/([A-Za-z0-9_]+)/;
export function siteFromUrl(text) {
  const w = String(text).match(WORKDAY_URL);
  if (w && !/^(job|jobs|details|apply|login)$/i.test(w[3])) return { kind: 'workday', host: `${w[1]}.${w[2]}.myworkdayjobs.com`, tenant: w[1], site: w[3] };
  const o = String(text).match(ORACLE_URL);
  if (o) return { kind: 'oracle', host: o[1], site: o[2] };
  return null;
}
export async function careerSites(names, search, file = SITES_FILE) { // file: tests pass their own
  const known = new Set(WORKDAY.map(([c]) => c.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const wanted = names.filter((n) => n && !known.has(n) && !/^(big|tech|bigtech)$/.test(n)).slice(0, 8);
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const out = { workday: [], oracle: [] };
  let changed = false;
  for (const name of wanted) {
    if (!(name in saved) && search) {
      let site = null;
      for (const query of [`${name} careers myworkdayjobs.com`, `${name} careers hcmUI CandidateExperience`]) {
        const found = [...String(await search(query).catch(() => '')).matchAll(/https?:\/\/\S+/g)].map((m) => siteFromUrl(m[0])).filter(Boolean);
        // The site has to answer its job search, or it's the wrong guess.
        for (const s of found) {
          const ok = s.kind === 'workday'
            ? await json(`https://${s.host}/wday/cxs/${s.tenant}/${s.site}/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: '' }) }).then((d) => Array.isArray(d.jobPostings)).catch(() => false)
            : await oracle([name, s.host, s.site], 'a').then(() => true).catch(() => false);
          if (ok) { site = s; break; }
        }
        if (site) break;
      }
      saved[name] = site;
      changed = true;
    }
    const s = saved[name];
    if (s?.kind === 'workday') out.workday.push([name, s.host, s.tenant, s.site]);
    if (s?.kind === 'oracle') out.oracle.push([name, s.host, s.site]);
  }
  if (changed) try { fs.writeFileSync(file, JSON.stringify(saved, null, 1)); } catch { /* read-only */ }
  return out;
}

// q: { titles: [["it","support"], ...], words, place }. Each company is searched with each title (up
// to 4); the details of Workday jobs whose titles match are fetched for their locations and text.
export async function bigTechJobs(q) {
  const phrases = (q.titles?.length ? q.titles.map((t) => t.join(' ')) : [q.words.join(' ')]).filter(Boolean).slice(0, 4);
  if (!phrases.length) return [];
  const matches = (title) => q.titles.some((t) => t.every((w) => new RegExp(`\\b${w.replace(/[+#]/g, '\\$&').replace(/s$/, '')}s?\\b`, 'i').test(title)) || (t.includes('cybersecurity') && /\b(cyber|security)\b/i.test(title)));
  // Any employer named in `companies` whose own site runs on Workday or Oracle is found and searched too.
  const named = await careerSites(q.companies || [], q.search).catch(() => ({ workday: [], oracle: [] }));
  const searches = [
    ...[...WORKDAY, ...named.workday].flatMap((c) => phrases.map((p) => () => workday(c, p))),
    ...named.oracle.flatMap((c) => phrases.map((p) => () => oracle(c, p))),
    ...phrases.map((p) => () => amazon(p)),
    ...phrases.map((p) => () => google(p)),
  ];
  const found = (await pool(searches, 8, (s) => s())).flat();
  const byKey = new Map();
  for (const j of found) if (matches(j.title)) byKey.set(`${j.company}|${j.title}|${j.path || j.url}`.toLowerCase(), j);
  const list = [...byKey.values()];
  // Up to 8 per employer: the first 60 overall left out every employer late in the list (Guidehouse's
  // remote service desk job, 2026-10-24).
  const per = new Map();
  const wd = list.filter((j) => j.host && (per.set(j.company, (per.get(j.company) || 0) + 1).get(j.company) <= 8)).slice(0, 120);
  const details = await pool(wd, 6, workdayDetails);
  // In the US (remote too: "India, Remote" isn't a US job).
  return [...list.filter((j) => !j.host), ...details].filter((j) => !j.location || US.test(j.location));
}
