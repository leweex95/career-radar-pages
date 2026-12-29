# Discovery beta

## Scope and evidence

This branch changes the Pages frontend only. The private career-radar repository remains the authority for the existing public schema. No changes to acquisition, publication, description processing, verification or classification are required. No shared schema changes are proposed for A–E. Search settings stay in localStorage and contain no CV or match scores.

## Competitive review

Reviewed 29 December 2026. Representative journeys were product management, remote software engineering and junior data analysis. Remote Rocketship exposes role and location navigation, salary and experience controls, additional filters, saved searches, and job cards with pay, location and application links. Its public role pages are available at [product management](https://www.remoterocketship.com/jobs/product-manager/), [software engineering](https://www.remoterocketship.com/jobs/software-engineer/) and [data analysis](https://www.remoterocketship.com/jobs/data-analyst/). The [junior page](https://www.remoterocketship.com/jobs/junior/) is a separate entry point. The headless browser encountered a security verification page on the competitor, so interactive latency and authenticated behavior could not be measured. Public HTML and the [resume matching explanation](https://www.remoterocketship.com/resume-job-matches/) supplied the comparison.

Career Radar production navigation reached the UI in 5.3 seconds in one headless attempt. Inventory was still loading at the 7-second observation. This is a single network observation, not a production percentile. The current branch was tested locally with synthetic inventory.

Five priorities

1. Role matches in descriptions could outrank explicit title matches. Relevance now ranks title phrase and token matches first.
2. Repeating a filter combination required re-entry. Named searches now retain filters, sort and currency locally.
3. Loading more rows grew the DOM indefinitely. Previous and next pages keep at most 50 rows per view.
4. Search and filter interactions repeated sorting and salary aggregation on unrelated UI updates. Results are cached per view and search input is debounced.
5. Initial loading performed hidden-view rendering and eagerly hashed every posting. Hidden views render on demand and fingerprints are computed for visible records with matching evidence.

The existing detail tabs expose description, fit, source evidence and application links. Unknown pay and eligibility remain explicit. Review detail readability and keyboard navigation in beta. The existing all-fields search uses a literal substring, while role search requires each word in the title or description. Relevance without a query uses the existing career title heuristic.

## Synthetic benchmark

Run `node scripts/discovery-benchmark.mjs` with `CHROME_BIN` pointing to Chrome. It compares origin/master with the working tree at 10k, 50k and 100k records. The fixture uses duplicated jobs/collectedJobs arrays in JSON, 1,400-character descriptions and disclosed salary. The local server serves a legacy JSON document with cache headers. Cold means first navigation per variant in the same Chrome process, warm means a second navigation. These are local HTTP measurements, not CDN measurements. Search and filter times include UI event handling and debounce. Working set sums Chrome process working sets and can double-count shared pages. JS heap is the selected renderer's used heap. Single runs are sensitive to background load, and the shared browser process retains memory between runs. Results are in discovery-benchmark-results.jsonl. Repeat in fresh browser processes before drawing memory conclusions.

## External beta acceptance

- At 100k synthetic records, render at most 50 result rows per view and complete all three journeys without a crash or browser error.
- On a specified 4-core, 8 GB laptop, collect at least 20 fresh-browser runs per size. Target p95 cold usable results under 8 s and warm under 4 s on local HTTP. Record network conditions separately for production.
- Target p95 search and filter event-to-visible-result under 750 ms at 100k, including debounce. Check combined remote, EU eligibility and pay bounds against manually checked fixtures.
- Verify title-first ordering with description-only matches retained, stable sorting, no duplicate or missing rows across pages, and reset behavior.
- Save, reload, apply and delete searches in the same browser. Verify no profile, query or match data is sent to external endpoints. Check keyboard navigation and a 390 px viewport.
- Recruit at least 10 external testers. At least 8 should complete each journey and open a relevant application link within two minutes. Record failures and task times without collecting CVs.
- Verify existing private matching and stale assessment behavior with the mandatory frontend CI browser suite. Production performance and competitor interaction remain to be verified with representative human sessions.
