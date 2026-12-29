# Progressive discovery

The existing content-addressed export remains authoritative. No changes to the
export contract, acquisition, publication or classifiers are needed.

The frontend loads the existing shards in a module worker. After the first verified
shards, the UI can display a clearly marked partial result set. The complete
metadata snapshot replaces it when all shards have been indexed. Searches
wait for the complete index and retain the original keyword matching rules.
The worker stores word postings as typed arrays after construction. Literal
all-field substring searches inspect verified cached shards to preserve their
original semantics. Repeated searches are cached in the UI.

Descriptions are removed from the metadata sent to the UI. Opening a posting
retrieves its verified shard and retains a bounded cache of descriptions.
Private matching reads and ranks shards locally in batches when a saved
profile needs recalculation. Profile data is never sent to the worker or a
remote endpoint. Fingerprints are checked against the original description
when required. The legacy single-document format remains supported.

## Alternatives

A server-produced compact index and separately addressable descriptions would
reduce initial transfer and indexing further. That requires an export-contract
agreement with A and C and is deferred. The current shards still contain full
descriptions, so the browser must download them in the background. The worker
avoids retaining all descriptions in the UI, but cannot eliminate that transfer.
Literal substring searches may need to read many cached shards.

Run `node scripts/discovery-profile.mjs` with `CHROME_BIN` set to compare
against the merged #33 revision. Measure both first partial results and complete
index readiness. Synthetic gzip loopback results do not represent CDN speed.
The process working-set peak sum is an upper bound and includes worker memory.
