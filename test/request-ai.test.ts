import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DeskUser } from '../src/access.ts';
import type { LibraryManifest, Pack } from '../src/types.ts';
import type { Statement } from '../src/db.ts';
import { handle, type Env } from '../src/index.ts';
import { applyStaffAction } from '../src/requests.ts';
import { saveDecision, sendLetter } from '../src/reviews.ts';
import { dueDate, showDate, today } from '../src/clocks.ts';
import { librarySql, loadDocument } from '../src/library-text.ts';
import { gapIn } from '../src/gaps.ts';
import { forReplyBox, promisesIn, readSorting, saveSuggestion, sortPrompt, suggestionFor } from '../src/request-ai.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const MANAGER = 'manager@example.org';

type Message = { role: string; content: string };
interface Asked {
  model: string;
  system: string;
  user: string;
}
/** An AI that sorts with `sorted` and drafts `reply`, and remembers what it was given. */
function fakeAi(sorted: string | (() => string), reply = 'Hello,\n\nThank you for writing. [1]') {
  const asked: Asked[] = [];
  const run = async (model: string, input: unknown) => {
    const { messages } = input as { messages: Message[] };
    asked.push({ model, system: messages[0].content, user: messages[1].content });
    const sorting = messages[0].content.startsWith('You sort the requests');
    return { choices: [{ message: { content: sorting ? (typeof sorted === 'string' ? sorted : sorted()) : reply } }], usage: { neurons: 5 } };
  };
  return { asked, ai: { run } as unknown as NonNullable<Env['AI']> };
}

const REPAIR = 'KIND: maintenance\nSOON: soon\nPART: gutters\nDANGER: no\nWHY: A gutter is loose.\nLANGUAGE: English\nSEARCH: gutter repair rowhome';

/** The same records, opened by the board or by a manager who gets requests only. */
function desks(extra: Partial<Env> = {}) {
  const sent: Array<{ to: string | string[]; subject: string; text?: string }> = [];
  const db = testDatabase();
  const shared: Env = {
    DB: db,
    EMAIL: { send: async (m) => (sent.push(m), {}) },
    EMAIL_FROM: 'app@example.org',
    NOTICES: 'requester',
    STAFF_EMAILS: BOARD,
    REQUEST_STAFF_EMAILS: MANAGER,
    ...extra,
  };
  return { db, sent, board: { ...shared, DEV_STAFF_EMAIL: BOARD } as Env, manager: { ...shared, DEV_STAFF_EMAIL: MANAGER } as Env };
}

/** Puts the demo's documents in, for the AI to read. */
function loadLibrary(db: ReturnType<typeof testDatabase>): void {
  const demo = new URL('../packs/demo/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('library.json', demo), 'utf8')) as LibraryManifest;
  db.exec(librarySql(manifest.documents.map((d) => loadDocument(d, readFileSync(new URL(d.file, demo), 'utf8'))), 'test'));
}

async function call(env: Env, path: string, fields?: Record<string, string>, user?: DeskUser) {
  const init = fields ? { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) } : {};
  const res = await handle(new Request(origin + path, init), env, pack, undefined, user);
  return { status: res.status, to: res.headers.get('location') || '', body: await res.text() };
}

const GUTTER = { kind: 'question', title: 'Gutter hanging loose', body: 'The gutter at 8 Orchard Lane hangs loose. Call me at 555-0142 or write to pat@example.org. Pat Moss', where: '8 Orchard Lane', urgency: 'routine', name: 'Pat Moss', email: 'pat@example.org', phone: '555-0142' };
async function send(env: Env, fields: Record<string, string> = GUTTER) {
  const res = await call(env, '/request', fields);
  assert.equal(res.status, 303, res.body);
  const { id } = (await env.DB!.prepare('SELECT id FROM requests ORDER BY rowid DESC LIMIT 1').first<{ id: string }>())!;
  return { id, here: `/desk/r/${id}`, link: res.to.replace('?new=1', '') };
}
const row = (env: Env, id: string) => env.DB!.prepare('SELECT * FROM requests WHERE id = ?').bind(id).first<{ kind: string; urgency: string; part_id: string | null; status: string }>();
const events = async (env: Env, id: string) => (await env.DB!.prepare('SELECT * FROM request_events WHERE request_id = ? ORDER BY id').bind(id).all<{ kind: string; public: number; detail: string }>()).results;

test('the AI answers are read line by line, and choices the site does not know are dropped', () => {
  const parts = ['gutters', 'roof'];
  assert.deepEqual(readSorting(REPAIR, parts), { kind: 'maintenance', urgency: 'soon', part: 'gutters', why: 'A gutter is loose.', danger: false, language: null, words: 'gutter repair rowhome' });
  const loud = readSorting('**KIND:** Maintenance.\n**SOON:** urgent\n**PART:** chimney\n**DANGER:** Yes\n**WHY:** Gas smell.\n**LANGUAGE:** Spanish\n**SEARCH:** none', parts)!;
  assert.deepEqual([loud.kind, loud.urgency, loud.part, loud.danger, loud.language, loud.words], ['maintenance', 'urgent', null, true, 'Spanish', '']);
  assert.equal(readSorting('KIND: constructor\nSOON: soon', parts), null);
  assert.equal(readSorting('Sure, I can help with that!', parts), null);
  assert.match(sortPrompt(pack), /- gutters: Gutters/);
});

test('a draft loses its citations on the way to the reply box, and gaps and promises are found', () => {
  assert.equal(forReplyBox('Yours to clear [1]. We look after the roof [2, 3].\n* One\n* Two'), 'Yours to clear. We look after the roof.\n- One\n- Two');
  assert.equal(gapIn('Someone comes [fill in: the day].'), '[fill in: the day]');
  assert.equal(gapIn('Someone comes \\[fill in: the day\\].'), '[fill in: the day]', 'the editor may escape a bracket');
  assert.equal(gapIn('Thank you, [name removed].'), '[name removed]');
  assert.equal(gapIn('See [the rules](/library/rules/1) and [1].'), null);
  assert.deepEqual(promisesIn('Thank you. We will send someone on Friday. The association looks after it. The board is going to vote.'), ['We will send someone on Friday.', 'The board is going to vote.']);
});

test('staff ask, and the AI gets the request without who sent it, notes or the paid model', async () => {
  const { asked, ai } = fakeAi(REPAIR, 'Hello,\n\nThank you for telling us about the gutter. The manager decides who pays. [1]\n\n[fill in: who will look at it, and when]');
  const { board, sent, db } = desks({ AI: ai, BOARD_AI_MODEL: 'anthropic/claude-sonnet-5.6', BOARD_AI_GATEWAY: 'board' });
  loadLibrary(db);
  const { id, here, link } = await send(board);
  await call(board, here, { action: 'note', text: 'Secret: she is behind on dues.' });
  await call(board, link, { message: 'It got worse. Regards, Pat Moss, 8 Orchard Lane' });
  sent.length = 0;

  const before = await call(board, here);
  assert.match(before.body, /Ask an AI for a first draft/);
  assert.equal(asked.length, 0, 'nothing runs until someone asks');
  const res = await call(board, here, { action: 'suggest' });
  assert.deepEqual([res.status, res.to], [303, `${here}#h-ai`]);

  assert.equal(asked.length, 2);
  for (const { model, user } of asked) {
    assert.match(model, /^@cf\//, "the site's own free model");
    assert.match(user, /gutter .*hangs loose/i);
    assert.match(user, /It got worse/);
    for (const secret of ['Pat', 'Moss', '8 Orchard', '555-0142', 'pat@example.org', 'behind on dues', 'Secret']) assert.ok(!user.includes(secret), secret);
  }
  assert.match(asked[1].user, /\[1\] /, 'the draft has passages to cite');

  const page = (await call(board, here)).body;
  assert.match(page, /What the AI suggests/);
  assert.match(page, /<mark>\[fill in: who will look at it, and when\]<\/mark>/);
  assert.match(page, /href="#source-1"/);
  assert.match(page, new RegExp(`for ${BOARD.replace('.', '\\.')}`));
  assert.deepEqual({ ...(await row(board, id)) }.kind, 'question', 'nothing changed');
  assert.equal((await events(board, id)).filter((ev) => ev.kind === 'reply').length, 0, 'nothing was posted');
  assert.equal(sent.length, 0, 'nothing was sent');
  assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'ai-suggest' AND target = ?").bind(id).first<{ n: number }>())!.n, 1);
  assert.doesNotMatch((await call(board, link)).body, /AI suggests|fill in/, 'the sender sees none of it');
});

test('the draft goes in the box, a gap keeps it from going out, and posting uses it up', async () => {
  const { ai } = fakeAi(REPAIR, 'Hello,\n\nThe manager decides who pays. [1]\n\n[fill in: when]');
  const { board, sent } = desks({ AI: ai });
  const { id, here } = await send(board);
  await call(board, here, { action: 'suggest' });
  sent.length = 0;
  const box = (await call(board, `${here}?draft=1`)).body;
  const typed = /<textarea id="text"[^>]*>([^<]*)<\/textarea>/.exec(box)![1];
  assert.equal(typed, 'Hello,\n\nThe manager decides who pays.\n\n[fill in: when]');
  assert.match(box, /This is the AI's draft/);

  const refused = await call(board, here, { action: 'reply', text: typed });
  assert.equal(refused.status, 422);
  assert.match(refused.body, /The reply still has \[fill in: when\] in it/);
  assert.ok(refused.body.includes('>Hello,\n\nThe manager decides who pays.'), 'what they wrote is still in the box');
  assert.equal(sent.length, 0);
  assert.equal((await call(board, here, { action: 'note', text: typed })).status, 303, 'a note may keep one');
  assert.ok(await suggestionFor(board.DB!, id), 'a note uses nothing up');

  assert.equal((await call(board, here, { action: 'reply', text: 'Hello, someone comes on Friday.' })).status, 303);
  assert.equal(sent.length, 1);
  assert.equal(await suggestionFor(board.DB!, id), null);
  assert.match((await call(board, `${here}?draft=1`)).body, /<textarea id="text"[^>]*><\/textarea>/, 'an old link to the draft opens an empty box');
});

test('the AI never reads a request only the board sees or a closed one, and forgets what it said about them', async () => {
  const { asked, ai } = fakeAi(REPAIR);
  const { board, manager } = desks({ AI: ai });
  const kept = await send(board, { ...GUTTER, kind: 'concern', to: 'board' });
  assert.equal((await board.DB!.prepare('SELECT board_only FROM requests WHERE id = ?').bind(kept.id).first<{ board_only: string }>())!.board_only, 'sender');
  assert.doesNotMatch((await call(board, kept.here)).body, /id="h-ai"/);
  assert.equal((await call(board, kept.here, { action: 'suggest' })).status, 422);
  assert.equal((await call(manager, kept.here, { action: 'suggest' })).status, 404);
  assert.equal(asked.length, 0);

  const { id, here } = await send(board);
  assert.equal((await call(manager, here, { action: 'suggest' })).status, 303, 'the manager may ask about the rest');
  assert.equal((await call(board, here, { action: 'board-only' })).status, 303);
  assert.equal(await suggestionFor(board.DB!, id), null);
  const late = { sorting: { kind: 'other', urgency: 'routine', part: null, why: '', danger: false, language: null }, reply: 'x', sources: [], model: 'm', neurons: 0 } as const;
  assert.equal(await saveSuggestion(board.DB!, id, { ...late, sources: [] }, 0, BOARD), false, 'an answer that comes back late is dropped');
  assert.equal(await suggestionFor(board.DB!, id), null);
  await call(board, here, { action: 'share' });
  await call(board, here, { action: 'suggest' });
  assert.ok(await suggestionFor(board.DB!, id));
  await call(board, here, { action: 'status', status: 'closed' });
  assert.equal(await suggestionFor(board.DB!, id), null);
  assert.equal((await call(board, here, { action: 'suggest' })).status, 422);
});

test('a draft that finishes after someone replied is dropped, so an answered request gets no old draft', async () => {
  let meanwhile = async () => {};
  const { ai } = fakeAi(REPAIR);
  const slow = { run: async (...args: Parameters<typeof ai.run>) => (await meanwhile(), ai.run(...args)) } as typeof ai;
  const { board, manager, db } = desks({ AI: slow });
  const { id, here } = await send(board);
  meanwhile = async () => {
    meanwhile = async () => {};
    assert.equal((await call(manager, here, { action: 'reply', text: 'Someone comes on Friday.' })).status, 303);
  };
  const res = await call(board, here, { action: 'suggest' });
  assert.equal(res.status, 422);
  assert.match(res.body, /Someone replied, closed the request or kept it to the board/);
  assert.equal(await suggestionFor(db, id), null);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM audit_log WHERE action = 'ai-suggest'").first<{ n: number }>())!.n, 0);
  assert.equal((await call(board, here, { action: 'suggest' })).status, 303, 'asking again reads the reply too');
});

test('the AI stops reading the moment a request is kept to the board', async () => {
  for (const [after, calls] of [[1, 1], [0, 0]]) {
    const { asked, ai } = fakeAi(REPAIR);
    const { board, db } = desks({ AI: ai });
    const { id, here } = await send(board);
    // Kept to the board after the first answer, or before the first question.
    const keep = () => db.exec("UPDATE requests SET board_only = 'board'");
    const run = async (...args: Parameters<typeof ai.run>) => {
      const answer = await ai.run(...args);
      if (after) keep();
      return answer;
    };
    // The published answers are read last, after the check on the request itself.
    if (!after) board.DB = { ...db, prepare: (sql) => (sql.includes('FROM answers') && keep(), db.prepare(sql)) };
    const res = await call({ ...board, AI: { run } as typeof ai }, here, { action: 'suggest' });
    assert.equal(res.status, 422);
    assert.match(res.body, /kept it to the board while the AI was reading/);
    assert.equal(asked.length, calls);
    assert.equal(await suggestionFor(db, id), null);
  }
});

test('the review screen refuses a reply with a gap in it too', async () => {
  const { board, sent } = desks();
  const { id } = await send(board, { ...GUTTER, kind: 'architectural' });
  sent.length = 0;
  const res = await call(board, `/desk/reviews/${id}`, { action: 'ask', text: 'Please send the plan for [address removed].' });
  assert.equal(res.status, 422);
  assert.match(res.body, /The reply still has \[address removed\] in it/);
  assert.equal(sent.length, 0);
});

test('a mark where something was taken out stays in the draft, for a person to fill in', async () => {
  const { ai } = fakeAi(REPAIR, 'Hello,\n\nPlease confirm [address removed]. [note: internal] Thank you.');
  const { board } = desks({ AI: ai });
  const { here } = await send(board);
  await call(board, here, { action: 'suggest' });
  const page = (await call(board, `${here}?draft=1`)).body;
  assert.match(page, /<mark>\[address removed\]<\/mark>/);
  assert.doesNotMatch(page, /note: internal/);
  assert.equal((await call(board, here, { action: 'reply', text: 'Please confirm [address removed]. Thank you.' })).status, 422);
});

test('an AI that fails or rambles changes nothing, and a read-only sign-in cannot ask', async () => {
  const { asked, ai } = fakeAi('I would be happy to help!');
  const { board } = desks({ AI: ai });
  const { id, here } = await send(board);
  const res = await call(board, here, { action: 'suggest' });
  assert.equal(res.status, 503);
  assert.match(res.body, /The AI didn't answer|The AI didn&#39;t answer/);
  assert.equal(asked.length, 2, 'it tries twice');
  assert.equal(await suggestionFor(board.DB!, id), null);

  const viewer: DeskUser = { who: 'service token (read-only)', canAct: false };
  assert.equal((await call(board, here, { action: 'suggest' }, viewer)).status, 403);
  assert.doesNotMatch((await call(board, here, undefined, viewer)).body, /value="suggest"|value="sort"/);

  const off = desks();
  const other = await send(off.board);
  assert.doesNotMatch((await call(off.board, other.here)).body, /id="h-ai"/);
  assert.equal((await call(off.board, other.here, { action: 'suggest' })).status, 503);
  assert.match((await call(off.board, other.here)).body, /Change how it's sorted/, 'people can sort without an AI');
});

test('a danger, another language, a promise and news since are pointed out', async () => {
  const { ai } = fakeAi('KIND: maintenance\nSOON: urgent\nPART: none\nDANGER: yes\nWHY: It smells of gas.\nLANGUAGE: Spanish\nSEARCH: gas leak', 'Hello,\n\nLeave the house and call 911. We will come today. See [the rules](https://bad.example/x) [note: hidden].');
  const { board } = desks({ AI: ai });
  const { here, link } = await send(board);
  await call(board, here, { action: 'suggest' });
  const page = (await call(board, here)).body;
  assert.match(page, /This may be a danger right now/);
  assert.match(page, /The request is in Spanish/);
  assert.match(page, /Check what it says someone will do:<\/strong> "We will come today\."/);
  assert.doesNotMatch(page, /bad\.example|hidden\]/, 'no links or notes of its own');
  assert.doesNotMatch(page, /More has been said since/);
  await call(board, link, { message: 'Now it is worse.' });
  assert.match((await call(board, here)).body, /More has been said since/);
  await call(board, here, { action: 'clear-suggestion' });
  assert.match((await call(board, here)).body, /Ask an AI for a first draft/);
});

test('sorting changes the kind, how soon and the part, tells staff only, and keeps the number', async () => {
  const { board, manager, sent } = desks();
  const { id, here, link } = await send(board);
  sent.length = 0;
  assert.equal((await call(manager, here, { action: 'sort', kind: 'maintenance', urgency: 'soon', part: 'gutters' })).status, 303);
  const now = (await row(board, id))!;
  assert.deepEqual([now.kind, now.urgency, now.part_id], ['maintenance', 'soon', 'gutters']);
  const note = (await events(board, id)).at(-1)!;
  assert.deepEqual([note.kind, note.public], ['note', 0]);
  assert.match(note.detail, /^Changed how it's sorted\. About: .+ \(was: .+\)\. How soon: .+\. Part of the house: Gutters \(was: none\)\.$/);
  assert.equal(sent.length, 0);
  assert.doesNotMatch((await call(board, link)).body, /Changed how it/);

  const count = (await events(board, id)).length;
  await call(board, here, { action: 'sort', kind: 'maintenance', urgency: 'soon', part: 'gutters' });
  assert.equal((await events(board, id)).length, count, 'saving the same again says nothing');
  for (const bad of [{ kind: 'toString', urgency: 'soon', part: '' }, { kind: 'other', urgency: 'never', part: '' }, { kind: 'other', urgency: 'soon', part: 'moat' }]) {
    assert.equal((await call(board, here, { action: 'sort', ...bad })).status, 422, JSON.stringify(bad));
  }
  await call(board, here, { action: 'status', status: 'closed' });
  assert.equal((await call(board, here, { action: 'sort', kind: 'other', urgency: 'soon', part: '' })).status, 422);
  assert.equal((await row(board, id))!.kind, 'maintenance');
});

test('a records request someone sent as a question gets the deadline from the day it came in', async () => {
  const { asked, ai } = fakeAi('KIND: records\nSOON: routine\nPART: none\nDANGER: no\nWHY: They ask for minutes.\nLANGUAGE: English\nSEARCH: minutes');
  const { board } = desks({ AI: ai });
  const { id, here, link } = await send(board, { ...GUTTER, title: 'Minutes', body: 'May I have the minutes from last spring?' });
  const came = new Date(Date.now() - 4 * 86_400_000);
  await board.DB!.prepare('UPDATE requests SET created_at = ? WHERE id = ?').bind(came.toISOString(), id).run();
  const rule = pack.law!.clocks.find((c) => c.id === 'records-request')!;
  const start = today(pack.community.timeZone || 'UTC', came);
  const due = dueDate(start, rule.days, rule.dayKind);
  await call(board, here, { action: 'suggest' });
  assert.ok(asked[1].user.includes(`the association has to answer it by ${showDate(due)}`), 'the draft can say so too');
  assert.ok((await call(board, here)).body.includes(`counted from the day it came in: ${showDate(due)}`), 'said before anyone saves it');

  await call(board, here, { action: 'sort', kind: 'records', urgency: 'routine', part: '' });
  const clocks = async () => (await board.DB!.prepare('SELECT started_on, due_on, stopped_on FROM clocks WHERE request_id = ?').bind(id).all<{ started_on: string; due_on: string }>()).results.map((c) => ({ ...c }));
  assert.deepEqual(await clocks(), [{ started_on: start, due_on: due, stopped_on: null }]);
  assert.ok((await call(board, link)).body.includes(`An answer is due by ${showDate(due)}`), 'the sender sees the deadline');

  await call(board, here, { action: 'sort', kind: 'question', urgency: 'routine', part: '' });
  assert.equal((await clocks()).length, 1, 'a deadline the law may set is not stopped without a person');
  assert.match((await events(board, id)).at(-1)!.detail, /The records deadline still runs/);
  await call(board, here, { action: 'sort', kind: 'records', urgency: 'routine', part: '' });
  assert.equal((await clocks()).length, 1, 'and it is not started twice');
});

test('a request keeps its kind while its decision clock runs, but not how soon', async () => {
  const { board, manager } = desks();
  const { id, here } = await send(board, { ...GUTTER, kind: 'architectural' });
  assert.equal((await call(manager, here, { action: 'start-clock' })).status, 303);
  const res = await call(board, here, { action: 'sort', kind: 'question', urgency: 'routine', part: '' });
  assert.equal(res.status, 422);
  assert.match(res.body, /its decision clock is running/);
  assert.equal((await call(board, here, { action: 'sort', kind: 'architectural', urgency: 'soon', part: 'roof' })).status, 303);
  assert.deepEqual([(await row(board, id))!.kind, (await row(board, id))!.urgency], ['architectural', 'soon']);
});

test('a decision clock cannot start on a request that is being sorted as something else', async () => {
  const { board, db } = desks();
  const { id } = await send(board, { ...GUTTER, kind: 'architectural' });
  // Someone sorts it between the moment it's read and the moment the clock is saved.
  const racing = { ...db, batch: async <T>(statements: Statement[]) => (db.exec("UPDATE requests SET kind = 'question'"), db.batch<T>(statements)) };
  assert.equal(await applyStaffAction(racing, pack, id, BOARD, { action: 'start-clock' }), 'Only architectural requests have a decision clock.');
  assert.equal((await db.prepare('SELECT count(*) AS n FROM clocks').first<{ n: number }>())!.n, 0);
  assert.equal((await row(board, id))!.status, 'new');
});

test('the decision letter uses up a draft written before it', async () => {
  const { ai } = fakeAi('KIND: architectural\nSOON: routine\nPART: none\nDANGER: no\nWHY: A shed.\nLANGUAGE: English\nSEARCH: shed');
  const { board, manager, db } = desks({ AI: ai });
  const { id, here } = await send(board, { ...GUTTER, kind: 'architectural', title: 'A shed' });
  await call(manager, here, { action: 'suggest' });
  assert.ok(await suggestionFor(db, id));
  const now = new Date();
  const decision = { outcome: 'approved', changes: [], about: 'A shed', place: null, decided_on: today(pack.community.timeZone || 'UTC', now), how: null, vote: null, conditions: null, reasons: null, variance: null, finish_by: null, source: null } as const;
  assert.ok(await saveDecision(db, id, { ...decision, changes: [] }, 0, BOARD, now));
  assert.ok(await suggestionFor(db, id), 'a decision nobody was told about uses nothing up');
  assert.ok(await sendLetter(db, pack, id, 'Your request is approved.', 1, BOARD, now));
  assert.equal(await suggestionFor(db, id), null);
});

test('an architectural request is read on the review screen, or here for a requests-only sign-in', async () => {
  const { asked, ai } = fakeAi('KIND: architectural\nSOON: routine\nPART: none\nDANGER: no\nWHY: A shed.\nLANGUAGE: English\nSEARCH: shed', 'Hello,\n\nThank you for the plans for the shed. This should be approved. How tall is it?');
  const { board, manager } = desks({ AI: ai });
  const { here } = await send(board, { ...GUTTER, kind: 'architectural', title: 'A shed', body: 'A small shed in the back.' });
  assert.doesNotMatch((await call(board, here)).body, /id="h-ai"/);
  assert.equal((await call(board, here, { action: 'suggest' })).status, 422);
  assert.equal((await call(manager, here, { action: 'suggest' })).status, 303);
  assert.match(asked[1].user, /fill in the form "Exterior change request"/);
  const page = (await call(manager, here)).body;
  assert.match(page, /How tall is it\?/);
  assert.doesNotMatch(page, /should be approved/);
});

test('the forms that send a request say an AI may read it, only where there is one', async () => {
  const { ai } = fakeAi(REPAIR);
  const on = desks({ AI: ai }).board;
  const off = desks().board;
  for (const path of ['/request', '/forms/repair']) {
    assert.match((await call(on, path)).body, /can ask this site(?:'|&#39;)s AI to suggest how to sort/, path);
    assert.doesNotMatch((await call(off, path)).body, /AI to suggest how to sort/, path);
  }
  assert.match((await call(on, '/request')).body, /never gets a request that only the board sees/);
});
