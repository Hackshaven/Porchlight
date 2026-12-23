import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { librarySql, loadDocument, passagesFromMarkdown, passagesFromPages } from '../src/library-text.ts';
import { readPage, searchLibrary, searchQuery } from '../src/library.ts';
import { validateLibrary } from '../src/validate.ts';
import type { LibraryEntry, LibraryManifest, Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const demo = new URL('../packs/demo/', import.meta.url);
const origin = 'http://localhost:8787';

/** A database holding the demo pack's library, loaded with the same SQL a deploy runs. */
function demoLibrary(extra: Array<[LibraryEntry, string]> = []) {
  const manifest = JSON.parse(readFileSync(new URL('library.json', demo), 'utf8')) as LibraryManifest;
  const docs = manifest.documents.map((d) => loadDocument(d, readFileSync(new URL(d.file, demo), 'utf8')));
  for (const [entry, text] of extra) docs.push(loadDocument(entry, text));
  const db = testDatabase();
  db.exec(librarySql(docs, 'test-hash'));
  return db;
}

const get = (env: Env, path: string, p: Pack = pack) => handle(new Request(`${origin}${path}`), env, p);

test('page text splits on form feeds, keeps page numbers and finds headings', () => {
  const text = 'Article 2\nMaintenance\n\n2.1 Association Duties. The Association paints the siding of each build-\ning every eight years.\n\fstill about painting, now on page two, with enough words to keep.\n\n2.3 Snow Removal. Paths are cleared after two inches of snow.\n\f';
  const { passages, pages } = passagesFromPages(text);
  assert.equal(pages, 2);
  assert.equal(passages[0].page, 1);
  assert.equal(passages[0].section, '2.1 Association Duties');
  assert.match(passages[0].text, /each building every/);
  assert.equal(passages[1].page, 2);
  assert.equal(passages[1].section, '2.1 Association Duties', 'a heading carries over to the next page');
  assert.equal(passages.at(-1)!.section, '2.3 Snow Removal');
});

test('a heading stops at the page where another document in the file begins', () => {
  const text = '2.3 Snow Removal. Paths are cleared after two inches of snow.\fMore about snow on the paths, cleared by the association.\fExhibit D, a chart about snow on the paths and drives.';
  const { passages } = passagesFromPages(text, [3]);
  assert.deepEqual(passages.map((p) => p.section), ['2.3 Snow Removal', '2.3 Snow Removal', null]);
});

test('headings ignore tables of contents, sentences and stray marks', () => {
  const contents = passagesFromPages('6.3. Party Walls ........ 20\nO.4 Snow Removal. 0.0.0... ccccecccceccccneeceueceeceecuueess\n\nThe snow on the paths is cleared by the association once two inches fall.');
  assert.deepEqual(contents.passages.map((p) => p.text), ['The snow on the paths is cleared by the association once two inches fall.'], 'contents lines, even garbled by OCR, are dropped');
  const text = 'Article 3 ........................ 6\nChapter 14. The Founder also reserves the right to do things.\n4. Cannot exceed eight feet in height. More words to keep this passage.\n\n||| 9876543 |\n';
  const { passages } = passagesFromPages(text);
  assert.ok(passages.every((p) => p.section === null), JSON.stringify(passages));
  assert.ok(!passages.some((p) => p.text.includes('9876543') && p.text.length < 20));
});

test('Markdown is cited by heading', () => {
  const passages = passagesFromMarkdown('# Title\n\n## Trash and recycling\n\nBins go out the **night before**. See [the city](https://example.org).\n\n## Meetings\n\nThe board meets monthly on the second Tuesday.');
  assert.deepEqual(passages.map((p) => [p.page, p.section]), [[null, 'Trash and recycling'], [null, 'Meetings']]);
  assert.match(passages[0].text, /night before\. See the city\./);
});

test('what people type becomes a safe search', () => {
  assert.equal(searchQuery('Who fixes my fence?', 'all'), '"fixes" "fence"');
  assert.equal(searchQuery('"snow removal" paths', 'any'), '"snow removal" OR "paths"');
  assert.equal(searchQuery('fence* OR NEAR(a b) -x "', 'all'), '"fence" "near" "b" "x"');
  assert.equal(searchQuery('the of and?', 'all'), null);
});

test('the loader SQL escapes quotes and the search cites document, page and section', async () => {
  const db = demoLibrary([[{ id: 'odd', title: "Owner's <b>notes</b>", kind: 'other', file: 'x.txt', textFrom: 'typed' }, "It's a fence note with <script>alert(1)</script> inside it, about fences."]]);
  const r = await searchLibrary(db, 'snow removal');
  assert.equal(r.mode, 'all');
  const hit = r.hits[0];
  assert.equal(hit.documentId, 'declaration');
  assert.equal(hit.page, 2);
  assert.equal(hit.section, '2.3 Snow Removal');
  assert.equal(hit.part, 'Maintenance and architectural review');
  assert.match(hit.snippet, /<mark>Snow<\/mark>/);

  const fences = await searchLibrary(db, 'fence');
  assert.ok(fences.hits.some((h) => h.documentId === 'declaration' && h.section === '3.3 Fences'), 'stemming finds "Fences"');
  const odd = fences.hits.find((h) => h.documentId === 'odd')!;
  assert.match(odd.snippet, /&lt;script&gt;/);
  assert.doesNotMatch(odd.snippet, /<script>/);
});

test('when no passage has every word, any word will do', async () => {
  const db = demoLibrary();
  const r = await searchLibrary(db, 'snow boats');
  assert.equal(r.mode, 'any');
  assert.ok(r.hits.length >= 2);
  const none = await searchLibrary(db, 'xylophone');
  assert.equal(none.hits.length, 0);
});

test('search can stay inside one document, and counts each document', async () => {
  const db = demoLibrary();
  const all = await searchLibrary(db, 'board');
  assert.ok(all.counts.length >= 2);
  const scoped = await searchLibrary(db, 'board', { documentId: 'welcome' });
  assert.ok(scoped.hits.length > 0);
  assert.ok(scoped.hits.every((h) => h.documentId === 'welcome' && h.page === null));
});

test('a scan that repeats a copy shows one result with the other pages', async () => {
  const page = 'The Association shall maintain the shared mailbox kiosks and repaint them when the paint fails.';
  const db = demoLibrary([[{ id: 'scan', title: 'Scan', kind: 'other', file: 'scan.txt', textFrom: 'ocr' }, `${page}\f${page.replace('shall', 'sha11')} 9876543\fSomething else about kiosks entirely, with other words.`]]);
  const r = await searchLibrary(db, 'mailbox kiosks', { documentId: 'scan' });
  assert.equal(r.hits.length, 1);
  assert.deepEqual(r.hits[0].alsoPages, [r.hits[0].page === 1 ? 2 : 1]);
});

test('a page reads back in order with the searched words marked', async () => {
  const db = demoLibrary();
  const passages = await readPage(db, 'declaration', 3, 'fences');
  assert.ok(passages.length >= 2);
  assert.ok(passages.some((p) => p.html.includes('<mark>Fences</mark>')));
  assert.ok(passages.some((p) => !p.html.includes('<mark>')));
});

test('library.json problems are listed', () => {
  const errors = validateLibrary(
    {
      documents: [
        { id: 'Bad Id', title: 'x', kind: 'governing', file: 'a.txt', textFrom: 'typed' },
        { id: 'ok', title: '', kind: 'nope' as never, file: '../secret.txt', textFrom: 'ocr' },
        { id: 'md', title: 'FAQ', kind: 'guide', file: 'faq.md', textFrom: 'typed', source: { url: 'http://example.org' }, parts: [{ from: 3, to: 1, label: 'x' }] },
      ],
    },
    (f) => f === 'faq.md',
  );
  assert.ok(errors.some((e) => e.includes('"Bad Id"')));
  assert.ok(errors.some((e) => e.includes('kind "nope"')));
  assert.ok(errors.some((e) => e.includes('inside the pack folder')));
  assert.ok(errors.some((e) => e.includes('needs a title')));
  assert.ok(errors.some((e) => e.includes('textFrom "markdown"')));
  assert.ok(errors.some((e) => e.includes('https')));
  assert.ok(errors.some((e) => e.includes('from <= to')));
  assert.deepEqual(validateLibrary(JSON.parse(readFileSync(new URL('library.json', demo), 'utf8')), () => true), []);
});

test('the Documents page lists documents and searches with citations', async () => {
  const env: Env = { DB: demoLibrary() };
  const list = await (await get(env, '/library')).text();
  assert.match(list, /<a href="\/library" aria-current="page">Documents<\/a>/);
  assert.match(list, /Governing documents/);
  assert.match(list, /href="\/library\/declaration">Declaration of Covenants/);
  assert.match(list, /Open the original/);

  const res = await get(env, '/library?q=snow+removal');
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /role="status">1 passage in 1 document match “snow removal”/);
  assert.match(body, /<a href="\/library\/declaration\/2\?q=snow%20removal">page 2<\/a> · 2\.3 Snow Removal/);
  assert.match(body, /<mark>Snow<\/mark>/);

  const injected = await (await get(env, '/library?q=%3Cscript%3Ex%3C%2Fscript%3E')).text();
  assert.doesNotMatch(injected, /<script>x/);
  assert.match(injected, /&lt;script&gt;x/);

  const scoped = await (await get(env, '/library?q=board&doc=welcome')).text();
  assert.match(scoped, /aria-current="true">Welcome guide for new neighbors \(/);
  assert.match(scoped, /href="\/library\/welcome\?q=board#p\d+">read this part<\/a>/);
});

test('a document page and a page of text', async () => {
  const env: Env = { DB: demoLibrary() };
  const doc = await (await get(env, '/library/declaration')).text();
  assert.match(doc, /Read from page 1/);
  assert.match(doc, /Pages 2–3<\/a>: Maintenance and architectural review/);
  assert.match(doc, /name="doc" value="declaration"/);

  const page = await get(env, '/library/declaration/2?q=snow');
  assert.equal(page.status, 200);
  const text = await page.text();
  assert.match(text, /Declaration of Covenants, page 2/);
  assert.match(text, /rel="prev">Page 1/);
  assert.match(text, /rel="next">Page 3/);
  assert.match(text, /<mark>Snow<\/mark>/);
  assert.match(text, /Open the original and go to page 2/);

  assert.equal((await get(env, '/library/declaration/4')).status, 404);
  assert.equal((await get(env, '/library/declaration/0')).status, 404);
  assert.equal((await get(env, '/library/nope')).status, 404);
  assert.equal((await get(env, '/library/welcome/1')).status, 404);

  const rules = await (await get(env, '/library/rules')).text();
  assert.match(rules, /Before you rely on this/);

  const welcome = await (await get(env, '/library/welcome')).text();
  assert.match(welcome, /Your first week/);
  assert.doesNotMatch(welcome, /Read from page 1/);
});

test('without a library the Documents page and link stay out of the way', async () => {
  const noLibrary = { ...pack, library: undefined };
  const home = await (await get({}, '/', noLibrary)).text();
  assert.doesNotMatch(home, /href="\/library"/);
  assert.equal((await get({}, '/library', noLibrary)).status, 404);
  assert.equal((await get({}, '/library')).status, 404, 'no database yet');
  const empty = await (await get({ DB: testDatabase() }, '/library')).text();
  assert.match(empty, /No documents are loaded yet/);
});
