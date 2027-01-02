import test from "node:test";
import assert from "node:assert/strict";
import { attachGeographicIntelligence } from "./inventory.mjs";
import { geographicFilterStatus, eligibilityPresentation, filterJobs } from "./app.mjs";

const job = {id:"1", contentHash:"current", title:"Engineer", companyId:"c", source:"ats", boardId:"b",
  descriptionText:"", salaryOriginal:"", status:"active", workplace:"remote", geographyDecision:"match"};
const row = {contentHash:"current", version:"geo-intelligence-v1", qualification:"automated_unverified",
  hungary:"eligible", workplace:"remote"};
const data = () => ({schemaVersion:4, jobs:[structuredClone(job)], collectedJobs:[],
  companies:[{id:"c",name:"Company"}], sources:[{ats:"ats",boardId:"b"}]});

test("only current qualified annotations affect filtering", () => {
  const d = data();
  attachGeographicIntelligence(d, {version:1,jobs:{"1":{...row,contentHash:"old"}}});
  assert.equal(geographicFilterStatus(d.jobs[0],"hungary_pending"),true);
  attachGeographicIntelligence(d, {version:1,jobs:{"1":row}});
  assert.equal(filterJobs(d,{geography:"hungary_eligible",workplace:"remote"}).length,1);
  assert.equal(filterJobs(d,{geography:"hungary_ineligible",workplace:"remote"}).length,0);
  assert.match(eligibilityPresentation(d.jobs[0]),/AI unverified/);
  assert.equal(geographicFilterStatus(d.jobs[0],"hungary_unknown","hybrid"),true);
  assert.equal(geographicFilterStatus(d.jobs[0],"hungary_eligible","hybrid"),false);
});

test("unknown and pending remain distinct and legacy EU filtering is preserved", () => {
  const d=data();
  assert.equal(geographicFilterStatus(d.jobs[0],"hungary_unknown"),false);
  attachGeographicIntelligence(d,{version:1,jobs:{"1":{...row,hungary:"unknown"}}});
  assert.equal(geographicFilterStatus(d.jobs[0],"hungary_unknown"),true);
  assert.equal(geographicFilterStatus(d.jobs[0],"hungary_pending"),false);
  assert.equal(filterJobs(d,{geography:"match"}).length,1);
});
