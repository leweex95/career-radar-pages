# Compact discovery bootstrap

The Pages consumer supports an optional inline `manifest.bootstrap` object.
The existing manifest and content-addressed shards remain authoritative.
Missing, unsupported, corrupt, stale or structurally invalid bootstrap data
falls back to the existing progressive shard loader.

## Proposed v1 wire format

The export writer supplies `version: 1`, `inventoryHash`, `sha256` and
`payload`. The payload is an exact UTF-8 JSON string containing
`generation`, `coverage: "partial"`, `rows` and `sources`. Each row contains
`job`, `company`, `partHash` and `hasPublicDescription`. The job contains
only allowlisted public listing fields, without description text. The
company is the corresponding public company record and its ID must equal
the job's company ID. The source must match the job's source and board ID.
The part hash identifies the public collected-postings shard containing
that job. The payload is limited to 50 distinct displayable rows.

`generation` equals `document.generatedAt`. `inventoryHash` is SHA-256 of
the ordered part hashes joined by a single newline with no trailing newline.
`sha256` is SHA-256 of the exact UTF-8 payload string. Hashes are lowercase
hexadecimal. Neither hash includes the bootstrap itself in the inventory
digest. These checks detect corruption and mismatched generations; the
published origin remains the trust boundary.

The writer must derive every field solely from the validated public
projection. The description-presence flag describes publicly exported text
only. Private text, candidate profiles, private matches and private-derived
signals must never enter the payload. Publish and validate the manifest,
bootstrap and referenced shards atomically. Choose displayable rows with
valid application URLs and exact company references. The writer owns this
contract and requires A and C's approval before integration.

Pages verifies the hashes, version, generation, field allowlists, source
and company associations and shard references before rendering. It marks
the bootstrap partial, permits on-demand description hydration by part hash,
and begins background shard loading after the initial paint opportunity.
Full-text searches wait for the full public index. The final snapshot
replaces the bootstrap and is checked against its references. Saved searches
and private matching retain their existing browser-local behavior.

## Verification

`node --test inventory.bootstrap.test.mjs` covers integrity and fallback.
`node scripts/frontend-beta-browser.mjs` exercises early rendering and
on-demand hydration. `node scripts/discovery-profile.mjs` compares the
existing loader with the optional bootstrap at 10k, 50k and 100k synthetic
records. The benchmark uses local compressed fixtures and cannot establish
production CDN acceptance. Production verification requires an approved
writer release containing the bootstrap.

## Local benchmark

The local compressed-fixture comparison used one cold and one warm
navigation per variant and inventory size. Times below are milliseconds.
The baseline uses the existing #35 shard path. These results exclude
production CDN latency and are not production acceptance.

| Inventory | Baseline first cold / warm | Bootstrap first cold / warm | Baseline complete cold / warm | Bootstrap complete cold / warm |
|---|---:|---:|---:|---:|
| 10k | 866 / 2244 | 1354 / 2184 | 3079 / 6100 | 3936 / 6197 |
| 50k | 1657 / 1907 | 1004 / 1143 | 21993 / 22560 | 13630 / 17792 |
| 100k | 1670 / 1009 | 1696 / 1025 | 58590 / 42267 | 29403 / 31197 |

The local published 9,999-record snapshot produced a 19,018-byte gzip
manifest with 50 default-view rows and their public company/source records,
versus 5,370 bytes for the original manifest. The bootstrap path requires
one manifest request before its first paint opportunity. Background shards
still transfer afterward. These are gzip estimates from the local snapshot.
Production measurement is required after the approved writer publishes
the matching manifest.
