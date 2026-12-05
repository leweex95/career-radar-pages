import test from "node:test";
import assert from "node:assert/strict";
import {normalizeHealth,effectiveStatus,groupHealth,BOARDS,platformHistory} from "./health.mjs";
const now=Date.parse("2026-12-05T19:00:00Z");
const at=new Date(now).toISOString();
test("missing board observations are unknown, not healthy",()=>{
 const data=normalizeHealth({schemaVersion:1,generatedAt:at,boards:[{id:"remote_rocketship/daily",status:"healthy",checkedAt:at}]},now);
 assert.equal(data.rows.length,9);assert.equal(groupHealth(data.rows).filter(r=>r.status==="healthy").length,1);assert.equal(data.rows[0].status,"unknown");
});
test("stale monitor and stale board cannot remain green",()=>{
 assert.equal(effectiveStatus({status:"healthy",checkedAt:"2026-12-03T19:00:00Z"},now,30*3600000),"stale");
 assert.equal(normalizeHealth({schemaVersion:1,generatedAt:"2026-12-05T18:00:00Z",boards:[]},now).stale,true);
});
test("invalid timestamps and status are not treated as healthy",()=>{
 assert.equal(effectiveStatus({status:"healthy",checkedAt:"bad"},now,1000),"unknown");
 assert.throws(()=>normalizeHealth({schemaVersion:1,generatedAt:"bad",boards:[]},now));
});
test("each ATS platform is independent and uses worst child",()=>{
 const rows=BOARDS.map(([id])=>({id,status:"healthy"}));
 rows[5].status="blocked";
 const groups=groupHealth(rows);
 assert.deepEqual(groups.map(g=>g.label),["Greenhouse","Lever","Ashby","Remote Rocketship","No Fluff Jobs","Wellfound"]);
 assert.deepEqual(groups.map(g=>g.status),["healthy","healthy","blocked","healthy","healthy","healthy"]);
 assert.equal(groups[2].healthy,1);
});
test("stale and missing child states cannot be hidden",()=>{
 for(const status of ["unknown","stale","rate_limited","degraded","unavailable","running"]) {
  const rows=BOARDS.map(([id])=>({id,status:"healthy"}));rows[1].status=status;
  assert.equal(groupHealth(rows)[0].status,status);
 }
 assert.equal(groupHealth([{id:"greenhouse/yld",status:"healthy"}])[0].status,"unknown");
 const rows=BOARDS.map(([id])=>({id,status:"disabled"}));
 assert.equal(groupHealth(rows)[0].status,"disabled");
 rows[0].status="healthy";assert.equal(groupHealth(rows)[0].status,"degraded");
});
test("stale independent feed invalidates all platforms",()=>{
 const data=normalizeHealth({schemaVersion:1,generatedAt:"2026-12-05T18:00:00Z",boards:BOARDS.map(([id])=>({id,status:"healthy",checkedAt:at}))},now);
 assert.ok(groupHealth(data.rows).every(row=>row.status==="stale"));
});
test("platform aggregate counts are not inflated by missing telemetry",()=>{
 const rows=[{id:"ashby/n8n",status:"healthy",record:{attempted:1,succeeded:1,reason:"Complete",checkedAt:at}},{id:"ashby/coder",status:"healthy",record:{attempted:2,succeeded:2,reason:"Complete",checkedAt:at}}];
 const group=groupHealth(rows).find(g=>g.id==="ashby");
 assert.equal(group.record.attempted,3);assert.equal(group.record.succeeded,3);assert.equal(group.record.reason,"Complete");
 assert.equal(groupHealth(rows.slice(0,1)).find(g=>g.id==="ashby").record.attempted,undefined);
});
test("history only exposes platform changes, never employer board IDs",()=>{
 const events=[{id:"ashby/n8n",status:"healthy",at},{id:"ashby/coder",status:"healthy",at},{id:"ashby/n8n",status:"degraded",at},{id:"ashby/coder",status:"degraded",at}];
 assert.deepEqual(platformHistory(events).map(e=>[e.label,e.status]),[["Ashby","degraded"],["Ashby","healthy"]]);
});
