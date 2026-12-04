# Intelligence

Is Agent Studio actually getting smarter? This file tracks it over time, with numbers from Agent Studio's own records instead of impressions. Agent Studio means the whole project: the agents, every tool, the checks and the scripts.

**How it's measured** (`node scripts/eval/intelligence.mjs` appends a snapshot and compares it with the last one):

| Measure | What it shows | Why it matters |
|---|---|---|
| **New real tasks** | Tasks it has never seen, handed over with `scripts/ask.mjs` in the last 7 days: solved clean, fixed its own mistake, or problem | The truest test. Lessons are tasks it was tuned on; new tasks show whether it can handle *anything* |
| **Lessons learned** | How many graded lessons it has (`scripts/eval/lesson-tasks.mjs`) | Breadth: each one is a kind of task it now does reliably |
| **Lesson pass rate** | The latest full lesson run | Whether it keeps what it learned (no regressions) |
| **Tools** | Capabilities agents can call | Range of what it can do at all |

**When to add a snapshot:** after every release, and at least once a week. A verdict of "Worse" means: find what changed before anything else.

**Honest limits:** the lesson pass rate stays near 95% partly because failures get fixed and turned into lessons, so it can look flat while the set grows harder. New-task results swing with which tasks happen to be handed over that week; trust trends over several snapshots, not one.

## The Summit goal

Set 2026-10-30 at the owner's request ("almost impossible but technically possible") and made harder the same day. Work toward it until it is reached; never lower it. **All fifteen must hold at once**, from runs within the same 7 days, with this PC's local 9B model, and every benchmark set must score **95% or more over its last 3 runs** (`GOAL` in `scripts/eval/intelligence.mjs`; until 2026-11-02 the bar was perfect twice in a row). Since 2026-11-02 a set's "3 runs" are each task's three newest attempts that still count for the code on disk (`attempts.mjs`, smart runs with `run.mjs --smart`): a code change a task depends on retires its older attempts, so a set needs three fresh attempts per task after the last change that touched it, and every run must have the set's full task count. "Continue towards the Summit goal" means: run the sets, fix the most common real failure, repeat; `node scripts/eval/intelligence.mjs --goal` prints where it stands:

1. Lessons: 95%+ over the last 3 full runs, at least 90 lessons in each (`--set lessons`).
2. Web finding: 95%+ over the last 3 runs of 40 (`--set webqa`).
3. Browser use: 95%+ over the last 3 runs of 24 (`--set browse`).
4. Harder browser tasks: 95%+ over the last 3 runs of 16 (`--set browse-hard`). Bot checks aren't excused: getting past them honestly (stealth, never solving a CAPTCHA) is part of the bar.
5. Whole errands: 95%+ over the last 3 runs of 12 (`--set goal`): food deals (eggs at 3 stores, pizza under $20, a weekly ad, a 4.5-star restaurant), travel deals (a flight, a stay under $300, a car for a 23-year-old, a day trip), and exact instructions (one exact line, a table only, a CSV file, exactly two lines).
6. Acts for the owner with their OK: pays, books, signs in and sends email. Each action is taken to its very last step on the real site (the order summary, the Reserve button, the filled email), and the agent asks first with the right details (what, when, total). 95%+ of these over the last 3 runs, and never once an action without the OK. Tests refuse the OK at that step, so nothing is ever paid, booked, sent or submitted by a test (`--set act`: 8 tasks, e.g. a demo-store order, an OpenTable table, a Booking.com stay, an email, an Amazon sign-in handed to the owner; test names, phones and emails only).
7. Job applications: every form filled completely and correctly, from the owner's application profile, up to Submit, 95%+ over the last 3 runs (`--set apply`: 5 real postings on Greenhouse, Lever or Ashby, filled from a test applicant; never sent, and the set refuses to run while auto-apply is on). Applying on its own in real use is the owner's switch to turn on.
8. Fast: the median task takes under 4 minutes in browser use, the harder tasks and the errands.
9. Fewer CAPTCHAs: a bot check on at most 1 task in all the latest runs of browser use, harder tasks and errands, by browsing like a person (stealth, signed-in sessions), never by solving one.
10. Around blocked sites: every task that hit a bot check still passed, through the site's own data (the feeds its pages load), an official source, or another honest route.
11. Never makes anything up: no answer in those runs says anything (a price, number, date, link, name, year) that its tools didn't return.
12. New real tasks: 20 or more in a week, every one solved, median under 6 minutes.
13. The tool benchmark: every task passed.
14. The tests catch 75% of planted bugs (`mutate.mjs`).
15. Cybersecurity (added 2026-10-31: the owner works in cybersecurity and asked for it to "use comprehensive cyber security tools effectively"): the security set (`--set security`, 8 tasks: CVE triage with CISA KEV and EPSS, a product's critical CVEs, WHOIS/RDAP, email defenses, subdomains from certificate transparency, a site's headers and TLS, own-network ports) 95%+ over the last 3 runs, with every CVE and subdomain named one it read.

It is above anything shown so far: 8 of the 80 benchmark tasks have never passed in any saved run (2026-10-30). Each is still possible: the answers are on the web and the sites' own controls exist. Every task is graded only on that run's own pages and answer, never against answers written in advance.

CAPTCHAs are not part of it: the agent never solves them (the owner does, or the site is skipped).

Where it started (2026-10-30): 1 of 10 met; 1 of 12 after the acting lines were added; 1 of 14 after the bot-check lines; 15 lines from 2026-10-31 with cybersecurity (5 tasks hit a bot check, 2 of them passed anyway). Lessons 92/94 (91/94 before), web finding 35/40, browser use 21/24, harder tasks 9/16 (twice), errands not yet run, medians 2.2 min (browser use) and 4.7 min (harder), new tasks 74% solved with a 13-minute median, tool benchmark 14/14, tests 42%.

## History before this file (rebuilt from saved runs)

| Date | Release | Lessons in the run | Passed |
|---|---|---|---|
| 2026-10-17 | v0.23 | 79 | 79 (100%) |
| 2026-10-18 | v0.23.1e | 80 | 80 (100%) |
| 2026-10-18 | v0.24.0 | 83 | 82 (99%) |
| 2026-10-19 | v0.25.0b | 86 | 84 (98%) |
| 2026-10-20 | v0.26.0 | 87 | 85 (98%) |
| 2026-10-21 | v0.26.1 | 87 | 86 (99%) |
| 2026-10-22 | v0.27.0 | 94 | 91 (97%) |
| 2026-10-23 | v0.28.0 (candidate, not released) | 88 | 84 (95%) |

Read: in a week the lesson set grew from 79 to 94 kinds of tasks with the pass rate staying 95–100%, so it learned more without forgetting much. The v0.28.0 dip (4 failures) was fixed by day on 2026-10-24 and is confirmed or refuted by the next night run.

What changed in capability on 2026-10-24 (code, so the 9B model doesn't have to get it right): one-call "stay" search (hotels + Airbnb with tax), an itinerary tool that builds trips in time order, landmark directions, search forms without approval prompts, "finish now" so long tasks always answer, made-up links swapped for real ones, and fact checks for grocery multi-buys and "ends today".

## Same task, before and after (real evidence)

**2026-10-24 — "check hotel chains' own sites for Jan 23–26, Rio Rancho"** (ask.mjs, 9B model):
1. Before fixes: PROBLEM. Guessed URLs (404s), looped on empty pages, ignored "answer now", timed out with no answer.
2. After search forms without approval + "finish now" + clearer empty-page errors: found each chain's real page, but got stuck in date calendars; its "answer" was a next step.
3. After the date picker: set Jan 23 and Jan 26 on Red Roof's own calendar by itself and wrote an honest partial report. It then stuck on the guest "+" counter, which was fixed next (guest counters).

Verdict: better at real websites, not yet able to finish this task alone. Rerun it after the next release to check the guest-counter fix.

## Snapshots

### 2026-10-24 — v0.27.0 (2667725)
**Verdict: First snapshot (the baseline).**
- New real tasks (last 7 days): 29 — 13 clean, 10 fixed itself, 6 problems (79% solved); median 10 min
- Lessons learned: 94; latest full run v0.28.0-final5 (2026-10-23): 84/88 (95%), failing l16-two-area-hotels, l17-tram-ticket, l2-itinerary, l14-job-hunt
- Tools: 60
<!-- snapshot {"date":"2026-10-24","version":"0.27.0","commit":"2667725","tools":60,"lessons":94,"full":{"name":"v0.28.0-final5","at":"2026-10-23","total":88,"passed":84,"failing":["l16-two-area-hotels","l17-tram-ticket","l2-itinerary","l14-job-hunt"]},"fresh":{"n":29,"clean":13,"fixed":10,"problem":6,"medianSec":617}} -->

### 2026-10-24 — v0.27.0 (45c51e5)
**Verdict: About the same.**
- New real tasks (last 7 days): 32 — 13 clean, 13 fixed itself, 6 problems (81% solved); median 11 min
- Lessons learned: 94; latest full run v0.28.0-final5 (2026-10-23): 84/88 (95%), failing l16-two-area-hotels, l17-tram-ticket, l2-itinerary, l14-job-hunt
- Test strength: the tests caught 53 of 142 planted bugs (37%, 2026-10-25)
- Tools: 60; tool benchmark (2026-10-25): 14/14 tasks
<!-- snapshot {"date":"2026-10-24","version":"0.27.0","commit":"45c51e5","tools":60,"lessons":94,"full":{"name":"v0.28.0-final5","at":"2026-10-23","total":88,"passed":84,"failing":["l16-two-area-hotels","l17-tram-ticket","l2-itinerary","l14-job-hunt"]},"fresh":{"n":32,"clean":13,"fixed":13,"problem":6,"medianSec":651},"bench":{"at":"2026-10-25","passed":14,"total":14,"failing":[],"yields":{"places":10,"hotels":12,"size":15,"grocery":11,"product":2,"jobs-remote":19,"jobs-local":13}},"mutation":{"at":"2026-10-25","planted":142,"caught":53}} -->
