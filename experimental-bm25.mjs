// Optional public sidecar. No profile data is passed to fetch.
import { loadCompact, rankCompact } from "./compact-bm25.mjs";

export async function digest(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    byte => byte.toString(16).padStart(2, "0")).join("");
}

export function inventoryBinding(manifest) {
  if (manifest?.bundleVersion !== 1 || !Array.isArray(manifest.parts) ||
      typeof manifest.document?.generatedAt !== "string" ||
      manifest.parts.some(part => !/^[0-9a-f]{64}$/.test(part.hash))) return null;
  return { generatedAt: manifest.document.generatedAt, parts: manifest.parts.map(p => p.hash).join("\n") };
}

export async function loadExperimental(base, catalog, binding, fetcher = fetch) {
  if (!binding) throw Error("No verified inventory binding");
  const response = await fetcher(new URL("./data/recommendation/manifest.json", base), { cache: "no-cache" });
  if (!response.ok) throw Error("Experimental index unavailable");
  const m = await response.json();
  if (m.format !== "cr-compact-bm25/2" || m.generatedAt !== binding.generatedAt ||
      !/^[0-9a-f]{64}$/.test(m.indexSha256) ||
      await digest(binding.parts) !== m.inventoryPartsSha256 ||
      await digest(JSON.stringify(catalog.map(job => job.id))) !== m.orderedIdsSha256)
    throw Error("Experimental index belongs to another inventory");
  const binary = await fetcher(new URL("./data/recommendation/" + m.indexSha256 + ".bin", base));
  if (!binary.ok) throw Error("Experimental index unavailable");
  const bytes = new Uint8Array(await binary.arrayBuffer());
  if (await digest(bytes) !== m.indexSha256) throw Error("Experimental index integrity failure");
  return loadCompact(bytes, catalog);
}

// Keep the full eligible ordering so existing filters and pagination retain their scope.
export function experimentalOrder(index, profile, jobs, careerEligibility, browserConstraintOutcomes) {
  const start = performance.now();
  const ranked = rankCompact(index, profile, (job, p) => {
    const eligibility = careerEligibility(job);
    const constraints = browserConstraintOutcomes(job, p.constraints ?? {});
    return { eligibility, constraints, excluded: eligibility === "excluded" ||
      Object.values(constraints).some(c => c.status === "unsatisfied") };
  }, index.catalog.length, false);
  const positions = new Map(ranked.map((row, i) => [row.id, i]));
  const ordered = jobs.filter(job => positions.has(job.id)).sort((a, b) => positions.get(a.id) - positions.get(b.id));
  performance.measure("cr-experimental-rank", { start, end: performance.now() });
  return ordered;
}
