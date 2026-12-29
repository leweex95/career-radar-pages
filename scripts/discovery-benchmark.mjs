// Synthetic Chromium benchmark. No production inventory or profile is used.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, extname } from "node:path";
import { spawn, execFileSync } from "node:child_process";

const sizes = (process.env.BENCH_SIZES || "10000,50000,100000").split(",").map(Number);
const variants = (process.env.BENCH_VARIANTS || "before,after").split(",");
const temp = await mkdtemp(join(tmpdir(), "radar-discovery-"));
let payload = "";
function fixture(count) {
  const titles = ["Senior AI Product Manager", "Cloud Engineer", "Product Owner", "Data Analyst", "ML Engineer"];
  const jobs = Array.from({ length: count }, (_, i) => ({
    id: "job" + i, title: titles[i % titles.length], companyId: "co" + i % 200,
    source: "greenhouse", boardId: "board", status: "active",
    descriptionText: ("Build products with Python, machine learning and cloud infrastructure. ").repeat(20) + i,
    salaryOriginal: "EUR 90000 - 120000 per year", salaryMin: 90000 + i % 20 * 1000,
    salaryMax: 120000 + i % 20 * 1000, salaryCurrency: "EUR", salaryPeriod: "year",
    locationOriginal: "Europe", workplace: i % 3 === 1 ? "hybrid" : "remote",
    geographyDecision: "match", applyUrl: "https://example.com/apply/" + i
  }));
  return JSON.stringify({ schemaVersion: 4, generatedAt: "2026-12-28T12:00:00Z", jobs, collectedJobs: jobs,
    companies: Array.from({ length: 200 }, (_, i) => ({ id: "co" + i, name: "Company " + i })),
    sources: [{ ats: "greenhouse", boardId: "board" }] });
}
const files = new Set(["index.html", "app.mjs", "inventory.mjs", "styles.css", "health.mjs",
  "profile-browser.mjs", "profile.mjs", "candidate-intelligence.mjs", "profile-rules.json"]);
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path.endsWith("/data/inventory.json")) { res.writeHead(404); res.end(); return; }
  if (path.endsWith("/data/jobs.json")) { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" }); res.end(payload); return; }
  const [variant, requested] = path.slice(1).split("/");
  const file = requested || "index.html";
  try {
    if (!files.has(file)) throw Error();
    const body = variant === "before"
      ? execFileSync("git", ["-c", "safe.directory=*", "show", "origin/master:" + file], { maxBuffer: 8e6 })
      : await readFile(resolve(file));
    res.writeHead(200, { "Content-Type": ({ ".html": "text/html", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json" })[extname(file)] });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const chrome = spawn(process.env.CHROME_BIN || "google-chrome", ["--headless", "--no-sandbox",
  "--disable-dev-shm-usage", "--remote-debugging-port=0", "--user-data-dir=" + temp, "about:blank"]);
let socket;
try {
  const ws = await new Promise((resolve, reject) => {
    let stderr = "";
    chrome.stderr.on("data", chunk => {
      stderr += chunk;
      const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
    chrome.on("error", reject);
    chrome.on("exit", code => reject(Error("Chrome exited " + code)));
  });
  socket = new WebSocket(ws);
  await new Promise((r, j) => { socket.onopen = r; socket.onerror = j; });
  let seq = 0, session;
  const pending = new Map();
  socket.onmessage = event => {
    const msg = JSON.parse(event.data), pair = pending.get(msg.id);
    if (!pair) return;
    pending.delete(msg.id);
    msg.error ? pair.reject(Error(msg.error.message)) : pair.resolve(msg.result);
  };
  function send(method, params = {}, sid = session) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, ...(sid ? { sessionId: sid } : {}) }));
    });
  }
  const target = await send("Target.createTarget", { url: "about:blank" }, null);
  session = (await send("Target.attachToTarget", { targetId: target.targetId, flatten: true }, null)).sessionId;
  await send("Page.enable"); await send("Runtime.enable");
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  async function wait(expression) {
    const end = Date.now() + 120000;
    while (Date.now() < end) {
      try { if (await evaluate(expression)) return; } catch {}
      await new Promise(r => setTimeout(r, 50));
    }
    throw Error("Timed out: " + expression);
  }
  const origin = "http://127.0.0.1:" + server.address().port;
  for (const size of sizes) {
    payload = fixture(size);
    for (const variant of variants) {
      const url = origin + "/" + variant + "/";
      const loads = [];
      for (let n = 0; n < 2; n++) {
        await send("Page.navigate", { url: "about:blank" });
        const start = performance.now();
        await send("Page.navigate", { url });
        await wait("location.href === " + JSON.stringify(url) + " && document.querySelector('#shortlist-load-status')?.textContent.includes('Showing')");
        loads.push(Math.round(performance.now() - start));
        await new Promise(r => setTimeout(r, 700));
      }
      async function action(selector, value, event) {
        return evaluate(`new Promise(resolve => {
          const status = document.querySelector('#shortlist-load-status');
          const control = document.querySelector(${JSON.stringify(selector)});
          const start = performance.now(), old = status.textContent;
          const observer = new MutationObserver(() => {
            if (status.textContent === old) return;
            observer.disconnect(); resolve(Math.round(performance.now()-start));
          });
          observer.observe(status, { childList:true, subtree:true, characterData:true });
          control.value = ${JSON.stringify(value)};
          control.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles:true }));
          setTimeout(() => { observer.disconnect(); resolve(null); }, 120000);
        })`);
      }
      const search = await action("#shortlist-keywords", "AI Product Manager", "input");
      const filter = await action("#shortlist-workplace", "hybrid", "change");
      const heap = await send("Runtime.getHeapUsage");
      const processes = (await send("SystemInfo.getProcessInfo", {}, null)).processInfo.map(p => p.id);
      let workingSetMiB = null;
      try {
        if (process.platform === "win32") {
          const sum = execFileSync("powershell", ["-NoProfile", "-Command",
            "(Get-Process -Id " + processes.join(",") + " -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum"], { encoding: "utf8" });
          workingSetMiB = Math.round(Number(sum.trim()) / 1048576);
        } else {
          let sum = 0;
          for (const id of processes) {
            try { sum += Number(/VmRSS:\s+(\d+)/.exec(await readFile("/proc/" + id + "/status", "utf8"))?.[1] || 0) * 1024; } catch {}
          }
          workingSetMiB = Math.round(sum / 1048576);
        }
      } catch {}
      const rows = await evaluate("document.querySelectorAll('#shortlist-job-rows tr[data-job-id]').length");
      console.log(JSON.stringify({ size, variant, coldMs: loads[0], warmMs: loads[1], searchMs: search,
        filterMs: filter, jsHeapMiB: Math.round(heap.usedSize / 1048576), workingSetMiB, rows }));
    }
  }
} finally {
  socket?.close(); chrome.kill(); server.close();
}
