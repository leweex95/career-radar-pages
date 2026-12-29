// Content-addressed public inventory. The manifest contains no private state.
const fields = ["sources", "companies", "jobs", "collectedJobs"];
const maxPart = 8 * 1024 * 1024;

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

export async function loadPublicInventory(base, fetcher = fetch, record = () => {}) {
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
    return shard;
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
