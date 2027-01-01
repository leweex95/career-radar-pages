import test from "node:test";
import assert from "node:assert/strict";
import { createDigest, updateDigest, MAX_IDS } from "./saved-digest.mjs";
test("first observation establishes a silent baseline", () => {
  assert.deepEqual(updateDigest(null, "g1", ["a", "a"]).pending, []);
});
test("new IDs survive repeat visits and disappear when no longer matching", () => {
  const first = createDigest("g1", ["a"]);
  const second = updateDigest(first, "g2", ["a", "b", "b"]);
  assert.deepEqual(second.pending, ["b"]);
  assert.deepEqual(updateDigest(second, "g2", ["a", "b"]).pending, ["b"]);
  assert.deepEqual(updateDigest(second, "g3", ["a", "c"]).pending, ["c"]);
});
test("oversized or unbound snapshots never create false alerts", () => {
  assert.equal(createDigest("", ["a"]), null);
  assert.equal(createDigest("g", Array.from({length: MAX_IDS + 1}, (_, i) => String(i))), null);
  assert.deepEqual(updateDigest(null, "g2", ["a"]).pending, []);
});
