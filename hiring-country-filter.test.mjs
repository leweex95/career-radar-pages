import test from "node:test";
import assert from "node:assert/strict";
import { filterJobs, filterChipEntries, hiringCountryStatus } from "./app.mjs";

test("country filtering requires published hiring evidence and keeps unknown optional", () => {
  const common = { title: "Engineer", companyId: "c", source: "example", boardId: "b", status: "active", descriptionText: "", salaryOriginal: null,
    locationOriginal: "Germany", workplace: "remote", geographyDecision: "match" };
  const jobs = [
    { ...common, id: "listed", source: "euro_remote", geographyReason: "source_hiring_countries", geographyEvidence: "DE, HU" },
    { ...common, id: "mixed", source: "euro_remote", geographyReason: "source_hiring_countries_mixed", geographyEvidence: "DE, US" },
    { ...common, id: "location", source: "greenhouse", geographyReason: "location", geographyEvidence: "Germany" },
    { ...common, id: "other", source: "euro_remote", geographyReason: "source_hiring_countries", geographyEvidence: "HU" },
    { ...common, id: "qualified", source: "euro_remote", geographyReason: "source_hiring_countries", geographyEvidence: "DE except Germany" },
    { ...common, id: "conflict", source: "euro_remote", geographyReason: "source_hiring_countries_conflict", geographyEvidence: "DE" },
    { ...common, id: "excluded", geographyDecision: "excluded", geographyReason: "restricted_outside_eu", geographyEvidence: "US only" },
  ];
  const data = { schemaVersion: 4, jobs, collectedJobs: jobs, companies: [], sources: [] };
  assert.deepEqual(filterJobs(data, { hiringCountry: "DE" }).map(j => j.id), ["listed", "mixed"]);
  assert.deepEqual(filterJobs(data, { hiringCountry: "DE", includeCountryUnknown: true }).map(j => j.id),
    ["listed", "mixed", "location", "other", "qualified", "conflict"]);
  assert.deepEqual(filterJobs(data, { hiringCountry: "invalid", includeCountryUnknown: true }), []);
  assert.equal(hiringCountryStatus(jobs[6], "DE"), "excluded");
  assert.equal(hiringCountryStatus(jobs[6], "GB"), "unknown");
  assert.equal(hiringCountryStatus(jobs[1], "US"), "conflict");
  assert.equal(hiringCountryStatus({ geographyReason: "mixed_or_unsupported_restriction",
    geographyEvidence: "Remote except Germany" }, "DE"), "excluded");
  assert.equal(hiringCountryStatus({ geographyReason: "restricted_outside_eu",
    geographyEvidence: "US only unless approved" }, "DE"), "unknown");
  assert.equal(hiringCountryStatus(jobs[3], "DE"), "unknown");
  assert.deepEqual(filterChipEntries({ hiringCountry: "DE", includeCountryUnknown: true }).map(c => c.label),
    ["Hiring country: Germany", "Include unconfirmed hiring country"]);
});
