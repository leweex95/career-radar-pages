import test from "node:test";
import assert from "node:assert/strict";
import { evaluateProfilePreferences, compareCandidateMatches } from "../app.mjs";
import * as browser from "../profile-browser.mjs";
import { readFileSync } from "node:fs";

test("advertised locations do not establish country hiring eligibility", () => {
  const job = { location: "Hungary", geographyDecision: "match", workplace: "remote" };
  assert.equal(evaluateProfilePreferences(job, { country: "HU", arrangement: "remote" }).status, "uncertain");
  assert.equal(evaluateProfilePreferences({ ...job, geographyDecision: "excluded" },
    { country: "HU", arrangement: "remote" }).status, "excluded");
});

test("local preliminary results remain unassessed and respect constraints in ordering", () => {
  const a = { id: "a", assessmentStatus: "unassessed", retrievalScore: 1, eligibility: "excluded" };
  const b = { id: "b", assessmentStatus: "unassessed", retrievalScore: 0.1, eligibility: "uncertain" };
  assert.ok(compareCandidateMatches(a, b) > 0);
});

test("Pages exposes local deletion and has no published CV fallback", () => {
  assert.equal(typeof browser.deleteBrowserProfile, "function");
  assert.equal("readPublishedCareerProfile" in browser, false);
  const source = readFileSync(new URL("../app.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /browserOrPublishedProfile|readPublishedCareerProfile/);
});
