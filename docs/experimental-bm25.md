# Experimental browser BM25

The Find roles checkbox is unchecked on every page load. It affects career relevance sorting in the shortlist only. Other sorts, filters, pagination and the collected view retain their existing behavior. The browser reads the active saved browser profile from IndexedDB after opt-in. The experimental path sends no profile, query or constraint data to a server. It fetches only fixed public sidecar URLs. Changing the profile turns the experiment off until explicitly enabled again.

The existing career eligibility and browser constraint policies exclude known violations and retain unknowns. The compact index ranks open records with the validated BM25 formula (k1 1.2, b 0.75), with catalog order as the tie breaker. Filters still apply to the resulting rows. A missing profile, unavailable sidecar, unsupported format, mismatched generation or failed integrity check restores the existing sort. Legacy inventories without a verified binding use the existing sort.

## Separate producer contract

An independent producer may create the optional public files `data/recommendation/manifest.json` and `data/recommendation/<indexSha256>.bin`. No producer or publication is invoked by this feature. The manifest contains:

| Field | Value |
| --- | --- |
| format | `cr-compact-bm25/2` |
| generatedAt | Exact inventory document generation string |
| inventoryPartsSha256 | SHA-256 of ordered inventory part hashes joined with LF |
| orderedIdsSha256 | SHA-256 of UTF-8 JSON.stringify of collectedJobs IDs in inventory order |
| indexSha256 | SHA-256 of the compact binary built from those same ordered public records |

The index contains title and description postings and lengths without duplicated document text. Build from the complete verified inventory before dropping descriptions. The Pages staging script copies an already supplied, matching sidecar when present. It never builds one. The loader verifies the binding and binary hash again. Missing or stale sidecars are safe to omit. The separate producer must update the sidecar atomically with the corresponding inventory generation. No shared exporter changes are included.

## Reproduction

Use Node 22 or later. Supply a public inventory checkout with its `data/inventory.json` and referenced shards. Choose an output directory outside the repository.

```sh
node --test experimental-bm25.test.mjs
node scripts/build-experimental-bm25.mjs PUBLIC_ROOT SIDECAR_DIR
node scripts/benchmark-experimental-bm25.mjs PUBLIC_ROOT SIDECAR_DIR
node scripts/browser-experimental-bm25.mjs PUBLIC_ROOT SIDECAR_DIR
```

The browser harness needs Chrome. Set `CHROME_PATH` when the default Windows Chrome path is unsuitable. Set `PAGES_ASSETS_ROOT` to a public Pages checkout if additional static assets are needed. It uses a disposable browser profile, synthetic candidate data and a loopback server. Its managed-environment Chrome launch uses `--no-sandbox` and blocks external DNS. Windows working-set totals are available when PowerShell process inspection is permitted. Browser timings include local HTTP and UI work where indicated.

## Evidence and limits

The latest recorded public snapshot is Pages commit `63d55b2d7a9122b68d99fee221daf83ce2866d3d`, generation `2026-12-30T20:02:03+00:00`. All 128 shard hashes were verified. See the JSON files in `evidence/` for measurements. The 20 synthetic query profiles match an independent uncompressed BM25 reference at top 50, with zero hard violations. The existing title heuristic has mean top-10 overlap 0.05 with these queries. This measures ordering differences and provides no independent relevance judgments or evidence of improved hiring outcomes.

Browser working sets sum Chrome processes and may double-count shared pages. They include the existing inventory worker, browser overhead and the experimental index. The before/after difference is not a controlled incremental-memory estimate. The local browser test covers opt-in, repeated ranking, no initial sidecar fetch and missing-sidecar fallback. Independent human evaluation and production acceptance remain pending.
