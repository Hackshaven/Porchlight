import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { backup } from '../scripts/backup.ts';
import { boardFiles, documentsText, FILES_BOX, FILES_PER_RECORD, removeBoardFile, renameBoardFile } from '../src/board-files.ts';
import { takesFiles } from '../src/board-file-routes.ts';
import { recentChanges, STALE_EDIT, type ChangeKind } from '../src/board.ts';
import { today } from '../src/clocks.ts';
import type { Database } from '../src/db.ts';
import { parseCsv } from '../src/csv.ts';
import { DISCLOSURE, disclosureList, saveItem, workingYear } from '../src/disclosures.ts';
import { FILE_LIMITS, type FileStore } from '../src/files.ts';
import { addMoney, readMoney } from '../src/money-records.ts';
import { createRequest, timeZoneOf } from '../src/requests.ts';
import { stillShared } from '../src/records.ts';
import { EVERYTHING, type DeskUser } from '../src/roles.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';
import { file, memoryStore, pdf } from './helpers/files.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const viewer: DeskUser = { who: 'a viewer', canAct: false };
const day = today(timeZoneOf(pack));
const list = disclosureList(pack)!;
const year = workingYear(list, day);
const BOARD = '/desk/board';
const RECORDS = `${BOARD}/records`;
const [ITEM, NEXT] = [list.items.find((i) => i.standing)!.id, list.items.find((i) => !i.standing)!.id];

type FileEnv = Env & { FILES: ReturnType<typeof memoryStore> };
const envWithFiles = (): FileEnv => ({ DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff, FILES: memoryStore() });

const get = (env: Env, path: string, as?: DeskUser, p: Pack = pack) => handle(new Request(`${origin}${path}`), env, p, undefined, as);
const html = async (env: Env, path: string, as?: DeskUser, p: Pack = pack) => (await get(env, path, as, p)).text();
/** Posts a form the way a browser does when it can bring files. */
async function send(env: Env, path: string, fields: Record<string, string>, files: File[] = [], as?: DeskUser, p: Pack = pack): Promise<Response> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const f of files.length ? files : [new File([], '')]) form.append(FILES_BOX, f);
  const encoded = new Response(form);
  const body = new Uint8Array(await encoded.arrayBuffer());
  return handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': encoded.headers.get('content-type')!, 'content-length': String(body.length) }, body }), env, p, undefined, as);
}
const press = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

/** Different words make a different file. */
const doc = (name: string, words = name) => file(pdf(`1 0 obj\n(${words})\nendobj\n`), name);
const scripted = (name: string) => file(pdf('1 0 obj\n<< /JS (x) >>\nendobj\n'), name);
const names = async (env: Env, record: ChangeKind, id: string) => (await boardFiles(env.DB!, record, [id])).map((f) => f.name);
const seenIn = (page: string) => /name="form-seen" value="([^"]*)"/.exec(page)?.[1] ?? '';
const save = { 'form-action': 'save' };

/** Every page that takes files: where a new one is added, what its form needs, and what it's kept with. */
const PLACES: Array<{ record: ChangeKind; add?: string; page?: string; fields: Record<string, string> }> = [
  { record: 'project', add: `${BOARD}/projects/new`, fields: { title: 'Paint the gate' } },
  { record: 'contract', add: `${BOARD}/contracts/new`, fields: { service: 'Snow', vendor: 'Example Plowing', paper: 'none' } },
  { record: 'cover', add: `${BOARD}/money/insurance/new`, fields: { name: 'Flood', state: 'unknown' } },
  { record: 'fund', add: `${BOARD}/money/reserves/new`, fields: { name: 'Buildings' } },
  { record: 'work', add: `${BOARD}/money/reserves/1/work/new`, fields: { name: 'Repave' } },
  { record: 'records', add: `${RECORDS}/requests/new`, fields: { asked_on: day, what: 'The 2026 minutes', outcome: 'open' } },
  { record: 'account', page: `${BOARD}/money/accounts/1100`, fields: { bank: 'Example Bank' } },
  { record: DISCLOSURE, page: `${RECORDS}/${year}/${NEXT}`, fields: { state: 'ready' } },
];

test('every page with a box for links takes files too, for something new and something that is there', async () => {
  const env = envWithFiles();
  await addMoney(env.DB!, 'fund', readMoney('fund', (k) => (k === 'name' ? 'Grounds' : '')).row!, staff);
  await addMoney(env.DB!, 'account', readMoney('account', () => '').row!, staff, new Date(), { code: '1100' });
  for (const place of PLACES) {
    let page = place.page!;
    if (place.add) {
      const form = await html(env, place.add);
      assert.match(form, /enctype="multipart\/form-data"/, place.add);
      assert.match(form, /<label for="([^"]+)">Add files[\s\S]*?<input id="\1" name="form-files" type="file" multiple accept="[^"]*pdf[^"]*">/, place.add);
      assert.match(form, /<textarea id="[^"]+" name="links"/, 'a link can still be pasted');
      const made = await send(env, place.add, { ...save, ...place.fields, links: 'The plan: https://example.org/plan' }, [doc('First_copy.pdf')]);
      assert.equal(made.status, 303, place.add);
      page = made.headers.get('location')!.replace(/\?.*/, '');
      const shown = await html(env, page);
      assert.match(shown, /download>First copy<\/a><small>PDF, \d+ KB, added /, page);
      assert.match(shown, /<a href="https:\/\/example\.org\/plan"/);
    }
    const again = await send(env, page, { ...save, ...place.fields, 'form-seen': seenIn(await html(env, page)) }, [doc('Second copy.pdf')]);
    assert.equal(again.status, 303, page);
    const shown = await html(env, page);
    const link = /<a href="([^"]+)" download>Second copy<\/a>/.exec(shown);
    assert.ok(link, page);
    assert.ok(link[1].startsWith(`${page}/f/f_`), 'its address is under the page it is on');
    const sent = await get(env, link[1]);
    assert.equal(sent.headers.get('content-disposition'), 'attachment; filename="Second copy.pdf"');
    assert.equal(sent.headers.get('cache-control'), 'no-store');
    assert.match(sent.headers.get('content-security-policy')!, /sandbox/);
    assert.match(shown, /The file <strong>Second copy<\/strong> was added <small>by manager@example\.org/, 'its history says so');
    // Someone who can only look has the files, and no way to add, rename or remove one.
    const looked = await html(env, page, viewer);
    assert.match(looked, /download>Second copy<\/a>/);
    assert.doesNotMatch(looked, /type="file"|Rename or remove/);
    assert.equal((await press(env, link[1], { 'form-action': 'remove' }, viewer)).status, 403);
    assert.equal((await send(env, page, { ...save, ...place.fields }, [doc('Third.pdf')], viewer)).status, 403);
    assert.ok(takesFiles(page) && (!place.add || takesFiles(place.add)), page);
  }
  assert.equal(env.FILES.items.size, PLACES.length + PLACES.filter((p) => p.add).length, 'and nothing else is stored');
  assert.ok([...env.FILES.items.keys()].every((k) => /^board\/f_[A-Za-z0-9_-]{16}$/.test(k)));
});

test('a date takes files where the pack gives the calendar a box for links', async () => {
  const env = envWithFiles();
  const board = pack.board!;
  const own: Pack = { ...pack, board: { ...board, calendar: { ...board.calendar!, columns: [...board.calendar!.columns!.filter((c) => c.key !== 'links'), { key: 'links', label: 'Documents', long: true }] } } };
  assert.doesNotMatch(await html(env, `${BOARD}/calendar/new`, undefined, { ...own, board }), /type="file"/);
  const made = await send(env, `${BOARD}/calendar/new`, { ...save, title: 'Inspection', date: day }, [doc('Notice.pdf')], undefined, own);
  assert.match(await html(env, made.headers.get('location')!, undefined, own), /download>Notice<\/a>/);
});

test('a refused file saves nothing, and what was typed comes back', async () => {
  const env = envWithFiles();
  const form = `${RECORDS}/${year}/${NEXT}`;
  const res = await send(env, form, { ...save, 'form-seen': '0', state: 'ready', note: 'It <came> today' }, [doc('fine.pdf'), scripted('odd.pdf')]);
  assert.equal(res.status, 422);
  const page = await res.text();
  assert.match(page, /odd\.pdf/);
  assert.match(page, /Choose the files again too/);
  assert.match(page, />It &lt;came&gt; today<\/textarea>/);
  assert.match(page, /name="form-seen" value="0"/, 'the next press still knows what it was checked against');
  assert.equal(env.FILES.items.size, 0);
  assert.equal((await env.DB!.prepare('SELECT COUNT(*) AS n FROM disclosure_items').first<{ n: number }>())!.n, 0);

  for (const { add, fields } of PLACES.filter((p) => p.add && p.record !== 'work')) {
    const bad = await send(env, add!, { ...save, ...fields, links: 'Kept: https://example.org/k' }, [scripted('odd.pdf')]);
    assert.equal(bad.status, 422, add);
    assert.match(await bad.text(), />Kept: https:\/\/example\.org\/k<\/textarea>/, add);
  }
  // Something else is wrong: the browser lets go of the files, so the page asks for them again.
  for (const [add, fields] of [[`${BOARD}/projects/new`, { title: '' }], [`${BOARD}/contracts/new`, { service: '', vendor: 'x' }], [`${BOARD}/money/reserves/new`, { name: '' }], [`${RECORDS}/requests/new`, { what: '' }]] as Array<[string, Record<string, string>]>) {
    const bad = await send(env, add, { ...save, ...fields }, [doc('fine.pdf')]);
    assert.equal(bad.status, 422, add);
    assert.match(await bad.text(), /Choose the files again too/, add);
    assert.doesNotMatch(await (await send(env, add, { ...save, ...fields })).text(), /Choose the files again/, 'not without any');
  }
  assert.equal(env.FILES.items.size, 0);
});

test('a form that someone else got ahead of leaves no files behind', async () => {
  const env = envWithFiles();
  await send(env, `${BOARD}/contracts/new`, { ...save, service: 'Snow', vendor: 'Example Plowing', paper: 'none' });
  await send(env, `${BOARD}/projects/new`, { ...save, title: 'Gate' });
  const project = (await env.DB!.prepare("SELECT id FROM board_items WHERE kind = 'project'").first<{ id: string }>())!.id;
  await send(env, `${RECORDS}/requests/new`, { ...save, asked_on: day, what: 'Minutes', outcome: 'open' });
  for (const [page, fields] of [
    [`${BOARD}/contracts/1`, { service: 'Snow', vendor: 'Other', paper: 'none' }], [`${BOARD}/projects/${project}`, { title: 'Other' }],
    [`${RECORDS}/requests/1`, { asked_on: day, what: 'Other', outcome: 'open' }], [`${RECORDS}/${year}/${NEXT}`, { state: 'missing' }],
  ] as Array<[string, Record<string, string>]>) {
    const res = await send(env, page, { ...save, 'form-seen': 'earlier', ...fields }, [doc('late.pdf')]);
    assert.equal(res.status, 409, page);
    const text = await res.text();
    assert.ok(text.includes(STALE_EDIT.slice(0, 20)), page);
    assert.match(text, /Choose the files again too/);
  }
  assert.equal(env.FILES.items.size, 0);

  // Someone saves while the file is still going up.
  const slow: FileStore = { ...env.FILES, put: async (...args: Parameters<FileStore['put']>) => {
    await env.FILES.put(...args);
    await saveItem(env.DB!, year, NEXT, null, { state: 'missing', links: '', note: 'Theirs' }, 'other@example.org');
  } };
  const res = await send({ ...env, FILES: slow } as Env, `${RECORDS}/${year}/${NEXT}`, { ...save, 'form-seen': '0', state: 'ready' }, [doc('late.pdf')]);
  assert.equal(res.status, 409);
  assert.equal(env.FILES.items.size, 0, 'the copy is taken back');
  assert.deepEqual(await names(env, DISCLOSURE, `${year}/${NEXT}`), []);
});

/** The site, with something that happens while a form's first file is going up. */
function during(env: FileEnv, what: () => Promise<unknown>): Env {
  let done = false;
  return { ...env, FILES: { ...env.FILES, put: async (...args: Parameters<FileStore['put']>) => {
    await env.FILES.put(...args);
    if (!done) await ((done = true), what());
  } } } as Env;
}

const TABLES: Partial<Record<ChangeKind, string>> = { project: 'board_items', contract: 'board_contracts', cover: 'money_cover', fund: 'money_funds', work: 'money_work', records: 'records_requests', account: 'money_accounts', [DISCLOSURE]: 'disclosure_items' };
const count = async (env: Env, table: string) => (await env.DB!.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

test('a form that only adds a file is checked against later changes too, and changes nothing else', async () => {
  const env = envWithFiles();
  await addMoney(env.DB!, 'account', readMoney('account', () => '').row!, staff, new Date(), { code: '1100' });
  for (const { record, add, page: own, fields } of PLACES) {
    const made = await send(env, add || own!, { ...save, ...fields, 'form-seen': record === 'account' ? '1' : '0' });
    const page = own || made.headers.get('location')!.replace(/\?.*/, '');
    const same = async () => ({ ...save, ...fields, 'form-seen': seenIn(await html(env, page)) });
    const lines = await count(env, 'board_changes');
    const bump = `UPDATE ${TABLES[record]} SET ${record === 'project' ? "updated_at = '2030-01-01T00:00:00Z'" : 'revision = revision + 1'}`;
    const late = await send(during(env, () => env.DB!.prepare(bump).run()), page, await same(), [doc('late.pdf')]);
    assert.equal(late.status, 409, page);
    assert.equal(await count(env, 'board_files'), 0, page);
    assert.equal(env.FILES.items.size, 0, `${page}: the copy is taken back`);
    assert.equal(await count(env, 'board_changes'), lines, page);

    const seen = await same();
    assert.equal((await send(env, page, seen, [doc('fine.pdf')])).status, 303, page);
    assert.equal(await count(env, 'board_changes'), lines + 1, `${page}: only the file's line`);
    assert.equal(seenIn(await html(env, page)), seen['form-seen'], `${page}: a form someone else has open still saves`);
    env.FILES.items.clear();
    await env.DB!.prepare('DELETE FROM board_files').run();
  }
});

test('a record and its files are saved together or not at all', async () => {
  const env = envWithFiles();
  const db = env.DB as ReturnType<typeof testDatabase>;
  await addMoney(db, 'fund', readMoney('fund', (k) => (k === 'name' ? 'Grounds' : '')).row!, staff);
  await addMoney(db, 'account', readMoney('account', () => '').row!, staff, new Date(), { code: '1100' });
  db.exec("CREATE TRIGGER down BEFORE INSERT ON board_files BEGIN SELECT RAISE(ABORT, 'the database is down'); END");
  for (const { record, add, page, fields } of PLACES) {
    const [rows, lines] = [await count(env, TABLES[record]!), await count(env, 'board_changes')];
    await assert.rejects(send(env, add || page!, { ...save, ...fields, 'form-seen': record === 'account' ? '1' : '0' }, [doc('one.pdf')]), /is down/, record);
    assert.equal(await count(env, TABLES[record]!), rows, `${record}: pressing Save again can't make a second one`);
    assert.equal(await count(env, 'board_changes'), lines, record);
    assert.equal(env.FILES.items.size, 0, record);
  }
  db.exec('DROP TRIGGER down');

  // Last year's files too: the button works again once the database does.
  const [last, now] = [`${RECORDS}/${year - 1}/${ITEM}`, `${RECORDS}/${year}/${ITEM}`];
  await send(env, last, { ...save, 'form-seen': '0', state: 'ready' }, [doc('Bylaws.pdf')]);
  db.exec("CREATE TRIGGER down BEFORE INSERT ON board_files BEGIN SELECT RAISE(ABORT, 'the database is down'); END");
  await assert.rejects(press(env, now, { 'form-action': 'same' }), /is down/);
  db.exec('DROP TRIGGER down');
  assert.match(await html(env, `${RECORDS}/${year}`), /value="same"/);
  await press(env, now, { 'form-action': 'same' });
  assert.deepEqual(await names(env, DISCLOSURE, `${year}/${ITEM}`), ['Bylaws']);
});

test("a stored copy stays when the database saved it and its answer got lost", async () => {
  const env = envWithFiles();
  const lost: Database = { ...env.DB!, batch: async (statements) => { await env.DB!.batch(statements); throw new Error('the connection dropped'); } };
  await assert.rejects(send({ ...env, DB: lost } as Env, `${BOARD}/contracts/new`, { ...save, service: 'Snow', vendor: 'Example Plowing', paper: 'none' }, [doc('Signed.pdf')]), /dropped/);
  assert.deepEqual(await names(env, 'contract', '1'), ['Signed']);
  assert.equal(env.FILES.items.size, 1);
});

test('when files cannot be stored, nothing is saved and the page says so', async () => {
  const env = envWithFiles();
  let puts = 0;
  const failing = { ...env.FILES, put: async (...args: Parameters<FileStore['put']>) => { await env.FILES.put(...args); if (++puts === 2) throw new Error('its answer got lost'); } };
  const res = await send({ ...env, FILES: failing } as Env, `${BOARD}/projects/new`, { ...save, title: 'Gate' }, [doc('one.pdf'), doc('two.pdf')]);
  assert.equal(res.status, 503);
  assert.match(await res.text(), /couldn(&#39;|')t be saved just now[\s\S]*value="Gate"/);
  assert.equal(env.FILES.items.size, 0);
  assert.equal((await env.DB!.prepare('SELECT COUNT(*) AS n FROM board_items').first<{ n: number }>())!.n, 0);
});

test('the same file is kept once, and a record holds a limited number', async () => {
  const env = envWithFiles();
  const page = `${RECORDS}/${year}/${NEXT}`;
  const add = async (files: File[]) => send(env, page, { ...save, 'form-seen': seenIn(await html(env, page)), state: 'ready' }, files);
  await add([doc('one.pdf', 'same'), doc('two.pdf', 'same')]);
  await add([doc('three.pdf', 'same')]);
  assert.deepEqual(await names(env, DISCLOSURE, `${year}/${NEXT}`), ['one']);
  assert.equal(env.FILES.items.size, 1);
  const six = (from: string) => Array.from({ length: 6 }, (_, i) => doc(`${from}${i}.pdf`));
  assert.equal((await add(six('a'))).status, 303);
  const over = await add(six('b'));
  assert.equal(over.status, 422);
  assert.match(await over.text(), new RegExp(`up to ${FILES_PER_RECORD} files, and has 7`));
  assert.equal(env.FILES.items.size, 7);

  // Two forms that each fit, and don't together: the later one saves nothing.
  const three = (from: string) => six(from).slice(0, 3);
  const both = await send(during(env, () => add(three('c'))), page, { ...save, 'form-seen': seenIn(await html(env, page)), state: 'ready' }, three('d'));
  assert.equal(both.status, 422);
  assert.match(await both.text(), new RegExp(`up to ${FILES_PER_RECORD} files, and has 10`));
  assert.equal(env.FILES.items.size, 10);
  // One that is already here takes no space, even when the record is full.
  assert.equal((await add([doc('again.pdf', 'same'), doc('e1.pdf'), doc('e2.pdf')])).status, 303);
  assert.equal((await add([doc('again.pdf', 'same')])).status, 303);
  assert.equal((await names(env, DISCLOSURE, `${year}/${NEXT}`)).length, FILES_PER_RECORD);
  assert.equal(env.FILES.items.size, FILES_PER_RECORD);
});

test('files too big to read say so on a page of their own', async () => {
  const env = envWithFiles();
  const res = await handle(new Request(`${origin}${BOARD}/contracts/new`, { method: 'POST', headers: { origin, 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(FILE_LIMITS.totalBytes * 2) }, body: 'x' }), env, pack);
  assert.equal(res.status, 413);
  const page = await res.text();
  assert.match(page, /more than 30 MB, so nothing was saved/);
  assert.match(page, /<a href="\/desk\/board\/contracts\/new">/);
});

test('a file can be renamed and removed, and the history keeps both', async () => {
  const env = envWithFiles();
  const page = `${RECORDS}/${year}/${NEXT}`;
  await send(env, page, { ...save, 'form-seen': '0', state: 'ready' }, [doc('scan 0012.pdf')]);
  const at = /<form method="post" action="([^"]+\/f\/f_[^"]+)"/.exec(await html(env, page))![1];
  assert.equal((await press(env, at, { 'form-action': 'rename', name: '  Reserve\nstudy <2027> ' })).headers.get('location'), `${page}?saved=1`);
  const renamed = await html(env, `${page}?saved=1`);
  assert.match(renamed, /download>Reserve study &lt;2027&gt;<\/a>/);
  assert.match(renamed, /The file <strong>scan 0012<\/strong> was renamed <strong>Reserve study &lt;2027&gt;<\/strong>/);
  assert.match(renamed, /role="status" class="callout">Saved\./);
  await press(env, at, { 'form-action': 'rename', name: '   ' });
  assert.deepEqual(await names(env, DISCLOSURE, `${year}/${NEXT}`), ['Reserve study <2027>'], 'an empty name changes nothing');
  assert.equal((await press(env, at, { 'form-action': 'other' })).status, 400);

  const down = { ...env, FILES: { ...env.FILES, delete: async () => { throw new Error('storage is down'); } } } as Env;
  assert.equal((await press(down, at, { 'form-action': 'remove' })).status, 503);
  assert.equal((await names(env, DISCLOSURE, `${year}/${NEXT}`)).length, 1, 'it stays listed, so it can be removed again');
  assert.doesNotMatch(await html(env, page), /was removed/);
  const db = env.DB as ReturnType<typeof testDatabase>;
  db.exec("CREATE TRIGGER down BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'the database is down'); END");
  assert.equal((await press(env, at, { 'form-action': 'remove' })).status, 503);
  db.exec('DROP TRIGGER down');
  assert.equal((await get(env, at)).status, 200, 'it is still there, as the page said');
  assert.doesNotMatch(await html(env, page), /was removed/);

  assert.equal((await press(env, at, { 'form-action': 'remove' })).status, 303);
  assert.equal((await press(env, at, { 'form-action': 'remove' })).status, 303, 'a second press does nothing');
  assert.equal(env.FILES.items.size, 0);
  assert.equal((await get(env, at)).status, 404);
  const gone = await html(env, page);
  assert.match(gone, /The file <strong>Reserve study &lt;2027&gt;<\/strong> was removed/);
  assert.doesNotMatch(gone, /<dt>Files<\/dt>/);
  assert.equal((await env.DB!.prepare("SELECT COUNT(*) AS n FROM board_changes WHERE field = 'a-file' AND new IS NULL").first<{ n: number }>())!.n, 1);
  assert.match((await recentChanges(env.DB!, pack, '2000-01-01'))[0], /: .*files.* changed\.$/, 'the front page has words for it');
});

test("last year's files come along with the same item, and share one stored copy", async () => {
  const env = envWithFiles();
  const [before, now] = [`${RECORDS}/${year - 1}/${ITEM}`, `${RECORDS}/${year}/${ITEM}`];
  await send(env, before, { ...save, 'form-seen': '0', state: 'ready' }, [doc('Bylaws.pdf')]);
  assert.match(await html(env, now), /<dt>For [^<]+<\/dt><dd>Ready<ul class="filed"><li><a href="[^"]+\/f\/f_[^"]+" download>Bylaws/);
  await press(env, now, { 'form-action': 'same' });
  assert.deepEqual(await names(env, DISCLOSURE, `${year}/${ITEM}`), ['Bylaws']);
  assert.match(await html(env, `${RECORDS}/${year}`), /download>Bylaws<\/a>/, 'the list has it too');
  assert.equal(env.FILES.items.size, 1);
  await press(env, now, { 'form-action': 'same' });
  assert.equal((await names(env, DISCLOSURE, `${year}/${ITEM}`)).length, 1, 'a second press adds nothing');

  const ask = async (statements: string[]) => Promise.all(statements.map(async (s) => (await env.DB!.prepare(s).all<Record<string, string | number | null>>()).results));
  assert.deepEqual((await backup(ask)).files, [...env.FILES.items.keys()], 'a backup copies it once');

  const at = async (id: string, page: string) => `${page}/f/${(await boardFiles(env.DB!, DISCLOSURE, [id]))[0].id}`;
  const [old, own] = [await at(`${year - 1}/${ITEM}`, before), await at(`${year}/${ITEM}`, now)];
  await press(env, old, { 'form-action': 'remove' });
  assert.equal((await get(env, own)).status, 200, "this year's still opens");
  await press(env, own, { 'form-action': 'remove' });
  assert.equal(env.FILES.items.size, 0);
  assert.deepEqual((await backup(ask)).files, []);
});

test('a file opens only for someone whose role opens its page', async () => {
  const env = envWithFiles();
  const place = PLACES.find((p) => p.record === 'cover')!;
  const page = (await send(env, place.add!, { ...save, ...place.fields }, [doc('Policy.pdf')])).headers.get('location')!.replace(/\?.*/, '');
  const at = `${page}/f/${(await boardFiles(env.DB!, 'cover', ['1']))[0].id}`;
  const without = (area: 'money' | 'board'): DeskUser => ({ who: 'x', canAct: true, access: { ...EVERYTHING, [area]: 'none' } });
  assert.equal((await get(env, at, without('board'))).status, 200);
  assert.equal((await get(env, at, without('money'))).status, 403);
  assert.equal((await press(env, at, { 'form-action': 'remove' }, without('money'))).status, 403);
  assert.equal((await press(env, at, { 'form-action': 'remove' }, { who: 'x', canAct: true, access: { ...EVERYTHING, money: 'look' } })).status, 403);
  assert.equal((await get({ ...env, DEV_STAFF_EMAIL: '' } as Env, at)).status, 403);
  // One page's file isn't at another page's address.
  const id = at.split('/f/')[1];
  for (const other of [`${BOARD}/money/insurance/2`, `${BOARD}/money/reserves/1`, `${BOARD}/contracts/1`, `${BOARD}/projects/1`, `${BOARD}/projects/%zz`, `${RECORDS}/requests/1`, `${BOARD}/money/accounts/1100`, `${BOARD}/decisions/1`]) assert.equal((await get(env, `${other}/f/${id}`)).status, 404, other);
  assert.equal(env.FILES.items.size, 1);
});

test('files with a request the board keeps to itself stay hidden with it', async () => {
  const env = envWithFiles();
  const { id } = (await createRequest(env.DB!, pack, { kind: 'records', title: 'Invoices', body: 'All of them.', urgency: 'routine', boardOnly: true }))!;
  const made = await send(env, `${RECORDS}/requests/new?from=${id}`, { ...save, what: 'Invoices', outcome: 'given', answered_on: day, gave: 'Copies' }, [doc('Invoices.pdf')]);
  const page = made.headers.get('location')!.replace(/\?.*/, '');
  const at = `${page}/f/${(await boardFiles(env.DB!, 'records', [page.split('/').pop()!]))[0].id}`;
  const shared: DeskUser = { who: 'x', canAct: true, access: { ...EVERYTHING, private: 'none' } };
  assert.equal((await get(env, at)).status, 200);
  assert.equal((await get(env, at, shared)).status, 404);
  assert.equal((await press(env, at, { 'form-action': 'remove' }, shared)).status, 404);
  assert.equal(env.FILES.items.size, 1);
  // The board keeps it to itself while someone's download is starting.
  await env.DB!.prepare('UPDATE requests SET board_only = NULL WHERE id = ?').bind(id).run();
  assert.equal((await get(env, at, shared)).status, 200);
  const slow = { ...env, FILES: { ...env.FILES, get: async (...args: Parameters<FileStore['get']>) => {
    await env.DB!.prepare("UPDATE requests SET board_only = 'board' WHERE id = ?").bind(id).run();
    return env.FILES.get(...args);
  } } } as Env;
  assert.equal((await get(slow, at, shared)).status, 404);
  // Or while they rename or remove it, after the page was checked.
  const [record, fileId] = [{ record: 'records' as const, id: page.split('/').pop()! }, at.split('/f/')[1]];
  await renameBoardFile(env.DB!, record, fileId, 'Mine', 'x', undefined, stillShared(record.id));
  await removeBoardFile(env.DB!, env.FILES, record, fileId, 'x', undefined, stillShared(record.id));
  assert.deepEqual(await names(env, 'records', record.id), ['Invoices']);
  assert.equal(env.FILES.items.size, 1);
  assert.equal(await count(env, "board_changes WHERE actor = 'x'"), 0);
  await env.DB!.prepare('UPDATE requests SET board_only = NULL WHERE id = ?').bind(id).run();
  await renameBoardFile(env.DB!, record, fileId, 'Copies', 'x', undefined, stillShared(record.id));
  assert.deepEqual(await names(env, 'records', record.id), ['Copies']);
  await renameBoardFile(env.DB!, record, fileId, 'Invoices', 'x');
  // The same form again, now with one more file, adds the file to what is there.
  await send(env, `${RECORDS}/requests/new?from=${id}`, { ...save, what: 'Invoices', outcome: 'given', answered_on: day, gave: 'Copies' }, [doc('More.pdf')]);
  assert.deepEqual(await names(env, 'records', page.split('/').pop()!), ['Invoices', 'More']);
});

test('spreadsheets name the files, except the one that is brought back in', async () => {
  const env = envWithFiles();
  assert.equal(documentsText(null), '');
  for (const { add, page, fields } of PLACES.filter((p) => ['project', 'contract', 'records', DISCLOSURE].includes(p.record))) await send(env, add || page!, { ...save, 'form-seen': '0', ...fields, links: 'Plan: https://example.org/plan' }, [doc('Signed copy.pdf')]);
  const cells = async (path: string) => parseCsv(await html(env, path)).flat();
  const both = 'Plan: https://example.org/plan\nSigned copy (PDF in the board room)';
  for (const path of [`${BOARD}/contracts.csv`, `${RECORDS}/requests.csv`, `${RECORDS}/${year}.csv`]) assert.ok((await cells(path)).includes(both), path);
  assert.ok((await cells(`${BOARD}/projects.csv`)).includes('Plan: https://example.org/plan'));
});

test('without a place to keep files the pages take links alone, or show the box switched off', async () => {
  const bare: Env = { DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff };
  for (const path of [`${RECORDS}/${year}/${NEXT}`, `${BOARD}/contracts/new`, `${BOARD}/projects/new`, `${BOARD}/money/reserves/new`, `${RECORDS}/requests/new`]) {
    const plain = await html(bare, path);
    assert.doesNotMatch(plain, /type="file"|multipart/, path);
    assert.match(plain, /name="links"/);
    const off = await html({ ...bare, FILES_OFF_NOTE: 'Files are off in the demo.' }, path);
    assert.match(off, /type="file"[^>]* disabled aria-describedby="([^"]+)"><p id="\1"[^>]*><strong>Files are off in the demo\./, path);
    assert.doesNotMatch(off, /multipart/);
  }
  const res = await send(bare, `${BOARD}/projects/new`, { ...save, title: 'Gate' }, [doc('ignored.pdf')]);
  assert.equal(res.status, 303, 'a form made some other way still saves its words');
});
