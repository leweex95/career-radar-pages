import test from "node:test";
import assert from "node:assert/strict";
import { filterChipEntries } from "./app.mjs";
test("active filter chips preserve explicit constraints and omit empty fields", () => {
  assert.deepEqual(filterChipEntries({engagement:"b2b", geography:"match", salaryMinimum:"100000", query:"", showClosed:false}).map(x=>x.key),
    ["engagement","geography","salaryMinimum"]);
  assert.deepEqual(filterChipEntries({includeUncertain:true}).map(x=>x.key), ["includeUncertain"]);
});
