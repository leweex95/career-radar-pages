import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readInventory } from "./read-inventory.mjs";
import { validatePublicDocument } from "./validate-public-data.mjs";

const candidate = await readInventory(fileURLToPath(new URL("../", import.meta.url)));

test("validates optional direct source evidence without accepting mismatched identities", () => {
  const data = structuredClone(candidate);
  assert.equal(data.schemaVersion, 4);
  const job = data.collectedJobs.find((row) => ["greenhouse", "lever", "ashby"].includes(row.source));
  assert.ok(job);
  job.directSourceVerification = { source: job.source, boardId: job.boardId, sourceJobId: job.sourceJobId,
    status: "inaccessible", lastCheckedAt: "2026-12-28T12:00:00+00:00", lastConfirmedOpenAt: null };
  assert.doesNotThrow(() => validatePublicDocument(data));
  for (const status of ["open", "absent", "closed", "inconclusive"]) {
    job.directSourceVerification.status = status;
    assert.doesNotThrow(() => validatePublicDocument(data));
  }
  job.directSourceVerification.sourceJobId = "different";
  assert.throws(() => validatePublicDocument(data), /direct source verification/);
  job.directSourceVerification.sourceJobId = job.sourceJobId;
  job.directSourceVerification.lastCheckedAt = null;
  assert.throws(() => validatePublicDocument(data), /direct source verification/);
});

test("accepts structurally valid Stapply descriptions supplied by the rights-filtered exporter", () => {
  const data = structuredClone(candidate);
  const job = data.collectedJobs[0];
  const url = "https://careers.example.com/jobs/123";
  const id = "a".repeat(64);
  Object.assign(job, { source: "stapply", boardId: "cc0-metadata-ashby", sourceJobId: id,
    jobUrl: url, applyUrl: url, canonicalUrl: url, descriptionText: "", roleFit: "not_screened",
    roleFamily: "other", roleFitReason: null, roleFitEvidence: [],
    sourceProvenance: [{ source: "stapply", boardId: "cc0-metadata-ashby", sourceJobId: id, canonicalUrl: url }] });
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.descriptionText = "Unlicensed description";
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.roleFitReason = "Unpublished assessment";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.roleFitReason = null;
  job.descriptionText = "";
  job.boardId = "unreviewed";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.boardId = "cc0-metadata-ashby";
  job.jobUrl = job.applyUrl = "https://example.com/jobs/123?token=secret";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
});

test("accepts expanded direct ATS sources and rejects unknown providers", () => {
  for (const source of ["personio", "workable", "teamtailor", "recruitee", "smartrecruiters"]) {
    const data = structuredClone(candidate);
    const job = data.collectedJobs[0];
    delete job.directSourceVerification;
    Object.assign(job, { source, boardId: "example", sourceJobId: "123" });
    job.sourceProvenance = [{ source, boardId: "example", sourceJobId: "123", canonicalUrl: job.canonicalUrl }];
    data.sources.push({ ats: source, boardId: "example", lastSuccessfulAt: null,
      latestAttemptAt: null, complete: false, jobCount: null });
    assert.doesNotThrow(() => validatePublicDocument(data));
    data.sources.at(-1).ats = "unknown-provider";
    assert.throws(() => validatePublicDocument(data), /source metadata/);
  }
});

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

test("accepts only canonical licensed Euro Remote Talent records", () => {
  const data = structuredClone(candidate);
  assert.equal(data.schemaVersion, 4);
  const job = data.collectedJobs[0];
  const id = "remote-ai-pm";
  const url = "https://euroremotetalent.com/remote-jobs/" + id;
  Object.assign(job, { source: "euro_remote", boardId: "licensed-public-api",
    sourceJobId: id, jobUrl: url, applyUrl: url, canonicalUrl: url,
    descriptionText: "", roleFit: "not_screened", roleFamily: "other",
    roleFitReason: null, roleFitEvidence: [],
    sourceProvenance: [{ source: "euro_remote", boardId: "licensed-public-api", sourceJobId: id, canonicalUrl: url }] });
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.boardId = "unreviewed";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.boardId = "licensed-public-api";
  job.jobUrl = job.applyUrl = "https://example.com/remote-ai-pm";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.jobUrl = job.applyUrl = url;
  job.descriptionText = "x".repeat(241);
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.descriptionText = "";
  job.sourceJobId = "remote-other";
  assert.throws(() => validatePublicDocument(data));
});

test("accepts only canonical CloudJobs live-dataset metadata", () => {
  const data = structuredClone(candidate);
  assert.equal(data.schemaVersion, 4);
  const job = data.collectedJobs[0];
  const sourceJobId = "wd_JR-123";
  const url = "https://cloudjobs.io/job/cloud-engineer--" + sourceJobId;
  const boardId = "cc-by-live-dataset";
  Object.assign(job, { source: "cloudjobs", boardId, sourceJobId, jobUrl: url, applyUrl: url,
    canonicalUrl: url, descriptionText: "", roleFit: "not_screened", roleFamily: "other",
    roleFitReason: null, roleFitEvidence: [],
    sourceProvenance: [{ source: "cloudjobs", boardId, sourceJobId, canonicalUrl: url }] });
  data.sources.push({ ats: "cloudjobs", boardId, lastSuccessfulAt: null, latestAttemptAt: null,
    complete: false, jobCount: 1 });
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.descriptionText = "Unlicensed description";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.descriptionText = "";
  job.roleFitReason = "Unlicensed excerpt";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.roleFitReason = null;
  job.sourceJobId = "wd_other";
  assert.throws(() => validatePublicDocument(data));
  job.sourceJobId = sourceJobId;
  job.jobUrl = job.applyUrl = "https://example.com/job/cloud-engineer--" + sourceJobId;
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.jobUrl = job.applyUrl = url;
  data.sources.at(-1).boardId = "unreviewed";
  assert.throws(() => validatePublicDocument(data), /source metadata/);
});

