import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { isolateSource, COMMIT } from "./build-staging-preview.mjs";
const read = name => readFileSync(new URL("../"+name,import.meta.url),"utf8");
test("pinned staging does not use production runner or production browser keys",()=>{
 const html=isolateSource("index.html",read("index.html"));
 assert.match(html,/STAGING · PR #9/);
 assert.doesNotMatch(html,/127\.0\.0\.1/);
 const health=isolateSource("health.mjs",read("health.mjs"));
 assert.doesNotMatch(health,/\/api\/health\/recheck|window\.open|sessionStorage/);
 assert.match(health,/No production workflow launched/);
 const browser=isolateSource("profile-browser.mjs",read("profile-browser.mjs"));
 assert.match(browser,/indexedDB\.open\("career-radar-staging-pr-9:career-radar-profile"/);
 assert.doesNotMatch(browser,/indexedDB\.open\("career-radar-profile"/);
 const app=isolateSource("app.mjs",read("app.mjs"));
 assert.match(app,/Local runner is disabled in this staging preview/);
 assert.match(app,/career-radar-staging-pr-9:career-radar-selected-job-ids/);
 assert.match(read(".github/workflows/pages.yml"),new RegExp(COMMIT));
});

test("each pinned preview uses independent browser state",()=>{
 assert.match(isolateSource("index.html",read("index.html"),11),/STAGING · PR #11/);
 assert.match(isolateSource("profile-browser.mjs",read("profile-browser.mjs"),11),/indexedDB\.open\("career-radar-staging-pr-11:career-radar-profile"/);
 assert.doesNotMatch(isolateSource("profile-browser.mjs",read("profile-browser.mjs"),11),/career-radar-staging-pr-9:/);
});
