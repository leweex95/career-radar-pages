// Content-addressed public inventory. The manifest contains no private state.
const fields = ["sources", "companies", "jobs", "collectedJobs"];
const maxPart = 8 * 1024 * 1024;
const publicJobFields = new Set(("annualEurMax annualEurMin applyUrl boardId canonicalUrl closureReason companyId "
  + "contentHash contractType directSourceVerification employmentType firstSeenAt geographyDecision geographyEvidence "
  + "geographyReason id jobUrl lastSeenAt location locationOriginal postingSchemaVersion publishedAt roleFamily roleFit "
  + "roleFitEvidence roleFitReason salaryBasis salaryCurrency salaryDisclosureStatus salaryMax salaryMin salaryOriginal "
  + "salaryPeriod source sourceIsRemote sourceJobId sourceProvenance sourceWorkplaceType status title workplace workplaceEvidence "
  + "verifiedFullDescription workplaceEligibility").split(" "));
const publicCompanyFields = new Set(("glassdoorProfileUrl glassdoorRating id identityEvidence manualOverrideNote name "
  + "ratingEvidence ratingFreshness ratingObservedAt ratingSource ratingSourceUrls reviewCount website").split(" "));
const publicSourceFields = new Set("ats boardId complete jobCount lastSuccessfulAt latestAttemptAt".split(" "));

async function sha256Text(text) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

// An optional, independently hashed public projection. Failure leaves the
// existing content-addressed shard loader unchanged.
export async function decodeDiscoveryBootstrap(manifest) {
  try {
    const b = manifest?.bootstrap;
    if (manifest?.bundleVersion !== 1 || ![3, 4].includes(manifest.document?.schemaVersion)
      || typeof manifest.document.generatedAt !== "string"
      || Object.keys(manifest.document).some(k => !["schemaVersion", "generatedAt", "lastSuccessfulPublicationAt"].includes(k))
      || !manifest.counts || fields.some(k => !Number.isSafeInteger(manifest.counts[k])
        || manifest.counts[k] < 0 || manifest.counts[k] > 2_000_000) || manifest.counts.collectedJobs < 1
      || !Array.isArray(manifest.parts) || !manifest.parts.length || manifest.parts.length > 128
      || b?.version !== 1 || typeof b.payload !== "string" || b.payload.length > 2_000_000
      || !/^[0-9a-f]{64}$/.test(b.sha256) || !/^[0-9a-f]{64}$/.test(b.inventoryHash)) return null;
    if (manifest.parts.some(p => !p || !Number.isSafeInteger(p.bytes) || p.bytes < 1 || p.bytes > maxPart)) return null;
    const hashes = manifest.parts.map(p => p.hash);
    if (hashes.some(h => !/^[0-9a-f]{64}$/.test(h)) || new Set(hashes).size !== hashes.length
      || await sha256Text(hashes.join("\n")) !== b.inventoryHash
      || await sha256Text(b.payload) !== b.sha256) return null;
    const payload = JSON.parse(b.payload);
    if (Object.keys(payload).some(k => !["generation", "coverage", "rows", "sources"].includes(k))
      || payload.generation !== manifest.document.generatedAt || payload.coverage !== "partial"
      || !Array.isArray(payload.rows) || !payload.rows.length || payload.rows.length > 50
      || payload.rows.length > manifest.counts.collectedJobs
      || !Array.isArray(payload.sources) || payload.sources.some(s => !s || typeof s.ats !== "string"
        || typeof s.boardId !== "string" || Object.keys(s).some(k => !publicSourceFields.has(k)))) return null;
    const parts = new Map(manifest.parts.map(p => [p.hash, p]));
    const seen = new Set(), companies = new Map(), collectedJobs = [], references = new Map();
    for (const row of payload.rows) {
      const { job, company, partHash, hasPublicDescription } = row ?? {};
      if (!row || Object.keys(row).some(k => !["job", "company", "partHash", "hasPublicDescription"].includes(k))
        || !job || !company || typeof job.id !== "string" || !job.id || seen.has(job.id)
        || typeof job.title !== "string" || !job.title.trim() || typeof job.companyId !== "string"
        || typeof job.source !== "string" || typeof job.boardId !== "string"
        || !payload.sources.some(s => s.ats === job.source && s.boardId === job.boardId)
        || typeof job.applyUrl !== "string" || !/^https:\/\//i.test(job.applyUrl)
        || typeof company.id !== "string" || company.id !== job.companyId
        || typeof company.name !== "string" || !company.name.trim()
        || typeof hasPublicDescription !== "boolean" || !parts.has(partHash)
        || Object.keys(job).some(key => !publicJobFields.has(key))
        || (Object.hasOwn(job, "verifiedFullDescription") && (manifest.document.schemaVersion !== 4
          || job.verifiedFullDescription !== true || !hasPublicDescription
          || ["euro_remote", "arbeitnow", "cloudjobs"].includes(job.source)))
        || Object.keys(company).some(key => !publicCompanyFields.has(key))) return null;
      const prior = companies.get(company.id);
      if (prior && JSON.stringify(prior) !== JSON.stringify(company)) return null;
      seen.add(job.id); companies.set(company.id, company); references.set(job.id, parts.get(partHash));
      collectedJobs.push({ ...job, descriptionText: "", __lazyDescription: true,
        __hasDescription: hasPublicDescription });
    }
    return { data: { ...manifest.document, jobs: [], collectedJobs,
      companies: [...companies.values()], sources: payload.sources }, references };
  } catch { return null; }
}

export function attachGeographicIntelligence(document, sidecar) {
  if (sidecar?.version !== 1 || !sidecar.jobs || typeof sidecar.jobs !== "object") return document;
  for (const section of ["collectedJobs", "jobs"]) {
    for (const job of document[section] ?? []) {
      const row = sidecar.jobs[job.id];
      if (!job.contentHash || !row || row.contentHash !== job.contentHash
          || row.qualification !== "automated_unverified"
          || !["eligible", "ineligible", "unknown"].includes(row.hungary)
          || row.version !== "geo-intelligence-v1") continue;
      job.geographicIntelligence = row;
    }
  }
  return document;
}

async function readGeographicIntelligence(base) {
  try {
    const response = await fetch(new URL("./data/geographic-intelligence.json", base), { cache: "no-cache" });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}

export async function decodeInventory(manifest, readPart) {
  if (manifest?.bundleVersion !== 1 || !Array.isArray(manifest.parts) ||
      !manifest.document || !manifest.counts || manifest.parts.length > 128 ||
      Object.keys(manifest.document).some(key => !["schemaVersion", "generatedAt", "lastSuccessfulPublicationAt"].includes(key))) {
    throw new Error("Invalid inventory manifest");
  }
  const result = { ...manifest.document };
  for (const field of fields) {
    const count = manifest.counts[field];
    if (!Number.isSafeInteger(count) || count < 0 || count > 2_000_000) throw new Error("Invalid inventory count");
    result[field] = new Array(count);
  }
  const seen = new Set();
  for (const part of manifest.parts) {
    if (!/^[0-9a-f]{64}$/.test(part.hash) || seen.has(part.hash) ||
        !Number.isSafeInteger(part.bytes) || part.bytes < 1 || part.bytes > maxPart) throw new Error("Invalid inventory partition");
    seen.add(part.hash);
  }
  let cursor = 0;
  async function worker() {
    while (cursor < manifest.parts.length) {
      const part = manifest.parts[cursor++];
      const shard = await readPart(part);
      if (!shard || Object.keys(shard).length !== fields.length) throw new Error("Invalid inventory shard");
      for (const field of fields) {
        if (!Array.isArray(shard[field])) throw new Error("Invalid inventory field");
        for (const [index, row] of shard[field]) {
          if (!Number.isSafeInteger(index) || index < 0 || index >= result[field].length ||
              result[field][index] !== undefined || !row) throw new Error("Invalid inventory index");
          result[field][index] = row;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  for (const field of fields) {
    for (let i = 0; i < result[field].length; i++) {
      if (result[field][i] === undefined) throw new Error("Incomplete inventory");
    }
  }
  return result;
}

export async function loadPublicInventory(base, fetcher = fetch, record = () => {}, hooks = {}) {
  const started = performance.now();
  const manifestUrl = new URL("./data/inventory.json", base);
  const response = await fetcher(manifestUrl, { cache: "no-cache" });
  if (response.status === 404) {
    const legacy = await fetcher(new URL("./data/jobs.json", base));
    if (!legacy.ok) throw new Error("Legacy inventory unavailable");
    return legacy.json();
  }
  if (!response.ok) throw new Error("Inventory manifest unavailable");
  const manifest = await response.json();
  await hooks.manifest?.(manifest);
  record("manifest", performance.now() - started);
  let cache;
  try { cache = await globalThis.caches?.open("career-radar-inventory-v1"); } catch {}
  const writes = new Set();
  function cachePart(url, bytes) {
    const writing = performance.now();
    const task = cache.put(url, new Response(bytes)).catch(() => {})
      .finally(() => { writes.delete(task); record("cacheWrite", performance.now() - writing); });
    writes.add(task);
  }
  const result = await decodeInventory(manifest, async part => {
    const url = new URL("./inventory/" + part.hash + ".json", manifestUrl);
    const lookup = performance.now();
    let response;
    try { response = await cache?.match(url); } catch {}
    const cached = Boolean(response);
    record("cacheLookup", performance.now() - lookup);
    const transfer = performance.now();
    if (!response) response = await fetcher(url);
    if (!response.ok) throw new Error("Inventory partition unavailable");
    const bytes = await response.arrayBuffer();
    record(cached ? "cachedRead" : "transferAndDecode", performance.now() - transfer);
    if (bytes.byteLength !== part.bytes) throw new Error("Inventory partition size mismatch");
    const hashing = performance.now();
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map(byte => byte.toString(16).padStart(2, "0")).join("");
    record("integrity", performance.now() - hashing);
    if (hash !== part.hash) throw new Error("Inventory partition hash mismatch");
    const parsing = performance.now();
    const shard = JSON.parse(new TextDecoder().decode(bytes));
    record("parse", performance.now() - parsing);
    if (cache && !cached) {
      // Bound outstanding disk writes while keeping them off the parsing path.
      if (writes.size >= 8) await Promise.race(writes);
      cachePart(url, bytes);
    }
    return hooks.projectPart ? hooks.projectPart(shard, part) : shard;
  });
  // Bound browser storage to the currently published partitions.
  if (cache) {
    const active = new Set(manifest.parts.map(p => new URL("./inventory/" + p.hash + ".json", manifestUrl).href));
    try {
      // Cleanup is maintenance and does not delay a usable result.
      void (async () => {
        for (const request of await cache.keys()) if (!active.has(request.url)) await cache.delete(request);
      })().catch(() => {});
    } catch {}
  }
  return result;
}

// Read a single content-addressed shard, including integrity verification.
async function readDiscoveryPart(base, part) {
  const url = new URL("./data/inventory/" + part.hash + ".json", base);
  let response;
  try { response = await (await caches.open("career-radar-inventory-v1")).match(url); } catch {}
  response ??= await fetch(url);
  if (!response.ok) throw Error("Posting data unavailable");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== part.bytes) throw Error("Posting size mismatch");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  if (hash !== part.hash) throw Error("Posting integrity mismatch");
  return JSON.parse(new TextDecoder().decode(bytes));
}

// The worker owns full-text indexing. The UI receives only listing metadata.
async function discoveryWorker(base) {
  const partsById = new Map(), bootstrapCompanies = new Map(), verifiedBootstrap = new Set();
  const ids = [], postings = new Map(), recent = new Map();
  let releaseBootstrap;
  const bootstrapPainted = new Promise(resolve => { releaseBootstrap = resolve; });
  let documentFields, sendPartial = true, metadata, indexReady, binding, geographic;
  const tokenize = text => String(text ?? "").match(/[\p{L}\p{N}]+/gu) ?? [];
  function project(shard, part) {
    const compact = { ...shard };
    for (const field of ["jobs", "collectedJobs"]) {
      compact[field] = shard[field].map(([index, job]) => {
        const bootstrap = field === "collectedJobs" ? bootstrapCompanies.get(job.id) : null;
        if (bootstrap && (bootstrap.companyId !== job.companyId || bootstrap.hash !== part.hash
          || bootstrap.title !== job.title || bootstrap.applyUrl !== job.applyUrl
          || bootstrap.source !== job.source || bootstrap.boardId !== job.boardId
          || bootstrap.hasPublicDescription !== Boolean(job.descriptionText?.trim()))) {
          bootstrapCompanies.clear();
          sendPartial = true;
          postMessage({ type: "bootstrapInvalid", document: documentFields });
        }
        if (bootstrap) verifiedBootstrap.add(job.id);
        if (field === "collectedJobs" || !partsById.has(job.id)) partsById.set(job.id, part);
        attachGeographicIntelligence({ jobs: [job] }, geographic);
        const { descriptionText, ...rest } = job;
        return [index, { ...rest, descriptionText: "", __lazyDescription: true,
          __hasDescription: Boolean(descriptionText?.trim()) }];
      });
    }
    if (sendPartial) postMessage({ type: "batch", shard: compact, document: documentFields });
    // Index unique words once per posting. Compact postings after loading.
    for (const [, job] of shard.collectedJobs) {
      const ordinal = ids.length;
      ids.push(job.id);
      for (const token of new Set(tokenize(job.title).concat(tokenize(job.descriptionText)))) {
        let list = postings.get(token);
        if (!list) postings.set(token, list = []);
        list.push(ordinal);
      }
    }
    return compact;
  }
  async function partFor(part) {
    if (recent.has(part.hash)) {
      const value = recent.get(part.hash);
      recent.delete(part.hash); recent.set(part.hash, value);
      return value;
    }
    const value = await readDiscoveryPart(base, part);
    recent.set(part.hash, value);
    if (recent.size > 2) recent.delete(recent.keys().next().value);
    return value;
  }
  const stages = {};
  indexReady = loadPublicInventory(base, fetch, (stage, ms) => {
    const item = stages[stage] ??= { count: 0, ms: 0 };
    item.count++; item.ms += ms;
  }, {
    manifest: async manifest => {
      geographic = await readGeographicIntelligence(base);
      documentFields = manifest.document;
      binding = { generatedAt: manifest.document.generatedAt, parts: manifest.parts.map(p => p.hash).join("\n") };
      const bootstrap = await decodeDiscoveryBootstrap(manifest);
      if (!bootstrap) return;
      attachGeographicIntelligence(bootstrap.data, geographic);
      for (const job of bootstrap.data.collectedJobs) {
        const part = bootstrap.references.get(job.id);
        partsById.set(job.id, part);
        const company = bootstrap.data.companies.find(c => c.id === job.companyId);
        bootstrapCompanies.set(job.id, { companyId: job.companyId, companyName: company.name, hash: part.hash,
          title: job.title, applyUrl: job.applyUrl, source: job.source, boardId: job.boardId,
          hasPublicDescription: job.__hasDescription });
      }
      sendPartial = false;
      postMessage({ type: "bootstrap", data: bootstrap.data });
      // Give the listing a paint opportunity before competing for bandwidth
      // with the description shards. Hidden tabs still load in the background.
      await Promise.race([bootstrapPainted, new Promise(resolve => setTimeout(resolve, 1000))]);
    },
    projectPart: project
  }).then(data => {
    metadata = data;
    if (bootstrapCompanies.size) {
      const names = new Map(data.companies.map(c => [c.id, c.name]));
      if (verifiedBootstrap.size !== bootstrapCompanies.size
        || [...bootstrapCompanies.values()].some(c => names.get(c.companyId) !== c.companyName)) {
        postMessage({ type: "bootstrapInvalid", document: documentFields });
      }
    }
    for (const [word, list] of postings) postings.set(word, Uint32Array.from(list));
    postMessage({ type: "ready", data, stages, binding });
  });
  indexReady.catch(error => postMessage({ type: "error", error: error.message }));
  self.onmessage = async ({ data: message }) => {
    const { requestId, type } = message;
    try {
      if (type === "stopPartial") { sendPartial = false; return; }
      if (type === "bootstrapVisible") { releaseBootstrap(); return; }
      if (type === "hydrate") {
        const part = partsById.get(message.id);
        if (!part) throw Error("Posting not found");
        const shard = await partFor(part);
        const row = [...shard.collectedJobs, ...shard.jobs].find(([, job]) => job.id === message.id);
        if (!row) throw Error("Posting not found");
        const expected = bootstrapCompanies.get(message.id);
        if (expected && row[1].companyId !== expected.companyId) throw Error("Posting association mismatch");
        postMessage({ requestId, value: row[1] }); return;
      }
      if (type === "search") {
        await indexReady;
        const filters = message.filters;
        if (filters.keywords && !filters.query) {
          const terms = tokenize(String(filters.keywords).toLowerCase());
          let matches = null;
          for (const term of terms) {
            const pattern = new RegExp("^" + term + "s?$", "iu");
            const found = new Set();
            for (const [word, list] of postings) if (pattern.test(word)) {
              for (const ordinal of list) if (!matches || matches.has(ordinal)) found.add(ordinal);
            }
            matches = found;
          }
          postMessage({ requestId, value: matches ? Array.from(matches, i => ids[i]) : ids }); return;
        }
        // Literal all-field searches retain the original substring semantics.
        const { filterJobs } = await import("./app.mjs");
        const companyData = { schemaVersion: 4, jobs: [], collectedJobs: [], companies: metadata.companies, sources: metadata.sources };
        const uniqueParts = new Map([...partsById.values()].map(part => [part.hash, part]));
        const found = [];
        for (const part of uniqueParts.values()) {
          const shard = await partFor(part);
          const rows = shard.collectedJobs.map(([, job]) => job);
          found.push(...filterJobs(companyData, { ...filters, showClosed: true }, rows).map(job => job.id));
        }
        postMessage({ requestId, value: found });
      }
    } catch (error) { postMessage({ requestId, error: error.message }); }
  };
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope
    && new URL(import.meta.url).searchParams.has("discoveryWorker")) {
  self.onmessage = ({ data }) => { void discoveryWorker(data.base); };
}

export function createDiscoveryClient(base, onPartial = () => {}, record = () => {}) {
  const worker = new Worker(new URL("./inventory.mjs?discoveryWorker=1", import.meta.url), { type: "module" });
  let sequence = 0, batches = 0, displayed = 0, bootstrapActive = false, binding = null;
  const pending = new Map();
  let resolveReady, rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const partial = { sources: [], companies: [], jobs: [], collectedJobs: [] };
  worker.onmessage = ({ data }) => {
    if (data.type === "bootstrap") {
      bootstrapActive = true;
      onPartial(data.data);
      requestAnimationFrame(() => requestAnimationFrame(() => worker.postMessage({ type: "bootstrapVisible" })));
    } else if (data.type === "bootstrapInvalid") {
      bootstrapActive = false; displayed = 0; batches = 0;
      for (const field of fields) partial[field].length = 0;
      onPartial({ ...data.document, sources: [], companies: [], jobs: [], collectedJobs: [] });
    } else if (data.type === "batch") {
      if (bootstrapActive) return;
      if (displayed >= 50) return;
      Object.assign(partial, data.document);
      for (const field of fields) for (const [, row] of data.shard[field]) partial[field].push(row);
      batches++;
      // Shards partition companies and postings independently. A single shard
      // may have no displayable postings until more company records arrive.
      if (!displayed || batches % 8 === 0) {
        displayed = onPartial({ ...partial, ...data.document,
          ...Object.fromEntries(fields.map(field => [field, [...partial[field]]])) }) || 0;
        if (displayed >= 50) {
          worker.postMessage({ type: "stopPartial" });
          for (const field of fields) partial[field].length = 0;
        }
      }
    } else if (data.type === "ready") {
      binding = data.binding ?? null;
      for (const [stage, item] of Object.entries(data.stages ?? {})) {
        for (let i = 0; i < item.count; i++) record(stage, item.ms / item.count);
      }
      resolveReady(data.data);
    }
    else if (data.type === "error") rejectReady(Error(data.error));
    else {
      const item = pending.get(data.requestId);
      if (!item) return;
      pending.delete(data.requestId);
      data.error ? item.reject(Error(data.error)) : item.resolve(data.value);
    }
  };
  worker.onerror = error => {
    rejectReady(error);
    for (const item of pending.values()) item.reject(error);
    pending.clear();
  };
  worker.postMessage({ base: String(base) });
  function request(type, payload) {
    return new Promise((resolve, reject) => {
      const requestId = ++sequence;
      pending.set(requestId, { resolve, reject });
      worker.postMessage({ requestId, type, ...payload });
    });
  }
  return { ready, get binding() { return binding; }, search: filters => request("search", { filters }),
    hydrate: id => request("hydrate", { id }), close: () => worker.terminate() };
}
