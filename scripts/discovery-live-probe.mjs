// Read-only public UI probe. No sign-in, application or saved-search writes.
import { spawn } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  const failures = [], requests = new Map();
  const pending = new Map();
  ws.onmessage = event => {
    const m = JSON.parse(event.data), p = pending.get(m.id);
    if (m.method === "Network.requestWillBeSent") requests.set(m.params.requestId, m.params.request.url);
    if (m.method === "Network.loadingFailed") failures.push({ url: requests.get(m.params.requestId), error: m.params.errorText });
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
  async function evalPage(expression) {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result.value;
  }
  for (const url of ["https://leweex95.github.io/career-radar-pages/"]) {
    const start = Date.now();
    const nav = await send("Page.navigate", { url });
    let ready = false;
    for (let i=0;i<360;i++) {
      try { ready = await evalPage("document.querySelector('#shortlist-load-status')?.textContent.includes('Showing')"); } catch {}
      if (ready) break;
      await new Promise(r => setTimeout(r, 500));
    }
    const state = await evalPage(`({url:location.href, title:document.title, ready:document.readyState,
      navigationMs:Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd || 0),
      status:document.querySelector('#shortlist-load-status')?.textContent,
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
    console.log(JSON.stringify({ url, elapsedMs: Date.now() - start, ready, error: nav.errorText, state, checks, failures: failures.slice(0, 20) }));
  }
} finally { ws?.close(); chrome.kill(); }
