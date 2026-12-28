// The questions the board sends the manager, from the manager's side: first on the manager's front
// page, answered there, and read by the board. See docs/reports.md.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleFinancials } from '../demo/reports.ts';
import { today } from '../src/clocks.ts';
import type { FileStore } from '../src/files.ts';
import { readFinancials } from '../src/financials.ts';
import { handle, type Env } from '../src/index.ts';
import { answerQuestion, questionFiles, removeReplyFile } from '../src/question-files.ts';
import { sortPages, splitPages } from '../src/report-text.ts';
import { addReport, decideQuestions, listQuestions, markAsked, reportsWaiting, updateQuestion } from '../src/reports.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const MANAGER = 'jamie.cole@example.org';
const QUESTIONS = '/desk/board/reports/questions';
const ASKED = '/desk/board/reports/asked';
const day = today(timeZoneOf(pack));
const main = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const h1 = (html: string) => /<h1>([^<]*)<\/h1>/.exec(html)?.[1];
const pdf = (name: string) => new File(['%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'], name, { type: 'application/pdf' });

function memoryStore() {
  const items = new Map<string, Blob>();
  const store: FileStore = {
    get: async (key) => (items.has(key) ? { body: items.get(key)!.stream(), size: items.get(key)!.size } : null),
    put: async (key, value) => void items.set(key, new Blob([value instanceof Uint8Array ? value.slice() : await new Response(value).arrayBuffer()])),
    delete: async (key) => void items.delete(key),
  };
  return { ...store, items };
}

/** A site with nothing in it, someone on the board and a manager with the role the site comes with. */
function site() {
  const db = testDatabase();
  db.exec(`INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('${MANAGER}', 'manager', '2026-12-01T00:00:00Z', '${BOARD}')`);
  const FILES = memoryStore();
  const as = (email: string) => {
    const go = (path: string, init?: RequestInit) => handle(new Request(origin + path, init), { DB: db, FILES, STAFF_EMAILS: BOARD, DEV_STAFF_EMAIL: email } as unknown as Env, pack);
    const post = async (path: string, fields: Record<string, string>, files: File[] = []) => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      for (const f of files) form.append('files', f);
      const encoded = new Response(form);
      const body = new Uint8Array(await encoded.arrayBuffer());
      return go(path, { method: 'POST', headers: { origin, 'content-type': encoded.headers.get('content-type')!, 'content-length': String(body.length) }, body });
    };
    return { get: (path: string) => go(path), post, text: async (path: string) => main(await (await go(path)).text()) };
  };
  /** A question the board keeps, and sends when `on` says which day. */
  const ask = async (text: string, on?: string): Promise<number> => {
    await decideQuestions(db, [{ key: `own:${text}`, text, keep: true }], BOARD);
    const { id } = (await listQuestions(db)).find((q) => q.text === text)!;
    if (on) await markAsked(db, [id], on, BOARD);
    return id;
  };
  const row = async (id: number) => (await listQuestions(db)).find((q) => q.id === id)!;
  return { db, FILES, ask, row, board: as(BOARD), manager: as(MANAGER), as };
}

test('what the board asked comes first on the manager\'s front page, the longest wait on top', async () => {
  const s = site();
  await s.ask('Which bank holds the new CD?', '2026-01-08');
  await s.ask('Where is the signed snow agreement?', '2026-01-05');
  await s.ask('Why did the tree line double?');
  await updateQuestion(s.db, await s.ask('Never mind about the gate.', '2026-01-02'), { status: 'dropped' }, BOARD);
  const home = await s.manager.text('/desk');
  assert.match(home, /The board is waiting for 2 answers/);
  assert.match(h1(home)!, /^\d things need you$/);
  assert.ok(home.indexOf('signed snow agreement') < home.indexOf('Which bank'), 'the longest wait is on top');
  assert.ok(home.indexOf('The board is waiting') < home.indexOf('class="boardcols"'), 'and before the lists');
  assert.doesNotMatch(home, /tree line|the gate/);
  const board = await s.board.text('/desk');
  assert.doesNotMatch(board, /The board is waiting|signed snow agreement/, 'the board has its own list');
});

test('the board ticks which questions it sent, and the rest stay with the board', async () => {
  const s = site();
  const [first, second] = [await s.ask('Which bank holds the CD?'), await s.ask('Is the snow contract signed?')];
  const boxes = (html: string) => [...html.matchAll(/<label class="check"><input type="checkbox" name="ids" value="(\d+)"( checked)?> (\d+)\. ([^<]*)<\/label>/g)].map((m) => [Number(m[1]), Boolean(m[2]), m[3], m[4]]);
  const page = await s.board.text(QUESTIONS);
  assert.deepEqual(boxes(page), [[first, false, '1', 'Which bank holds the CD?'], [second, false, '2', 'Is the snow contract signed?']], 'numbered as in the list to copy');
  assert.match(page, /<legend>Which ones did you send\?<\/legend>/);
  assert.doesNotMatch(page, /type="hidden" name="ids"/);

  const none = await s.board.post(QUESTIONS, { 'form-action': 'asked' });
  assert.equal(none.status, 400);
  assert.match(await none.text(), /Nothing was marked\. Tick the ones you sent/);
  assert.deepEqual([(await s.row(first)).status, (await s.row(second)).status], ['kept', 'kept']);

  assert.equal((await s.board.post(QUESTIONS, { 'form-action': 'asked', ids: String(second) })).status, 303);
  assert.deepEqual([(await s.row(first)).status, (await s.row(second)).status], ['kept', 'asked']);
  assert.match(await s.manager.text(ASKED), /Is the snow contract signed\?/);
  assert.doesNotMatch(await s.manager.text(ASKED), /Which bank/);
  assert.deepEqual(boxes(await s.board.text(QUESTIONS)), [[first, true, '1', 'Which bank holds the CD?']], 'one alone is ticked already');
});

test('a long list is cut on the front page, and whole where it is answered', async () => {
  const s = site();
  for (let i = 1; i <= 8; i++) await s.ask(`Question number ${i}. ${'More words. '.repeat(40)}The end of ${i}.`, '2026-01-05');
  const home = await s.manager.text('/desk');
  assert.equal(home.match(/>Answer</g)!.length, 6);
  assert.match(home, />All 8 questions</);
  assert.doesNotMatch(home, /The end of 1/);
  const page = await s.manager.text(ASKED);
  assert.match(page, /Waiting for an answer \(8\)/);
  for (let i = 1; i <= 8; i++) assert.ok(page.includes(`The end of ${i}.`));
  for (const [, id] of home.matchAll(/reports\/asked#(q-\d+)"/g)) assert.ok(page.includes(`id="${id}"`), id);
});

test('the manager sees nothing the board wrote but the question', async () => {
  const s = site();
  const open = await s.ask('Please send the certificate and the policy.', '2026-01-05');
  await s.ask('Why is the invoice so high?');
  const done = await s.ask('Did the gutters get cleaned?', '2026-01-04');
  await s.board.post(QUESTIONS, { 'form-action': 'answer', id: String(open), answer: 'NOTE ONE: they are dodging this.', waiting: '1' }, [pdf('from-a-director.pdf')]);
  await s.board.post(QUESTIONS, { 'form-action': 'answer', id: String(done), answer: 'NOTE TWO: only half of them.' });
  const pages = (await s.manager.text('/desk')) + (await s.manager.text(ASKED));
  assert.doesNotMatch(pages, /NOTE ONE|NOTE TWO|from-a-director|from a director|invoice so high/);
  assert.match(pages, /Did the gutters get cleaned\?<\/strong><\/p><p class="meta">The board has its answer\./);
  const [f] = await questionFiles(s.db, [open]);
  assert.equal((await s.board.get(`${QUESTIONS}/${open}/f/${f.id}`)).status, 200);
  assert.equal((await s.manager.get(`${QUESTIONS}/${open}/f/${f.id}`)).status, 403);
  assert.equal((await s.manager.get(`${ASKED}/${open}/f/${f.id}`)).status, 404);
  await s.manager.post(ASKED, { 'form-action': 'remove-file', id: String(open), file: f.id });
  assert.equal((await questionFiles(s.db, [open])).length, 1, "nor can the manager take away the board's file");
});

test('an answer goes to the board, which says whether it settles the question', async () => {
  const s = site();
  const id = await s.ask('Which bank holds the new CD?', '2026-01-05');
  const sent = await s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: 'First <Maple> Bank, 11 months.' }, [pdf('CD terms.pdf')]);
  assert.equal(sent.headers.get('location'), `${ASKED}?sent=1`);
  let q = await s.row(id);
  assert.deepEqual([q.status, q.answer, q.reply, q.reply_by, q.reply_done], ['asked', null, 'First <Maple> Bank, 11 months.', MANAGER, 1]);
  assert.doesNotMatch(await s.manager.text('/desk'), /The board is waiting/, 'it no longer waits on the manager');
  assert.match(await s.manager.text(ASKED), /With the board \(1\)[\s\S]*First &lt;Maple&gt; Bank/);

  assert.match(await s.board.text('/desk'), /<h3>The manager answered 1 question<\/h3>[\s\S]*?href="\/desk\/board\/reports\/questions#h-replied"/);
  const list = await s.board.text(QUESTIONS);
  assert.match(list, /The manager answered \(1\)[\s\S]*First &lt;Maple&gt; Bank[\s\S]*CD terms<\/a>[\s\S]*That settles it/);
  const [f] = await questionFiles(s.db, [id]);
  for (const [who, at] of [[s.board, QUESTIONS], [s.manager, ASKED]] as const) assert.equal((await who.get(`${at}/${id}/f/${f.id}`)).status, 200);

  // Not all of it: back to the top of the manager's page, with what was written still there.
  await s.board.post(QUESTIONS, { 'form-action': 'more', id: String(id) });
  assert.match(await s.manager.text('/desk'), /The board is waiting for an answer[\s\S]*The board needs the rest of the answer/);
  assert.match(await s.manager.text(ASKED), /needs the rest[\s\S]*>First &lt;Maple&gt; Bank, 11 months\.<\/textarea>/);
  assert.doesNotMatch(await s.board.text('/desk'), /The manager answered/);

  await s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: 'First Maple Bank, 11 months at 4%.' });
  await s.board.post(QUESTIONS, { 'form-action': 'settle', id: String(id) });
  q = await s.row(id);
  assert.deepEqual([q.status, q.reply], ['answered', 'First Maple Bank, 11 months at 4%.']);
  assert.match(await s.board.text(QUESTIONS), /h-answered[\s\S]*From the manager, sent [^<]*jamie\.cole@example\.org/);
  assert.match(await s.manager.text(ASKED), /isn't waiting for any answers[\s\S]*Settled \(1\)[\s\S]*at 4%/);
  // The board can still think again.
  await s.board.post(QUESTIONS, { 'form-action': 'more', id: String(id) });
  assert.equal((await s.row(id)).status, 'asked');
});

test('part of an answer keeps the question on the manager\'s page', async () => {
  const s = site();
  const id = await s.ask('Please send both agreements.', '2026-01-05');
  await s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: 'The first one.', waiting: '1' }, [pdf('one.pdf')]);
  assert.match(await s.manager.text('/desk'), /The board needs the rest of the answer/);
  assert.match(await s.board.text(QUESTIONS), /Waiting for an answer \(1\)[\s\S]*The manager&#39;s part of the answer|Waiting for an answer \(1\)[\s\S]*The manager's part of the answer/);
  assert.doesNotMatch(await s.board.text('/desk'), /The manager answered/, 'the board has nothing to decide yet');
});

test('only a question that is still out takes a reply', async () => {
  const s = site();
  const draft = await s.ask('Not sent yet.');
  const out = await s.ask('Sent.', '2026-01-05');
  const reply = (id: number, text = 'Here it is.', files: File[] = []) => s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: text }, files);
  assert.equal((await reply(draft)).status, 422);
  assert.equal((await reply(999)).status, 422);
  assert.equal((await s.row(draft)).reply, null);
  assert.equal((await reply(out, ' ')).status, 422, 'an empty one says nothing');
  // The board settles it while the manager's file is on its way.
  const slow: FileStore = { ...s.FILES, put: async (...args: Parameters<FileStore['put']>) => {
    await s.board.post(QUESTIONS, { 'form-action': 'answer', id: String(out), answer: 'It came by email.' });
    return s.FILES.put(...args);
  } };
  assert.match((await answerQuestion(s.db, slow, out, { text: 'Late.', files: [pdf('late.pdf')], waiting: false, reply: true }, MANAGER))[0], /isn't waiting/);
  assert.equal(s.FILES.items.size, 0, 'the late copy is taken back');
  assert.deepEqual([(await s.row(out)).reply, await questionFiles(s.db, [out])], [null, []]);
  // Whoever can only look, and the board itself, can't answer as the manager.
  s.db.exec("INSERT INTO staff_roles (id, name, access) VALUES ('looks', 'Looks', '{\"reports\":\"look\"}'); INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('looks@example.org', 'looks', '2026-12-01T00:00:00Z', 'x')");
  const again = await s.ask('Sent too.', '2026-01-06');
  assert.equal((await s.as('looks@example.org').post(ASKED, { 'form-action': 'answer', id: String(again), answer: 'x' })).status, 403);
  assert.equal((await s.board.post(ASKED, { 'form-action': 'answer', id: String(again), answer: 'x' })).status, 403);
  for (const who of [s.as('looks@example.org'), s.board]) assert.doesNotMatch(await who.text(ASKED), /<form|<textarea/);
});

test('a file sent by mistake can be taken away, and then the question waits again', async () => {
  const s = site();
  const id = await s.ask('Please send the policy.', '2026-01-05');
  await s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: '' }, [pdf('wrong.pdf')]);
  assert.equal((await s.row(id)).reply_done, 1);
  const [f] = await questionFiles(s.db, [id]);
  await s.manager.post(ASKED, { 'form-action': 'remove-file', id: String(id), file: f.id });
  assert.equal(s.FILES.items.size, 0);
  assert.equal((await s.row(id)).reply_done, 0);
  // Once the board has settled it, what came with it stays.
  await s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: 'Here.' }, [pdf('right.pdf')]);
  await s.board.post(QUESTIONS, { 'form-action': 'settle', id: String(id) });
  const [kept] = await questionFiles(s.db, [id]);
  const late = await s.manager.post(ASKED, { 'form-action': 'remove-file', id: String(id), file: kept.id });
  assert.equal(late.status, 422);
  assert.match(await late.text(), /so the file stays/);
  assert.equal((await questionFiles(s.db, [id])).length, 1);
});

test('taking a file away and settling the question at the same moment never loses a settled answer', async () => {
  const s = site();
  const id = await s.ask('Please send the policy.', '2026-01-05');
  const send = () => s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: '' }, [pdf('policy.pdf')]);
  await send();
  let [f] = await questionFiles(s.db, [id]);
  // The board presses "That settles it" while the stored copy is being deleted: there's nothing left to settle.
  const slow: FileStore = { ...s.FILES, delete: async (key) => {
    await s.board.post(QUESTIONS, { 'form-action': 'settle', id: String(id) });
    return s.FILES.delete(key);
  } };
  assert.equal(await removeReplyFile(s.db, slow, id, f.id, MANAGER), true);
  assert.deepEqual([(await s.row(id)).status, (await s.row(id)).reply_done, s.FILES.items.size], ['asked', 0, 0]);
  assert.equal(await removeReplyFile(s.db, s.FILES, id, f.id, MANAGER), true, 'pressed twice, it has gone');

  // The copy can't be deleted: the file comes back, and the board can't settle on it until it's sent again.
  await send();
  [f] = await questionFiles(s.db, [id]);
  const broken: FileStore = { ...s.FILES, delete: async () => { throw new Error('storage is down'); } };
  await assert.rejects(removeReplyFile(s.db, broken, id, f.id, MANAGER), /storage is down/);
  assert.deepEqual([(await questionFiles(s.db, [id])).map((x) => x.id), (await s.row(id)).reply_done, s.FILES.items.size], [[f.id], 0, 1]);

  // The only file goes while the same answer is being sent again without words: nothing is left to send.
  const crossed = { ...s.db, prepare: s.db.prepare.bind(s.db), batch: async (...args: Parameters<typeof s.db.batch>) => {
    await removeReplyFile(s.db, s.FILES, id, f.id, MANAGER);
    return s.db.batch(...args);
  } } as typeof s.db;
  assert.deepEqual(await answerQuestion(crossed, s.FILES, id, { text: '', files: [], waiting: false, reply: true }, MANAGER), ['Write an answer or choose a file.']);
  assert.equal((await s.row(id)).reply_done, 0);

  // Settled first: the file stays.
  await send();
  [f] = await questionFiles(s.db, [id]);
  await s.board.post(QUESTIONS, { 'form-action': 'settle', id: String(id) });
  assert.equal(await removeReplyFile(s.db, s.FILES, id, f.id, MANAGER), false);
  assert.deepEqual([(await s.row(id)).status, s.FILES.items.size], ['answered', 1]);
});

test('what the board wrote down stays in sight while it decides on a reply', async () => {
  const s = site();
  const id = await s.ask('Please send both agreements.', '2026-01-05');
  await s.board.post(QUESTIONS, { 'form-action': 'answer', id: String(id), answer: 'The first came by email.', waiting: '1' });
  await s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: 'Here is the second.' });
  assert.match(await s.board.text(QUESTIONS), /The manager answered \(1\)[\s\S]*Here is the second[\s\S]*The board wrote down:[\s\S]*The first came by email[\s\S]*That settles it/);
  assert.doesNotMatch(await s.manager.text(ASKED), /came by email\./);
});

test('settled questions show the last one settled first', async () => {
  const s = site();
  for (const [text, on, settled] of [['Asked first, settled last.', '2026-01-02', '2026-01-20'], ['Asked last, settled first.', '2026-01-09', '2026-01-10']]) {
    const id = await s.ask(text, on);
    await answerQuestion(s.db, s.FILES, id, { text: 'Done.', files: [], waiting: false }, BOARD, new Date(`${settled}T12:00:00Z`));
  }
  const page = await s.manager.text(ASKED);
  assert.ok(page.indexOf('settled last') < page.indexOf('settled first'));
});

test('only a role that opens neither the board room nor the contracts answers as the manager', async () => {
  const s = site();
  const id = await s.ask('Which bank holds the new CD?', '2026-01-05');
  const role = (name: string, access: Record<string, string>) => {
    s.db.exec(`INSERT INTO staff_roles (id, name, access) VALUES ('${name}', '${name}', '${JSON.stringify(access)}'); INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('${name}@example.org', '${name}', '2026-12-01T00:00:00Z', 'x')`);
    return s.as(`${name}@example.org`);
  };
  const helper = role('helper', { reports: 'change', board: 'look' });
  assert.doesNotMatch(await helper.text(ASKED), /<form|<textarea/);
  assert.match(await helper.text(ASKED), /This is what the manager sees\.<\/p>/);
  assert.equal((await helper.post(ASKED, { 'form-action': 'answer', id: String(id), answer: 'x' })).status, 403);
  assert.equal((await s.row(id)).reply, null);
  // Someone with the contracts and not the reports has the board's list, and no words about a page they can't open.
  const buyer = role('buyer', { contracts: 'change' });
  assert.match(await buyer.text(QUESTIONS), /Which bank/);
  assert.doesNotMatch(await buyer.text(QUESTIONS), /See what the manager sees/);
  assert.match(await s.board.text(QUESTIONS), /<a href="\/desk\/board\/reports\/asked">See what the manager sees<\/a>/);
});

test('files that are too big are turned away on the manager\'s own page', async () => {
  const s = site();
  await s.ask('Please send the policy.', '2026-01-05');
  const env = { DB: s.db, FILES: s.FILES, STAFF_EMAILS: BOARD, DEV_STAFF_EMAIL: MANAGER } as unknown as Env;
  const big = await handle(new Request(origin + ASKED, { method: 'POST', headers: { origin, 'content-type': 'multipart/form-data; boundary=x', 'content-length': '40000000' }, body: '--x--' }), env, pack);
  assert.equal(big.status, 413);
  const html = await big.text();
  assert.match(html, /more than 30 MB/);
  assert.equal(h1(main(html)), 'Questions from the board');
});

test("a reply doesn't hide a new report from the board", async () => {
  const s = site();
  const id = await s.ask('Which bank holds the new CD?', '2026-01-05');
  s.db.exec("UPDATE board_questions SET updated_at = '2026-01-05T00:00:00Z'");
  const { data } = readFinancials(sortPages(splitPages(sampleFinancials(day.slice(0, 7), 0)), 'financial').kept);
  await addReport(s.db, { kind: 'financial', data: data! }, null, MANAGER);
  assert.ok((await reportsWaiting(s.db, pack, day)).fresh);
  await s.manager.post(ASKED, { 'form-action': 'answer', id: String(id), answer: 'First Maple Bank.' });
  const w = await reportsWaiting(s.db, pack, day);
  assert.deepEqual([Boolean(w.fresh), w.replied], [true, 1]);
});
