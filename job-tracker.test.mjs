import test from "node:test";
import assert from "node:assert/strict";
import { TRACKER_KEY, TRACKER_LIMIT, readTracked, changeTracked, writeTracked } from "./job-tracker.mjs";

function storage() {
  const values = new Map([["career-radar-saved-searches-v1-shortlist", "existing"]]);
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
test("tracks stable IDs independently of saved searches and retains removed inventory labels", () => {
  const store = storage();
  let records = changeTracked(readTracked(store), { id: "job1", title: "Engineer", descriptionText: "private" }, "Company", "saved");
  writeTracked(store, records);
  assert.equal(store.getItem("career-radar-saved-searches-v1-shortlist"), "existing");
  assert.doesNotMatch(store.getItem(TRACKER_KEY), /private|descriptionText/);
  records = changeTracked(readTracked(store), { id: "job1", title: "Engineer" }, "Company", "applied");
  writeTracked(store, records);
  assert.equal(readTracked(store).get("job1").state, "applied");
  records = changeTracked(records, { id: "job1" }, "", "");
  assert.equal(records.size, 0);
});
test("bounds storage, validates input and permits updating at capacity", () => {
  let records = new Map();
  for (let i = 0; i < TRACKER_LIMIT; i++) records = changeTracked(records, { id: String(i), title: "x" }, "", "hidden");
  assert.throws(() => changeTracked(records, { id: "extra" }, "", "saved"), /full/);
  assert.equal(changeTracked(records, { id: "0" }, "", "saved").get("0").state, "saved");
  assert.throws(() => changeTracked(records, { id: "" }, "", "saved"));
  assert.throws(() => changeTracked(records, { id: "x" }, "", "invalid"));
  const store = storage();
  store.setItem(TRACKER_KEY, JSON.stringify([{ id: "x", state: "invalid" }, null, { id: "y", state: "saved", title: "a".repeat(900) }]));
  assert.equal(readTracked(store).size, 1);
  assert.equal(readTracked(store).get("y").title.length, 200);
});
