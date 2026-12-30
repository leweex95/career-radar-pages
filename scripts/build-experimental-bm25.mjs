// Offline reference producer. Usage: node scripts/build-experimental-bm25.mjs INVENTORY_ROOT OUTPUT_DIR
// OUTPUT_DIR is a separate artifact directory. This script never publishes.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { gzipSync } from "node:zlib";
import { decodeInventory } from "../inventory.mjs";
import { buildCompact } from "../compact-bm25.mjs";

const [root, output] = process.argv.slice(2);
if (!root || !output) throw Error("Provide inventory root and separate output directory");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const manifest = JSON.parse(await readFile(join(root, "data/inventory.json"), "utf8"));
const document = await decodeInventory(manifest, async part => {
  const bytes = await readFile(join(root, "data/inventory", part.hash + ".json"));
  if (bytes.length !== part.bytes || hash(bytes) !== part.hash) throw Error("Inventory integrity failure");
  return JSON.parse(bytes);
});
const started = performance.now();
const bytes = buildCompact(document.collectedJobs);
const buildMs = performance.now() - started;
const indexSha256 = hash(bytes);
const sidecar = {
  format: "cr-compact-bm25/2", generatedAt: manifest.document.generatedAt,
  inventoryPartsSha256: hash(manifest.parts.map(p => p.hash).join("\n")),
  orderedIdsSha256: hash(JSON.stringify(document.collectedJobs.map(j => j.id))), indexSha256
};
await mkdir(output, { recursive: true });
await writeFile(join(output, indexSha256 + ".bin"), bytes);
await writeFile(join(output, "manifest.json"), JSON.stringify(sidecar, null, 2));
console.log(JSON.stringify({ documents: document.collectedJobs.length, buildMs,
  bytes: bytes.length, gzipBytes: gzipSync(bytes).length,
  peakRssBytes: process.resourceUsage().maxRSS * 1024, sidecar }, null, 2));
