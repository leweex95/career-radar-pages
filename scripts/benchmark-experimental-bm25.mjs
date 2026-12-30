// Reproduce with an authorized public inventory snapshot and the offline sidecar.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { decodeInventory } from "../inventory.mjs";
import { loadCompact, rankCompact, tokenize } from "../compact-bm25.mjs";
import { careerEligibility, sortJobs } from "../app.mjs";
import { browserConstraintOutcomes } from "../profile-browser.mjs";
const [root, sidecar] = process.argv.slice(2);
if (!root || !sidecar) throw Error("Provide inventory root and sidecar directory");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const manifest = JSON.parse(await readFile(join(root, "data/inventory.json"), "utf8"));
const data = await decodeInventory(manifest, async p => {
  const bytes = await readFile(join(root, "data/inventory", p.hash + ".json"));
  if (hash(bytes) !== p.hash) throw Error("Invalid inventory shard");
  return JSON.parse(bytes);
});
const jobs = data.collectedJobs;
const meta = JSON.parse(await readFile(join(sidecar, "manifest.json"), "utf8"));
const bytes = await readFile(join(sidecar, meta.indexSha256 + ".bin"));
if (hash(bytes) !== meta.indexSha256 || hash(JSON.stringify(jobs.map(j => j.id))) !== meta.orderedIdsSha256 ||
    hash(manifest.parts.map(p => p.hash).join("\n")) !== meta.inventoryPartsSha256) throw Error("Binding mismatch");
const loadStart = performance.now(), ix = loadCompact(bytes, jobs);
const loadMs = performance.now() - loadStart;
const profiles = [
  "senior product manager", "Python SQL data engineer", "clinical research scientist",
  "financial analyst accounting", "security incident response engineer", "customer success manager",
  "cloud infrastructure architect", "marketing campaign specialist", "software engineering director",
  "registered nurse", "junior frontend developer", "operations supply chain manager",
  "machine learning researcher", "legal counsel compliance", "technical writer documentation",
  "sales account executive", "human resources recruiter", "UX research designer",
  "staff platform engineer", "business intelligence analyst"
].map((text, i) => ({ text, constraints: i % 4 === 0 ? { locations: ["France"] } :
    i % 4 === 1 ? { workplace_arrangements: ["remote"] } : {} }));
const policy = (job, p) => {
  const eligibility = careerEligibility(job), constraints = browserConstraintOutcomes(job, p.constraints);
  return { eligibility, constraints, excluded: eligibility === "excluded" ||
    Object.values(constraints).some(c => c.status === "unsatisfied") };
};
// Independent uncompressed reference, retaining counts only for query terms.
const queryTerms = new Set(profiles.flatMap(p => tokenize(p.text)));
const docs = [], df = new Map();
let total = 0;
for (const job of jobs) {
  const tokens = tokenize((job.title ?? "") + " " + (job.descriptionText ?? ""));
  total += tokens.length;
  const counts = new Map();
  for (const t of tokens) if (queryTerms.has(t)) counts.set(t, (counts.get(t) ?? 0) + 1);
  for (const t of counts.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  docs.push({ length: tokens.length, counts });
}
const avg = total / Math.max(1, jobs.length);
function reference(p) {
  const terms = [...new Set(tokenize(p.text))];
  return jobs.map((job, i) => {
    let score = 0;
    for (const t of terms) {
      const f = docs[i].counts.get(t);
      if (!f) continue;
      const d = df.get(t), idf = Math.log(1 + (jobs.length - d + .5) / (d + .5));
      score += idf * f * 2.2 / (f + 1.2 * (1 - .75 + .75 * docs[i].length / (avg || 1)));
    }
    return { job, i, score };
  }).filter(({job}) => ["active","pending_absence"].includes(job.status) && !policy(job,p).excluded)
    .sort((a,b) => b.score-a.score || a.i-b.i).slice(0,50);
}
const times = [], overlaps = [];
let violations = 0;
for (const p of profiles) {
  const start = performance.now(), rows = rankCompact(ix, p, policy);
  times.push(performance.now()-start);
  const ref = reference(p);
  if (JSON.stringify(rows.map(r=>r.id)) !== JSON.stringify(ref.map(r=>r.job.id))) throw Error("Ranking parity failed: " + p.text);
  const byId = new Map(jobs.map(j=>[j.id,j]));
  violations += rows.filter(r=>policy(byId.get(r.id),p).excluded).length;
  const baseline = sortJobs(data, jobs.filter(j=>["active","pending_absence"].includes(j.status)), "relevance", "desc").slice(0,10);
  overlaps.push(rows.slice(0,10).filter(r=>baseline.some(j=>j.id===r.id)).length);
}
times.sort((a,b)=>a-b);
console.log(JSON.stringify({ generatedAt: meta.generatedAt, documents: jobs.length, queries: profiles.length,
  top50ReferenceParity: true, hardViolations: violations, loadMs, queryP50Ms: times[Math.ceil(times.length*.5)-1],
  queryP95Ms: times[Math.ceil(times.length*.95)-1], serializedBytes: bytes.length,
  baselineTop10MeanOverlap: overlaps.reduce((a,b)=>a+b,0)/overlaps.length,
  peakRssBytes: process.resourceUsage().maxRSS*1024,
  note: "Node; peak includes public inventory and independent reference. Overlap is not relevance." }, null, 2));
