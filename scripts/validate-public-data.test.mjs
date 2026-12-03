import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validatePublicDocument } from "./validate-public-data.mjs";

const candidate = JSON.parse(readFileSync(new URL("../data/jobs.json", import.meta.url), "utf8"));

test("validates the checked-in publication candidate", () => {
  assert.doesNotThrow(() => validatePublicDocument(structuredClone(candidate)));
});

test("rejects non-finite or malformed salary data", () => {
  const data = structuredClone(candidate);
  const job = data.collectedJobs.find((row) => row.salaryMin !== null);
  assert.ok(job, "fixture should include a disclosed salary");
  job.salaryMin = "120000";
  assert.throws(() => validatePublicDocument(data), /finite non-negative number/);
});

test("rejects ungrounded shortlist evidence", () => {
  const data = structuredClone(candidate);
  const job = structuredClone(data.collectedJobs[0]);
  job.roleFit = "strong";
  job.roleFitEvidence = [job.title];
  data.jobs = [job];
  job.roleFitEvidence = ["not present in the posting"];
  assert.throws(() => validatePublicDocument(data), /ungrounded fit evidence/);
});
