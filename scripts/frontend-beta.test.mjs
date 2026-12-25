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
  assert.equal(typeof browser.readBrowserProfile, "function");
  assert.equal("readPublishedCareerProfile" in browser, false);
  const source = readFileSync(new URL("../app.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /browserOrPublishedProfile|readPublishedCareerProfile/);
});


import { runInNewContext } from "node:vm";

// Exercise the launch-token initialization without starting the rest of the UI.
const profileSource = readFileSync(new URL("../profile.mjs", import.meta.url), "utf8");
const initialization = profileSource.slice(profileSource.indexOf("const launchToken ="),
  profileSource.indexOf("if (localBackend && token)"));
function initializeLaunch(localBackend, location, sessionStorage, history) {
  return runInNewContext(initialization + "\ntoken", {
    localBackend, location, sessionStorage, history, URL, URLSearchParams,
    PAGES: "https://leweex95.github.io/career-radar-pages/",
  });
}

test("local launch stores the fragment token and immediately removes it from the URL", () => {
  const values = new Map(), replacements = [], state = { existing: true };
  const storage = { setItem: (key, value) => values.set(key, value), getItem: key => values.get(key) ?? null };
  const location = { hash: "#profile=local%2Dtoken", pathname: "/", search: "?view=profile" };
  const history = { state, replaceState: (...args) => replacements.push(args) };
  assert.equal(initializeLaunch(true, location, storage, history), "local-token");
  assert.equal(values.get("career-profile-token"), "local-token");
  assert.deepEqual(replacements, [[null, "", "/?view=profile"]]);
  assert.equal(initializeLaunch(true, { hash: "", pathname: "/", search: "" }, storage, history), "local-token");
});

test("public Pages ignores local launch tokens", () => {
  const inaccessible = () => { throw Error("Unexpected private launch access"); };
  const location = { origin: "https://example.test", pathname: "/", get hash() { return inaccessible(); } };
  const storage = new Proxy({}, { get: inaccessible });
  const history = new Proxy({}, { get: inaccessible });
  assert.equal(initializeLaunch(false, location, storage, history), null);
  assert.equal(profileSource.includes("127.0.0.1"), false);
});
