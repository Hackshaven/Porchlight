// Keeps a community pack's library in step with the PDFs it was made from, in Google Drive.
//
//   PACK_DIR=../my-settings/pack node scripts/sync-library.ts check --work /tmp/library
//     downloads every original whose source.url is a Drive link and compares its sha256 with the
//     one in library.json. Needs no other tools. Changes nothing in the pack.
//
//   PACK_DIR=../my-settings/pack node scripts/sync-library.ts apply --work /tmp/library
//     makes the text of each original that changed, looks it over, and writes the text and the
//     new sha256 into the pack. Needs poppler-utils, and tesseract-ocr for scans.
//     --accept <id>   use this document's new text even if it looks wrong (after a person read it)
//
// It is all or nothing: if an original can't be downloaded or a new text looks wrong, nothing is
// written, so the library people read stays as it was until a person has looked. The folder in
// library.json is read too, but a new or missing file only makes a notice.
//
// <work>/notices.json holds what a person should know, as [{ title, body }]. A notice about a
// version always has the same title, so a job can post each one once. Under GitHub Actions the
// outputs are changed and failed (from check), and ready (from apply). docs/library.md has the whole story.

import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { LibraryEntry, LibraryManifest } from '../src/types.ts';
import { validateLibrary } from '../src/validate.ts';

const LARGEST = 60_000_000;
/** A new version shares at least this much of its vocabulary with the old one. Different documents share less. */
const SAME_DOCUMENT = 0.5;
/** In readable text, at least this share of the words are ones the library has seen before. */
const READABLE = 0.75;
/** A page with fewer words than this, or a smaller share of known ones, may be a picture or scrambled. */
const PAGE_WORDS = 10;
const PAGE_READABLE = 0.5;
/** A page of a scan counts as unchanged when this much of its vocabulary is the same: two readings of one page differ a little. */
const SAME_SCAN = 0.9;

export interface Original {
  id: string;
  title: string;
  status: 'same' | 'changed' | 'failed';
  sha256?: string;
  problem?: string;
}

export interface FolderFile {
  id: string;
  name: string;
}

export interface Plan {
  originals: Original[];
  folder: { added: FolderFile[]; missing: string[]; problem?: string } | null;
}

export interface Notice {
  title: string;
  body: string;
}

/** The file id in a Drive link such as https://drive.google.com/file/d/<id>/view. */
export function driveFile(url: string | undefined): string | null {
  return /^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]{10,})/.exec(url || '')?.[1] ?? null;
}

export function driveFolder(url: string | undefined): string | null {
  return /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,})/.exec(url || '')?.[1] ?? null;
}

const downloadUrl = (id: string) => `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
const listUrl = (id: string) => `https://drive.google.com/embeddedfolderview?id=${id}#list`;

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Tries three times: Drive now and then refuses a request that works a moment later. */
async function read(url: string, fetcher: typeof fetch, wait: (ms: number) => Promise<void>): Promise<Response> {
  let last = '';
  for (const delay of [0, 3000, 12_000]) {
    if (delay) await wait(delay);
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(60_000) });
      if (res.ok) return res;
      last = `Drive answered ${res.status}`;
      if (res.status === 404 || res.status === 401 || res.status === 403) break;
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(last);
}

async function download(id: string, fetcher: typeof fetch, wait: (ms: number) => Promise<void>): Promise<Uint8Array> {
  const bytes = new Uint8Array(await (await read(downloadUrl(id), fetcher, wait)).arrayBuffer());
  if (bytes.length > LARGEST) throw new Error('the file is larger than 60 MB');
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new Error("Drive sent a page instead of a PDF, so the file may not be shared with everyone who has the link");
  return bytes;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, dec, hex, name) => (dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : (ENTITIES[name.toLowerCase()] ?? whole)))
    .replace(/\s+/g, ' ')
    .trim();

/** The files in Drive's plain list of a shared folder. */
export function readFolder(html: string): FolderFile[] {
  return html
    .split(/<div[^>]*\bid="entry-/)
    .slice(1)
    .flatMap((entry) => {
      const id = /^([\w-]{10,})"/.exec(entry)?.[1];
      const name = /class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/.exec(entry)?.[1];
      return id && name ? [{ id, name: plain(name) }] : [];
    });
}

/** Downloads every original and says which ones changed. `keep` gets the bytes of those that did. */
export async function checkOriginals(manifest: LibraryManifest, keep: (id: string, pdf: Uint8Array) => void, fetcher: typeof fetch = fetch, wait = pause): Promise<Plan> {
  const originals: Original[] = [];
  const known = new Map<string, LibraryEntry>();
  for (const doc of manifest.documents) {
    const file = driveFile(doc.source?.url);
    if (!file || !isPaged(doc)) continue;
    known.set(file, doc);
    try {
      const pdf = await download(file, fetcher, wait);
      const sha256 = createHash('sha256').update(pdf).digest('hex');
      const status = sha256 === doc.source!.sha256 ? 'same' : 'changed';
      if (status === 'changed') keep(doc.id, pdf);
      originals.push({ id: doc.id, title: doc.title, status, sha256 });
    } catch (err) {
      originals.push({ id: doc.id, title: doc.title, status: 'failed', problem: err instanceof Error ? err.message : String(err) });
    }
  }
  const folder = driveFolder(manifest.folder?.url);
  if (!folder) return { originals, folder: null };
  try {
    const files = readFolder(await (await read(listUrl(folder), fetcher, wait)).text());
    if (!files.length) throw new Error('the list of files came back empty');
    const ignore = new Set(manifest.folder!.ignore || []);
    return {
      originals,
      folder: {
        added: files.filter((f) => /\.pdf$/i.test(f.name) && !known.has(f.id) && !ignore.has(f.id)),
        missing: [...known].filter(([id]) => !files.some((f) => f.id === id)).map(([, doc]) => doc.title),
      },
    };
  } catch (err) {
    return { originals, folder: { added: [], missing: [], problem: err instanceof Error ? err.message : String(err) } };
  }
}

/** True for a document whose text is one page per form feed, made from a PDF. */
const isPaged = (doc: LibraryEntry) => doc.textFrom === 'pdf-text' || doc.textFrom === 'ocr';

const wordsOf = (text: string) => (text.toLowerCase().match(/\p{L}{4,}/gu) || []) as string[];
/** One string per page. Only the last form feed is dropped, so an empty last page still counts. */
const pagesOf = (text: string) => text.replace(/\f[^\S\f]*$/, '').split('\f');

/** The share of two texts' distinct words that both have. */
function overlap(a: string, b: string): number {
  const [x, y] = [new Set(wordsOf(a)), new Set(wordsOf(b))];
  if (!x.size && !y.size) return 1;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

const knownWords = (text: string, seen: Set<string>) => wordsOf(text).filter((w) => seen.has(w)).length;

/** True when the text reads as words the library knows, not as the scrambled text some PDFs carry. */
function readable(text: string, seen: Set<string>): boolean {
  const words = wordsOf(text).length;
  return words >= PAGE_WORDS * pagesOf(text).length && knownWords(text, seen) / words >= READABLE;
}

/** The pages with almost no text, or scrambled text. A scanned page in a PDF that has text on the others is one. */
export function weakPages(text: string, library: string | Set<string>): number[] {
  const seen = typeof library === 'string' ? new Set(wordsOf(library)) : library;
  return pagesOf(text).flatMap((page, i) => {
    const words = wordsOf(page).length;
    return words >= PAGE_WORDS && knownWords(page, seen) / words >= PAGE_READABLE ? [] : [i + 1];
  });
}

/** Why a person should look at a new version before it goes live. Empty when nothing looks wrong. */
export function doubts(doc: LibraryEntry, before: string, after: string, library: string): string[] {
  const found: string[] = [];
  const [was, now] = [pagesOf(before).length, pagesOf(after).length];
  const seen = new Set(wordsOf(library));
  const weak = weakPages(after, seen);
  if (!readable(after, seen)) found.push("Its text came out scrambled or nearly empty.");
  // A blank page or a drawing is fine if the old version had one too.
  else if (weak.length > weakPages(before, seen).length) found.push(`Some pages came out scrambled or nearly empty: ${weak.join(', ')}. They may be blank pages or drawings.`);
  if (overlap(before, after) < SAME_DOCUMENT) found.push("It shares few words with the version on the site, so it may be a different document.");
  else if (wordsOf(after).length < wordsOf(before).length / 2) found.push('It is less than half as long as the version on the site.');
  if (doc.parts?.length && was !== now) found.push(`It has ${now} pages and the version on the site has ${was}, so the page ranges under "parts" in library.json need to be set again.`);
  return found;
}

/** The pages of the new version that aren't on any page of the old one. */
export function changedPages(doc: Pick<LibraryEntry, 'textFrom'>, before: string, after: string): number[] {
  const tidy = (page: string) => page.replace(/\s+/g, ' ').trim();
  const old = pagesOf(before).map(tidy);
  const same = new Set(old);
  return pagesOf(after).flatMap((raw, i) => {
    const page = tidy(raw);
    return same.has(page) || (doc.textFrom === 'ocr' && old.some((o) => overlap(o, page) >= SAME_SCAN)) ? [] : [i + 1];
  });
}

const run = promisify(execFile);

/** One page per form feed, from the PDF's own text or by reading a picture of each page (or only of the pages in `only`). */
async function textOf(pdf: string, how: 'pdf-text' | 'ocr', only?: number[]): Promise<string> {
  if (how === 'pdf-text') return (await run('pdftotext', ['-enc', 'UTF-8', pdf, '-'], { maxBuffer: LARGEST })).stdout;
  const count = Number(/^Pages:\s+(\d+)/m.exec(execFileSync('pdfinfo', [pdf], { encoding: 'utf8' }))?.[1] || 0);
  const dir = mkdtempSync(join(tmpdir(), 'pages-'));
  const pages: string[] = Array(count).fill('');
  const todo = pages.map((_, i) => i).filter((i) => !only || only.includes(i + 1));
  const worker = async () => {
    for (let i = todo.shift(); i !== undefined; i = todo.shift()) {
      const at = join(dir, `p${i + 1}`);
      await run('pdftoppm', ['-r', '250', '-gray', '-f', String(i + 1), '-l', String(i + 1), '-singlefile', '-png', pdf, at]);
      pages[i] = (await run('tesseract', [`${at}.png`, '-', '--psm', '3', '-l', 'eng'], { env: { ...process.env, OMP_THREAD_LIMIT: '1' }, maxBuffer: LARGEST })).stdout.replace(/\f/g, '');
      rmSync(`${at}.png`);
    }
  };
  try {
    await Promise.all(Array.from({ length: availableParallelism() }, worker));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return pages.map((p) => `${p}\f`).join('');
}

/** `only`: the page numbers to read. The others come back empty. */
export type MakeText = (doc: LibraryEntry, how: 'pdf-text' | 'ocr', only?: number[]) => Promise<string>;

/** Reads the weak pages of a PDF's own text as pictures, and keeps the reading where it found more words. */
async function readPictures(doc: LibraryEntry, text: string, seen: Set<string>, make: MakeText): Promise<{ text: string; read: number[] }> {
  const weak = weakPages(text, seen);
  if (!weak.length) return { text, read: [] };
  const pictures = pagesOf(await make(doc, 'ocr', weak));
  const pages = pagesOf(text);
  const read = weak.filter((n) => knownWords(pictures[n - 1] || '', seen) > knownWords(pages[n - 1], seen));
  for (const n of read) pages[n - 1] = pictures[n - 1];
  return { text: read.length ? pages.map((p) => `${p}\f`).join('') : text, read };
}

export interface Applied {
  /** False when something needs a person first, so nothing may be written. */
  ready: boolean;
  /** The new text of each document that changed. */
  texts: Map<string, string>;
  /** library.json with the new sha256 of each document that changed. */
  manifest: LibraryManifest;
  notices: Notice[];
}

const list = (items: string[]) => items.map((i) => `- ${i}`).join('\n');
const code = (sha: string | undefined) => (sha || '').slice(0, 8);

/** Makes and looks over the new texts. Writes nothing: the caller does, and only when `ready`. */
export async function applyChanges(plan: Plan, manifest: LibraryManifest, current: (doc: LibraryEntry) => string, make: MakeText, accept: string[] = []): Promise<Applied> {
  const next = structuredClone(manifest);
  const library = manifest.documents.map(current).join('\n');
  const seen = new Set(wordsOf(library));
  const texts = new Map<string, string>();
  const updated: Notice[] = [];
  const held: Notice[] = [];
  const failed = plan.originals.filter((o) => o.status === 'failed').map((o) => `**${o.title}**: ${o.problem}.`);

  for (const original of plan.originals.filter((o) => o.status === 'changed')) {
    const doc = next.documents.find((d) => d.id === original.id)!;
    const before = current(doc);
    let after: string;
    let read: number[] = [];
    try {
      after = doc.textFrom === 'ocr' ? '' : await make(doc, 'pdf-text');
      if (doc.textFrom === 'ocr' || !readable(after, seen)) {
        after = await make(doc, 'ocr');
        doc.textFrom = 'ocr';
      } else ({ text: after, read } = await readPictures(doc, after, seen, make));
    } catch (err) {
      failed.push(`**${doc.title}**: its text couldn't be made (${(err instanceof Error ? err.message : String(err)).split('\n')[0]}).`);
      continue;
    }
    const link = `[${doc.title}](${doc.source!.url})`;
    const reasons = accept.includes(doc.id) ? [] : doubts(doc, before, after, library);
    if (reasons.length) {
      held.push({
        title: `Look at a document before it goes on the site: ${doc.title} (${code(original.sha256)})`,
        body: `${link} was replaced in Drive, and the new version looks wrong:\n\n${list(reasons)}\n\nThe site still shows the old version of every document, and no other document updates until this is settled.\n\nIf the file is a mistake, restore the old one in Drive (right-click the file, then **Manage versions**). If it is right, run \`scripts/sync-library.ts check\` and then \`apply --accept ${doc.id}\`, read a few pages of the new text, and commit it.`,
      });
      continue;
    }
    doc.source!.sha256 = original.sha256;
    texts.set(doc.id, after);
    const pages = changedPages(doc, before, after);
    const [was, now] = [pagesOf(before).length, pagesOf(after).length];
    const facts = [
      pages.length ? `Pages with new or changed text: ${pages.slice(0, 40).join(', ')}${pages.length > 40 ? ` and ${pages.length - 40} more` : ''}.` : doc.textFrom === 'ocr' ? 'No page changed much. It is a scan, so a small change, such as a number, may not show here.' : 'The words are the same on every page.',
      ...(was === now ? [] : [`It went from ${was} to ${now} pages, so links to its pages may be off.`]),
      ...(doc.textFrom === 'ocr' ? ['Its text was read by machine from a scan. Please compare a few pages with the original.'] : []),
      ...(read.length ? [`Pages read by machine from a picture, because they have little or no text of their own: ${read.join(', ')}. Please compare them with the original.`] : []),
    ];
    updated.push({
      title: `Updated document: ${doc.title} (${code(original.sha256)})`,
      body: `${link} was replaced in Drive. The site's Documents page and its helper now use the new version.\n\n${list(facts)}\n\nPlease check anything that quotes this document. The published answers, "Who fixes this?" and the forms don't change by themselves.`,
    });
  }

  const notices: Notice[] = [];
  if (failed.length) {
    notices.push({
      title: "The documents check couldn't read every original",
      body: `The site still shows the last good version of every document.\n\n${list(failed)}\n\nThe next check tries again. If this keeps happening, make sure each file is still shared with anyone who has the link.`,
    });
  }
  notices.push(...held);
  const ready = !failed.length && !held.length;
  if (ready) notices.push(...updated);
  for (const f of plan.folder?.added || []) {
    notices.push({
      title: `New file in the public folder: ${f.name}`,
      body: `[${f.name}](https://drive.google.com/file/d/${f.id}/view) is in the public folder, but the site doesn't show it. If it belongs on the Documents page, add it to library.json. If it replaces a document that is already there, use its link for that document. If neither, add its id, \`${f.id}\`, to \`folder.ignore\`.`,
    });
  }
  for (const title of plan.folder?.missing || []) {
    notices.push({
      title: `No longer in the public folder: ${title}`,
      body: `The site still shows ${title}, but its original isn't in the public folder any more. If it was withdrawn, take it out of library.json. If it was moved by mistake, move it back.`,
    });
  }
  if (plan.folder?.problem) {
    notices.push({ title: "The documents check couldn't list the public folder", body: `Documents that are already on the site still update. New files aren't noticed until this works again. What went wrong: ${plan.folder.problem}.` });
  }
  return { ready, texts, manifest: next, notices };
}

function output(values: Record<string, string | number | boolean>): void {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(''));
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const after = (flag: string) => args.flatMap((a, i) => (a === flag && args[i + 1] ? [args[i + 1]] : []));
  const work = resolve(after('--work')[0] || join(tmpdir(), 'library-sync'));
  if (!process.env.PACK_DIR || !['check', 'apply'].includes(command)) {
    console.error('Usage: PACK_DIR=<pack folder> node scripts/sync-library.ts check|apply [--work <folder>] [--accept <document id>]');
    process.exit(1);
  }
  const packDir = resolve(process.env.PACK_DIR);
  const manifestPath = join(packDir, 'library.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as LibraryManifest;
  const errors = validateLibrary(manifest, (f) => existsSync(join(packDir, f)));
  if (errors.length) throw new Error(`library.json has problems:\n${list(errors)}`);
  const planPath = join(work, 'plan.json');

  if (command === 'check') {
    mkdirSync(work, { recursive: true });
    for (const f of readdirSync(work)) if (/\.pdf$|^(plan|notices)\.json$/.test(f)) rmSync(join(work, f));
    const plan = await checkOriginals(manifest, (id, pdf) => writeFileSync(join(work, `${id}.pdf`), pdf));
    writeFileSync(planPath, JSON.stringify(plan, null, 2));
    for (const o of plan.originals) console.log(`${o.status.padEnd(8)}${o.id}  ${o.sha256 || o.problem}`);
    if (!plan.originals.length) console.log('No document in library.json has a Google Drive original.');
    if (plan.folder) console.log(plan.folder.problem ? `Folder: ${plan.folder.problem}` : `Folder: ${plan.folder.added.length} new, ${plan.folder.missing.length} missing`);
    const count = (s: Original['status']) => plan.originals.filter((o) => o.status === s).length;
    output({ changed: count('changed'), failed: count('failed') });
    return;
  }

  const plan = JSON.parse(readFileSync(planPath, 'utf8')) as Plan;
  const result = await applyChanges(plan, manifest, (d) => readFileSync(join(packDir, d.file), 'utf8'), (d, how, only) => textOf(join(work, `${d.id}.pdf`), how, only), after('--accept'));
  if (result.ready && result.texts.size) {
    for (const [id, text] of result.texts) writeFileSync(join(packDir, manifest.documents.find((d) => d.id === id)!.file), text);
    writeFileSync(manifestPath, `${JSON.stringify(result.manifest, null, 2)}\n`);
  }
  writeFileSync(join(work, 'notices.json'), JSON.stringify(result.notices, null, 2));
  console.log(result.ready ? `${result.texts.size} document(s) updated.` : 'Nothing was updated: a person needs to look first.');
  for (const n of result.notices) console.log(`  ${n.title}`);
  output({ ready: result.ready });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
