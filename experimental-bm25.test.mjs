import test from "node:test";
import assert from "node:assert/strict";
import { buildCompact, loadCompact, rankCompact } from "./compact-bm25.mjs";
import { digest, loadExperimental, experimentalOrder } from "./experimental-bm25.mjs";
import { careerEligibility } from "./app.mjs";
import { browserConstraintOutcomes } from "./profile-browser.mjs";

const catalog = [
  { id: "a", title: "Python engineer", descriptionText: "Python SQL", status: "active", workplace: "remote", geographyDecision: "match" },
  { id: "b", title: "Python engineer", descriptionText: "Python SQL", status: "active", workplace: "onsite", geographyDecision: "match" },
  { id: "c", title: "Accountant", descriptionText: "Finance", status: "active", workplace: "remote", geographyDecision: "match" },
  { id: "d", title: "Python engineer", descriptionText: "Python SQL", status: "closed", workplace: "remote" }
];
const profile = { targets: "Python engineer", text: "SQL", constraints: {} };

test("compact ordering preserves policy, open status and stable ties", () => {
  const ix = loadCompact(buildCompact(catalog), catalog);
  const ordered = experimentalOrder(ix, profile, catalog, careerEligibility, browserConstraintOutcomes);
  const reference = rankCompact(ix, profile, job => ({
    excluded: careerEligibility(job) === "excluded", eligibility: careerEligibility(job)
  }), catalog.length);
  assert.deepEqual(ordered.map(j => j.id), reference.map(j => j.id));
  assert.deepEqual(ordered.map(j => j.id), ["a", "c"]);
});

test("sidecar binding, integrity, public-only fetch and fallback failures", async () => {
  const bytes = buildCompact(catalog);
  const binding = { generatedAt: "generation", parts: "abc" };
  const manifest = { format: "cr-compact-bm25/2", generatedAt: binding.generatedAt,
    inventoryPartsSha256: await digest(binding.parts),
    orderedIdsSha256: await digest(JSON.stringify(catalog.map(j => j.id))),
    indexSha256: await digest(bytes) };
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push([String(url), options]);
    return String(url).endsWith("manifest.json")
      ? { ok: true, json: async () => manifest }
      : { ok: true, arrayBuffer: async () => bytes.buffer };
  };
  assert.equal((await loadExperimental("https://example.test/", catalog, binding, fetcher)).catalog, catalog);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(([url]) => url.startsWith("https://example.test/data/recommendation/") && !url.includes("Python")));
  await assert.rejects(loadExperimental("https://example.test/", [...catalog].reverse(), binding, fetcher), /another inventory/);
  await assert.rejects(loadExperimental("https://example.test/", catalog, { ...binding, parts: "new" }, fetcher), /another inventory/);
  await assert.rejects(loadExperimental("https://example.test/", catalog, null, fetcher), /binding/);
  await assert.rejects(loadExperimental("https://example.test/", catalog, binding, async () => ({ ok: false })), /unavailable/);
  await assert.rejects(loadExperimental("https://example.test/", catalog, binding, async url =>
    String(url).endsWith("manifest.json") ? { ok: true, json: async () => manifest } :
      { ok: true, arrayBuffer: async () => new Uint8Array([0]).buffer }), /integrity/);
});

test("hard profile constraints exclude while unknown evidence remains eligible", () => {
  const ix = loadCompact(buildCompact(catalog), catalog);
  const ordered = experimentalOrder(ix, { ...profile, constraints: { locations: ["France"] } },
    catalog, careerEligibility, browserConstraintOutcomes);
  assert.ok(!ordered.some(j => j.id === "b" || j.id === "d"));
});
