// Reads a community pack folder and writes src/generated/pack.json for the Worker.
//
//   PACK_DIR=../my-settings/pack node scripts/build-pack.ts
//
// With no PACK_DIR it builds the made-up demo community in packs/demo.
// Law packs come from packs/law/<community.lawPack>.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LibraryManifest, Pack } from '../src/types.ts';
import { validateLibrary, validatePack } from '../src/validate.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packDir = resolve(process.env.PACK_DIR || join(root, 'packs', 'demo'));
const outFile = join(root, 'src', 'generated', 'pack.json');

function readJson<T>(file: string, required = false): T | undefined {
  const path = join(packDir, file);
  if (!existsSync(path)) {
    if (required) throw new Error(`${file} is missing from ${packDir}`);
    return undefined;
  }
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function readText(dir: string, file: string): string | undefined {
  const path = join(dir, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

const community = readJson<Pack['community']>('community.json', true)!;
const pages: Record<string, string> = {};
for (const ref of community.pages || []) {
  const text = readText(packDir, ref.file);
  if (text !== undefined) pages[ref.slug] = text;
}

const lawDir = join(root, 'packs', 'law', community.lawPack || '');
const law = existsSync(join(lawDir, 'clocks.json'))
  ? (JSON.parse(readFileSync(join(lawDir, 'clocks.json'), 'utf8')) as Pack['law'])
  : undefined;

// Optional artwork. Editors often leave comments, an XML header or a large metadata
// block in an SVG; none of it is needed to draw, so it is dropped here.
function readSvg(file: string): string | undefined {
  const text = readText(packDir, file);
  if (text === undefined) return undefined;
  return text
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/gi, '')
    .trim();
}
const logo = readSvg('logo.svg');
const hero = readSvg('hero.svg');

// library.json lists documents whose text goes to the records database at deploy time
// (scripts/build-library.ts). Only the count is bundled, to show the Documents page.
const library = readJson<LibraryManifest>('library.json');
const libraryErrors = library ? validateLibrary(library, (f) => existsSync(join(packDir, f))) : [];

const pack: Pack = {
  community,
  theme: readJson<Pack['theme']>('theme.json', true)!,
  maintenance: readJson('maintenance.json'),
  paint: readJson('paint.json'),
  timeline: readJson('timeline.json'),
  faq: readText(packDir, 'faq.md'),
  pages,
  law,
  library: library && Array.isArray(library.documents) ? { documents: library.documents.length } : undefined,
  assets: logo || hero ? { logo, hero } : undefined,
};

const errors = [...validatePack(pack), ...libraryErrors];
if (errors.length) {
  console.error(`The pack in ${packDir} has ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(pack, null, 2));
console.log(`Built the "${community.shortName}" pack: ${pack.maintenance?.parts.length ?? 0} house parts, ${Object.keys(pages).length} page(s), ${pack.library?.documents ?? 0} library document(s), law pack ${law?.id ?? 'none'}.`);
