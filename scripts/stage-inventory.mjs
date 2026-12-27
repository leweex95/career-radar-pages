import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readInventory } from "./read-inventory.mjs";
import { validatePublicDocument } from "./validate-public-data.mjs";

const destination = process.argv[2];
if (!destination) throw new Error("Provide the Pages output directory");
const document = await readInventory(".");
validatePublicDocument(document);
await mkdir(join(destination, "data"), { recursive: true });
await copyFile("inventory.mjs", join(destination, "inventory.mjs"));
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
}
