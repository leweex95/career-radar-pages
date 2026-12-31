import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { bindIntelligence, matchesIntelligence, loadIntelligence } from "./vacancy-intelligence.mjs";

test("identity binding, unknown handling and pay ranges", async () => {
  const fields = Object.fromEntries(["seniority","employment","sponsorship","skills","experience",
    "education","languages","timezone","benefits","compensation","companySize"].map(k => [k, []]));
  fields.seniority = [{ value: "senior", qualifier: "explicit", evidence: {} }];
  fields.skills = [{ value: "Python", qualifier: "required", evidence: {} }];
  fields.compensation = [{ value: { min: 100, max: 200, currency: "USD", period: "year", estimate: false }, evidence: {} }];
  const bytes = Buffer.from(JSON.stringify([{ id:"a", contentHash:"h", version:"1", fields }]));
  const hash = createHash("sha256").update(bytes).digest("hex");
  const manifest = { schemaVersion:1, extractorVersion:"1", generatedAt:"g", inventoryPartsSha256:
    createHash("sha256").update("parts").digest("hex"), records:1, parts:[{hash,count:1}] };
  bindIntelligence({generatedAt:"g", parts:"parts"});
  await assert.rejects(loadIntelligence(new URL("https://example.test/"), async () => new Response(null, {status:404})), /unavailable/);
  await assert.rejects(loadIntelligence(new URL("https://example.test/"), async url =>
    String(url).endsWith("manifest.json") ? new Response(JSON.stringify(manifest)) : new Response("corrupt")), /Invalid sidecar hash/);
  await loadIntelligence(new URL("https://example.test/"), async url =>
    String(url).endsWith("manifest.json") ? new Response(JSON.stringify(manifest)) : new Response(bytes));
  const job = {id:"a", contentHash:"h"};
  const filter = { values: { skills:"Python · required" }, salary:{ min:"150",max:"250",currency:"USD",period:"year" } };
  assert.equal(matchesIntelligence(job, filter), true);
  assert.equal(matchesIntelligence(job, {...filter, values:{skills:"Python \u00b7 required", seniority:"junior"}}), false);
  assert.equal(matchesIntelligence({...job,contentHash:"stale"}, filter), false);
  assert.equal(matchesIntelligence({...job,contentHash:"stale"}, {...filter,unknown:"include"}), true);
  assert.equal(matchesIntelligence(job, {...filter,unknown:"only"}), false);
  assert.equal(matchesIntelligence(job, {values:{sponsorship:"Yes"},unknown:"only"}), true);
  assert.equal(matchesIntelligence(job, {...filter,salary:{...filter.salary,min:"201"}}), false);
  bindIntelligence({generatedAt:"new", parts:"parts"});
  await assert.rejects(loadIntelligence(new URL("https://example.test/"), async () =>
    new Response(JSON.stringify(manifest))), /another inventory/);
});
