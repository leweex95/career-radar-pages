import test from "node:test";
import assert from "node:assert/strict";
import {normalizeHealth,effectiveStatus} from "./health.mjs";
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
