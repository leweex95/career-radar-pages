import test from "node:test";
import assert from "node:assert/strict";
import { missingCrucialFields, verifiedDescriptionView, filterChipEntries } from "./app.mjs";
import { readFileSync } from "node:fs";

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

test("strict view requires explicit verification and public text, including lazy rows", () => {
  const rows = [
    { id: "full", verifiedFullDescription: true, descriptionText: "Full text" },
    { id: "summary", source: "greenhouse", descriptionText: "Role summary", verifiedFullDescription: false },
    { id: "unknown", descriptionText: "Text" },
    { id: "empty", verifiedFullDescription: true, descriptionText: " " },
    { id: "lazy", verifiedFullDescription: true, __lazyDescription: true, __hasDescription: true },
    { id: "missing", verifiedFullDescription: true, __lazyDescription: true, __hasDescription: false },
    { id: "string", verifiedFullDescription: "true", descriptionText: "Summary" },
  ];
  assert.equal(verifiedDescriptionView(rows).jobs, rows);
  const strict = verifiedDescriptionView(rows, true);
  assert.deepEqual(strict.jobs.map(row => row.id), ["full", "lazy"]);
  assert.equal(strict.excluded, 5);
  assert.equal(filterChipEntries({ verifiedFullOnly: true })[0].key, "verifiedFullOnly");
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  for (const view of ["shortlist", "collected"]) assert.match(html, new RegExp(`id="${view}-verified-full-only"`));
});
