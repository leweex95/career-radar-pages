import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const modes = new Set(["remote", "hybrid", "onsite", "unknown"]);
const scopes = new Set(["worldwide", "emea", "europe", "eu", "regional", "country", "timezone", "unknown"]);
const requirements = new Set(["residency", "work_authorization", "timezone", "office", "other"]);
const codes = value => Array.isArray(value) && value.length <= 250
  && value.every(code => typeof code === "string" && /^[A-Z]{2}$/.test(code));

// Rebuild the public projection from categorical fields. Never copy free text.
export function geographicProjection(sidecar, document) {
  if (sidecar?.version !== 1 || !sidecar.jobs || typeof sidecar.jobs !== "object") return null;
  const jobs = {};
  for (const job of document.collectedJobs ?? []) {
    const row = sidecar.jobs[job.id];
    if (!job.contentHash || !row || row.contentHash !== job.contentHash
      || row.version !== "geo-intelligence-v1" || row.qualification !== "automated_unverified"
      || !["eligible", "ineligible", "unknown"].includes(row.hungary)
      || !modes.has(row.workplace) || !scopes.has(row.scope)
      || !["legacy_model", "textgenhub_webui"].includes(row.provenance)
      || !["legacy_partial", "structured"].includes(row.completeness)
      || !Array.isArray(row.alternatives) || row.alternatives.length > 16) continue;
    if (row.alternatives.some(a => !a || !modes.has(a.workplace) || !scopes.has(a.scope)
      || !codes(a.allowed_countries) || !codes(a.excluded_countries)
      || typeof a.closed_scope !== "boolean" || typeof a.unresolved !== "boolean"
      || !Array.isArray(a.requirement_types) || a.requirement_types.some(t => !requirements.has(t)))) continue;
    jobs[job.id] = { contentHash: job.contentHash, version: row.version, qualification: row.qualification,
      hungary: row.hungary, workplace: row.workplace, scope: row.scope, provenance: row.provenance,
      completeness: row.completeness, alternatives: row.alternatives.map(a => ({
        workplace: a.workplace, scope: a.scope, allowed_countries: a.allowed_countries,
        excluded_countries: a.excluded_countries, closed_scope: a.closed_scope, unresolved: a.unresolved,
        requirement_types: a.requirement_types })) };
  }
  return { version: 1, jobs };
}

export async function stageGeographicIntelligence(destination, document) {
  let sidecar;
  try { sidecar = JSON.parse(await readFile("data/geographic-intelligence.json", "utf8")); }
  catch (error) { if (error.code !== "ENOENT") console.warn("Geographic sidecar unavailable"); return; }
  const projection = geographicProjection(sidecar, document);
  if (projection) await writeFile(join(destination, "data/geographic-intelligence.json"), JSON.stringify(projection));
}
