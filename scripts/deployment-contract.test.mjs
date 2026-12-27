import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
const staging = readFileSync(new URL("./stage-inventory.mjs", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const profile = readFileSync(new URL("../profile.mjs", import.meta.url), "utf8");

test("Pages deployment publishes only explicit static assets, not the SQLite repository file", () => {
  assert.match(workflow, /node scripts\/stage-inventory\.mjs _site/);
  assert.match(staging, /validatePublicDocument\(document\)/);
  assert.doesNotMatch(staging, /inventory-state|career-radar\.sqlite3/);
  assert.doesNotMatch(workflow, /cp\s+career-radar\.sqlite3|_site\/career-radar\.sqlite3/);
  assert.doesNotMatch(workflow, /supabase/i);
});

test("publication timestamp is artifact-only and never creates source-repository drift", () => {
  assert.match(workflow, /contents: read/);
  assert.match(staging, /lastSuccessfulPublicationAt = new Date\(\)\.toISOString\(\)/);
  assert.doesNotMatch(workflow, /Persist the successful publication timestamp|git push|git commit/);
});

test("public profile UI uses browser or local runner storage without Supabase", () => {
  assert.match(index, /id="profile-tab"/);
  assert.match(profile, /browser|runner/i);
  assert.doesNotMatch(index, /supabase/i);
  assert.doesNotMatch(profile, /supabase/i);
});


test("each deployment attempt uploads and deploys a distinct exact artifact", () => {
  const name = "github-pages-${{ github.run_id }}-${{ github.run_attempt }}";
  assert.ok(workflow.includes("name: " + name));
  assert.ok(workflow.includes("artifact_name: " + name));
  assert.ok(workflow.includes("PAGES_ARTIFACT_NAME: " + name));
  assert.ok(workflow.includes("steps.pages-artifact.outputs.artifact_id"));
  assert.match(workflow, /--paginate --jq/);
  assert.match(workflow, /PAGES_ARTIFACT_NAME.*PAGES_ARTIFACT_ID/);
});
