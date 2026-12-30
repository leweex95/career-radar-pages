import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageVacancyIntelligence } from "./stage-vacancy-intelligence.mjs";

test("stages complete optional bundles and skips missing or corrupt parts", async () => {
  const root = await mkdtemp(join(tmpdir(), "vacancy-stage-"));
  try {
    const source = join(root, "source"), destination = join(root, "output");
    assert.equal(await stageVacancyIntelligence(source, destination), false);
    await mkdir(source);
    const bytes = Buffer.from('[{"id":"one"}]');
    const hash = createHash("sha256").update(bytes).digest("hex");
    const manifest = JSON.stringify({ schemaVersion: 1, extractorVersion: "test",
      parts: [{ hash, count: 1 }] });
    await writeFile(join(source, "manifest.json"), manifest);
    await writeFile(join(source, hash + ".json"), "corrupt");
    assert.equal(await stageVacancyIntelligence(source, destination), false);
    await assert.rejects(readFile(join(destination, "manifest.json")));
    await writeFile(join(source, hash + ".json"), bytes);
    assert.equal(await stageVacancyIntelligence(source, destination), true);
    assert.equal(await readFile(join(destination, "manifest.json"), "utf8"), manifest);
    assert.deepEqual(await readFile(join(destination, hash + ".json")), bytes);
  } finally { await rm(root, { recursive: true, force: true }); }
});
