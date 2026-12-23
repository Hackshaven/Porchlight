import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { handle } from '../src/index.ts';
import { librarySql, loadDocument } from '../src/library-text.ts';
import { validateLibrary } from '../src/validate.ts';
import type { LibraryEntry, LibraryManifest, Pack } from '../src/types.ts';
import { applyChanges, changedPages, checkOriginals, doubts, driveFile, driveFolder, readFolder, weakPages, type Plan } from '../scripts/sync-library.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const demo = new URL('../packs/demo/', import.meta.url);
const rules = readFileSync(new URL('library/rules.txt', demo), 'utf8');
const declaration = readFileSync(new URL('library/declaration.txt', demo), 'utf8');

const RULES_ID = 'made-up-rules-file';
const DECLARATION_ID = 'made-up-declaration-file';
const drive = (id: string) => `https://drive.google.com/file/d/${id}/view`;
const pdf = (text: string) => `%PDF-1.7\n${text}`;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const entry = (id: string, file: string, over: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id, title: id === 'rules' ? 'Rules' : 'Declaration', kind: 'governing', file: `library/${id}.txt`, textFrom: 'pdf-text', source: { url: drive(file), sha256: sha(pdf(id)) }, ...over,
});
const manifest = (over: Partial<LibraryManifest> = {}): LibraryManifest => ({
  documents: [entry('rules', RULES_ID), entry('declaration', DECLARATION_ID)],
  folder: { url: 'https://drive.google.com/drive/folders/made-up-folder' },
  ...over,
});
const current = (doc: LibraryEntry) => (doc.id === 'rules' ? rules : declaration);

const listing = (files: Array<[string, string]>) =>
  `<html><div class="flip-entries">${files
    .map(([id, name]) => `<div class="flip-entry" id="entry-${id}" tabindex="0" role="link"><div class="flip-entry-info"><a href="${drive(id)}"><div class="flip-entry-visual"></div><div class="flip-entry-title">${name}</div></a></div></div>`)
    .join('')}</div></html>`;
const everything: Array<[string, string]> = [[RULES_ID, 'Rules.pdf'], [DECLARATION_ID, 'Declaration.pdf'], ['made-up-questions', 'Questions &amp; answers']];

/** Drive, with these files in it. A number is an error status. */
function fakeDrive(files: Record<string, string | number>, folder: string | number = listing(everything)) {
  const asked: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    asked.push(url.href);
    const found = url.pathname === '/embeddedfolderview' ? folder : (files[url.searchParams.get('id')!] ?? 404);
    return typeof found === 'number' ? new Response('no', { status: found }) : new Response(found);
  }) as typeof fetch;
  return { fetcher, asked };
}
const check = (m: LibraryManifest, d: ReturnType<typeof fakeDrive>, kept: string[] = []) => checkOriginals(m, (id) => kept.push(id), d.fetcher, async () => {});

test('Drive links give their file or folder id, and other addresses none', () => {
  assert.equal(driveFile(drive(RULES_ID)), RULES_ID);
  assert.equal(driveFile(`https://drive.google.com/open?id=${RULES_ID}`), RULES_ID);
  assert.equal(driveFile('https://example.org/file/d/made-up-rules-file/view'), null);
  assert.equal(driveFile(undefined), null);
  assert.equal(driveFolder('https://drive.google.com/drive/folders/made-up-folder?usp=sharing'), 'made-up-folder');
  assert.deepEqual(readFolder(listing(everything)).at(-1), { id: 'made-up-questions', name: 'Questions & answers' });
});

test('an original that is the same is left alone; a replaced one is kept for making its text', async () => {
  const kept: string[] = [];
  const plan = await check(manifest(), fakeDrive({ [RULES_ID]: pdf('rules, new'), [DECLARATION_ID]: pdf('declaration') }), kept);
  assert.deepEqual(plan.originals.map((o) => [o.id, o.status]), [['rules', 'changed'], ['declaration', 'same']]);
  assert.equal(plan.originals[0].sha256, sha(pdf('rules, new')));
  assert.deepEqual(kept, ['rules']);
  assert.deepEqual(plan.folder, { added: [], missing: [] });
});

test('only documents made from a PDF in Drive are checked', async () => {
  const d = fakeDrive({});
  const plan = await check({ documents: [entry('rules', RULES_ID, { textFrom: 'typed' }), entry('declaration', DECLARATION_ID, { source: { url: 'https://example.org/declaration.pdf' } })] }, d);
  assert.deepEqual(plan, { originals: [], folder: null });
  assert.deepEqual(d.asked, []);
});

test('a page instead of a PDF, or an error, is a failure and never a change', async () => {
  const plan = await check(manifest(), fakeDrive({ [RULES_ID]: '<html>Sign in</html>', [DECLARATION_ID]: 500 }));
  assert.deepEqual(plan.originals.map((o) => o.status), ['failed', 'failed']);
  assert.match(plan.originals[0].problem!, /may not be shared/);
  const result = await applyChanges(plan, manifest(), current, async () => assert.fail('nothing to make'));
  assert.equal(result.ready, false);
  assert.match(result.notices[0].title, /couldn't read every original/);
});

test('Drive is asked again when it is busy, but not when the file is gone', async () => {
  const busy = fakeDrive({ [RULES_ID]: 503, [DECLARATION_ID]: 404 });
  await check(manifest({ folder: undefined }), busy);
  assert.equal(busy.asked.filter((u) => u.includes(RULES_ID)).length, 3);
  assert.equal(busy.asked.filter((u) => u.includes(DECLARATION_ID)).length, 1);
});

test('new and missing PDFs in the folder are noticed, never added', async () => {
  const files = { [RULES_ID]: pdf('rules'), [DECLARATION_ID]: pdf('declaration') };
  const folder = listing([[RULES_ID, 'Rules.pdf'], ['made-up-new-file', 'Pool rules.pdf'], ['made-up-ignored', 'Flyer.pdf'], ['made-up-doc-file', 'Notes']]);
  const m = manifest({ folder: { ...manifest().folder!, ignore: ['made-up-ignored'] } });
  const plan = await check(m, fakeDrive(files, folder));
  assert.deepEqual(plan.folder, { added: [{ id: 'made-up-new-file', name: 'Pool rules.pdf' }], missing: ['Declaration'] });
  const result = await applyChanges(plan, m, current, async () => assert.fail('nothing to make'));
  assert.equal(result.ready, true, 'the documents on the site are still good');
  assert.equal(result.texts.size, 0);
  assert.deepEqual(result.notices.map((n) => n.title), ['New file in the public folder: Pool rules.pdf', 'No longer in the public folder: Declaration']);
  const unlisted = await check(m, fakeDrive(files, 500));
  assert.match((await applyChanges(unlisted, m, current, async () => '')).notices[0].title, /couldn't list the public folder/);
});

const changed = (...ids: string[]): Plan => ({
  originals: manifest().documents.map((d) => ({ id: d.id, title: d.title, status: ids.includes(d.id) ? 'changed' : 'same', sha256: sha(ids.includes(d.id) ? `new ${d.id}` : pdf(d.id)) })),
  folder: null,
});
const amended = `${rules}\nPool Hours. The pool closes at nine in the evening during the summer months.\n`;

test('a new version goes in with its checksum, and the notice names the pages that changed', async () => {
  const made: string[] = [];
  const result = await applyChanges(changed('rules'), manifest(), current, async (doc, how) => (made.push(`${doc.id} ${how}`), amended));
  assert.equal(result.ready, true);
  assert.deepEqual(made, ['rules pdf-text']);
  assert.equal(result.texts.get('rules'), amended);
  assert.equal(result.manifest.documents[0].source!.sha256, sha('new rules'));
  assert.deepEqual(result.manifest.documents[1], manifest().documents[1]);
  assert.equal(result.notices.length, 1);
  assert.equal(result.notices[0].title, `Updated document: Rules (${sha('new rules').slice(0, 8)})`);
  assert.match(result.notices[0].body, new RegExp(`Pages with new or changed text: ${rules.replace(/\f\s*$/, '').split('\f').length}\\.`));
});

test("a PDF whose own text is scrambled is read as pictures, and the page says so from then on", async () => {
  const result = await applyChanges(changed('rules'), manifest(), current, async (_doc, how) => (how === 'ocr' ? amended : rules.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97))));
  assert.equal(result.ready, true);
  assert.equal(result.manifest.documents[0].textFrom, 'ocr');
  assert.match(result.notices[0].body, /read by machine/);
});

test('a scanned page inside a PDF that has text on the others is read as a picture', async () => {
  const signed = 'Signed copy. The Board sets rules for every owner, and the Association shall repair and repaint the siding, trim and front doors of every rowhome building.';
  const last = rules.split('\f').length + 1;
  const made: Array<[string, number[] | undefined]> = [];
  const make = (picture: string) => async (_doc: LibraryEntry, how: string, only?: number[]) => {
    made.push([how, only]);
    return how === 'ocr' ? `${'\f'.repeat(last - 1)}${picture}\f` : `${amended}\f\f`;
  };
  const result = await applyChanges(changed('rules'), manifest(), current, make(signed));
  assert.deepEqual(made, [['pdf-text', undefined], ['ocr', [last]]], 'only the page without text');
  assert.equal(result.ready, true);
  assert.match(result.texts.get('rules')!, /Signed copy\. The Board sets rules/);
  assert.match(result.texts.get('rules')!, /pool closes at nine/, 'the other pages keep their own text');
  assert.equal(result.manifest.documents[0].textFrom, 'pdf-text');
  assert.match(result.notices[0].body, new RegExp(`from a picture, because they have little or no text of their own: ${last}\\.`));

  // Nothing could be read on it: a person looks before the old text goes.
  const held = await applyChanges(changed('rules'), manifest(), current, make(''));
  assert.equal(held.ready, false);
  assert.equal(held.manifest.documents[0].source!.sha256, sha(pdf('rules')), 'so the next check tries again');
  assert.match(held.notices[0].body, new RegExp(`scrambled or nearly empty: ${last}\\.`));
  assert.equal((await applyChanges(changed('rules'), manifest(), current, make(''), ['rules'])).ready, true);
});

test('one version that looks wrong holds back every change, until a person accepts it', async () => {
  const make = async (doc: LibraryEntry) => (doc.id === 'rules' ? amended : rules);
  const plan = changed('rules', 'declaration');
  const held = await applyChanges(plan, manifest(), current, make);
  assert.equal(held.ready, false);
  assert.deepEqual(held.notices.map((n) => n.title), [`Look at a document before it goes on the site: Declaration (${sha('new declaration').slice(0, 8)})`], 'nothing says a document was updated');
  assert.match(held.notices[0].body, /may be a different document/);
  const accepted = await applyChanges(plan, manifest(), current, make, ['declaration']);
  assert.equal(accepted.ready, true);
  assert.equal(accepted.texts.size, 2);
});

test('a tool that fails is a failure, not an empty document', async () => {
  const result = await applyChanges(changed('rules'), manifest(), current, async () => {
    throw new Error('pdftotext: not found\nmore');
  });
  assert.equal(result.ready, false);
  assert.match(result.notices[0].body, /couldn't be made \(pdftotext: not found\)/);
});

test('what makes a version look wrong', () => {
  const doc = entry('rules', RULES_ID);
  const library = `${rules}\n${declaration}`;
  assert.deepEqual(doubts(doc, rules, rules, library), []);
  assert.match(doubts(doc, rules, '\f\f', library).join(' '), /scrambled or nearly empty/);
  assert.deepEqual(weakPages(`${rules}\f\f`, library), [rules.split('\f').length + 1], 'an empty last page counts');
  assert.deepEqual(doubts(doc, `${rules}\f\f`, `${amended}\f\f`, library), [], 'a page that was blank before may stay blank');
  assert.match(doubts({ ...doc, parts: [{ from: 1, to: 1, label: 'All of it' }] }, rules, `${rules}\f${rules}`, library).join(' '), /page ranges/);
  assert.deepEqual(changedPages(doc, 'one page\fanother page\f', 'one  page\fa new page\fanother page\f'), [2]);
  const scan = 'the association paints siding every eight years and repairs fences along shared paths after storms';
  assert.deepEqual(changedPages({ textFrom: 'ocr' }, scan, scan.replace('eight', 'e1ght')), [], 'two readings of a scan differ a little');
});

test('library.json: the checksum and the folder are checked', () => {
  const ok = (m: unknown) => validateLibrary(m as LibraryManifest, () => true);
  assert.deepEqual(ok(manifest()), []);
  assert.match(ok(manifest({ documents: [entry('rules', RULES_ID, { source: { sha256: 'abc' } })] })).join(' '), /sha256/);
  assert.match(ok(manifest({ folder: { url: 'https://example.org/folder' } })).join(' '), /folder needs/);
});

test('the Documents page says when the copies were last compared, if a job does that', async () => {
  const db = testDatabase();
  db.exec(librarySql([loadDocument(entry('rules', RULES_ID), rules)], 'test-hash'));
  const page = async () => (await handle(new Request('http://localhost:8787/library'), { DB: db }, pack)).text();
  assert.doesNotMatch(await page(), /last compared/);
  db.exec("INSERT INTO library_meta (key, value) VALUES ('checked', '2027-01-15T02:00:00Z')");
  assert.match(await page(), /last compared on [^<]*Jan 14, 2027/);
});
