// Read-only public UI probe. No sign-in, application or saved-search writes.
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
let replay;
if (process.env.RADAR_REPLAY) {
  const allowed = new Set(["index.html","app.mjs","inventory.mjs","profile.mjs","profile-browser.mjs",
    "candidate-intelligence.mjs","profile-rules.json","health.mjs","styles.css","assets/career-radar-logo.png"]);
  replay = createServer(async (req,res) => {
    const path = new URL(req.url,"http://localhost").pathname.slice(1) || "index.html";
    if (path.startsWith("data/")) {
      res.writeHead(302,{Location:"https://leweex95.github.io/career-radar-pages/"+path}); res.end(); return;
    }
    if (!allowed.has(path)) { res.writeHead(404); res.end(); return; }
    try {
      let body = await readFile(resolve(path));
      if (path === "index.html") body = Buffer.from(body.toString().replace("connect-src 'self'",
        "connect-src 'self' https://leweex95.github.io"));
      res.writeHead(200,{"Content-Type":({".html":"text/html",".mjs":"text/javascript",".css":"text/css",
        ".json":"application/json",".png":"image/png"})[extname(path)]}); res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r=>replay.listen(0,"127.0.0.1",r));
}
const dir = await mkdtemp(join(tmpdir(), "radar-live-"));
const chrome = spawn(process.env.CHROME_BIN || "google-chrome", ["--headless", "--no-sandbox",
  "--disable-dev-shm-usage", "--remote-debugging-port=0", "--user-data-dir=" + dir, "about:blank"]);
let ws;
try {
  const endpoint = await new Promise((resolve, reject) => {
    let output = "";
    chrome.stderr.on("data", chunk => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
    chrome.on("error", reject);
  });
  ws = new WebSocket(endpoint);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0, session;
  const failures = [], requests = new Map(), network = [], trace = {};
  let traceComplete;
  const traceDone = new Promise(resolve => { traceComplete = resolve; });
  const pending = new Map();
  ws.onmessage = event => {
    const m = JSON.parse(event.data), p = pending.get(m.id);
    if (m.method === "Network.requestWillBeSent") requests.set(m.params.requestId, m.params.request.url);
    if (m.method === "Network.loadingFailed") failures.push({ url: requests.get(m.params.requestId), error: m.params.errorText });
    if (m.method === "Network.responseReceived") {
      const { requestId, response } = m.params;
      network.push({ id: requestId, url: response.url, status: response.status, timing: response.timing });
    }
    if (m.method === "Network.loadingFinished") {
      const row = network.find(r => r.id === m.params.requestId);
      if (row) row.encodedBytes = m.params.encodedDataLength;
    }
    if (m.method === "Tracing.dataCollected") for (const e of m.params.value) {
      if (!e.dur) continue;
      const item = trace[e.name] ??= { count: 0, ms: 0, maxMs: 0 };
      item.count++; item.ms += e.dur / 1000; item.maxMs = Math.max(item.maxMs, e.dur / 1000);
    }
    if (m.method === "Tracing.tracingComplete") traceComplete();
    if (!p) return;
    pending.delete(m.id);
    m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
  };
  function send(method, params = {}, sid = session) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sid ? { sessionId: sid } : {}) }));
    });
  }
  const target = await send("Target.createTarget", { url: "about:blank" }, null);
  session = (await send("Target.attachToTarget", { targetId: target.targetId, flatten: true }, null)).sessionId;
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Tracing.start", { categories: "devtools.timeline,loading,v8", transferMode: "ReportEvents" }, null);
  async function evalPage(expression) {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result.value;
  }
  const targetUrl = replay ? "http://127.0.0.1:"+replay.address().port+"/?discoveryProfile=1"
    : "https://leweex95.github.io/career-radar-pages/?discoveryProfile=1";
  for (const url of [targetUrl]) {
    const start = Date.now();
    const nav = await send("Page.navigate", { url });
    let ready = false;
    for (let i=0;i<360;i++) {
      try { ready = await evalPage("document.querySelector('#shortlist-load-status')?.textContent.includes('Showing') && !!document.querySelector('#shortlist-job-rows tr[data-job-id]')"); } catch {}
      if (ready) break;
      await new Promise(r => setTimeout(r, 500));
    }
    const firstResultsMs = Date.now()-start;
    if (replay && ready) {
      for (let i=0;i<360;i++) {
        if (await evalPage("window.__discoveryReady === true")) break;
        await new Promise(r=>setTimeout(r,500));
      }
    }
    const completeMs = Date.now()-start;
    const heap = await send("Runtime.getHeapUsage");
    const processes = (await send("SystemInfo.getProcessInfo", {}, null)).processInfo.map(p=>p.id);
    let peakWorkingSetMiB = null;
    if (process.platform === "win32") try {
      const sum = execFileSync("powershell",["-NoProfile","-Command",
        "(Get-Process -Id "+processes.join(",")+" -ErrorAction SilentlyContinue | Measure-Object PeakWorkingSet64 -Sum).Sum"], {encoding:"utf8"});
      peakWorkingSetMiB = Math.round(Number(sum.trim())/1048576);
    } catch {}
    const state = await evalPage(`({url:location.href, title:document.title, ready:document.readyState,
      navigationMs:Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd || 0),
      status:document.querySelector('#shortlist-load-status')?.textContent, stages:window.__radarProfile,
      rows:document.querySelectorAll('#shortlist-job-rows tr[data-job-id]').length,
      resources:performance.getEntriesByType('resource').filter(e=>e.name.includes('/data/inventory/')).reduce((a,e)=>({
        count:a.count+1,encoded:a.encoded+e.encodedBodySize,decoded:a.decoded+e.decodedBodySize
      }),{count:0,encoded:0,decoded:0})})`);
    const checks = ready ? await evalPage(`(async()=>{
      const input=document.querySelector('#shortlist-keywords'); input.value='product manager';input.dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(r=>setTimeout(r,1200));
      const status=document.querySelector('#shortlist-load-status').textContent;
      const open=document.querySelector('#shortlist-job-rows [data-open-job]');open?.click();
      return {searchStatus:status,detailOpened:!!document.querySelector('#shortlist-job-rows .detail-row'),
        savedSearchUI:!!document.querySelector('[data-saved-search="shortlist"]')};
    })()`) : null;
    await send("Tracing.end", {}, null);
    await Promise.race([traceDone, new Promise(r=>setTimeout(r,60000))]);
    const shards = network.filter(r=>r.url.includes("/data/inventory/"));
    const ttfb = shards.map(r=>r.timing?.receiveHeadersEnd - r.timing?.sendEnd).filter(Number.isFinite).sort((a,b)=>a-b);
    const percentile = p => ttfb[Math.max(0,Math.ceil(ttfb.length*p)-1)];
    const topTrace = Object.entries(trace).sort((a,b)=>b[1].ms-a[1].ms).slice(0,20);
    console.log(JSON.stringify({ url, replay:!!replay, firstResultsMs, completeMs, elapsedMs: Date.now() - start, ready, error: nav.errorText, state, checks,
      heapMiB: Math.round(heap.usedSize/1048576), peakWorkingSetMiB,
      shardRequests: shards.length, encodedBytes: shards.reduce((n,r)=>n+(r.encodedBytes||0),0),
      ttfbP50: percentile(.5), ttfbP95: percentile(.95), trace:topTrace, failures: failures.slice(0, 20) }));
  }
} finally { ws?.close(); chrome.kill(); replay?.close(); }
