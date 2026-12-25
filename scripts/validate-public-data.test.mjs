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

test("accepts only licensed Jobicy boards and canonical links", () => {
  const data = structuredClone(candidate);
  const job = data.collectedJobs[0];
  const url = "https://jobicy.com/jobs/123";
  job.source = "jobicy";
  job.boardId = "licensed-remote-jobs";
  job.jobUrl = job.applyUrl = url;
  if (data.schemaVersion === 4) {
    job.canonicalUrl = url;
    job.sourceProvenance = [{ source: "jobicy", boardId: job.boardId, sourceJobId: "123", canonicalUrl: url }];
  }
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.boardId = "private-pilot";
  assert.throws(() => validatePublicDocument(data), /Jobicy posting/);
  job.boardId = "licensed-remote-jobs";
  job.jobUrl = "https://example.com/jobs/123";
  job.applyUrl = job.jobUrl;
  assert.throws(() => validatePublicDocument(data), /Jobicy posting/);
});
