import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { decodeDiscoveryBootstrap } from "./inventory.mjs";

const hash = text => createHash("sha256").update(text).digest("hex");
function fixture(edit = () => {}) {
  const manifest = { bundleVersion: 1, document: { schemaVersion: 4, generatedAt: "2026-12-29T00:00:00Z" },
    counts: { sources: 1, companies: 1, jobs: 0, collectedJobs: 1 },
    parts: [{ hash: hash("shard"), bytes: 42 }] };
  const payload = { generation: manifest.document.generatedAt, coverage: "partial",
    sources: [{ ats: "greenhouse", boardId: "board" }],
    rows: [{ job: { id: "job1", title: "Engineer", companyId: "co1", source: "greenhouse",
      boardId: "board", applyUrl: "https://example.com/apply" },
      company: { id: "co1", name: "Example" }, partHash: manifest.parts[0].hash, hasPublicDescription: true }] };
  edit(payload, manifest);
  const text = JSON.stringify(payload);
  manifest.bootstrap = { version: 1, inventoryHash: hash(manifest.parts.map(p => p.hash).join("\n")),
    sha256: hash(text), payload: text };
  return manifest;
}
test("valid public bootstrap preserves references and lazy descriptions", async () => {
  const m = fixture(), result = await decodeDiscoveryBootstrap(m);
  assert.equal(result.data.collectedJobs[0].__hasDescription, true);
  assert.equal(result.data.collectedJobs[0].descriptionText, "");
  assert.equal(result.data.companies[0].id, result.data.collectedJobs[0].companyId);
  assert.equal(result.references.get("job1").hash, m.parts[0].hash);
});

test("verified full description survives bootstrap only with valid public text evidence", async () => {
  const valid = fixture(p => { p.rows[0].job.verifiedFullDescription = true; });
  const result = await decodeDiscoveryBootstrap(valid);
  assert.equal(result.data.collectedJobs[0].verifiedFullDescription, true);
  for (const edit of [
    p => { p.rows[0].job.verifiedFullDescription = false; },
    p => { p.rows[0].job.verifiedFullDescription = "true"; },
    p => { p.rows[0].hasPublicDescription = false; },
    p => { p.rows[0].job.source = "euro_remote"; p.sources[0].ats = "euro_remote"; },
  ]) assert.equal(await decodeDiscoveryBootstrap(fixture(p => {
    p.rows[0].job.verifiedFullDescription = true; edit(p);
  })), null);
  assert.equal(await decodeDiscoveryBootstrap(fixture((p, m) => {
    p.rows[0].job.verifiedFullDescription = true; m.document.schemaVersion = 3;
  })), null);
});
test("invalid and stale bootstraps fall back to shards", async () => {
  for (const change of [
    m => delete m.bootstrap, m => m.bootstrap.version = 2,
    m => m.bootstrap.sha256 = hash("wrong"), m => m.bootstrap.inventoryHash = hash("wrong"),
    m => m.bootstrap.payload += " ", m => m.parts[0].hash = hash("other")
  ]) {
    const m = fixture(); change(m); assert.equal(await decodeDiscoveryBootstrap(m), null);
  }
  for (const change of [
    p => p.generation = "old", p => p.rows[0].company.id = "other",
    p => p.rows[0].partHash = hash("unknown"), p => p.rows[0].job.descriptionText = "private",
    p => p.rows[0].job.__hasDescription = true, p => p.rows[0].job.cv_text = "private",
    p => p.rows[0].company.privateProfile = "private", p => p.rows.push(p.rows[0]),
    p => p.rows = Array(51).fill(p.rows[0])
  ]) assert.equal(await decodeDiscoveryBootstrap(fixture(change)), null);
});
