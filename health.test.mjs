import test from "node:test";
import assert from "node:assert/strict";
import {normalizeHealth,effectiveStatus,groupHealth,BOARDS} from "./health.mjs";
const now=Date.parse("2026-12-05T19:00:00Z");
const at=new Date(now).toISOString();
test("missing boards are unknown, not healthy",()=>{
 const data=normalizeHealth({schemaVersion:1,generatedAt:at,boards:[{id:"remote_rocketship/daily",status:"healthy",checkedAt:at}]},now);
 assert.equal(data.rows.length,9);assert.equal(data.rows.filter(r=>r.status==="healthy").length,1);assert.equal(data.rows[0].status,"unknown");
});
test("stale monitor and stale board cannot remain green",()=>{
 assert.equal(effectiveStatus({status:"healthy",checkedAt:"2026-12-03T19:00:00Z"},now,30*3600000),"stale");
 assert.equal(normalizeHealth({schemaVersion:1,generatedAt:"2026-12-05T18:00:00Z",boards:[]},now).stale,true);
});
test("invalid timestamps and status are not treated as healthy",()=>{
 assert.equal(effectiveStatus({status:"healthy",checkedAt:"bad"},now,1000),"unknown");
 assert.throws(()=>normalizeHealth({schemaVersion:1,generatedAt:"bad",boards:[]},now));
});

test("group health uses the worst board, not the majority",()=>{
 const ats=BOARDS.slice(0,6).map(([id])=>({id,status:"healthy"}));
 ats[5].status="blocked";
 const groups=groupHealth([...ats,{id:"remote_rocketship/daily",status:"healthy"}]);
 assert.equal(groups.length,4);
 assert.deepEqual(groups.map(g=>g.label),["ATS boards","Remote Rocketship","No Fluff Jobs","Wellfound"]);
 assert.equal(groups[0].status,"blocked");
 assert.equal(groups[0].healthy,5);
 assert.equal(groups[0].total,6);
 assert.equal(groups[1].status,"healthy");
 assert.equal(groups[2].status,"unknown");
});
test("unknown, stale, rate limited and disabled boards are never hidden by healthy peers",()=>{
 for(const status of ["unknown","stale","rate_limited","degraded","unavailable","running"]) {
   const rows=BOARDS.slice(0,6).map(([id],i)=>({id,status:i===5?status:"healthy"}));
   assert.equal(groupHealth(rows)[0].status,status);
 }
 const rows=BOARDS.slice(0,6).map(([id],i)=>({id,status:i===5?"disabled":"healthy"}));
 assert.equal(groupHealth(rows)[0].status,"degraded");
 assert.equal(groupHealth(rows.map(row=>({...row,status:"disabled"})))[0].status,"disabled");
});
test("stale independent feed invalidates all groups",()=>{
 const data=normalizeHealth({schemaVersion:1,generatedAt:"2026-12-05T18:00:00Z",boards:BOARDS.map(([id])=>({id,status:"healthy",checkedAt:at}))},now);
 assert.deepEqual(groupHealth(data.rows).map(row=>row.status),["stale","stale","stale","stale"]);
});
test("missing child data cannot make an ATS group look healthy",()=>{
 const rows=BOARDS.slice(0,5).map(([id])=>({id,status:"healthy"}));
 assert.equal(groupHealth(rows)[0].status,"unknown");
 assert.equal(groupHealth(rows)[0].healthy,5);
});
