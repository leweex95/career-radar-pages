# Production discovery measurements

The deployed #34 merge was measured in Chrome in five fresh-cache sessions,
each followed by a warm navigation. Times include two animation frames after
the first visible result. Complete means the worker index and full metadata
snapshot are ready. The browser cache and origin storage were cleared before
each cold session. Measurements depend on the test connection and CDN.

| Pair | Cold first | Cold complete | Warm first | Warm complete |
|---|---:|---:|---:|---:|
| 1 | 111.633s | 111.624s | 9.473s | 9.472s |
| 2 | 35.469s | 35.437s | 7.606s | 7.589s |
| 3 | 2.887s | 61.432s | 6.760s | 6.752s |
| 4 | 37.576s | 37.565s | 6.234s | 6.228s |
| 5 | 42.536s | 42.529s | 5.989s | 5.973s |

Median cold first results were 37.576s, above the 5s target. Cold sessions
made 143–145 requests, including 128 inventory shards, and transferred about
13.2 MB including headers. Shard TTFB p50 ranged from 364ms to 1508ms and p95
from 1214ms to 5583ms. Warm sessions made 12 network requests and fetched no
shards over the network. Cached shard reads and parsing still precede complete
search coverage. Slight timing inversions reflect independent frame and
readiness timestamps.

The first arriving shard can contain postings whose company records reside
in other shards. The frontend now accumulates verified metadata until
displayable rows are available and stops sending partial batches once a
page of results is available. Partial coverage remains visible in the UI.
This change does not reduce the 128 full-description shard downloads.

## Export options

An in-memory estimate using the published 9,999-record snapshot yielded
12,461 gzip bytes for 50 displayable metadata rows and their companies,
23,038 bytes for 100, and 192,656 bytes for 1,000. All metadata without
descriptions compressed to 1,758,180 bytes. These are local gzip estimates,
not deployed transfer measurements. A producer-generated bootstrap would
require an agreed versioned export contract and atomic publication.
Description search and private matching must retain access to the existing
verified descriptions. No export contract has been changed.

Eight concurrent requests are used today. Smaller shards increase request
count, while larger shards delay the first response and increase individual
decode work. Prioritizing a compact, displayable metadata payload addresses
both the initial dependency and the transfer size. Adaptive sizing and a
full-description index need producer coordination before implementation.
