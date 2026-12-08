import test from "node:test";
import assert from "node:assert/strict";
import {assessHeartbeat,observe} from "./observe-heartbeat.mjs";
const now = Date.parse("2026-12-08T17:00:00Z");
const feed = generatedAt => ({schemaVersion:1,generatedAt,privateData:"must not be copied"});
test("fresh and stale feed are distinguished without claiming runner status",()=>{
  assert.equal(assessHeartbeat(feed("2026-12-08T16:30:00Z"),now).status,"recent");
  const stale=assessHeartbeat(feed("2026-12-08T15:59:59Z"),now);
  assert.equal(stale.status,"stale");
  assert.equal(stale.reason,"report_older_than_60_minutes");
  assert.equal("privateData" in stale,false);
});
test("invalid or future report never proves a healthy runner",()=>{
  assert.equal(assessHeartbeat(feed("2026-12-09T17:00:00Z"),now).status,"unknown");
  assert.equal(assessHeartbeat(null,now).status,"unknown");
});
test("fetch failures are observer uncertainty, not confirmed outage",async()=>{
  assert.equal((await observe(now,async()=>{throw Error("network");})).status,"unknown");
  assert.equal((await observe(now,async()=>({ok:false}))).status,"unknown");
});
