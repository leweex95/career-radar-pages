// Run in Chromium through CDP. Pass a producer output directory for real data.
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../", import.meta.url);
const sidecar = process.argv[2];
let actual = [];
if (sidecar) {
  const manifest = JSON.parse(await readFile(join(sidecar, "manifest.json"), "utf8"));
  for (const part of manifest.parts) actual.push(...JSON.parse(await readFile(join(sidecar, part.hash + ".json"), "utf8")));
}
const html = `<!doctype html><meta charset="utf-8"><script type="module">
import { matchesIntelligence } from "/module.mjs";
window.runBenchmark = async () => {
  const results = [];
  function measure(label, jobs, index) {
    const filter = { values: { seniority: "senior", skills: "Python · required" }, unknown: "exclude" };
    const times = [];
    let count = 0;
    for (let i = 0; i < 35; i++) {
      const start = performance.now();
      const matches = jobs.filter(job => matchesIntelligence(job, filter, index));
      const elapsed = performance.now() - start;
      count = matches.length;
      if (i >= 5) times.push(elapsed);
    }
    times.sort((a,b) => a-b);
    results.push({ label, size: jobs.length, matches: count, p95ms: times[Math.ceil(times.length * .95)-1] });
  }
  for (const n of [10000, 50000, 100000]) {
    const jobs = [], index = new Map();
    for (let i=0; i<n; i++) {
      const job = { id: String(i), contentHash: "h" };
      jobs.push(job);
      index.set(job.id, { contentHash: "h", fields: {
        seniority: i%3 ? [] : [{ value: "senior", qualifier: "explicit" }],
        skills: i%2 ? [] : [{ value: "Python", qualifier: "required" }]
      }});
    }
    measure("synthetic", jobs, index);
  }
  const rows = await (await fetch("/actual")).json();
  if (rows.length) measure("actual", rows.map(r => ({ id:r.id, contentHash:r.contentHash })),
    new Map(rows.map(r => [r.id, r])));
  return results;
};
</script>`;
const server = createServer(async (req, res) => {
  try {
    if (req.url === "/module.mjs") { res.setHeader("Content-Type","text/javascript"); res.end(await readFile(new URL("vacancy-intelligence.mjs", root))); }
    else if (req.url === "/actual") { res.setHeader("Content-Type","application/json"); res.end(JSON.stringify(actual)); }
    else { res.setHeader("Content-Type","text/html"); res.end(html); }
  } catch { res.writeHead(500).end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const temp = await mkdtemp(join(tmpdir(), "radar-intelligence-"));
const windowsChrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(process.env.CHROME_BIN || (existsSync(windowsChrome) ? windowsChrome : "google-chrome"),
  ["--headless", "--no-sandbox", "--disable-dev-shm-usage", "--remote-debugging-port=0", "--user-data-dir=" + temp, "about:blank"]);
let socket;
try {
  const ws = await new Promise((resolve, reject) => {
    let err = "";
    chrome.stderr.on("data", chunk => {
      err += chunk;
      const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    chrome.on("error", reject);
    chrome.on("exit", code => reject(Error("Chromium exited " + code)));
  });
  socket = new WebSocket(ws);
  await new Promise((resolve,reject) => { socket.onopen=resolve; socket.onerror=reject; });
  let seq=0, session;
  const pending = new Map();
  socket.onmessage = event => {
    const msg=JSON.parse(event.data), p=pending.get(msg.id);
    if (p) { pending.delete(msg.id); msg.error ? p.reject(Error(msg.error.message)) : p.resolve(msg.result); }
  };
  function send(method, params={}, sid=session) {
    return new Promise((resolve,reject) => {
      const id=++seq; pending.set(id,{resolve,reject});
      socket.send(JSON.stringify({id,method,params,...(sid ? {sessionId:sid} : {})}));
    });
  }
  const target=await send("Target.createTarget",{url:"about:blank"},null);
  session=(await send("Target.attachToTarget",{targetId:target.targetId,flatten:true},null)).sessionId;
  await send("Page.enable");
  await send("Page.navigate",{url:"http://127.0.0.1:" + server.address().port});
  let ready=false;
  for (let i=0;i<200 && !ready;i++) {
    await new Promise(r=>setTimeout(r,100));
    ready=(await send("Runtime.evaluate",{expression:"typeof window.runBenchmark === 'function'",returnByValue:true})).result.value;
  }
  if (!ready) throw Error("Benchmark page did not initialize");
  const result=await send("Runtime.evaluate",{expression:"window.runBenchmark()",awaitPromise:true,returnByValue:true});
  if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
  console.log(JSON.stringify(result.result.value,null,2));
  if (result.result.value.some(r=>r.p95ms>200)) process.exitCode=1;
} finally {
  socket?.close(); chrome.kill(); server.close();
  await new Promise(r => chrome.exitCode !== null ? r() : chrome.once("exit",r));
  await rm(temp,{recursive:true,force:true,maxRetries:5});
}
