import test from "node:test";
import assert from "node:assert/strict";
import { decodeInventory } from "../inventory.mjs";

const fields = { sources: [], companies: [[0, { id: "c" }]], jobs: [], collectedJobs: [[0, { id: "j" }]] };
const manifest = { bundleVersion: 1, document: { schemaVersion: 4 },
  counts: { sources: 0, companies: 1, jobs: 0, collectedJobs: 1 },
  parts: [{ hash: "a".repeat(64), bytes: 42 }] };

test("reconstructs the original order and rejects missing or duplicate rows", async () => {
  const result = await decodeInventory(manifest, async () => fields);
  assert.deepEqual(result.collectedJobs, [{ id: "j" }]);
  await assert.rejects(decodeInventory(manifest, async () => ({ ...fields, collectedJobs: [] })));
  await assert.rejects(decodeInventory(manifest, async () => ({ ...fields, collectedJobs: [[0, {}], [0, {}]] })));
  await assert.rejects(decodeInventory({ ...manifest, parts: [{ hash: "../private", bytes: 1 }] }, async () => fields));
});
