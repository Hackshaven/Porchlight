import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import type { AiBinding } from '../src/ask.ts';
import { librarySql, loadDocument } from '../src/library-text.ts';
import { validatePack } from '../src/validate.ts';
import type { LibraryManifest, Pack } from '../src/types.ts';
import {
  actOn, addAnswer, addNote, answersMoved, bodyHtml, deskAnswer, deskAnswers, idFor, logOf, openNotes, packAnswers, planImport, publishedAnswers, readAnswerFile, relatedTo, saveVersions, searchAnswers, stem,
  versionOf, writeAnswerFile, type SaveOptions,
} from '../src/answers.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const demo = new URL('../packs/demo/', import.meta.url);
const homes = pack.community.homeTypes;
const origin = 'http://localhost:8787';
const staff = { who: 'manager@example.org', canAct: true };
const file = packAnswers(pack);
const BINS = 'when-can-trash-and-recycling-bins-go-out';
const FENCE = 'can-i-put-up-a-fence-and-how-tall-can-it-be';

const by = (publish = true, rest: Partial<SaveOptions> = {}): SaveOptions => ({ publish, how: 'typed', actor: staff.who, at: '2027-01-05T18:00:00Z', today: '2027-01-05', ...rest });

/** A database where staff have brought the pack's answers in. */
async function filled(library = false) {
  const db = testDatabase();
  if (library) {
    const manifest = JSON.parse(readFileSync(new URL('library.json', demo), 'utf8')) as LibraryManifest;
    db.exec(librarySql(manifest.documents.map((d) => loadDocument(d, readFileSync(new URL(d.file, demo), 'utf8'))), 'test-hash'));
  }
  await saveVersions(db, file.answers.map((a) => ({ ...a, seen: 0 })), by(true, { how: 'file', keepChecked: true }));
  return db;
}

const get = (env: Env, path: string, p = pack) => handle(new Request(origin + path), env, p, undefined, staff);
const post = (env: Env, path: string, fields: Record<string, string | string[]>, who = staff, headers: Record<string, string> = {}) => {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) body.append(k, x);
  return handle(new Request(origin + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin, ...headers }, body: body.toString() }), env, pack, undefined, who);
};
const typed = (over: Record<string, string | string[]> = {}) => ({ question: 'Can I keep bees?', topic: 'Everyday rules', body: 'Two hives, with **approval**.', tags: 'Pets, bees', words: 'beehive; honey', sources: 'Rules 3', check_on: '', action: 'publish', ...over });

test('the file format reads topics, questions, facts and answers', () => {
  const md = `# Our answers

Read *this* first.

## Trash

### When do bins go out?

- Address: bins
- Tags: Trash, rules, trash
- Search words: garbage, wheelie bin
- For: rowhome, Detached house
- Source: [Rules 1](/library/rules/1)
- Source: Board policy
- Checked: 2026-11-04
- Check again: 2027-11-04

After **6 PM**.

- Tags: this one is part of the answer
# Not a title

### Who picks up?
The city.

## Pets
Dogs are welcome.
`;
  const f = readAnswerFile(md, homes);
  assert.deepEqual(f.problems, []);
  assert.equal(f.title, 'Our answers');
  assert.equal(f.intro, 'Read *this* first.');
  assert.deepEqual(f.answers.map((a) => [a.id, a.topic, a.question]), [['bins', 'Trash', 'When do bins go out?'], ['who-picks-up', 'Trash', 'Who picks up?'], ['pets', 'Pets', 'Pets']]);
  const [bins] = f.answers;
  assert.deepEqual(bins.tags, ['Trash', 'rules']);
  assert.deepEqual(bins.words, ['garbage', 'wheelie bin']);
  assert.deepEqual(bins.homes, ['rowhome', 'house']);
  assert.deepEqual(bins.sources, ['[Rules 1](/library/rules/1)', 'Board policy']);
  assert.equal(bins.checkedOn, '2026-11-04');
  assert.equal(bins.checkOn, '2027-11-04');
  assert.equal(bins.body, 'After **6 PM**.\n\n- Tags: this one is part of the answer\n#### Not a title');

  const again = readAnswerFile(writeAnswerFile(f.title, f.intro, f.answers, homes), homes);
  assert.deepEqual(again, f, 'writing it out and reading it back changes nothing');
});

test('an older file, with bold questions under each heading, still reads', () => {
  const f = readAnswerFile('# FAQ\n\n## Contacts\n\n- **Manager:** Sam\n\n## Trash\n\n**When do bins go out?** After 6 PM.\n\nBring them in by 8.\n\n**Who picks up?** The city.', homes);
  assert.deepEqual(f.problems, []);
  assert.deepEqual(f.answers.map((a) => a.question), ['Contacts', 'When do bins go out?', 'Who picks up?']);
  assert.equal(f.answers[1].body, 'After 6 PM.\n\nBring them in by 8.');
});

test("problems in the file are named, and the pack check lists them", () => {
  const f = readAnswerFile('## Trash\n\n### Bins?\n- Address: new\n- For: Castle\n- Checked: last week\n\nYes.\n\n### Cans?\n- Address: cans\n\n### Tins?\n- Address: cans\n\nNo.', homes);
  assert.ok(f.problems.some((p) => p.includes('"new"')));
  assert.ok(f.problems.some((p) => p.includes('"Castle"')));
  assert.ok(f.problems.some((p) => p.includes('"last week"')));
  assert.ok(f.problems.some((p) => p.includes('"Cans?": Write the answer.')));
  assert.ok(f.problems.some((p) => p.includes('already has the address "cans"')));
  assert.equal(new Set(f.answers.map((a) => a.id)).size, 3);
  assert.ok(validatePack({ ...pack, faq: '## T\n\n### Q?\n- For: Castle\n\nYes.' }).some((p) => p.startsWith('faq.md: ') && p.includes('Castle')));
  assert.deepEqual(validatePack(pack), []);
});

test('addresses come from the question, whole words only, and never a word the site uses', () => {
  assert.equal(idFor('Can I keep bees?'), 'can-i-keep-bees');
  assert.equal(idFor('New'), 'new-answer');
  assert.equal(idFor('¿?'), 'answer');
  const long = idFor('What happens when somebody writes a question that goes on and on and on?');
  assert.equal(long, 'what-happens-when-somebody-writes-a-question-that-goes-on');
});

test("every answer in the demo is complete, and its links go somewhere", async () => {
  assert.ok(file.answers.length >= 15);
  const env = { DB: await filled(true), ASSETS: { fetch: async () => new Response('no', { status: 404 }) } };
  const links = new Set(file.answers.flatMap((a) => [a.body, ...a.sources]).flatMap((t) => [...t.matchAll(/\]\((\/[^)]+)\)/g)].map((m) => m[1])));
  assert.ok(links.size > 5);
  for (const link of links) assert.equal((await get(env, link)).status, 200, link);
});

test('search puts the right answer first', () => {
  const first = (q: string) => searchAnswers(file.answers, q).hits[0]?.answer.id;
  for (const [q, id] of [
    ['bins', BINS], ['when can I put my garbage cans out?', BINS], ['recycl', BINS],
    ['fence', FENCE], ['fencing', FENCE], ['privacy fences', FENCE],
    ['roof leak', 'who-fixes-the-roof'], ['painting my door', 'what-colors-can-i-paint-my-home'], ['PV panels solar', 'solar-panels'],
  ] as const) assert.equal(first(q), id, q);
  assert.deepEqual(searchAnswers(file.answers, 'xylophone').hits, []);
  assert.equal(searchAnswers(file.answers, 'what is the').mode, 'none');
  assert.equal(searchAnswers(file.answers, 'snow xylophone').mode, 'any');
});

test('search forgives endings and one slip, and says so', () => {
  assert.equal(new Set(['fence', 'fences', 'fenced', 'fencing'].map(stem)).size, 1);
  assert.equal(stem('assess'), 'assess');
  const r = searchAnswers(file.answers, 'fense');
  assert.equal(r.hits[0].answer.id, FENCE);
  assert.equal(r.corrected[0].from, 'fense');
  assert.equal(searchAnswers(file.answers, 'parknig').hits[0].answer.id, 'where-can-guests-park-and-for-how-long');
  assert.deepEqual(searchAnswers(file.answers, 'pets').corrected, []);
});

test('snippets mark the words and stay safe', () => {
  const [a] = file.answers;
  const { hits } = searchAnswers([{ ...a, question: 'Q', body: '<script>alert(1)</script> and "Fences" & more fences\'s' }], 'fences');
  assert.doesNotMatch(hits[0].snippet, /<script/);
  assert.match(hits[0].snippet, /&quot;<mark>Fences<\/mark>&quot;/);
  assert.match(bodyHtml('See https://example.org/a_b?x=1. <b>no</b>'), /<a href="https:\/\/example\.org\/a_b\?x=1">https:\/\/example\.org\/a_b\?x=1<\/a>\. &lt;b&gt;/);
  assert.match(bodyHtml('[here](https://example.org/x)'), /<a href="https:\/\/example\.org\/x">here<\/a>/);
});

test('related answers share tags first, then the topic', () => {
  const fence = file.answers.find((a) => a.id === FENCE)!;
  const related = relatedTo(fence, file.answers);
  assert.ok(related.length > 1 && related.length <= 4);
  assert.ok(related.every((a) => a.id !== FENCE && (a.topic === fence.topic || a.tags.some((t) => fence.tags.includes(t)))));
});

test('the site reads the file until staff bring the answers in, then the database', async () => {
  const db = testDatabase();
  assert.equal(await answersMoved(db), false);
  assert.deepEqual(await publishedAnswers(db, pack), file.answers);
  assert.deepEqual(await publishedAnswers(undefined, pack), file.answers);
  const moved = await filled();
  assert.deepEqual(await publishedAnswers(moved, pack), file.answers, 'bringing them in changes nothing for readers');
  for (const a of await deskAnswers(moved)) await actOn(moved, a.id, 'hide', a.rev, by());
  assert.deepEqual(await publishedAnswers(moved, pack), [], 'the file does not come back when everything is hidden');
});

test('a draft waits until someone publishes it, and every text is kept', async () => {
  const db = await filled();
  const live = async () => (await publishedAnswers(db, pack)).find((a) => a.id === BINS);
  const before = (await deskAnswer(db, BINS))!;
  const { rev, version: _v, live: _l, draft: _d, draftCheckOn: _o, updatedAt: _u, checkedBy: _c, ...text } = before;
  assert.deepEqual(await saveVersions(db, [{ ...text, body: 'After 5 PM.', seen: rev }], by(false)), [BINS]);
  assert.match((await live())!.body, /After 6 PM/);
  const drafted = (await deskAnswer(db, BINS))!;
  assert.equal(drafted.body, 'After 5 PM.');
  assert.ok(drafted.draft && drafted.live);

  assert.deepEqual(await saveVersions(db, [{ ...text, body: 'Any time.', seen: rev }], by()), [], 'an old page cannot save over a newer text');
  assert.equal(await actOn(db, BINS, 'publish', rev, by()), false);
  assert.equal(await actOn(db, BINS, 'publish', drafted.rev, by()), true);
  assert.equal((await live())!.body, 'After 5 PM.');
  assert.equal((await live())!.checkedOn, '2027-01-05', 'publishing counts as checking');
  assert.equal(await actOn(db, BINS, 'publish', drafted.rev, by()), false, 'pressing it twice does nothing');
  const log = await logOf(db, BINS);
  assert.deepEqual(log.map((l) => [l.what, l.how]), [['published', 'typed'], ['drafted', 'typed'], ['published', 'file']]);
  assert.match((await versionOf(db, BINS, log[2].version_id!))!.body, /After 6 PM/);
  assert.equal(await versionOf(db, FENCE, log[2].version_id!), null, "another answer's text isn't this one's");
});

test('taking an answer off the site keeps what readers saw, not a draft someone threw away', async () => {
  const db = await filled();
  const a = (await deskAnswer(db, BINS))!;
  const act = async (what: 'publish' | 'drop' | 'hide' | 'check', checkOn?: string) => actOn(db, BINS, what, (await deskAnswer(db, BINS))!.rev, { ...by(), checkOn });
  await saveVersions(db, [{ ...a, body: 'Wrong.', seen: a.rev }], by(false));
  assert.equal(await act('drop'), true);
  assert.equal(await act('hide'), true);
  assert.equal((await publishedAnswers(db, pack)).some((x) => x.id === BINS), false);
  assert.equal((await deskAnswer(db, BINS))!.body, a.body);
  assert.equal(await act('publish'), true);
  assert.equal((await publishedAnswers(db, pack)).find((x) => x.id === BINS)!.body, a.body);
  assert.equal(await act('check', '2028-01-05'), true);
  assert.equal((await deskAnswer(db, BINS))!.checkOn, '2028-01-05');
});

test('every step counts as a change, so a button on an old page does nothing', async () => {
  const db = await filled();
  const { rev, ...a } = (await deskAnswer(db, BINS))!;
  assert.equal(await actOn(db, BINS, 'hide', rev, by()), true);
  assert.deepEqual(await saveVersions(db, [{ ...a, body: 'Any time.', seen: rev }], by()), [], 'an editor opened before it was hidden cannot put it back');
  for (const what of ['publish', 'hide', 'check', 'date'] as const) assert.equal(await actOn(db, BINS, what, rev, by()), false, what);
  assert.equal((await publishedAnswers(db, pack)).some((x) => x.id === BINS), false);
});

test('many answers are saved together or not at all', async () => {
  const db = await filled();
  const [bins, fence] = [(await deskAnswer(db, BINS))!, (await deskAnswer(db, FENCE))!];
  await actOn(db, FENCE, 'check', fence.rev, by());
  const items = [{ ...bins, body: 'New.', seen: bins.rev }, { ...fence, body: 'New.', seen: fence.rev }, { ...bins, id: 'brand-new', body: 'New.', seen: 0 }];
  assert.deepEqual(await saveVersions(db, items, by()), []);
  assert.equal((await deskAnswer(db, BINS))!.body, bins.body);
  assert.equal(await deskAnswer(db, 'brand-new'), null);
  items[1].seen += 1;
  assert.equal((await saveVersions(db, items, by())).length, 3);
});

test("a draft's next check waits with the draft", async () => {
  const db = await filled();
  const live = async () => (await publishedAnswers(db, pack)).find((a) => a.id === BINS)!.checkOn;
  const step = async (what: 'publish' | 'drop' | 'date', checkOn?: string) => actOn(db, BINS, what, (await deskAnswer(db, BINS))!.rev, { ...by(), checkOn });
  const draft = async (checkOn: string) => {
    const a = (await deskAnswer(db, BINS))!;
    await saveVersions(db, [{ ...a, body: 'New.', checkOn, seen: a.rev }], by(false));
  };
  await step('date', '2027-02-01');
  await draft('2027-09-01');
  assert.equal(await live(), '2027-02-01');
  assert.equal((await deskAnswer(db, BINS))!.draftCheckOn, '2027-09-01');
  await step('drop');
  assert.equal(await live(), '2027-02-01', 'throwing the draft away leaves the date alone');
  await draft('2027-10-01');
  await step('publish');
  assert.equal(await live(), '2027-10-01');
});

test('a new answer gets its own address', async () => {
  const db = await filled();
  const text = { question: 'Can I keep bees?', topic: 'Everyday rules', body: 'Yes.', tags: [], words: [], homes: [], sources: [] };
  assert.equal(await addAnswer(db, text, by()), 'can-i-keep-bees');
  assert.equal(await addAnswer(db, text, by()), 'can-i-keep-bees-2');
  assert.equal((await publishedAnswers(db, pack)).at(-1)!.id, 'can-i-keep-bees-2');
});

test('a file that comes in says what it would change', async () => {
  const db = await filled();
  const md = writeAnswerFile('T', '', file.answers, homes).replace('After 6 PM the night', 'After 5 PM the night').replace('- Tags: rules, pets', '- Tags: pets').concat('\n## Pool\n\n### When is it open?\n\nJune.\n');
  const plan = planImport(readAnswerFile(md, homes).answers, await deskAnswers(db));
  assert.deepEqual(plan.added.map((a) => a.id), ['when-is-it-open']);
  assert.deepEqual(plan.changed.map((c) => c.fields), [['answer'], ['tags']]);
  assert.equal(plan.same, file.answers.length - 2);
  const [bins] = plan.changed;
  assert.equal(bins.answer.checkedOn, '2026-11-04', 'the file says so');

  const known = file.answers.find((x) => x.id === BINS)!;
  const dates = planImport([{ ...known, checkedOn: '2027-01-04', checkOn: '2028-01-04' }], await deskAnswers(db));
  assert.deepEqual(dates.changed.map((c) => c.fields), [['last checked', 'check again']]);
  const silent = planImport(file.answers.map((a) => ({ ...a, checkedOn: null, checkOn: null })), await deskAnswers(db));
  assert.equal(silent.changed.length, 0, 'a date the file leaves out stays');
});

test('/faq shows topics, and a search shows answers', async () => {
  const env: Env = { DB: await filled(true) };
  const res = await get(env, '/faq');
  assert.match(res.headers.get('cache-control')!, /no-cache|no-store/);
  const body = await res.text();
  assert.match(body, /<a href="\/faq\?topic=everyday-rules">Everyday rules<\/a>/);
  assert.match(body, new RegExp(`<a href="/faq/${BINS}">When can trash`));
  assert.match(body, /href="\/faq\?tag=approval"/);
  assert.doesNotMatch(body, /After 6 PM/, 'answers have their own pages');

  const found = await (await get(env, '/faq?q=fense&home=house')).text();
  assert.match(found, /for a detached house/);
  assert.match(found, /Nothing has “fense”/);
  assert.match(found, new RegExp(`href="/faq/${FENCE}"`));
  assert.match(await (await get(env, '/faq?q=snow')).text(), /In the documents[\s\S]*href="\/library\/declaration\/2\?q=snow"/);
  assert.doesNotMatch(await (await get(env, '/faq?q=gutters&home=house')).text(), /who-fixes-the-gutters/, 'answers for other homes are left out');
  assert.match(await (await get(env, '/faq?tag=approval')).text(), /Tagged “approval”/);
  assert.match(await (await get(env, '/faq?topic=nope')).text(), /Nothing here/);
  assert.match(await (await get(env, '/faq?view=all')).text(), /After 6 PM/);
  assert.doesNotMatch(await (await get(env, '/faq?q=%3Cscript%3Ebins')).text(), /<script>bins/);
});

test('an answer has its own page with its sources', async () => {
  for (const env of [{}, { DB: await filled() }] as Env[]) {
    const body = await (await get(env, `/faq/${BINS}`)).text();
    assert.match(body, /<h1>When can trash and recycling bins go out\?<\/h1>/);
    assert.match(body, /Where this comes from[\s\S]*href="\/library\/rules\/1"/);
    assert.match(body, /Last checked/);
    assert.match(body, new RegExp(`/faq/suggest\\?answer=${BINS}`));
    assert.equal((await get(env, '/faq/nope')).status, 404);
    assert.equal((await get(env, '/faq/Nope!')).status, 404);
  }
  assert.equal((await post({}, `/faq/${BINS}`, {})).status, 405);
});

test('/faq.md gives other tools the published answers, never a draft', async () => {
  const db = await filled();
  const a = (await deskAnswer(db, BINS))!;
  await saveVersions(db, [{ ...a, body: 'Secret draft.', seen: a.rev }], by(false));
  const res = await get({ DB: db }, '/faq.md');
  assert.match(res.headers.get('content-type')!, /text\/markdown/);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex', 'search engines should list the page, not this copy');
  const text = await res.text();
  assert.match(text, /### When can trash and recycling bins go out\?/);
  assert.doesNotMatch(text, /Secret draft/);
  assert.deepEqual(readAnswerFile(text, homes).answers, file.answers);
});

test('a reader can say an answer is wrong, without saying who they are', async () => {
  const db = await filled();
  const env: Env = { DB: db };
  assert.match(await (await get(env, `/faq/suggest?answer=${BINS}`)).text(), /Is this answer wrong or unclear/);
  const sent = await post(env, '/faq/suggest', { answer: BINS, text: 'It says 6, but the sign says 5.' });
  assert.equal(sent.headers.get('location'), '/faq/suggest?sent=1');
  assert.equal((await post(env, '/faq/suggest', { text: ' ' })).status, 422);
  assert.equal((await post(env, '/faq/suggest', { text: 'Buy my stuff', website: 'x' })).status, 400);
  assert.equal((await post(env, '/faq/suggest', { text: 'From elsewhere' }, staff, { origin: 'https://evil.example' })).status, 403);
  await post(env, '/faq/suggest', { text: 'Is there a <b>pool</b> key?', answer: 'made-up' });
  const notes = await openNotes(db);
  assert.deepEqual(notes.map((n) => n.answer_id).sort(), [BINS, null].sort());
  assert.deepEqual(Object.keys(notes[0]).sort(), ['answer_id', 'at', 'id', 'text']);
  const desk = await (await get(env, '/desk/answers')).text();
  assert.match(desk, /the sign says 5/);
  assert.match(desk, /Is there a &lt;b&gt;pool&lt;\/b&gt; key/);
  await post(env, '/desk/answers', { action: 'note-done', note: String(notes[0].id) });
  assert.equal((await openNotes(db)).length, 1);
});

test('the limit on forms covers notes from readers', async () => {
  const env: Env = { DB: await filled(), FORM_LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await post(env, '/faq/suggest', { text: 'One too many' })).status, 422);
});

test('staff bring the answers in once, then the editor opens', async () => {
  const db = testDatabase();
  const env: Env = { DB: db };
  assert.match(await (await get(env, '/desk/answers')).text(), new RegExp(`Bring in the ${file.answers.length} answers`));
  for (const path of ['/desk/answers/new', '/desk/answers/import', `/desk/answers/${BINS}`]) assert.equal((await get(env, path)).headers.get('location'), '/desk/answers', path);
  assert.equal((await post(env, '/desk/answers/new', typed())).headers.get('location'), '/desk/answers', 'one new answer cannot hide the rest');
  await post(env, '/desk/answers', { action: 'bring-in' });
  await post(env, '/desk/answers', { action: 'bring-in' });
  const all = await deskAnswers(db);
  assert.equal(all.length, file.answers.length);
  assert.equal((await logOf(db, BINS)).length, 1);
  assert.equal(all.find((a) => a.id === BINS)!.checkedBy, null, 'bringing them in is not checking them');
  assert.match(await (await get(env, '/desk')).text(), /href="\/desk\/answers">Questions</);
});

test('staff write, preview, save, publish and restore an answer', async () => {
  const db = await filled();
  const env: Env = { DB: db };
  const preview = await (await post(env, '/desk/answers/new', typed({ action: 'preview' }))).text();
  assert.match(preview, /Nothing is saved yet[\s\S]*<strong>approval<\/strong>/);
  assert.equal(await deskAnswer(db, 'can-i-keep-bees'), null);

  assert.equal((await post(env, '/desk/answers/new', typed({ homes: ['house'] }))).headers.get('location'), '/desk/answers/can-i-keep-bees?did=published');
  const saved = (await deskAnswer(db, 'can-i-keep-bees'))!;
  assert.deepEqual([saved.tags, saved.words, saved.sources, saved.homes], [['pets', 'bees'], ['beehive', 'honey'], ['Rules 3'], ['house']], 'a tag in use keeps its spelling');
  assert.equal(saved.checkedBy, staff.who);
  assert.equal((await get(env, '/faq/can-i-keep-bees')).status, 200);

  const edit = (over: Record<string, string>) => post(env, '/desk/answers/can-i-keep-bees', typed({ homes: ['house'], tags: 'pets, bees', words: 'beehive, honey', ...over }));
  assert.match((await edit({ seen: String(saved.rev) })).headers.get('location')!, /did=same/);
  assert.match((await edit({ seen: String(saved.rev), body: 'One hive.', action: 'draft' })).headers.get('location')!, /did=drafted/);
  const stale = await edit({ seen: String(saved.rev), body: 'Three hives.' });
  assert.equal(stale.status, 409);
  const staleBody = await stale.text();
  assert.match(staleBody, /Someone changed this answer/);
  assert.match(staleBody, /Three hives\./, 'what they typed is still there');
  for (const over of [{ action: 'preview' }, { body: '' }, { check_on: '2020-01-01' }] as Record<string, string>[]) {
    assert.equal((await edit({ seen: String(saved.rev), ...over })).status, 409, `an old page says so before it shows the form again: ${Object.keys(over)}`);
  }
  assert.match(await (await post(env, '/desk/answers/can-i-keep-bees', { action: 'hide', seen: String(saved.rev) })).text(), /nothing was done/);
  const now = (await deskAnswer(db, 'can-i-keep-bees'))!;
  assert.match((await edit({ seen: String(now.rev), body: 'One hive.' })).headers.get('location')!, /did=published/);
  assert.match(await (await get(env, '/faq/can-i-keep-bees')).text(), /One hive\./);

  assert.match(await (await get(env, `/desk/answers/can-i-keep-bees?version=${saved.version}`)).text(), /Two hives/);
  await post(env, '/desk/answers/can-i-keep-bees', { action: 'restore', version: String(saved.version), seen: String(now.rev + 1) });
  const back = (await deskAnswer(db, 'can-i-keep-bees'))!;
  assert.match(back.body, /Two hives/);
  assert.ok(back.draft && back.live !== back.draft);
  assert.equal((await logOf(db, 'can-i-keep-bees'))[0].how, 'restored');

  await post(env, '/desk/answers/can-i-keep-bees', { action: 'drop', seen: String(back.rev) });
  const dropped = await (await get(env, '/desk/answers/can-i-keep-bees')).text();
  assert.match(dropped, /<textarea id="body"[^>]*>One hive\./);
  assert.match(dropped, new RegExp(`Saved a draft(?:(?!</li>).)*version=${back.version}#h-past">see this text`), 'a draft someone threw away can still be read');
});

test("the desk's dates follow the neighborhood's calendar", async () => {
  const db = await filled();
  const answer = (await deskAnswer(db, BINS))!;
  await addNote(db, null, 'Where do I park a moving van?', '2027-01-06T02:30:00Z');
  await actOn(db, BINS, 'check', answer.rev, { actor: staff.who, at: '2027-01-06T02:30:00Z', today: '2027-01-05' });
  for (const path of ['/desk/answers', `/desk/answers/${BINS}`]) {
    const body = await (await get({ DB: db }, path)).text();
    assert.match(body, /Jan 5, 2027/, 'that evening');
    assert.doesNotMatch(body, /Jan 6, 2027/);
  }
});

test('the editor says what is missing', async () => {
  const env: Env = { DB: await filled() };
  const res = await post(env, '/desk/answers/new', typed({ body: ' ', topic: '', check_on: '2020-01-01' }));
  assert.equal(res.status, 422);
  const body = await res.text();
  assert.match(body, /Choose a topic\./);
  assert.match(body, /Write the answer\./);
  assert.match(body, /value="Can I keep bees\?"/);
  assert.equal((await get(env, '/desk/answers/nope')).status, 404);
  const waiting = await post(env, '/desk/answers/new', typed({ check_on: '2020-01-01' }));
  assert.match(await waiting.text(), /has to be after today/);
});

test('odd words in an address fall back to the usual page', async () => {
  const env: Env = { DB: await filled() };
  for (const word of ['constructor', '__proto__', 'nope']) {
    const res = await get(env, `/desk/answers?show=${word}&did=${word}`);
    assert.equal(res.status, 200, word);
    assert.match(await res.text(), /All answers/);
  }
});

test('a search counts every answer that matches', async () => {
  const db = await filled();
  const text = { topic: 'Kites', body: 'Yes.', tags: [], words: [], homes: [], sources: [] };
  await saveVersions(db, Array.from({ length: 25 }, (_, i) => ({ ...text, id: `kite-${i}`, question: `Kite question ${i}`, seen: 0 })), by());
  assert.match(await (await get({ DB: db }, '/faq?q=kite')).text(), /25 answers match/);
});

test('someone who can only look sees no buttons and cannot save', async () => {
  const db = await filled();
  const env: Env = { DB: db };
  const look = { who: 'robot', canAct: false };
  const page = await (await handle(new Request(`${origin}/desk/answers/${BINS}`), env, pack, undefined, look)).text();
  assert.doesNotMatch(page, /value="publish"|Take it off the site/);
  assert.equal((await post(env, '/desk/answers/new', typed(), look)).status, 403);
  assert.equal(await deskAnswer(db, 'can-i-keep-bees'), null);
});

test('a file is shown before it is saved, and an old look is refused', async () => {
  const db = await filled();
  const env: Env = { DB: db };
  const text = '## Pool\n\n### When is it open?\n\nJune to August.\n';
  const shown = await (await post(env, '/desk/answers/import', { action: 'preview', text })).text();
  assert.match(shown, /New \(1\)[\s\S]*When is it open\?/);
  assert.equal(await deskAnswer(db, 'when-is-it-open'), null);
  const stamp = /name="stamp" value="(\d+)"/.exec(shown)![1];
  await post(env, '/desk/answers/new', typed());
  assert.equal((await post(env, '/desk/answers/import', { action: 'drafts', text, stamp })).status, 422);
  const again = /name="stamp" value="(\d+)"/.exec(await (await post(env, '/desk/answers/import', { action: 'preview', text })).text())![1];
  assert.equal((await post(env, '/desk/answers/import', { action: 'drafts', text, stamp: again })).status, 303);
  const pool = (await deskAnswer(db, 'when-is-it-open'))!;
  assert.ok(pool.draft && !pool.live);

  const newer = (await (await get(env, '/faq.md')).text()).replace(/(### When can trash[\s\S]*?- Checked: )2026-11-04/, '$12027-01-04');
  const look = await (await post(env, '/desk/answers/import', { action: 'preview', text: newer })).text();
  assert.match(look, /Changed \(1\)[\s\S]*\(last checked\)/);
  assert.equal((await post(env, '/desk/answers/import', { action: 'publish', text: newer, stamp: /name="stamp" value="(\d+)"/.exec(look)![1] })).status, 303);
  assert.equal((await deskAnswer(db, BINS))!.checkedOn, '2027-01-04');
  assert.equal((await post(env, '/desk/answers/import', { action: 'preview', text: 'nothing here' })).status, 422);
});

test("the AI's draft fills in the form and saves nothing", async () => {
  const db = await filled(true);
  await addNote(db, null, 'How tall can a fence be?', '2027-01-04T18:00:00Z');
  const calls: string[] = [];
  const ai: AiBinding = {
    async run(_model, input) {
      const messages = input.messages as Array<{ content: string }>;
      calls.push(messages.map((m) => m.content).join('\n'));
      return { choices: [{ message: { content: calls.length === 1 ? 'fence height' : 'Up to **five feet** [1]. Ask first [2].' } }], usage: { neurons: 1 } };
    },
  };
  const env: Env = { DB: db, AI: ai };
  const form = await (await get(env, '/desk/answers/new?note=1')).text();
  assert.match(form, /A reader asked/);
  assert.match(form, /Write a draft/);
  const res = await post(env, '/desk/answers/new', { action: 'ai', question: 'How tall can a fence be?', note: '1' });
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /<textarea id="body"[^>]*>Up to \*\*five feet\*\*\. Ask first\.<\/textarea>/, 'citations become sources');
  assert.match(body, /Nothing is saved yet/);
  assert.match(calls[1], /Can I put up a fence/, 'it reads the published answers');
  assert.equal((await deskAnswers(db)).length, file.answers.length);
  assert.match(body, /name="helper" value="1"/);
  await post(env, '/desk/answers/new', typed({ helper: '1', action: 'draft', note: '1' }));
  assert.equal((await logOf(db, 'can-i-keep-bees'))[0].how, 'helper');
  assert.equal((await openNotes(db)).length, 0, 'answering a note marks it done');
});
