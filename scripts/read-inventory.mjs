import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { decodeInventory } from "../inventory.mjs";

export async function readInventory(root) {
  let manifest;
  try { manifest = JSON.parse(await readFile(join(root, "data/inventory.json"), "utf8")); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    return JSON.parse(await readFile(join(root, "data/jobs.json"), "utf8"));
  }
  return decodeInventory(manifest, async part => {
    const bytes = await readFile(join(root, "data/inventory", part.hash + ".json"));
    if (bytes.length !== part.bytes || createHash("sha256").update(bytes).digest("hex") !== part.hash)
      throw new Error("Inventory partition integrity failure");
    return JSON.parse(bytes);
  });
}
