import test from "node:test";
import assert from "node:assert/strict";
import { filterJobs, prepareDashboardSnapshot, searchTitleRank, sortJobs } from "../app.mjs";

const make = (id, title, descriptionText, workplace = "remote") => ({
  id, title, descriptionText, workplace, companyId: "c", source: "greenhouse",
  boardId: "b", salaryOriginal: null, status: "active", geographyDecision: "match",
  applyUrl: "https://example.com/" + id,
});
const jobs = [
  make("a", "Cloud Engineer", "Work with AI product managers"),
  make("b", "Senior AI Product Manager", "Lead a team"),
  make("c", "AI Product Owner", "Build products", "hybrid"),
];
const data = prepareDashboardSnapshot({ schemaVersion: 4, jobs, collectedJobs: jobs,
  companies: [{ id: "c", name: "Example" }], sources: [{ ats: "greenhouse", boardId: "b" }] });

test("role search retains description matches and ranks explicit titles first", () => {
  const found = filterJobs(data, { keywords: "AI product manager" }, data.collectedJobs);
  assert.deepEqual(found.map(job => job.id).sort(), ["a", "b"]);
  const sorted = sortJobs(data, found, "relevance", "desc", { query: "AI product manager" });
  assert.deepEqual(sorted.map(job => job.id), ["b", "a"]);
  assert.ok(searchTitleRank(jobs[1], "AI product manager") > searchTitleRank(jobs[0], "AI product manager"));
});

test("role search combines with workplace and geography filters", () => {
  assert.deepEqual(filterJobs(data, { keywords: "AI product", workplace: "hybrid", geography: "match" },
    data.collectedJobs).map(job => job.id), ["c"]);
  assert.equal(filterJobs(data, { keywords: "AI product", workplace: "hybrid", geography: "excluded" },
    data.collectedJobs).length, 0);
});
