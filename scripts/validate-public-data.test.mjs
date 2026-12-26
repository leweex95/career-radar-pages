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
    job.sourceProvenance = [{ source: "jobicy", boardId: job.boardId, sourceJobId: job.sourceJobId, canonicalUrl: url }];
  }
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.boardId = "private-pilot";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.boardId = "licensed-remote-jobs";
  job.jobUrl = "https://example.com/jobs/123";
  job.applyUrl = job.jobUrl;
  assert.throws(() => validatePublicDocument(data), /feed posting/);
});

test("accepts only canonical Remote OK and metadata-only Arbeitnow records", () => {
  for (const [source, boardId, url] of [
    ["remoteok", "licensed-public-api", "https://remoteok.com/remote-jobs/remote-ai-pm-123"],
    ["arbeitnow", "public-job-board-api", "https://www.arbeitnow.com/jobs/companies/example/remote-ai-pm-123"],
  ]) {
    const data = structuredClone(candidate);
    const job = data.collectedJobs[0];
    Object.assign(job, { source, boardId, jobUrl: url, applyUrl: url, descriptionText: "",
      roleFit: "not_screened", roleFamily: "other", roleFitReason: null, roleFitEvidence: [] });
    if (data.schemaVersion === 4) {
      job.canonicalUrl = url;
      job.sourceJobId = source === "arbeitnow" ? "remote-ai-pm-123" : "123";
      job.sourceProvenance = [{ source, boardId, sourceJobId: job.sourceJobId, canonicalUrl: url }];
    }
    assert.doesNotThrow(() => validatePublicDocument(data));
    job.boardId = "unreviewed";
    assert.throws(() => validatePublicDocument(data), /feed posting/);
    job.boardId = boardId;
    job.jobUrl = job.applyUrl = "https://example.com/jobs/123";
    assert.throws(() => validatePublicDocument(data), /feed posting/);
    if (source === "arbeitnow") {
      job.jobUrl = job.applyUrl = url;
      job.descriptionText = "Private text";
      assert.throws(() => validatePublicDocument(data), /feed posting/);
    }
  }
});
