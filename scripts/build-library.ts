// Writes the SQL that loads a community pack's library into the records database.
//
//   PACK_DIR=../my-settings/pack node scripts/build-library.ts --out library.sql
//   npx wrangler d1 execute DB --remote --file library.sql
//
//   PACK_DIR=... node scripts/build-library.ts --hash
//     prints only the library's hash. The loaded hash is in library_meta, so a deploy
//     can compare the two and skip loading when nothing changed.
//
// With no PACK_DIR it uses the made-up demo community in packs/demo.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LibraryManifest } from '../src/types.ts';
import { validateLibrary } from '../src/validate.ts';
import { librarySql, loadDocument } from '../src/library-text.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packDir = resolve(process.env.PACK_DIR || join(root, 'packs', 'demo'));
const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const out = outAt >= 0 ? args[outAt + 1] : undefined;

const manifestPath = join(packDir, 'library.json');
if (!existsSync(manifestPath)) {
  console.error(`${packDir} has no library.json, so there is no library to load.`);
  process.exit(1);
}
const manifestText = readFileSync(manifestPath, 'utf8');
const manifest = JSON.parse(manifestText) as LibraryManifest;
const errors = validateLibrary(manifest, (f) => existsSync(join(packDir, f)));
if (errors.length) {
  console.error(`library.json in ${packDir} has ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

// The hash covers the list, every file, and the code that splits text into passages,
// so a change to any of them reloads the library.
const hash = createHash('sha256');
hash.update(manifestText);
hash.update(readFileSync(join(root, 'src', 'library-text.ts')));
const texts = manifest.documents.map((d) => {
  const text = readFileSync(join(packDir, d.file), 'utf8');
  hash.update(`\0${d.file}\0${text}`);
  return text;
});
const digest = hash.digest('hex');

if (args.includes('--hash')) {
  console.log(digest);
  process.exit(0);
}
if (!out) {
  console.error('Say where to write the SQL: --out library.sql (or --hash to print the hash).');
  process.exit(1);
}

const docs = manifest.documents.map((d, i) => loadDocument(d, texts[i]));
writeFileSync(out, librarySql(docs, digest));
const passages = docs.reduce((n, d) => n + d.passages.length, 0);
console.log(`Wrote ${out}: ${docs.length} document(s), ${passages} passages, hash ${digest.slice(0, 12)}.`);
