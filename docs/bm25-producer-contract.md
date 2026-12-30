# Compact BM25 producer contract

This is a specification for a separate career-radar producer change. No producer is enabled or deployed by this PR.

## Format and binding

Publish optional public files `data/recommendation/manifest.json` and `data/recommendation/<indexSha256>.bin`. The manifest is UTF-8 JSON with these fields

- `format` must be `cr-compact-bm25/2`.
- `generatedAt` must exactly equal `inventory.document.generatedAt`.
- `inventoryPartsSha256` is lowercase hex SHA-256 of UTF-8 ordered inventory part hashes joined by a single LF with no trailing LF.
- `orderedIdsSha256` is lowercase hex SHA-256 of UTF-8 `JSON.stringify(collectedJobs.map(j => j.id))` in inventory order.
- `indexSha256` is lowercase hex SHA-256 of the exact binary bytes.

Use the reference `buildCompact` implementation and binary layout in Pages `compact-bm25.mjs`, pinned to a reviewed commit. Build from the complete verified public collectedJobs in the same order used by the inventory, including public descriptions before any stripping. Reject duplicate IDs, missing parts, invalid hashes and unsupported formats. Do not include profile data. The reference offline builder is `scripts/build-experimental-bm25.mjs`.

## Minimal career-radar change

Add an optional post-inventory-build step in an isolated staging directory. Read the immutable public inventory snapshot and verify each part's length and hash. Build the binary and manifest with the pinned implementation, then verify the binary digest, record count, ordered IDs and inventory binding. Write the content-addressed binary first, followed by the manifest. Include both files in the same staged generation as the inventory and publish the complete generation with the existing atomic publication mechanism. Do not overwrite a binary under an existing hash. If the publication mechanism cannot atomically switch generations, keep the old complete generation live until the new one is fully staged and verified, then switch the generation pointer. Retain old immutable assets while old catalogs can still be served.

## Failure isolation

Treat sidecar generation as optional. On any failure discard the staged sidecar, record a non-sensitive diagnostic and publish the normal inventory without a sidecar. Never reuse a previous manifest with a new inventory. A partial sidecar must never be advertised. Pages copies only matching existing sidecars and verifies the binding and binary digest in the browser. Missing, stale or corrupt data restores the existing ranking. No browser profile or query is sent to the producer.

Producer implementation, publication governance and deployment require a separate change and approval. The experiment remains unchecked by default.
