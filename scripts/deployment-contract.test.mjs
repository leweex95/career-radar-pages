import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const profile = readFileSync(new URL("../profile.mjs", import.meta.url), "utf8");

test("Pages deployment publishes the authoritative SQLite file with the derived JSON", () => {
  assert.match(workflow, /cp data\/jobs\.json _site\/data\/jobs\.json/);
  assert.match(workflow, /cp career-radar\.sqlite3 _site\/career-radar\.sqlite3/);
  assert.match(workflow, /cmp --silent career-radar\.sqlite3 _site\/career-radar\.sqlite3/);
  assert.doesNotMatch(workflow, /supabase/i);
});

test("publication timestamp is artifact-only and never creates source-repository drift", () => {
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /node scripts\/validate-public-data\.mjs data\/jobs\.json _site\/data\/jobs\.json/);
  assert.doesNotMatch(workflow, /Persist the successful publication timestamp|git push|git commit/);
});

test("public profile UI uses browser or local runner storage without Supabase", () => {
  assert.match(index, /id="profile-tab"/);
  assert.match(profile, /browser|runner/i);
  assert.doesNotMatch(index, /supabase/i);
  assert.doesNotMatch(profile, /supabase/i);
});
