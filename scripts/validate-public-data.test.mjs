import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readInventory } from "./read-inventory.mjs";
import { validatePublicDocument } from "./validate-public-data.mjs";

const candidate = await readInventory(fileURLToPath(new URL("../", import.meta.url)));

test("validates optional role-specific workplace eligibility", () => {
  const data = structuredClone(candidate);
  const job = data.collectedJobs.find(row => row.source === "greenhouse" && row.descriptionText.trim());
  assert.ok(job);
  job.workplaceEligibility = [
    { workplace: "remote", countries: ["CY", "BE"], regions: [], excludedCountries: [] },
    { workplace: "onsite", countries: ["PL"], regions: [], excludedCountries: [] },
  ];
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.workplaceEligibility[0].countries.push("XX");
  assert.throws(() => validatePublicDocument(data), /workplace eligibility/);
});

test("accepts only explicit verified nonempty full descriptions and rejects summary-only feeds", () => {
  const data = structuredClone(candidate);
  const job = data.collectedJobs.find(row => row.source === "greenhouse" && row.descriptionText.trim());
  assert.ok(job);
  job.verifiedFullDescription = true;
  assert.doesNotThrow(() => validatePublicDocument(data));
  for (const value of [false, null, "true", 1]) {
    job.verifiedFullDescription = value;
    assert.throws(() => validatePublicDocument(data), /verified full description/);
  }
  job.verifiedFullDescription = true;
  job.descriptionText = "  ";
  assert.throws(() => validatePublicDocument(data), /verified full description/);
  const summary = data.collectedJobs.find(row => row.source === "euro_remote");
  if (summary) {
    delete job.verifiedFullDescription;
    summary.verifiedFullDescription = true;
    assert.throws(() => validatePublicDocument(data), /verified full description/);
  }
});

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

test("accepts corroborated employer evidence on supported aggregator records", () => {
  const data = structuredClone(candidate);
  const job = data.collectedJobs.find((row) => row.source === "stapply");
  assert.ok(job);
  job.directSourceVerification = { source: "lever", boardId: "example", sourceJobId: "native-id",
    status: "open", lastCheckedAt: "2026-12-28T12:00:00+00:00", lastConfirmedOpenAt: "2026-12-28T12:00:00+00:00" };
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.directSourceVerification.source = "stapply";
  assert.throws(() => validatePublicDocument(data), /direct source verification/);
  job.directSourceVerification.source = "lever";
  job.directSourceVerification.boardId = "";
  assert.throws(() => validatePublicDocument(data), /direct source verification/);
});

test("accepts rights-filtered Stapply descriptions without private fit evidence", () => {
  const data = structuredClone(candidate);
  const job = data.collectedJobs[0];
  const url = "https://careers.example.com/jobs/123";
  const id = "a".repeat(64);
  Object.assign(job, { source: "stapply", boardId: "cc0-metadata-ashby", sourceJobId: id,
    jobUrl: url, applyUrl: url, canonicalUrl: url, descriptionText: "", roleFit: "not_screened",
    roleFamily: "other", roleFitReason: null, roleFitEvidence: [],
    sourceProvenance: [{ source: "stapply", boardId: "cc0-metadata-ashby", sourceJobId: id, canonicalUrl: url }] });
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.descriptionText = "Description supplied by the rights-filtered exporter";
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.roleFitReason = "Private assessment";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.roleFitReason = null;
  job.descriptionText = "";
  job.boardId = "unreviewed";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
  job.boardId = "cc0-metadata-ashby";
  job.jobUrl = job.applyUrl = "https://example.com/jobs/123?token=secret";
  assert.throws(() => validatePublicDocument(data), /feed posting/);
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


test("accepts authorized Personio board metadata and postings", () => {
  const data = structuredClone(candidate);
  const job = data.collectedJobs[0];
  const url = "https://acme.jobs.personio.com/job/123";
  const boardId = "acme", sourceJobId = "123";
  Object.assign(job, { source: "personio", boardId, sourceJobId, jobUrl: url, applyUrl: url,
    canonicalUrl: url, sourceProvenance: [{ source: "personio", boardId, sourceJobId, canonicalUrl: url }] });
  delete job.directSourceVerification;
  data.sources.push({ ats: "personio", boardId, lastSuccessfulAt: null, latestAttemptAt: null,
    complete: false, jobCount: null });
  assert.doesNotThrow(() => validatePublicDocument(data));
  // Match Python public_export_validation's native-only Personio contract.
  job.directSourceVerification = { source: "personio", boardId, sourceJobId, status: "open",
    lastCheckedAt: "2026-12-28T12:00:00+00:00", lastConfirmedOpenAt: "2026-12-28T12:00:00+00:00" };
  assert.doesNotThrow(() => validatePublicDocument(data));
  job.directSourceVerification.sourceJobId = "other";
  assert.throws(() => validatePublicDocument(data), /direct source verification/);
  job.directSourceVerification.sourceJobId = sourceJobId;
  job.directSourceVerification.source = "lever";
  assert.throws(() => validatePublicDocument(data), /direct source verification/);
  delete job.directSourceVerification;
  data.sources.at(-1).ats = "unreviewed-provider";
  assert.throws(() => validatePublicDocument(data), /source metadata/);
});
