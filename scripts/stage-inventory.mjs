import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readInventory } from "./read-inventory.mjs";
import { validatePublicDocument } from "./validate-public-data.mjs";
import { stageVacancyIntelligence } from "./stage-vacancy-intelligence.mjs";
import { stageGeographicIntelligence } from "./stage-geographic-intelligence.mjs";

const destination = process.argv[2];
if (!destination) throw new Error("Provide the Pages output directory");
const document = await readInventory(".");
validatePublicDocument(document);
await mkdir(join(destination, "data"), { recursive: true });
await copyFile("inventory.mjs", join(destination, "inventory.mjs"));
await copyFile("vacancy-intelligence.mjs", join(destination, "vacancy-intelligence.mjs"));
await copyFile("experimental-bm25.mjs", join(destination, "experimental-bm25.mjs"));
await copyFile("compact-bm25.mjs", join(destination, "compact-bm25.mjs"));
let manifest;
try { manifest = JSON.parse(await readFile("data/inventory.json", "utf8")); }
catch (error) { if (error.code !== "ENOENT") throw error; }
if (!manifest) {
  document.lastSuccessfulPublicationAt = new Date().toISOString();
  await writeFile(join(destination, "data/jobs.json"), JSON.stringify(document));
} else {
  await mkdir(join(destination, "data/inventory"), { recursive: true });
  manifest.document.lastSuccessfulPublicationAt = new Date().toISOString();
  await writeFile(join(destination, "data/inventory.json"), JSON.stringify(manifest));
  for (const part of manifest.parts) {
    await copyFile(join("data/inventory", part.hash + ".json"), join(destination, "data/inventory", part.hash + ".json"));
  }
  // Optional independently produced sidecar. Missing or stale assets leave the
  // existing site usable. No index is generated during publication.
  const hash = value => createHash("sha256").update(value).digest("hex");
  try {
    const sidecar = JSON.parse(await readFile("data/recommendation/manifest.json", "utf8"));
    if (sidecar.format === "cr-compact-bm25/2" &&
        sidecar.generatedAt === manifest.document.generatedAt &&
        sidecar.inventoryPartsSha256 === hash(manifest.parts.map(p => p.hash).join("\n")) &&
        sidecar.orderedIdsSha256 === hash(JSON.stringify(document.collectedJobs.map(j => j.id))) &&
        /^[0-9a-f]{64}$/.test(sidecar.indexSha256)) {
      const file = sidecar.indexSha256 + ".bin";
      const bytes = await readFile(join("data/recommendation", file));
      if (hash(bytes) === sidecar.indexSha256) {
        await mkdir(join(destination, "data/recommendation"), { recursive: true });
        await copyFile(join("data/recommendation", file), join(destination, "data/recommendation", file));
        await copyFile("data/recommendation/manifest.json", join(destination, "data/recommendation/manifest.json"));
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Optional recommendation sidecar skipped:", error.message);
  }
}
await stageVacancyIntelligence("data/vacancy-intelligence", join(destination, "data/vacancy-intelligence"), manifest, document);

await stageGeographicIntelligence(destination, document);
