import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardSummary, recentChanges } from '../src/board.ts';
import { dueDate, showDate, today } from '../src/clocks.ts';
import type { Database } from '../src/db.ts';
import { deskHomeFor } from '../src/desk-home.ts';
import { requestCounts } from '../src/forms.ts';
import { listPeople } from '../src/homes.ts';
import { handle, type Env } from '../src/index.ts';
import { mapNotes } from '../src/map-notes.ts';
import { addRecords, archiveRecords, getRecords, recordsViews } from '../src/records.ts';
import { applyStaffAction, listForDesk, timeZoneOf, type StaffAction } from '../src/requests.ts';
import { othersAt, reviewQueue } from '../src/reviews.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const MANAGER = 'manager@example.org';
const now = today(timeZoneOf(pack));

/** One site, opened by the board, by a manager with requests only, and by someone who can only look. */
function site() {
  const sent: Array<{ to: string; subject: string }> = [];
  const files = new Map<string, Uint8Array>();
  const env = {
    DB: testDatabase(),
    ASSETS: { fetch: async () => new Response('no', { status: 404 }) },
    EMAIL: { send: async (m: { to: string; subject: string }) => (sent.push(m), {}) },
    EMAIL_FROM: 'app@example.org',
    NOTICES: 'staff,requester',
    STAFF_EMAILS: BOARD,
    REQUEST_STAFF_EMAILS: MANAGER,
    FILES: {
      put: async (key: string, bytes: Uint8Array) => void files.set(key, bytes),
      get: async (key: string) => (files.has(key) ? { body: new Blob([files.get(key)! as BlobPart]).stream(), size: files.get(key)!.length } : null),
      delete: async (key: string) => void files.delete(key),
    },
  } as unknown as Env;
  const as = (who?: string) => (who ? { ...env, DEV_STAFF_EMAIL: who } : env);
  const get = (path: string, who?: string) => handle(new Request(origin + path), as(who), pack);
  const post = (path: string, fields: Record<string, string>, who?: string) =>
    handle(new Request(origin + path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), as(who), pack);
  const text = async (path: string, who?: string) => (await get(path, who)).text();
  /** Sends one from the public form. Returns its number and its private link. */
  const send = async (fields: Record<string, string> = {}) => {
    const res = await post('/request', { kind: 'other', title: 'Cheap gutters', body: 'Call today.', urgency: 'routine', email: 'sender@example.org', ...fields });
    assert.equal(res.status, 303);
    const id = (await env.DB!.prepare('SELECT id FROM requests ORDER BY rowid DESC LIMIT 1').first<{ id: string }>())!.id;
    return { id, link: res.headers.get('location')!.replace(/\?.*$/, '') };
  };
  const row = (id: string) => env.DB!.prepare('SELECT status, closed_at, spam_at, spam_was, updated_at FROM requests WHERE id = ?').bind(id).first<{ status: string; closed_at: string | null; spam_at: string | null; spam_was: string | null; updated_at: string }>();
  return { env, db: env.DB!, sent, files, get, post, text, send, row };
}

const ids = async (db: Database, show: 'open' | 'closed' | 'spam') => (await listForDesk(db, show)).map((r) => r.id);
const act = (db: Database, id: string, a: StaffAction, sharedOnly = false) => applyStaffAction(db, pack, id, BOARD, a, new Date(), sharedOnly);
const main = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));

test('one press clears junk off the list, and one press puts it back where it was', async () => {
  const s = site();
  const { id } = await s.send();
  await s.post(`/desk/r/${id}`, { action: 'status', status: 'reviewing' }, BOARD);
  assert.match(await s.text(`/desk/r/${id}`, BOARD), /name="action" value="spam"><button[^>]*>Mark as spam</);

  const done = await s.post(`/desk/r/${id}`, { action: 'spam' }, BOARD);
  assert.equal(done.headers.get('location'), `/desk/requests?marked=${id}`);
  const list = main(await s.text(`/desk/requests?marked=${id}`, BOARD));
  assert.match(list, new RegExp(`${id} is marked as spam`));
  assert.match(list, new RegExp(`action="/desk/r/${id}"><input type="hidden" name="action" value="not-spam">`));
  assert.match(list, /No open requests\./);
  assert.deepEqual([await ids(s.db, 'open'), await ids(s.db, 'closed'), await ids(s.db, 'spam')], [[], [], [id]]);
  assert.match(main(await s.text('/desk/requests?show=spam', BOARD)), new RegExp(`href="/desk/r/${id}"[\\s\\S]*>Spam<`));
  assert.doesNotMatch(main(await s.text('/desk/requests?show=closed', BOARD)), new RegExp(id));

  const back = await s.post(`/desk/r/${id}`, { action: 'not-spam' }, BOARD);
  assert.equal(back.headers.get('location'), `/desk/r/${id}`);
  const row = (await s.row(id))!;
  assert.deepEqual([row.status, row.closed_at, row.spam_at, row.spam_was], ['reviewing', null, null, null]);
  assert.deepEqual([await ids(s.db, 'open'), await ids(s.db, 'spam')], [[id], []]);
  assert.doesNotMatch(await s.text(`/desk/requests?marked=${id}`, BOARD), /is marked as spam/, 'an old address says nothing untrue');
  const log = await s.db.prepare("SELECT action FROM audit_log WHERE action LIKE '%spam' ORDER BY id").all<{ action: string }>();
  assert.deepEqual(log.results.map((r) => r.action), ['spam', 'not-spam']);
});

test('one that was already closed goes back to closed, on the day it was', async () => {
  const s = site();
  const { id } = await s.send();
  await act(s.db, id, { action: 'status', status: 'closed' });
  await s.db.prepare("UPDATE requests SET closed_at = '2026-01-02T03:04:05Z' WHERE id = ?").bind(id).run();
  assert.equal(await act(s.db, id, { action: 'spam' }), null);
  assert.deepEqual([await ids(s.db, 'closed'), await ids(s.db, 'spam')], [[], [id]]);
  assert.equal(await act(s.db, id, { action: 'not-spam' }), null);
  const row = (await s.row(id))!;
  assert.deepEqual([row.status, row.closed_at], ['closed', '2026-01-02T03:04:05Z']);
});

test('the sender gets no email, and their link says what happened and opens no files', async () => {
  const s = site();
  const { id, link } = await s.send();
  await s.db.prepare("INSERT INTO request_files (id, request_id, event_id, added_by, created_at, kind, content_type, bytes, sha256) SELECT 'f_abcdefghijklmnop', ?, MIN(id), 'requester', '2026-01-01T00:00:00Z', 'photo', 'image/png', 3, 'x' FROM request_events WHERE request_id = ?").bind(id, id).run();
  s.files.set(`requests/${id}/f_abcdefghijklmnop`, new Uint8Array([1, 2, 3]));
  const file = `${link}/f/f_abcdefghijklmnop`;
  assert.equal((await s.get(file)).status, 200);
  assert.match(await s.text(link), /f_abcdefghijklmnop/);

  const before = s.sent.length;
  await s.post(`/desk/r/${id}`, { action: 'spam' }, BOARD);
  assert.equal((await s.get(file)).status, 404, 'nobody can pass the file around by its link');
  assert.equal((await s.get(`/desk/r/${id}/f/f_abcdefghijklmnop`, BOARD)).status, 200, 'staff still open it');
  const page = main(await s.text(link));
  assert.match(page, /This request was closed because it looked like spam/);
  assert.match(page, new RegExp(`mention ${id}`));
  assert.doesNotMatch(page, /f_abcdefghijklmnop|Marked as spam|name="message"/, 'no file, no note from staff, no box to write in');
  await s.post(link, { message: 'Buy now' });
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM request_events WHERE kind = 'message'").first<{ n: number }>())!.n, 0);

  await s.post(`/desk/r/${id}`, { action: 'not-spam' }, BOARD);
  assert.equal(s.sent.length, before, 'no email either way');
  assert.equal((await s.get(file)).status, 200);
  assert.match(await s.text(link), /name="message"/);
});

test('a records request marked by mistake keeps its deadline from the day it came in', async () => {
  const s = site();
  const { id } = await s.send({ kind: 'records', title: 'The 2026 budget' });
  const due = dueDate(now, 10, 'business');
  assert.match(await s.text(`/desk/r/${id}`, BOARD), new RegExp(`If it could be a real records request, answer it instead\\.[\\s\\S]*${showDate(due)}`));
  assert.equal((await recordsViews(s.db, pack, now)).length, 1);

  await s.post(`/desk/r/${id}`, { action: 'spam' }, BOARD);
  assert.equal((await recordsViews(s.db, pack, now)).length, 0, 'off the records log');
  const page = main(await s.text(`/desk/r/${id}`, BOARD));
  assert.match(page, new RegExp(`it still has a deadline:</strong> <span class="due">${showDate(due)}`));
  assert.match(main(await s.text('/desk/requests?show=spam', BOARD)), new RegExp(`Deadline if it's real[\\s\\S]*${showDate(due)}`));
  const clock = () => s.db.prepare('SELECT started_on, due_on, stopped_on FROM clocks WHERE request_id = ?').bind(id).all<{ started_on: string; due_on: string; stopped_on: string | null }>();
  assert.deepEqual((await clock()).results.map((c) => ({ ...c })), [{ started_on: now, due_on: due, stopped_on: null }]);

  // Two weeks on, someone sees that it was real.
  const later = dueDate(due, 1, 'calendar');
  assert.equal((await boardSummary(s.db, pack, later)).needs.filter((n) => n.requests?.includes(id)).length, 0, 'no card while it is marked');
  await s.post(`/desk/r/${id}`, { action: 'not-spam' }, BOARD);
  const [card] = (await boardSummary(s.db, pack, later)).needs.filter((n) => n.requests?.includes(id));
  assert.equal(card.tone, 'late', 'the deadline is the one it always had');
  assert.equal((await recordsViews(s.db, pack, now)).length, 1);
});

test('no list, count or map holds spam', async () => {
  const s = site();
  const real = await s.send({ kind: 'architectural', title: 'Fence', where: '4 Orchard Lane' });
  const junk = await s.send({ kind: 'architectural', title: 'Cheap fences', where: '4 Orchard Lane' });
  await s.db.prepare("INSERT INTO people (id, email, created_at) VALUES ('p_sender123', 'sender@example.org', '2026-01-01T00:00:00Z')").run();
  await s.db.prepare("UPDATE requests SET opened_by = 'p_sender123', created_at = ?").bind(`${dueDate(now, -5, 'calendar')}T12:00:00Z`).run();
  await s.db.prepare("UPDATE request_events SET at = ?").bind(`${dueDate(now, -5, 'calendar')}T12:00:00Z`).run();
  await s.db.prepare("INSERT INTO request_answers (request_id, form_id, answers) SELECT id, 'exterior-change', '[]' FROM requests WHERE 1 ON CONFLICT DO NOTHING").run();
  const user = { who: BOARD, canAct: true };
  const counted = async () => ({
    open: (await deskHomeFor(s.db, pack, now, user)).requests!.length,
    waiting: (await boardSummary(s.db, pack, now)).needs.find((n) => n.label === 'Waiting for a reply')?.title,
    changed: (await recentChanges(s.db, pack, dueDate(now, -7, 'calendar'))).find((l) => l.startsWith('Requests:')),
    map: (await mapNotes(s.db)).requests.length,
    people: (await listPeople(s.db))[0].requests,
    form: (await requestCounts(s.db)).get('exterior-change')?.n,
    reviews: (await reviewQueue(s.db)).length,
    home: (await othersAt(s.db, { id: real.id, where_text: '4 Orchard Lane' })).length,
  });
  const before = await counted();
  assert.deepEqual(before, { open: 2, waiting: '2 requests have had no answer for 2 days or more', changed: 'Requests: 2 new, 0 closed.', map: 2, people: 2, form: 2, reviews: 2, home: 1 });
  await act(s.db, junk.id, { action: 'spam' });
  assert.deepEqual(await counted(), { open: 1, waiting: '1 request has had no answer for 2 days or more', changed: 'Requests: 1 new, 0 closed.', map: 1, people: 1, form: 1, reviews: 1, home: 0 });
  assert.match(await s.text('/desk/people/p_sender123', BOARD), new RegExp(`${junk.id}</a>[^<]*<small>[^<]*</small> <span class="badge owner">Spam`));
  await act(s.db, junk.id, { action: 'not-spam' });
  assert.deepEqual(await counted(), before, 'back in all of them');
});

test('nothing else can be done with spam until the mark is off', async () => {
  const s = site();
  const { id } = await s.send();
  await s.post(`/desk/r/${id}`, { action: 'spam' }, BOARD);
  const page = main(await s.text(`/desk/r/${id}`, BOARD));
  assert.deepEqual([...page.matchAll(/name="action" value="([^"]+)"/g)].map((m) => m[1]), ['not-spam']);
  assert.doesNotMatch(page, /Read-only view/);
  for (const fields of [{ action: 'reply', text: 'Hello' }, { action: 'note', text: 'Hm' }, { action: 'status', status: 'new' }, { action: 'sort', kind: 'question', urgency: 'routine', part: '' }, { action: 'board-only' }]) {
    const res = await s.post(`/desk/r/${id}`, fields as unknown as Record<string, string>, BOARD);
    assert.equal(res.status, 422, fields.action);
    assert.match(await res.text(), /is marked as spam\. Press &quot;Not spam&quot; first/, fields.action);
  }
  assert.equal((await s.post(`/desk/r/${id}`, { action: 'spam' }, BOARD)).status, 303, 'a second press is harmless');
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'spam'").first<{ n: number }>())!.n, 1);
  await s.post(`/desk/r/${id}`, { action: 'not-spam' }, BOARD);
  assert.equal((await s.post(`/desk/r/${id}`, { action: 'not-spam' }, BOARD)).status, 303);
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'not-spam'").first<{ n: number }>())!.n, 1);
});

test('a reply written while someone else marked it is not posted', async () => {
  const s = site();
  const { id } = await s.send();
  // The mark lands between the moment the reply is checked and the moment it is saved.
  const slow: Database = {
    prepare: (sql) => s.db.prepare(sql),
    batch: async (statements) => {
      await act(s.db, id, { action: 'spam' });
      return s.db.batch(statements);
    },
  };
  assert.match((await act(slow, id, { action: 'reply', text: 'Thanks!' }))!, /is marked as spam/);
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM request_events WHERE kind = 'reply'").first<{ n: number }>())!.n, 0);
  assert.equal((await s.row(id))!.spam_was, 'new');
});

test('sharing one with the manager while someone else marks it changes nothing', async () => {
  const s = site();
  const { id } = await s.send({ kind: 'concern', title: 'About the manager' });
  await act(s.db, id, { action: 'board-only' });
  const slow: Database = {
    prepare: (sql) => s.db.prepare(sql),
    batch: async (statements) => {
      await act(s.db, id, { action: 'spam' });
      return s.db.batch(statements);
    },
  };
  assert.match((await act(slow, id, { action: 'share' }))!, /is marked as spam/);
  assert.equal((await s.db.prepare('SELECT board_only FROM requests WHERE id = ?').bind(id).first<{ board_only: string }>())!.board_only, 'board', 'the manager still does not see it');
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'share'").first<{ n: number }>())!.n, 0);

  await act(s.db, id, { action: 'not-spam' });
  assert.equal(await act(s.db, id, { action: 'share' }), null, 'and once the mark is off, it can be shared');
  assert.equal((await s.db.prepare('SELECT board_only FROM requests WHERE id = ?').bind(id).first<{ board_only: string | null }>())!.board_only, null);
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'share'").first<{ n: number }>())!.n, 1);
});

test('a message or a file on its way to or from the sender stops when it is marked', async () => {
  const s = site();
  const { id, link } = await s.send();
  await s.db.prepare("INSERT INTO request_files (id, request_id, event_id, added_by, created_at, kind, content_type, bytes, sha256) SELECT 'f_abcdefghijklmnop', ?, MIN(id), 'requester', '2026-01-01T00:00:00Z', 'photo', 'image/png', 3, 'x' FROM request_events WHERE request_id = ?").bind(id, id).run();
  s.files.set(`requests/${id}/f_abcdefghijklmnop`, new Uint8Array([1, 2, 3]));
  // The mark lands while the file is being fetched.
  s.env.FILES!.get = (async (key: string) => {
    await act(s.db, id, { action: 'spam' });
    return { body: new Blob([s.files.get(key)! as BlobPart]).stream(), size: 3 };
  }) as unknown as NonNullable<Env['FILES']>['get'];
  assert.equal((await s.get(`${link}/f/f_abcdefghijklmnop`)).status, 404);
  assert.equal((await s.get(`/desk/r/${id}/f/f_abcdefghijklmnop`, BOARD)).status, 200, 'staff still get it');

  // The mark lands after the page looked the request up, and before the message is saved.
  await act(s.db, id, { action: 'not-spam' });
  const before = s.sent.length;
  s.env.FORM_LIMIT = { limit: async () => (await act(s.db, id, { action: 'spam' }), { success: true }) } as unknown as Env['FORM_LIMIT'];
  const res = await s.post(link, { message: 'Buy now' });
  assert.equal(res.headers.get('location'), link, 'it does not say the message was added');
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM request_events WHERE kind = 'message'").first<{ n: number }>())!.n, 0);
  assert.equal(s.sent.length, before, 'and staff get no email about it');
});

test('a decision or a line on the records log is kept, not put away as junk', async () => {
  const s = site();
  const { id } = await s.send({ kind: 'records', title: 'Minutes' });
  const line = { asked_on: now, due_on: null, who: 'Pat Example', what: 'Minutes', came: 'site', outcome: 'open', answered_on: null, gave: null, held: null, held_note: null, fee_cents: null, links: null, note: null };
  const logged = (await addRecords(s.db, line as unknown as Parameters<typeof addRecords>[1], id, BOARD))!;
  assert.match((await act(s.db, id, { action: 'spam' }))!, /can't be marked as spam/);
  const offered = async (request: string) => /value="spam"/.test(await s.text(`/desk/r/${request}`, BOARD));
  assert.equal(await offered(id), false, 'so the button is not there');
  await archiveRecords(s.db, logged, true, BOARD);
  assert.equal(await offered(id), true);
  assert.equal(await act(s.db, id, { action: 'spam' }), null, 'once it is off the log, it can be');
  await archiveRecords(s.db, logged, false, BOARD);
  assert.equal((await getRecords(s.db, logged))!.archived, 1, 'and then it stays off');

  const change = await s.send({ kind: 'architectural', title: 'Fence' });
  await s.db.prepare("INSERT INTO review_decisions (request_id, decided_on, outcome, about, created_at, created_by, updated_at, updated_by) VALUES (?1, ?2, 'approved', 'Fence', ?2, ?3, ?2, ?3)").bind(change.id, now, BOARD).run();
  assert.match((await act(s.db, change.id, { action: 'spam' }))!, /can't be marked as spam/);
  assert.equal(await offered(change.id), false, 'not even before the letter is sent');
});

test('the manager can mark spam too, but not what only the board sees, and someone who only looks cannot', async () => {
  const s = site();
  const { id } = await s.send();
  assert.equal((await s.post(`/desk/r/${id}`, { action: 'spam' }, MANAGER)).status, 303);
  assert.match(main(await s.text('/desk/requests?show=spam', MANAGER)), new RegExp(id));

  const kept = await s.send({ kind: 'concern', title: 'About the manager' });
  await act(s.db, kept.id, { action: 'board-only' });
  assert.equal((await s.post(`/desk/r/${kept.id}`, { action: 'spam' }, MANAGER)).status, 404);
  assert.match((await act(s.db, kept.id, { action: 'spam' }, true))!, /no longer exists/);
  await act(s.db, kept.id, { action: 'spam' });
  assert.doesNotMatch(await s.text('/desk/requests?show=spam', MANAGER), new RegExp(kept.id));
  assert.doesNotMatch(await s.text(`/desk/requests?marked=${kept.id}`, MANAGER), new RegExp(kept.id));

  await s.db.prepare("INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('look@example.org', 'look', '2026-12-01T00:00:00Z', ?)").bind(BOARD).run();
  const page = main(await s.text(`/desk/r/${id}`, 'look@example.org'));
  assert.match(page, /Marked as spam on/);
  assert.doesNotMatch(page, /<form/);
  assert.equal((await s.post(`/desk/r/${id}`, { action: 'not-spam' }, 'look@example.org')).status, 403);
});
