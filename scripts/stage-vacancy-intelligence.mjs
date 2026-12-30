import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Validate the complete optional bundle before publishing its manifest.
export async function stageVacancyIntelligence(source, destination) {
  let manifestBytes;
  try {
    manifestBytes = await readFile(join(source, "manifest.json"));
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  try {
    const manifest = JSON.parse(manifestBytes);
    if (manifest.schemaVersion !== 1 || typeof manifest.extractorVersion !== "string" ||
        !Array.isArray(manifest.parts) || manifest.parts.length > 10000)
      throw new Error("Unsupported manifest");
    const parts = [];
    for (const part of manifest.parts) {
      if (!/^[a-f0-9]{64}$/.test(part.hash) || !Number.isSafeInteger(part.count) ||
          part.count < 1 || part.count > 250) throw new Error("Invalid part");
      const name = part.hash + ".json";
      const bytes = await readFile(join(source, name));
      if (createHash("sha256").update(bytes).digest("hex") !== part.hash)
        throw new Error("Part hash mismatch");
      if (JSON.parse(bytes).length !== part.count) throw new Error("Part count mismatch");
      parts.push([name, bytes]);
    }
    await mkdir(destination, { recursive: true });
    for (const [name, bytes] of parts) await writeFile(join(destination, name), bytes);
    await writeFile(join(destination, "manifest.json"), manifestBytes);
    return true;
  } catch (error) {
    console.warn("Optional vacancy intelligence skipped:", error.message);
    return false;
  }
}
