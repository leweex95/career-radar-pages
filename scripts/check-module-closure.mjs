import { readFile, access } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function checkClosure(root, entry = 'app.mjs') {
  root = resolve(root);
  const seen = new Set();
  async function visit(file, parent) {
    const rel = relative(root, file);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Import escapes artifact: ' + file);
    if (seen.has(file)) return;
    let source;
    try { source = await readFile(file, 'utf8'); }
    catch (error) { throw new Error('Missing module ' + rel + ' imported by ' + parent, { cause: error }); }
    seen.add(file);
    const imports = /(?:from\s*|import\s*|import\s*\(\s*)['"](\.[^'"]+)['"]/g;
    for (const match of source.matchAll(imports)) {
      const target = new URL(match[1], 'file:///' + file.replaceAll('\\', '/').replace(/^\//, ''));
      await visit(fileURLToPath(target), rel);
    }
  }
  await visit(resolve(root, entry), '<entry>');
  return seen.size;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('Verified artifact modules:', await checkClosure(process.argv[2] ?? '_site'));
}
