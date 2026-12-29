// Local, synthetic, compressed sharded inventory benchmark.
import { createServer } from "node:http";
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, extname } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";

const sizes = (process.env.BENCH_SIZES || "10000,50000,100000").split(",").map(Number);
const variants = (process.env.BENCH_VARIANTS || "baseline,bootstrap").split(",");
const revision = process.env.BASELINE_REVISION || "74cbf4cba4c438cf79bc47a705041b775a5d65ac";
const samples = Number(process.env.BENCH_SAMPLES || 12);
const temp = await mkdtemp(join(tmpdir(), "radar-profile-"));
let manifest, bootstrapManifest, parts;
function fixture(count) {
  const titles = ["Senior AI Product Manager", "Cloud Engineer", "Product Owner", "Data Analyst", "ML Engineer"];
  const companies = Array.from({ length: 200 }, (_, i) => [i, { id: "co" + i, name: "Company " + i }]);
  const sources = [[0, { ats: "greenhouse", boardId: "board" }]];
  const n = Math.ceil(count / 1000);
  parts = new Map();
  const descriptors = [], bootstrapRows = [];
  for (let part = 0; part < n; part++) {
    const collectedJobs = [];
    for (let i = part * 1000; i < Math.min(count, (part + 1) * 1000); i++) {
      const descriptionText = Array.from({ length: 36 }, (_, j) =>
        ["Build products with Python and cloud infrastructure.", "Lead machine learning delivery and partner with design.",
          "Analyze customer needs and develop reliable services.", "Own technical planning and stakeholder communication."][(i + j) % 4]
        + " Team " + (i % 173) + ".").join(" ");
      collectedJobs.push([i, { id: "job" + i, title: titles[i % 5], companyId: "co" + i % 200,
        source: "greenhouse", boardId: "board", status: "active", descriptionText,
        salaryOriginal: "EUR 90000 - 120000 per year", salaryMin: 90000 + i % 20 * 1000,
        salaryMax: 120000 + i % 20 * 1000, salaryCurrency: "EUR", salaryPeriod: "year",
        locationOriginal: "Europe", workplace: i % 3 === 1 ? "hybrid" : "remote",
        geographyDecision: i % 7 === 0 ? "uncertain" : "match", applyUrl: "https://example.com/apply/" + i }]);
    }
    const bytes = Buffer.from(JSON.stringify({ sources: part ? [] : sources, companies: part ? [] : companies, jobs: [], collectedJobs }));
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (!part) {
      for (const [, job] of collectedJobs.slice(0, 50)) {
        const { descriptionText, ...listing } = job;
        const company = companies.find(([, c]) => c.id === job.companyId)[1];
        bootstrapRows.push({ job: listing, company, partHash: hash, hasPublicDescription: !!descriptionText });
      }
    }
    const compressed = gzipSync(bytes);
    parts.set(hash, compressed);
    descriptors.push({ hash, bytes: bytes.length });
  }
  const document = { schemaVersion: 4, generatedAt: "2026-12-29T00:00:00Z" };
  const publicManifest = { bundleVersion: 1, document,
    counts: { sources: 1, companies: 200, jobs: 0, collectedJobs: count }, parts: descriptors };
  const digest = value => createHash("sha256").update(value).digest("hex");
  const payload = JSON.stringify({ generation: document.generatedAt, coverage: "partial",
    rows: bootstrapRows, sources: sources.map(([, source]) => source) });
  manifest = Buffer.from(JSON.stringify(publicManifest));
  bootstrapManifest = Buffer.from(JSON.stringify({ ...publicManifest, bootstrap: {
    version: 1, inventoryHash: digest(descriptors.map(p => p.hash).join("\n")), sha256: digest(payload), payload
  } }));
}
const files = new Set(["index.html", "app.mjs", "inventory.mjs", "styles.css", "health.mjs",
  "profile-browser.mjs", "profile.mjs", "candidate-intelligence.mjs", "profile-rules.json"]);
const assets = new Map();
async function asset(variant, file) {
  const key = variant + "/" + file;
  if (assets.has(key)) return assets.get(key);
  let source = variant === "before"
    ? execFileSync("git", ["-c", "safe.directory=*", "show", revision + ":" + file], { maxBuffer: 8e6 }).toString()
    : await readFile(resolve(file), "utf8");
  source = source.replace(/\r\n/g, "\n");
  // Instrument the baseline in memory only. Its execution paths remain unchanged.
  if (variant === "before" && file === "inventory.mjs") {
    source = source.replace("export async function loadPublicInventory(base, fetcher = fetch) {",
      "export async function loadPublicInventory(base, fetcher = fetch, record = () => {}) {")
      .replace("const manifest = await response.json();", "const m = performance.now(); const manifest = await response.json(); record('manifest', performance.now()-m);")
      .replace("if (!response) response = await fetcher(url);", "const t = performance.now(); if (!response) response = await fetcher(url);")
      .replace("const bytes = await response.arrayBuffer();", "const bytes = await response.arrayBuffer(); record('readOrTransfer', performance.now()-t); const h = performance.now();")
      .replace("if (hash !== part.hash)", "record('integrity', performance.now()-h); if (hash !== part.hash)")
      .replace("try { await cache.put(url, new Response(bytes)); } catch {}", "const w=performance.now(); try { await cache.put(url,new Response(bytes)); } catch {} record('cacheWrite',performance.now()-w);")
      .replace("return JSON.parse(new TextDecoder().decode(bytes));", "const p=performance.now(); const result=JSON.parse(new TextDecoder().decode(bytes)); record('parse',performance.now()-p); return result;");
  }
  if (variant === "before" && file === "app.mjs") {
    source = source.replace("loadPublicInventory(document.baseURI)", `const profile = {}; const record=(stage, ms)=>{const e=profile[stage]??={count:0,ms:0};e.count++;e.ms+=ms;window.__radarProfile=profile;}; loadPublicInventory(document.baseURI, fetch, record)`)
      .replace(".then((data) => {\n      if (!validatePublicData(data))", ".then((data) => {\n      const indexing=performance.now(); if (!validatePublicData(data))")
      .replace('populateFilters(data);\n      renderTable("shortlist");', 'populateFilters(data); record("indexing",performance.now()-indexing); const rendering=performance.now();\n      renderTable("shortlist");')
      .replace('renderTable("collected");\n      void loadPersonalAssessments();', 'renderTable("collected"); record("initialRender",performance.now()-rendering);\n      void loadPersonalAssessments();');
  }
  assets.set(key, source);
  return source;
}
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  const [variant, ...segments] = path.slice(1).split("/");
  const file = segments.join("/") || "index.html";
  if (file === "data/inventory.json") { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(variant === "bootstrap" ? bootstrapManifest : manifest); return; }
  if (file.startsWith("data/inventory/")) {
    const bytes = parts.get(file.slice("data/inventory/".length, -5));
    if (!bytes) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": "application/json", "Content-Encoding": "gzip",
      "Content-Length": bytes.length, "Cache-Control": "public, max-age=31536000, immutable" });
    res.end(bytes); return;
  }
  try {
    if (!files.has(file)) throw Error();
    const body = await asset(variant, file);
    res.writeHead(200, { "Content-Type": ({ ".html": "text/html", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json" })[extname(file)] });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const chrome = spawn(process.env.CHROME_BIN || "google-chrome", ["--headless", "--no-sandbox",
  "--disable-dev-shm-usage", "--remote-debugging-port=0", "--user-data-dir=" + temp, "about:blank"]);
let ws;
try {
  const endpoint = await new Promise((resolve, reject) => {
    let stderr = "";
    chrome.stderr.on("data", chunk => {
      stderr += chunk;
      const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
    chrome.on("error", reject);
    chrome.on("exit", code => reject(Error("Chrome exited " + code)));
  });
  ws = new WebSocket(endpoint);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0, session;
  const pending = new Map();
  ws.onmessage = event => {
    const m = JSON.parse(event.data), p = pending.get(m.id);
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
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__long = { count:0, total:0, max:0 };
    try { new PerformanceObserver(list=>{for(const e of list.getEntries()){
      __long.count++; __long.total+=e.duration; __long.max=Math.max(__long.max,e.duration);
    }}).observe({type:'longtask',buffered:true}); } catch {}
  ` });
  async function evaluate(expression) {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.text);
    return r.result.value;
  }
  async function wait(expression) {
    const end = Date.now() + 60000;
    while (Date.now() < end) {
      try { if (await evaluate(expression)) return; } catch {}
      await new Promise(r => setTimeout(r, 40));
    }
    throw Error("Timed out " + expression + " · " + await evaluate("document.querySelector('#shortlist-load-status')?.textContent + ' ' + document.title"));
  }
  const origin = "http://127.0.0.1:" + server.address().port;
  const percentile = (values, p) => [...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
  for (const size of sizes) {
    fixture(size);
    for (const variant of variants) {
      const url = origin + "/" + variant + "/?discoveryProfile=1";
      await send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      await send("Network.clearBrowserCache");
      const loads = [], complete = [];
      let stages, resources, long, peakHeap = 0;
      for (let run = 0; run < 2; run++) {
        await send("Page.navigate", { url: "about:blank" });
        const start = performance.now();
        await send("Page.navigate", { url });
        const sampler = setInterval(() => {
          void send("Runtime.getHeapUsage").then(h => { peakHeap = Math.max(peakHeap, h.usedSize); }).catch(()=>{});
        }, 250);
        await wait("location.href === " + JSON.stringify(url) + " && document.querySelector('#shortlist-load-status')?.textContent.includes('Showing') && !!document.querySelector('#shortlist-job-rows tr[data-job-id]')");
        await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
        clearInterval(sampler);
        loads.push(Math.round(performance.now()-start));
        if (variant !== "before") await wait("window.__discoveryReady === true");
        complete.push(Math.round(performance.now()-start));
        if (!run) {
          stages = await evaluate("window.__radarProfile");
          resources = await evaluate(`performance.getEntriesByType('resource').filter(e=>e.name.includes('/data/inventory/')).reduce((a,e)=>({
            count:a.count+1, encoded:a.encoded+e.encodedBodySize, decoded:a.decoded+e.decodedBodySize,
            transferMs:a.transferMs+e.responseEnd-e.responseStart
          }),{count:0,encoded:0,decoded:0,transferMs:0})`);
          long = await evaluate("window.__long");
          await new Promise(r=>setTimeout(r, 1500)); // allow bounded cache writes to finish
        }
      }
      await new Promise(r=>setTimeout(r, 600));
      async function action(selector, value, event) {
        return evaluate(`new Promise(resolve=>{
          const status=document.querySelector('#shortlist-load-status'), control=document.querySelector(${JSON.stringify(selector)});
          const start=performance.now();
          const observer=new MutationObserver(()=>{
            if (!status.textContent.startsWith("Showing")) return;
            observer.disconnect();
            requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(Math.round(performance.now()-start))));});
          observer.observe(status,{childList:true,subtree:true,characterData:true});
          control.value=${JSON.stringify(value)}; control.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));
        })`);
      }
      // Warm both representative queries before measuring warm interaction p95.
      const firstSearchMs = await action("#shortlist-keywords", "Cloud Engineer", "input");
      await action("#shortlist-keywords", "AI Product Manager", "input");
      const search = [], filter = [];
      for (let i=0;i<samples;i++) {
        search.push(await action("#shortlist-keywords", i%2 ? "AI Product Manager" : "Cloud Engineer", "input"));
        filter.push(await action("#shortlist-workplace", i%2 ? "remote" : "hybrid", "change"));
      }
      const processes = (await send("SystemInfo.getProcessInfo", {}, null)).processInfo.map(p=>p.id);
      let peakWorkingSetMiB = null;
      if (process.platform === "win32") {
        try {
          const sum = execFileSync("powershell", ["-NoProfile", "-Command",
            "(Get-Process -Id " + processes.join(",") + " -ErrorAction SilentlyContinue | Measure-Object PeakWorkingSet64 -Sum).Sum"], { encoding:"utf8" });
          peakWorkingSetMiB = Math.round(Number(sum.trim())/1048576);
        } catch {}
      }
      const result = { size, variant, samples, firstSearchMs, coldMs:loads[0], warmMs:loads[1], completeColdMs:complete[0], completeWarmMs:complete[1],
        searchP50:percentile(search,.5), searchP95:percentile(search,.95),
        filterP50:percentile(filter,.5), filterP95:percentile(filter,.95),
        peakHeapMiB:Math.round(peakHeap/1048576), peakWorkingSetMiB, stages, resources, long };
      console.log(JSON.stringify(result));
      if (!process.env.BENCH_SKIP_INTERACTIONS && variant === "after" && size === sizes[0]) {
        await evaluate(`document.querySelector('[data-saved-search="shortlist"] [data-search-name]').value='Beta search';
          document.querySelector('[data-saved-search="shortlist"] [data-search-save]').click()`);
        const verificationUrl = url + "&verify=1";
        await send("Page.navigate", { url: verificationUrl });
        await wait("location.href === " + JSON.stringify(verificationUrl) + " && document.querySelector('#shortlist-load-status')?.textContent.includes('Showing') && !!document.querySelector('[data-search-select] option[value=\"1\"]')");
        await wait("window.__discoveryReady === true");
        await evaluate(`const s=document.querySelector('[data-saved-search="shortlist"] [data-search-select]');s.value='1';s.dispatchEvent(new Event('change'))`);
        await wait("document.querySelector('#shortlist-load-status')?.textContent.includes('Showing')");
        assert.equal(await evaluate("document.querySelector('#shortlist-keywords').value"),
          samples % 2 ? "Cloud Engineer" : "AI Product Manager");
        const first = await evaluate("[...document.querySelectorAll('#shortlist-job-rows tr[data-job-id]')].map(r=>r.dataset.jobId)");
        await evaluate("document.querySelector('#shortlist-show-more').click()");
        const second = await evaluate("[...document.querySelectorAll('#shortlist-job-rows tr[data-job-id]')].map(r=>r.dataset.jobId)");
        assert.ok(second.length <= 50 && second.length > 0 && !second.some(id => first.includes(id)),
          JSON.stringify({ first: first.length, second: second.length, status: await evaluate("document.querySelector('#shortlist-load-status').textContent") }));
        await evaluate("document.querySelector('#shortlist-prev').click()");
        assert.deepEqual(await evaluate("[...document.querySelectorAll('#shortlist-job-rows tr[data-job-id]')].map(r=>r.dataset.jobId)"), first);
        await evaluate(`const w=document.querySelector('#shortlist-workplace');w.value='remote';w.dispatchEvent(new Event('change'));
          const u=document.querySelector('#shortlist-include-uncertain');u.checked=false;u.dispatchEvent(new Event('change'));`);
        await wait("document.querySelector('#shortlist-load-status')?.textContent.includes('Showing')");
        const combined = await evaluate("[...document.querySelectorAll('#shortlist-job-rows tr[data-job-id]')].map(r=>Number(r.dataset.jobId.slice(3)))");
        assert.ok(combined.length && combined.every(i=>i%3!==1 && i%7!==0));
        await send("Emulation.setDeviceMetricsOverride", { width:390, height:844, deviceScaleFactor:1, mobile:false });
        assert.ok(await evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"));
        await send("Emulation.clearDeviceMetricsOverride");
        await evaluate(`document.querySelector('[data-saved-search="shortlist"] [data-search-delete]').click()`);
      }
    }
  }
} finally { ws?.close(); chrome.kill(); server.close(); }
