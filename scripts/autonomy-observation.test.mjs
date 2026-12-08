import test from "node:test";
import assert from "node:assert/strict";
import {makeObservation,record} from "./autonomy-observation.mjs";
const HOUR=3600000, DAY=24*HOUR;
const now=Date.parse("2026-12-16T00:00:00Z");
const ids=["greenhouse/yld","greenhouse/cloudflare","lever/swissborg","lever/weloglobal","ashby/n8n","ashby/coder","remote_rocketship/daily","nofluffjobs/hu","wellfound/public"];
const sample=(at,bad=false)=>({at:new Date(at).toISOString(),heartbeat:bad?"stale":"recent",runner:"healthy",scopeMatches:true,boards:Object.fromEntries(ids.map(id=>[id,"healthy"])),collection:"healthy",matching:"healthy",matchingCurrent:99,matchingAssessable:100});
test("manual runs and missing observations cannot certify a day",()=>{
  const r=record(null,sample(now),"workflow_dispatch");
  assert.equal(r.samples.length,0);
  assert.equal(r.operationalObservation.completeDays,0);
  assert.equal(r.acceptance.status,"not_certified");
});
test("14 complete UTC days need actual scheduled evidence, not current green status",()=>{
  let r=null;
  for(let d=14;d>=1;d--)for(let h=0;h<20;h++)r=record(r,sample(now-d*DAY+h*HOUR),"schedule");
  r=record(r,sample(now),"schedule");
  assert.equal(r.operationalObservation.completeDays,14);
  assert.equal(r.operationalObservation.status,"pass");
  assert.equal(r.acceptance.status,"not_certified");
});
test("bad hour cannot be overwritten by green repeat",()=>{
  let r=record(null,sample(now,true),"schedule");
  r=record(r,sample(now+60000),"schedule");
  assert.equal(r.samples.length,1);
  assert.equal(r.samples[0].heartbeat,"stale");
});
test("invalid metrics and arbitrary source fields are not published",()=>{
  const r=makeObservation({schemaVersion:1,matching:{status:"healthy",checkedAt:new Date(now).toISOString(),currentCount:101,assessableCount:100,private:"x"},boards:[]},{status:"recent"},now);
  assert.equal(r.matchingCurrent,null);
  assert.equal(r.matchingAssessable,null);
  assert.equal(r.boards["wellfound/public"],"unknown");
  assert.equal("private" in r,false);
});

test("fresh publication cannot certify an unavailable or unverified runner",()=>{
  const at=new Date(now).toISOString();
  const boards=ids.map(id=>({id,status:"healthy",checkedAt:at}));
  const feed={schemaVersion:1,boards,runner:{status:"unknown",checkedAt:at},
    collection:{status:"healthy",checkedAt:at},
    matching:{status:"healthy",checkedAt:at,currentCount:99,assessableCount:100}};
  const observation=makeObservation(feed,{status:"recent"},now);
  assert.equal(observation.runner,"unknown");
  assert.equal(observation.scopeMatches,true);
  let ledger=record(null,observation,"schedule");
  ledger=record(ledger,sample(now+60000),"schedule");
  assert.equal(ledger.samples[0].runner,"unknown");
  const stale=makeObservation({...feed,runner:{status:"healthy",checkedAt:new Date(now-2*HOUR).toISOString()}},{status:"recent"},now);
  assert.equal(stale.runner,"stale");
});
test("unexpected or duplicated board coverage cannot qualify an observation",()=>{
  const at=new Date(now).toISOString();
  const boards=ids.map(id=>({id,status:"healthy",checkedAt:at}));
  const feed={schemaVersion:1,boards:[...boards,{id:"new/board",status:"healthy",checkedAt:at}],
    runner:{status:"healthy",checkedAt:at},collection:{status:"healthy",checkedAt:at},
    matching:{status:"healthy",checkedAt:at,currentCount:99,assessableCount:100}};
  const observation=makeObservation(feed,{status:"recent"},now);
  assert.equal(observation.scopeMatches,false);
  let ledger=record(null,observation,"schedule");
  ledger=record(ledger,sample(now+60000),"schedule");
  assert.equal(ledger.samples[0].scopeMatches,false);
  const old=sample(now);
  delete old.runner; delete old.scopeMatches;
  assert.equal(record(null,old,"schedule").samples[0].runner,"unknown");
});
