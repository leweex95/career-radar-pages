import test from "node:test";
import assert from "node:assert/strict";
import { missingCrucialFields } from "./app.mjs";

const company = { name: "Example" };
const job = { title: "Designer", locationOriginal: "Germany", workplace: "remote", applyUrl: "https://example.com/jobs/1" };
test("public text coverage counts summaries and text regardless of provider", () => {
  for (const [source, descriptionText] of [
    ["greenhouse", "Role summary: design products."],
    ["lever", "Full description."],
    ["jobicy", "Role summary: design products."],
  ]) assert.equal(missingCrucialFields({ ...job, source, descriptionText }, company).includes("description"), false);
  for (const descriptionText of ["", "  ", null])
    assert.equal(missingCrucialFields({ ...job, source: "greenhouse", descriptionText }, company).includes("description"), true);
});
test("lazy public text presence is used without hydration", () => {
  for (const hasText of [true, false])
    assert.equal(missingCrucialFields({ ...job, source: "jobicy", descriptionText: "", __lazyDescription: true, __hasDescription: hasText }, company).includes("description"), !hasText);
});
