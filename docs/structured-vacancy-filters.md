# Structured vacancy filters

The optional filters use the independently generated vacancy intelligence
sidecar. Inventory schemas and recommendation logic remain unchanged.

## Integration

Generate the sidecar with the career-radar producer described in
`docs/vacancy-intelligence.md` in that repository. Publish its hashed JSON
parts under `data/vacancy-intelligence/` and publish `manifest.json` last.
Place the bundle in the Pages checkout before running `node scripts/stage-inventory.mjs OUTPUT`. The staging step verifies parts and copies the manifest last. Missing or corrupt bundles are skipped.

Keep the inventory and sidecar from the same generation. The producer's
`generatedAt` and ordered inventory part digest must match the loaded inventory.
Staging also checks every identity and content hash. The browser rejects a
stale generation before loading parts. Secondary fields are evidence only;
their filter controls are withheld pending independent validation.

The user opens Structured vacancy filters and selects Load optional vacancy
intelligence. The browser verifies part hashes and binds records by listing ID
and content hash. Missing, stale, and unavailable records remain unknown.
Unknown handling can exclude, include, or select unknown values for active
criteria. Clearing filters resets the structured controls as well.

The detail panel shows source quotes, provenance, and rule confidence.
Sponsorship can be limited to particular locations. Read the source quote
before interpreting a positive result. Pay filters preserve currency and
period and exclude explicitly estimated amounts.

## Verification

```sh
node --test vacancy-intelligence.test.mjs
node scripts/benchmark-vacancy-browser.mjs /path/to/sidecar
```

For end to end loading and rendering, run
`python scripts/benchmark-vacancy-e2e.py SITE PUBLIC_CHECKOUT SIDECAR --chromium CHROME`.
This uses Python Playwright, a local HTTP server and public data only. It measures
two combined filter changes through two animation frames, including table
rendering. External requests are blocked. Older sidecar fixtures are accepted
only after checking their original inventory manifest hash.
The current public snapshot measurement and field coverage are recorded in
`benchmarks/vacancy-e2e-chromium.json`.

Chromium must be available as `google-chrome` or via `CHROME_BIN`.
The committed benchmark records local Chromium timings. It measures two
structured predicates over preloaded records and excludes network and rendering
time. Rule qualification accuracy needs independent validation before release.
