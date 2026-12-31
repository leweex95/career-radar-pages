import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";

// Validate the complete optional bundle before publishing its manifest.
export async function stageVacancyIntelligence(source, destination, inventory, document) {
  let manifestBytes;
  try {
    manifestBytes = await readFile(join(source, "manifest.json"));
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Optional vacancy manifest unavailable.");
    await rm(join(destination, "manifest.json"), { force: true }).catch(() => {});
    return false;
  }
  try {
    const manifest = JSON.parse(manifestBytes);
    const hash = value => createHash("sha256").update(value).digest("hex");
    if (!inventory || !document || manifest.generatedAt !== inventory.document.generatedAt ||
      manifest.inventoryPartsSha256 !== hash(inventory.parts.map(p => p.hash).join("\n")))
      throw new Error("Stale sidecar");
    if (manifest.schemaVersion !== 1 || typeof manifest.extractorVersion !== "string" ||
        !Array.isArray(manifest.parts) || manifest.parts.length > 10000)
      throw new Error("Unsupported manifest");
    const parts = [], seen = new Set();
    const jobs = new Map([...document.jobs, ...document.collectedJobs]
      .filter(j => ["active", "pending_absence"].includes(j.status)).map(j => [j.id, j.contentHash]));
    for (const part of manifest.parts) {
      if (!/^[a-f0-9]{64}$/.test(part.hash) || !Number.isSafeInteger(part.count) ||
          part.count < 1 || part.count > 250) throw new Error("Invalid part");
      const name = part.hash + ".json";
      const bytes = await readFile(join(source, name));
      if (createHash("sha256").update(bytes).digest("hex") !== part.hash)
        throw new Error("Part hash mismatch");
      const rows = JSON.parse(bytes);
      if (!Array.isArray(rows) || rows.length !== part.count) throw new Error("Part count mismatch");
      for (const row of rows) {
        if (seen.has(row.id) || !jobs.has(row.id) || typeof row.contentHash !== "string" ||
          jobs.get(row.id) !== row.contentHash || row.version !== manifest.extractorVersion)
          throw new Error("Invalid identity");
        seen.add(row.id);
      }
      parts.push([name, bytes]);
    }
    if (seen.size !== manifest.records || seen.size !== jobs.size) throw new Error("Incomplete sidecar");
    await mkdir(destination, { recursive: true });
    for (const [name, bytes] of parts) await writeFile(join(destination, name), bytes);
    await writeFile(join(destination, "manifest.json"), manifestBytes);
    return true;
  } catch (error) {
    await rm(join(destination, "manifest.json"), { force: true }).catch(() => {});
    console.warn("Optional vacancy intelligence skipped:", error.message);
    return false;
  }
}
