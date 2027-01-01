import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkClosure } from './check-module-closure.mjs';

test('checks recursive static and literal dynamic imports in artifact', async () => {
  const root = await mkdtemp(join(tmpdir(), 'closure-'));
  try {
    await writeFile(join(root, 'app.mjs'), "import './a.mjs';");
    await writeFile(join(root, 'a.mjs'), "import('./missing.mjs');");
    await assert.rejects(checkClosure(root), /Missing module missing.mjs imported by a.mjs/);
    await writeFile(join(root, 'missing.mjs'), "export * from './app.mjs';");
    assert.equal(await checkClosure(root), 3);
  } finally { await rm(root, { recursive: true, force: true }); }
});
