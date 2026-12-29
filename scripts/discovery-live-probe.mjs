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
  await send("Page.enable"); await send("Runtime.enable");
  async function evalPage(expression) {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true });
    return r.result.value;
  }
  for (const url of ["https://leweex95.github.io/career-radar-pages/",
    "https://www.remoterocketship.com/remote-jobs/?page=1&sort=DateAdded"]) {
    const start = Date.now();
    const nav = await send("Page.navigate", { url });
    await new Promise(r => setTimeout(r, 7000));
    const state = await evalPage(`({url:location.href, title:document.title, ready:document.readyState,
      navigationMs:Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd || 0),
      controls:[...document.querySelectorAll('input,select,button')].filter(e=>e.getBoundingClientRect().width>0)
        .slice(0,70).map(e=>({tag:e.tagName,id:e.id,placeholder:e.placeholder,text:(e.innerText||e.getAttribute('aria-label')||'').slice(0,70)})),
      text:document.body?.innerText.slice(0,2200)})`);
    console.log(JSON.stringify({ url, elapsedMs: Date.now() - start, error: nav.errorText, state }));
  }
} finally { ws?.close(); chrome.kill(); }
