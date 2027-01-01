// Chromium is supplied by the CI runner. No browser package is required.
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp, mkdir, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, extname, join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const root = process.cwd();
const temp = await mkdtemp(join(tmpdir(), "radar-browser-"));
const screenshots = resolve("browser-screenshots");
await mkdir(screenshots, { recursive: true });
const jobs = ["match", "uncertain", "excluded"].map((geographyDecision, i) => ({
  id: "job" + i, title: ["Senior AI Product Manager", "ML Engineer", "Product Owner"][i],
  companyId: "co", source: "greenhouse", boardId: "board",
  descriptionText: "Build AI products with Python and machine learning." + (i === 0 ? " Orbital telemetry." : ""),
  salaryOriginal: "€100,000 per year", locationOriginal: "Europe", location: "Europe", workplace: "remote",
  geographyDecision, geographyEvidence: "Published location: Europe", status: "active",
  applyUrl: "https://example.com/apply/" + i, jobUrl: "https://example.com/jobs/" + i,
}));
const data = JSON.stringify({ schemaVersion: 4, generatedAt: "2026-12-25T12:00:00Z",
  jobs, collectedJobs: jobs, companies: [{ id: "co", name: "Example AI" }],
  sources: [{ ats: "greenhouse", boardId: "board" }] });
// Exercise the deployed shard path as well as browser-local profile ranking.
const shards = new Map();
const parts = jobs.map((job, i) => {
  const bytes = Buffer.from(JSON.stringify({ sources: i ? [] : [[0, { ats: "greenhouse", boardId: "board" }]],
    companies: i === 1 ? [[0, { id: "co", name: "Example AI" }]] : [], jobs: [[i, job]], collectedJobs: [[i, job]] }));
  const hash = createHash("sha256").update(bytes).digest("hex");
  shards.set(hash, bytes);
  return { hash, bytes: bytes.length };
});
const manifest = JSON.stringify({ bundleVersion: 1, document: { schemaVersion: 4, generatedAt: "2026-12-25T12:00:00Z" },
  counts: { sources: 1, companies: 1, jobs: jobs.length, collectedJobs: jobs.length }, parts });
const digest = value => createHash("sha256").update(value).digest("hex");
const { descriptionText: ignoredDescription, ...bootstrapJob } = jobs[0];
const bootstrapPayload = JSON.stringify({ generation: "2026-12-25T12:00:00Z", coverage: "partial",
  rows: [{ job: bootstrapJob, company: { id: "co", name: "Example AI" },
    partHash: parts[0].hash, hasPublicDescription: true }],
  sources: [{ ats: "greenhouse", boardId: "board" }] });
const bootstrapManifest = JSON.stringify({ ...JSON.parse(manifest), bootstrap: { version: 1,
  inventoryHash: digest(parts.map(p => p.hash).join("\n")), sha256: digest(bootstrapPayload),
  payload: bootstrapPayload } });
const beforeFiles = new Set(["index.html", "app.mjs", "profile.mjs", "profile-browser.mjs", "styles.css", "health.mjs"]);
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };
const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const bootstrap = path.startsWith("/bootstrap/");
    if (bootstrap) path = path.slice("/bootstrap".length);
    const before = path.startsWith("/before/");
    if (before) path = path.slice("/before".length);
    path = path === "/" ? "index.html" : path.slice(1);
    if (path.includes("..")) throw Error();
    let body;
    if (path === "data/inventory.json") body = bootstrap ? bootstrapManifest : manifest;
    else if (path.startsWith("data/inventory/")) {
      const hash = path.slice("data/inventory/".length, -5);
      if (bootstrap || hash === parts[2].hash) await new Promise(r => setTimeout(r, 2000));
      body = shards.get(hash);
    }
    else if (path === "data/jobs.json") body = data;
    else if (before && beforeFiles.has(path)) body = execFileSync("git", ["show", "origin/master:" + path]);
    else body = await readFile(resolve(root, path));
    if (!body) throw Error();
    res.writeHead(200, { "Content-Type": mime[extname(path)] || "application/octet-stream",
      "Content-Security-Policy": "connect-src 'self'; object-src 'none'" });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + server.address().port;

// Minimal uncompressed DOCX and text PDF fixtures.
function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}
function docx() {
  const name = Buffer.from("word/document.xml");
  const content = Buffer.from('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>ML Engineer Python Kubernetes</w:t></w:r></w:p></w:body></w:document>');
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt32LE(crc32(content), 14);
  local.writeUInt32LE(content.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50); central.writeUInt32LE(crc32(content), 16);
  central.writeUInt32LE(content.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(local.length + name.length + content.length, 16);
  return Buffer.concat([local, name, content, central, name, end]);
}
function pdf() {
  const stream = "BT /F1 12 Tf 30 700 Td (Senior AI Product Manager Python machine learning) Tj ET";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream"];
  let text = "%PDF-1.4\n", offsets = [0];
  objects.forEach((obj, i) => { offsets.push(Buffer.byteLength(text)); text += (i + 1) + " 0 obj\n" + obj + "\nendobj\n"; });
  const start = Buffer.byteLength(text);
  text += "xref\n0 6\n0000000000 65535 f \n" + offsets.slice(1).map(n => String(n).padStart(10, "0") + " 00000 n \n").join("");
  return Buffer.from(text + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF");
}
for (const [name, content] of [["synthetic.pdf", pdf()], ["synthetic.docx", docx()],
  ["synthetic.txt", Buffer.from("Product Owner Python AI machine learning leadership")],
  ["second.txt", Buffer.from("Cloud Engineer Kubernetes AWS infrastructure")]]) await writeFile(join(temp, name), content);

const chrome = spawn(process.env.CHROME_BIN || "google-chrome", ["--headless", "--no-sandbox", "--disable-dev-shm-usage",
  "--remote-debugging-port=0", "--user-data-dir=" + join(temp, "chrome"), "about:blank"]);
let socket;
try {
  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = "";
    chrome.stderr.on("data", chunk => {
      stderr += chunk;
      const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
    chrome.on("error", reject);
    chrome.on("exit", code => reject(Error("Chrome exited: " + code + " " + stderr.slice(-1000))));
  });
  socket = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0, session;
  const pending = new Map(), exceptions = [], requests = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const pair = pending.get(message.id);
      if (pair) { pending.delete(message.id); message.error ? pair.reject(Error(message.error.message)) : pair.resolve(message.result); }
    } else if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
    else if (message.method === "Network.requestWillBeSent") requests.push(message.params.request.url);
  };
  function send(method, params = {}, sid = session) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, ...(sid ? { sessionId: sid } : {}) }));
    });
  }
  const target = await send("Target.createTarget", { url: "about:blank" }, null);
  session = (await send("Target.attachToTarget", { targetId: target.targetId, flatten: true }, null)).sessionId;
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("DOM.enable");
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  async function wait(expression) {
    for (let i = 0; i < 150; i++) {
      try { if (await evaluate(expression)) return; } catch {}
      await new Promise(r => setTimeout(r, 100));
    }
    throw Error("Timed out: " + expression + " · status: " + await evaluate("document.querySelector('#profile-status')?.textContent"));
  }
  const click = selector => evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  async function screenshot(name) {
    const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(join(screenshots, name + ".png"), Buffer.from(shot.data, "base64"));
  }
  async function navigate(url) {
    await send("Page.navigate", { url });
    await wait("location.href === " + JSON.stringify(url) + " && document.readyState === 'complete' && !!document.querySelector('#profile-tab')");
  }
  async function upload(name) {
    const doc = await send("DOM.getDocument");
    const node = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#profile-cv" });
    await send("DOM.setFileInputFiles", { nodeId: node.nodeId, files: [join(temp, name)] });
  }
  await size(1440, 950);
  await navigate(origin + "/bootstrap/");
  await wait("!window.__discoveryReady && document.querySelector('#shortlist-load-status')?.textContent.includes('Partial inventory') && !!document.querySelector('#shortlist-job-rows tr[data-job-id=job0]')");
  await click("#shortlist-job-rows [data-open-job=job0]");
  await wait("document.querySelector('#shortlist-job-rows .detail-row')?.textContent.includes('Orbital telemetry')");
  await wait("window.__discoveryReady===true");
  await evaluate("(()=>{const q=document.querySelector('#shortlist-query');q.value='orbital telemetry';q.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await wait("document.querySelectorAll('#shortlist-job-rows tr[data-job-id]').length===1 && document.querySelector('#shortlist-job-rows tr[data-job-id]')?.dataset.jobId==='job0'");
  await navigate(origin + "/?partial-coverage=1");
  await wait("!window.__discoveryReady && document.querySelector('#shortlist-load-status')?.textContent.includes('Partial inventory') && !!document.querySelector('#shortlist-job-rows tr[data-job-id]')");
  await navigate(origin + "/before/");
  await click("#profile-tab");
  await wait("!document.querySelector('#profile-submit').disabled");
  await screenshot("before-profile");
  await navigate(origin + "/");
  await size(390, 844);
  await wait("!Array.from(document.querySelectorAll('button')).some(b=>b.getAttribute('aria-label')==='Remove filter Employment: b2b')");
  await evaluate("(()=>{const e=document.querySelector('#shortlist-engagement');e.value='b2b';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait("Array.from(document.querySelectorAll('button')).some(b=>b.getAttribute('aria-label')==='Remove filter Employment: b2b')");
  await click('[aria-label="Remove filter Employment: b2b"]');
  await wait("document.querySelector('#shortlist-engagement').value === ''");
  await evaluate("(()=>{const e=document.querySelector('#shortlist-hiring-country');e.value='DE';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait("document.querySelector('#shortlist-geography').value === '' && !document.querySelector('#shortlist-include-country-unknown').disabled");
  await evaluate("(()=>{const e=document.querySelector('#shortlist-include-country-unknown');e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-saved-search=shortlist] [data-search-name]').value='Germany test';document.querySelector('[data-saved-search=shortlist] [data-search-save]').click();})()");
  await click("#shortlist-clear-filters");
  await wait("document.querySelector('#shortlist-hiring-country').value === ''");
  await evaluate("(()=>{const e=document.querySelector('[data-saved-search=shortlist] [data-search-select]');e.value='1';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait("document.querySelector('#shortlist-hiring-country').value === 'DE' && document.querySelector('#shortlist-include-country-unknown').checked");
  await click('[aria-label="Remove filter Hiring country: Germany"]');
  await wait("document.querySelector('#shortlist-hiring-country').value === '' && !document.querySelector('#shortlist-include-country-unknown').checked");
  await click("#shortlist-clear-filters");
  assert.equal(await evaluate("document.documentElement.scrollWidth"), await evaluate("document.documentElement.clientWidth"));
  await wait("!!document.querySelector('#shortlist-job-rows [data-track-job=job0]')");
  const setTrack = state => evaluate("(()=>{const e=document.querySelector('#shortlist-job-rows [data-track-job=job0]');e.value=" + JSON.stringify(state) + ";e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await setTrack("saved");
  await navigate(origin + "/?tracking-reload=1");
  await wait("!!document.querySelector('#shortlist-job-rows [data-track-job=job0]')");
  await wait("document.querySelector('#shortlist-job-rows [data-track-job=job0]')?.value==='saved'");
  await click("#tracking-tab");
  await wait("document.querySelector('#tracking-list')?.textContent.includes('Senior AI Product Manager') && document.querySelector('#tracking-list select')?.value==='saved'");
  await evaluate("(()=>{const e=document.querySelector('#tracking-filter');e.value='applied';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait("document.querySelector('#tracking-list')?.textContent.includes('No jobs')");
  await evaluate("(()=>{const e=document.querySelector('#tracking-filter');e.value='all';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await click("#shortlist-tab");
  await setTrack("applied");
  await setTrack("hidden");
  await wait("!document.querySelector('#shortlist-job-rows [data-track-job=job0]')");
  await click("#tracking-tab");
  await wait("document.querySelector('#tracking-list select')?.value==='hidden'");
  assert.equal(await evaluate("document.documentElement.scrollWidth"), await evaluate("document.documentElement.clientWidth"));
  await evaluate("(()=>{const e=document.querySelector('#tracking-list select');e.value='';e.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait("document.querySelector('#tracking-list')?.textContent.includes('No jobs')");
  await click("#shortlist-tab");
  await size(1440, 950);
  await click("#profile-tab");
  await wait("!document.querySelector('#profile-submit').disabled");
  await screenshot("after-profile");
  await size(390, 844);
  assert.equal(await evaluate("document.documentElement.scrollWidth"), await evaluate("document.documentElement.clientWidth"));
  await screenshot("mobile-profile");
  await size(1440, 950);
  for (const name of ["synthetic.pdf", "synthetic.docx", "synthetic.txt"]) {
    console.log("Uploading", name);
    await upload(name); await click("#profile-submit");
    await wait("!document.querySelector('#profile-review-save').hidden");
    console.log("Review ready", name);
    await click("#profile-review-save");
    await wait("document.querySelector('#profile-status').textContent.includes('saved')");
  }
  console.log("CV saves complete");
  await click("#shortlist-tab");
  await evaluate("document.querySelector('#shortlist-keywords').value='AI Product';document.querySelector('#shortlist-keywords').dispatchEvent(new Event('input',{bubbles:true}))");
  await wait("document.querySelector('#shortlist-load-status').textContent.includes('Showing')");
  await evaluate("document.querySelector('#shortlist-keywords').value='';document.querySelector('#shortlist-keywords').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#shortlist-query').value='orbital telemetry';document.querySelector('#shortlist-query').dispatchEvent(new Event('input',{bubbles:true}))");
  await wait("document.querySelectorAll('#shortlist-job-rows tr[data-job-id]').length === 1 && document.querySelector('#shortlist-job-rows tr[data-job-id]')?.dataset.jobId === 'job0'");
  await click("#profile-tab");
  await navigate(origin + "/?reload=1");
  await click("#profile-tab");
  await wait("document.querySelector('#profile-filename').textContent.includes('synthetic.txt')");
  await click("#candidate-profile-create");
  await wait("document.querySelector('#profile-status').textContent.includes('Started a new private candidate profile')");
  await upload("second.txt"); await click("#profile-submit");
  await wait("!document.querySelector('#profile-review-save').hidden");
  await click("#profile-review-save");
  await wait("document.querySelectorAll('#candidate-profile-select option').length === 2");
  // Accept the browser's native confirmation dialog.
  socket.addEventListener("message", function onDialog(event) {
    const message = JSON.parse(event.data);
    if (message.method === "Page.javascriptDialogOpening") {
      socket.removeEventListener("message", onDialog);
      void send("Page.handleJavaScriptDialog", { accept: true });
    }
  });
  await click("#candidate-profile-delete");
  await wait("document.querySelectorAll('#candidate-profile-select option').length === 1");
  await wait("document.querySelector('#profile-filename').textContent.includes('synthetic.txt')");
  assert.deepEqual(exceptions, []);
  assert.ok(!requests.some(url => /127\.0\.0\.1:8765|curriculum_vitae/.test(url)), "unexpected private endpoint or owner CV request");
  console.log("Synthetic PDF, DOCX, text, review, persistence, separation, deletion, filters and mobile checks passed.");
} catch (error) {
  console.error("Browser verification failed:", error);
  throw error;
} finally {
  socket?.close();
  await new Promise(resolve => {
    if (chrome.exitCode !== null) return resolve();
    chrome.once("exit", resolve);
    chrome.kill();
    setTimeout(resolve, 2000).unref();
  });
  server.close();
  await rm(temp, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
}
