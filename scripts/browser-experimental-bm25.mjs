// Local-only Chrome UI harness. Usage: node scripts/browser-experimental-bm25.mjs INVENTORY_ROOT SIDECAR_DIR
// CHROME_PATH can override the default Windows Chrome path.
import { createServer } from "node:http";
import { readFile, mkdtemp, rm, access } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve, dirname, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [inventory, sidecar] = process.argv.slice(2).map(p=>resolve(p));
if (!inventory || !sidecar) throw Error("Provide inventory root and sidecar directory");
const requests = [];
let denySidecar = false;
const types = { ".html":"text/html", ".mjs":"text/javascript", ".css":"text/css", ".json":"application/json",
  ".bin":"application/octet-stream", ".png":"image/png", ".woff2":"font/woff2" };
const server = createServer(async (req,res) => {
  try {
    const path = decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
    requests.push(path);
    if (denySidecar && path.includes("/recommendation/")) { res.writeHead(404); return res.end(); }
    if (path === "/seed") { res.setHeader("Content-Type","text/html"); return res.end("<!doctype html><title>Local test</title>"); }
    const relative = path === "/" ? "index.html" : path.slice(1);
    if (relative.split("/").some(x=>x.startsWith(".")) || !types[extname(relative)]) throw Error("path");
    const prefix = "data/recommendation/";
    const candidates = relative.startsWith(prefix)
      ? [resolve(sidecar, relative.slice(prefix.length))]
      : [resolve(root,relative),resolve(inventory,relative),
        ...(process.env.PAGES_ASSETS_ROOT && !relative.startsWith("data/")
          ? [resolve(process.env.PAGES_ASSETS_ROOT,relative)] : [])];
    for (const file of candidates) {
      if (![root,inventory,sidecar, ...(process.env.PAGES_ASSETS_ROOT ? [resolve(process.env.PAGES_ASSETS_ROOT)] : [])]
        .some(base=>file.startsWith(base+sep))) continue;
      try {
        const bytes = await readFile(file);
        res.setHeader("Content-Type",types[extname(file)]);
        return res.end(bytes);
      } catch (e) { if (e.code !== "ENOENT") throw e; }
    }
    res.writeHead(404); res.end();
  } catch { res.writeHead(400); res.end(); }
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin = "http://127.0.0.1:"+server.address().port;
const dir = await mkdtemp(resolve(tmpdir(),"cr-pages-bm25-"));
const chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new","--no-sandbox","--disable-gpu","--no-first-run","--disable-background-networking",
  "--disable-extensions","--disable-sync","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  "--remote-debugging-port=0","--user-data-dir="+dir,"about:blank"
],{windowsHide:true,stdio:"ignore"});
const sleep = ms => new Promise(r=>setTimeout(r,ms));
let ws, browserWs;
function connection(url) {
  const socket = new WebSocket(url), pending = new Map(); let seq = 0;
  const ready = new Promise((r,j)=>{socket.onopen=r; socket.onerror=j;});
  socket.onmessage = event => {
    const m=JSON.parse(event.data), item=pending.get(m.id);
    if (!item) return;
    pending.delete(m.id); clearTimeout(item.timer);
    m.error ? item.reject(Error(m.error.message)) : item.resolve(m.result);
  };
  return { socket, ready, call(method,params={}) {
    return new Promise((resolve,reject)=>{
      const id=++seq, timer=setTimeout(()=>{pending.delete(id);reject(Error("CDP timeout "+method));},180000);
      pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
    });
  }};
}
try {
  const active=resolve(dir,"DevToolsActivePort");
  for(let i=0;i<150&&!existsSync(active);i++) await sleep(200);
  if(!existsSync(active)) throw Error("Chrome unavailable");
  const [port,browserPath]=readFileSync(active,"utf8").trim().split(/\r?\n/);
  const tabs=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
  const tab=tabs.find(t=>t.type==="page");
  ws=connection(tab.webSocketDebuggerUrl); browserWs=connection("ws://127.0.0.1:"+port+browserPath);
  await Promise.all([ws.ready,browserWs.ready]);
  const call=(method,params)=>ws.call(method,params);
  const evaluate=async expression=>{
    const r=await call("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});
    if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
    return r.result.value;
  };
  async function waitFor(expression,seconds=180) {
    for(let i=0;i<seconds*5;i++){if(await evaluate(expression)) return;await sleep(200);}
    throw Error("Timed out waiting for "+expression);
  }
  async function memory() {
    const info=await browserWs.call("SystemInfo.getProcessInfo");
    const ids=info.processInfo.map(p=>p.id);
    let workingSetBytes=null;
    if(process.platform==="win32") {
      try {
        const output=execFileSync("powershell.exe",["-NoProfile","-Command",
          "(Get-Process -Id "+ids.join(",")+" -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum"],
          {windowsHide:true,encoding:"utf8"});
        workingSetBytes=Number(output.trim());
      } catch {}
    }
    return { processes:ids.length, workingSetBytes, mainHeap:await call("Runtime.getHeapUsage") };
  }
  await call("Network.enable");
  await call("Network.setBlockedURLs",{urls:["https://*","http://127.0.0.1:8765/*"]});
  await call("Page.navigate",{url:origin+"/seed"});
  await waitFor("location.pathname==='/seed' && document.readyState==='complete'");
  await evaluate(`(async()=>{
    const db=await new Promise((r,j)=>{const q=indexedDB.open("career-radar-profile",1);
      q.onupgradeneeded=()=>q.result.createObjectStore("profiles");q.onsuccess=()=>r(q.result);q.onerror=j;});
    await new Promise((r,j)=>{const tx=db.transaction("profiles","readwrite"), s=tx.objectStore("profiles");
      s.put("__test__","__active_candidate_profile__");
      s.put({profile:{targets:"Python SQL data engineer",cv_text:"Python SQL data engineering",
        candidate_profile:{constraints:{workplace_arrangements:["remote"]}}}},"__test__");
      tx.oncomplete=r;tx.onerror=j;}); db.close();
  })()`);
  const navigationStart=Date.now();
  await call("Page.navigate",{url:origin+"/"});
  await waitFor("window.__discoveryReady===true");
  const readyMs=Date.now()-navigationStart;
  const initial=await evaluate(`({checked:document.querySelector("#experimental-bm25").checked,
    sidecarRequests:performance.getEntriesByType("resource").filter(e=>e.name.includes("/recommendation/")).length})`);
  const before=await memory(), times=[];
  for(let i=0;i<10;i++){
    const start=Date.now();
    await evaluate(`document.querySelector("#experimental-bm25").click()`);
    await waitFor(`document.querySelector("#experimental-bm25-status").textContent.includes("is active")`);
    times.push(Date.now()-start);
    if(i<9) await evaluate(`document.querySelector("#experimental-bm25").click()`);
  }
  const after=await memory();
  const measures=await evaluate(`performance.getEntriesByName("cr-experimental-rank").map(e=>e.duration)`);
  const urls=await evaluate(`performance.getEntriesByType("resource").filter(e=>e.name.includes("/recommendation/"))
    .map(e=>({path:new URL(e.name).pathname,transferSize:e.transferSize,duration:e.duration}))`);
  const sorted=[...measures].sort((a,b)=>a-b);
  denySidecar=true;
  await call("Page.navigate",{url:origin+"/?fallback-test=1"});
  await waitFor("window.__discoveryReady===true && !!document.querySelector('#experimental-bm25')");
  await evaluate("document.querySelector('#experimental-bm25').click()");
  await waitFor("document.querySelector('#experimental-bm25-status').textContent.includes('unavailable')");
  const fallback=await evaluate("({checked:document.querySelector('#experimental-bm25').checked,status:document.querySelector('#experimental-bm25-status').textContent})");
  console.log(JSON.stringify({browser:(await browserWs.call("Browser.getVersion")).product,
    readyMs,initial,firstActivationMs:times[0],activationMs:times,rankMs:measures,
    rankP95Ms:sorted[Math.ceil(sorted.length*.95)-1],before,after,sidecarResources:urls,fallback,
    note:"Local Chrome, no-sandbox required in managed environment. Working sets summed across Chrome processes and may double-count shared pages. Main heap excludes worker/native memory."},null,2));
} finally {
  if (browserWs?.socket.readyState === WebSocket.OPEN)
    browserWs.socket.send(JSON.stringify({id: 2147483647, method: "Browser.close"}));
  await sleep(500);
  ws?.socket.close();browserWs?.socket.close();chrome.kill();server.closeAllConnections();server.close();
  await sleep(1000);
  if(dir.startsWith(resolve(tmpdir(),"cr-pages-bm25-"))) await rm(dir,{recursive:true,force:true}).catch(()=>{});
}
