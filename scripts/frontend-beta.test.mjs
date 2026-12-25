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

import { runInNewContext } from "node:vm";

// Execute the actual launch initialization without starting the rest of the UI.
const profileSource = readFileSync(new URL("../profile.mjs", import.meta.url), "utf8");
const launchInitialization = profileSource.slice(
  profileSource.indexOf('const localBackend ='),
  profileSource.indexOf('if (localBackend) {\n  ai.closest')
);
function initializeLaunch(mode, location, storage, history) {
  return runInNewContext(launchInitialization + "\ntoken", {
    document: { querySelector: selector => selector.includes("career-profile-backend") ? { content: mode } : null },
    location, sessionStorage: storage, history, URLSearchParams,
    fetch: () => { throw Error("Unexpected network request"); },
  });
}

test("local launch stores the fragment token and immediately removes it from the URL", () => {
  const values = new Map(), replacements = [], state = { existing: true };
  const storage = { setItem: (key, value) => values.set(key, value), getItem: key => values.get(key) ?? null };
  const location = { hash: "#profile=local%2Dtoken", pathname: "/", search: "?view=profile" };
  const history = { state, replaceState: (...args) => replacements.push(args) };
  assert.equal(initializeLaunch("local", location, storage, history), "local-token");
  assert.equal(values.get("career-profile-token"), "local-token");
  assert.deepEqual(replacements, [[state, "", "/?view=profile"]]);
  assert.equal(initializeLaunch("local", { hash: "", pathname: "/", search: "" }, storage, history), "local-token");
});

test("public Pages ignores a launch-token fragment and never contacts the runner", () => {
  const inaccessible = () => { throw Error("Public Pages accessed private launch state"); };
  const location = { get hash() { return inaccessible(); } };
  const storage = new Proxy({}, { get: inaccessible });
  const history = new Proxy({}, { get: inaccessible });
  assert.equal(initializeLaunch(undefined, location, storage, history), null);
  assert.equal(profileSource.includes("127.0.0.1"), false);
  assert.equal(profileSource.includes("runner-pair"), false);
});
