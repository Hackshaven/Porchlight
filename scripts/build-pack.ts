// Reads a community pack folder and writes src/generated/pack.json for the Worker.
//
//   PACK_DIR=../my-settings/pack node scripts/build-pack.ts
//
// With no PACK_DIR it builds the made-up demo community in packs/demo.
// Law packs come from packs/law/<community.lawPack>.

import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import type { FormsPack, LawLimit, LibraryManifest, Pack } from '../src/types.ts';
import { MAP_HEADERS, type MapManifest } from '../src/map.ts';
import { buildMap } from '../src/map-build.ts';
import { buildBoardGuide, buildSkill, helperNotes } from '../src/skill-build.ts';
import { svgProblems, validateLibrary, validatePack } from '../src/validate.ts';
import { markdownIn } from './helper.ts';
import { fontCss, fontFileProblem, fontProblems } from '../src/fonts.ts';
import { ART_HEADERS, ART_MAX_BYTES, artPathProblem, artReferences, extension, flatReferences, imageSize } from '../src/art.ts';

/** Cloudflare sends these files itself, without the app and its headers. */
const EVERY_FILE = `/*
  Strict-Transport-Security: max-age=31536000

`;

const scriptHeaders = (folder: string) => `
/${folder}/*
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff
`;

// ProseMirror's files have no notice of their own, and its license asks for one.
const EDITOR_CREDIT = '/*! Includes ProseMirror, Copyright (C) 2015-2017 by Marijn Haverbeke and others, MIT License: https://prosemirror.net */';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packDir = resolve(process.env.PACK_DIR || join(root, 'packs', 'demo'));
const outFile = join(root, 'src', 'generated', 'pack.json');
// Static files the Worker serves without running (wrangler.jsonc "assets"). Rebuilt each time.
const publicDir = join(root, 'src', 'generated', 'public');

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
const privacy = community.privacy?.file ? readText(packDir, community.privacy.file) : undefined;

const lawRoot = join(root, 'packs', 'law');
const lawPacks = readdirSync(lawRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const lawFile = (name: string) => {
  const path = join(lawRoot, community.lawPack || '', name);
  return lawPacks.includes(community.lawPack || '') && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
};
// A name nobody has written a pack for would leave the state's deadlines out without a word.
const lawErrors = community.lawPack && !lawPacks.includes(community.lawPack) ? [`community.lawPack "${community.lawPack}" isn't in packs/law (${lawPacks.join(', ')}); leave it out until there is one for your state`] : [];
const limits = lawFile('limits.json') as { checked: string; limits: LawLimit[] } | undefined;
const clocks = lawFile('clocks.json') as Pack['law'];
// records.json: what owners get each year, and the rules for asking to see records.
// limits.json: what the law keeps an association from refusing.
const law: Pack['law'] = clocks && { ...clocks, ...lawFile('records.json'), ...(limits && { limits: limits.limits, limitsChecked: limits.checked }) };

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

// forms.json: the community's own forms. One can stand in for a document in the library.
const formsFile = readJson<FormsPack>('forms.json');
const forms = formsFile && (Array.isArray(formsFile.forms) ? formsFile.forms : []);
const formErrors = (forms || []).flatMap((f) =>
  // validatePack says what's wrong with a list that isn't one.
  (Array.isArray(f?.replaces) ? f.replaces : []).filter((id) => !library?.documents?.some((d) => d.id === id)).map((id) => `form "${f.id}" replaces "${id}", which isn't in library.json`),
);

const board = readJson<Pack['board']>('board.json');
const recordsErrors = (Array.isArray(board?.records?.items) ? board.records.items : []).flatMap((i) =>
  (Array.isArray(i?.library) ? i.library : []).filter((id) => !library?.documents?.some((d) => d.id === id)).map((id) => `board.records: "${i.id}" names the document "${id}", which isn't in library.json`),
);

const pack: Pack = {
  community,
  theme: readJson<Pack['theme']>('theme.json', true)!,
  maintenance: readJson('maintenance.json'),
  paint: readJson('paint.json'),
  timeline: readJson('timeline.json'),
  board,
  weather: readJson('weather.json'),
  safety: readJson('safety.json'),
  property: readJson('property.json'),
  forms,
  reviews: readJson('reviews.json'),
  faq: readText(packDir, 'faq.md'),
  pages,
  privacy,
  law,
  version: (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version,
  library: library && Array.isArray(library.documents) ? { documents: library.documents.length } : undefined,
  assets: logo || hero ? { logo, hero } : undefined,
};

// The AI helper for people's own AI apps: this repo's skill/, filled in from the pack, with the
// community's own notes from the pack's skill/ (docs/ask.md).
const skillErrors: string[] = [];
if (community.assistant) pack.helperNotes = helperNotes(pack, markdownIn(join(packDir, 'skill')));
if (community.assistant?.skill) {
  const { skill, problems } = buildSkill(pack, markdownIn(join(root, 'skill')), markdownIn(join(packDir, 'skill')));
  pack.skill = skill;
  skillErrors.push(...problems);
}
// The guide to board work, for an agent someone signs in to the board room (docs/agents.md).
if (board) {
  const { skill, problems } = buildBoardGuide(pack, markdownIn(join(root, 'skill-board')), markdownIn(join(packDir, 'skill-board')));
  pack.boardGuide = skill;
  skillErrors.push(...problems);
}

const mapSource = readJson<MapManifest>('map/map.json');

// Pictures (theme.art, building views, timeline pictures, the assistant's avatar, the map's flat
// photos) are copied to the static files with a content hash in the name, so a changed picture
// gets a new address.
rmSync(publicDir, { recursive: true, force: true });
mkdirSync(join(publicDir, 'art'), { recursive: true });
writeFileSync(join(publicDir, '_headers'), EVERY_FILE + ART_HEADERS);
const artErrors: string[] = [];
const art: NonNullable<Pack['art']> = {};
for (const { file, where } of [...artReferences(pack), ...flatReferences(mapSource)]) {
  if (art[file]) continue;
  const problem = artPathProblem(file);
  if (problem) {
    artErrors.push(`${where}: "${file}" ${problem}`);
    continue;
  }
  const path = join(packDir, file);
  if (!existsSync(path)) {
    artErrors.push(`${where}: ${file} is missing`);
    continue;
  }
  if (statSync(path).size > ART_MAX_BYTES) {
    artErrors.push(`${where}: ${file} is over ${ART_MAX_BYTES / 1_000_000} MB; make it smaller`);
    continue;
  }
  const bytes = readFileSync(path);
  const size = imageSize(bytes, file);
  if (!size) {
    artErrors.push(`${where}: ${file} isn't a readable ${extension(file).slice(1).toUpperCase()} picture`);
    continue;
  }
  if (extension(file) === '.svg') artErrors.push(...svgProblems(file, bytes.toString('utf8')));
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  const ext = extension(file);
  const stem = basename(file, extname(file)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'art';
  const name = `${stem}-${hash}${ext === '.jpeg' ? '.jpg' : ext}`;
  writeFileSync(join(publicDir, 'art', name), bytes);
  art[file] = { src: `/art/${name}`, ...size };
}
if (Object.keys(art).length) pack.art = art;

// The pack's own fonts, and the stylesheet that names them.
const fontErrors: string[] = [];
const fontFiles = pack.theme.fonts?.files;
if (fontFiles && !fontProblems(fontFiles).length) {
  const dir = join(publicDir, 'fonts');
  mkdirSync(dir);
  const names = new Map<string, string>();
  for (const file of new Set(fontFiles.map((f) => f.file))) {
    const path = join(packDir, file);
    const bytes = existsSync(path) ? readFileSync(path) : undefined;
    const problem = bytes ? fontFileProblem(bytes) : 'is missing';
    if (!bytes || problem) fontErrors.push(`theme.fonts.files: ${file} ${problem}`);
    else {
      const name = `${basename(file, '.woff2').toLowerCase()}-${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}.woff2`;
      writeFileSync(join(dir, name), bytes);
      names.set(file, name);
    }
  }
  const css = fontCss(fontFiles, (file) => names.get(file) ?? '');
  pack.fonts = { css: `fonts-${createHash('sha256').update(css).digest('hex').slice(0, 10)}.css` };
  writeFileSync(join(dir, pack.fonts.css), css);
  appendFileSync(join(publicDir, '_headers'), scriptHeaders('fonts'));
}

// The 3D map (map/map.json), after the pictures: its files go beside them, under /map/.
const mapErrors: string[] = [];
if (mapSource) {
  const mapDir = join(packDir, 'map');
  const built = buildMap(mapSource, pack, (file) => (existsSync(join(mapDir, file)) ? readFileSync(join(mapDir, file)) : undefined));
  mapErrors.push(...built.errors);
  if (built.map) {
    mkdirSync(join(publicDir, 'map', 'files'), { recursive: true });
    for (const [name, bytes] of built.output) writeFileSync(join(publicDir, 'map', 'files', name), bytes);
    pack.map = { ...built.map, viewer: bundleViewer(Boolean(mapSource.flat)) };
    appendFileSync(join(publicDir, '_headers'), MAP_HEADERS);
  }
}

// The board room's reader takes the text out of a PDF in the browser (reader/).
if (pack.board) {
  pack.reader = bundleReader();
  appendFileSync(join(publicDir, '_headers'), scriptHeaders('reader'));
}

// The editor for the staff desk's formatted text (editor/, docs/editor.md), the Copy button beside a field
// (copy/), and the helper's answer on the Ask page (answer/, docs/ask.md).
pack.editor = bundleScript('editor', EDITOR_CREDIT);
pack.copy = bundleScript('copy');
pack.answer = bundleScript('answer');

/** The script in one of the repo's folders, with its styles in it and a content hash in its name. */
function bundleScript(folder: string, credit = ''): { js: string } {
  const dir = join(publicDir, folder);
  mkdirSync(dir, { recursive: true });
  const { outputFiles } = buildSync({ entryPoints: [join(root, folder, 'main.js')], bundle: true, minify: true, format: 'esm', target: 'es2022', loader: { '.css': 'text' }, banner: { js: credit }, write: false });
  const js = `${folder}-${createHash('sha256').update(outputFiles[0].contents).digest('hex').slice(0, 10)}.js`;
  writeFileSync(join(dir, js), outputFiles[0].contents);
  appendFileSync(join(publicDir, '_headers'), scriptHeaders(folder));
  return { js };
}

/** The reader's script, and pdf.js's own worker file beside it, each with a content hash in its name. */
function bundleReader(): { js: string; worker: string } {
  const dir = join(publicDir, 'reader');
  mkdirSync(dir, { recursive: true });
  const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  const { outputFiles } = buildSync({ entryPoints: [join(root, 'reader', 'main.js')], bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'inline', write: false });
  const js = `reader-${hash(outputFiles[0].contents)}.js`;
  writeFileSync(join(dir, js), outputFiles[0].contents);
  const from = join(root, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs');
  // Named .js so every host serves it as a script.
  const worker = `pdf-worker-${hash(readFileSync(from))}.js`;
  copyFileSync(from, join(dir, worker));
  return { js, worker };
}

/** The map's script and styles, and the script for marking a spot, each as one file with a content hash in its name. */
function bundleViewer(spot: boolean): { js: string; css: string; spot?: string } {
  const dir = join(publicDir, 'map', 'viewer');
  mkdirSync(dir, { recursive: true });
  const bundle = (entry: string, ext: 'js' | 'css', stem = 'viewer'): string => {
    const { outputFiles } = buildSync({ entryPoints: [join(root, 'viewer', entry)], bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'inline', write: false });
    const bytes = outputFiles[0].contents;
    const name = `${stem}-${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}.${ext}`;
    writeFileSync(join(dir, name), bytes);
    return name;
  };
  return { js: bundle('main.js', 'js'), css: bundle('viewer.css', 'css'), ...(spot ? { spot: bundle('spot.js', 'js', 'spot') } : {}) };
}

const errors = [...lawErrors, ...artErrors, ...fontErrors, ...mapErrors, ...validatePack(pack), ...skillErrors, ...formErrors, ...recordsErrors, ...libraryErrors];
if (errors.length) {
  console.error(`The pack in ${packDir} has ${errors.length} problem(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(pack, null, 2));
console.log(`Built the "${community.shortName}" pack: ${pack.maintenance?.parts.length ?? 0} house parts, ${Object.keys(art).length} picture(s), ${pack.map ? `a map with ${pack.map.manifest.layers.length} layers, ` : ''}${Object.keys(pages).length} page(s), ${pack.library?.documents ?? 0} library document(s), ${pack.forms?.length ?? 0} form(s), law pack ${law?.id ?? 'none'}.`);
