import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { applyStaffAction, type StaffAction } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { lonlat } from '../viewer/geo.js';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const MANAGER = 'manager@example.org';

/** The same records, opened by the board or by a manager who gets requests only. */
function desks(extra: Partial<Env> = {}) {
  const sent: Array<{ to: string | string[]; subject: string; text?: string }> = [];
  const shared: Env = {
    DB: testDatabase(),
    ASSETS: { fetch: async () => new Response('no', { status: 404 }) },
    EMAIL: { send: async (m) => (sent.push(m), {}) },
    EMAIL_FROM: 'app@example.org',
    NOTICES: 'staff',
    STAFF_EMAILS: BOARD,
    REQUEST_STAFF_EMAILS: MANAGER,
    ...extra,
  };
  return { board: { ...shared, DEV_STAFF_EMAIL: BOARD } as Env, manager: { ...shared, DEV_STAFF_EMAIL: MANAGER } as Env, sent };
}

const get = (env: Env, path: string) => handle(new Request(`${origin}${path}`), env, pack);
const post = (env: Env, path: string, fields: Record<string, string>) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack);
const text = async (env: Env, path: string) => (await get(env, path)).text();

async function send(env: Env): Promise<string> {
  const res = await post(env, '/request', { kind: 'architectural', title: 'New fence', body: 'Cedar, two rails.', where: '4 Orchard Lane', urgency: 'routine', email: 'owner@example.org' });
  assert.equal(res.status, 303);
  return (await env.DB!.prepare('SELECT id FROM requests ORDER BY rowid DESC LIMIT 1').first<{ id: string }>())!.id;
}

test('every staff page outside the requests desk is closed to a requests-only sign-in', async () => {
  const { board, manager } = desks();
  const id = await send(board);
  // The Screenshots script lists the desk's pages, so a page added there is checked here too.
  const listed = [...readFileSync(new URL('../scripts/screenshots.ts', import.meta.url), 'utf8').matchAll(/path: '(\/desk[^']*)'/g)].map((m) => m[1]);
  const closed = listed.filter((p) => !['/desk', '/desk/requests', '/desk/help'].includes(p.replace(/\?.*$/, '')) && !p.startsWith('/desk/r/'));
  assert.ok(closed.length > 20, 'the list was found');
  closed.push('/desk/board/projects.csv', '/desk/board/calendar.ics', '/desk/board/calendar/links', '/desk/board/import?kind=project', '/desk/map/map.json', '/desk/map/added.json', '/desk/forms/rsvp.csv', '/desk/people/p_abcdefgh', '/desk/not-a-page');
  for (const path of closed) {
    const res = await get(manager, path);
    assert.equal(res.status, 403, path);
    assert.match(await res.text(), /Your sign-in opens requests only/, path);
    assert.equal((await post(manager, path, { action: 'x' })).status, 403, `POST ${path}`);
  }
  assert.equal((await get(board, '/desk/board/projects')).status, 200, 'the board still gets in');
  for (const path of ['/desk/requests', `/desk/r/${id}`, '/desk/board/projects']) assert.match(await text(manager, path), /href="\/desk\/sign-out"/, `${path} has a way to sign out`);
  assert.equal((await get({ ...manager, ACCESS_TEAM_DOMAIN: 'https://team.example' }, '/desk/sign-out')).headers.get('location'), '/cdn-cgi/access/logout');
  for (const path of ['/desk/requests', '/desk/requests?show=closed', `/desk/r/${id}`]) assert.equal((await get(manager, path)).status, 200, path);
  assert.equal((await get(manager, '/desk')).headers.get('location'), '/desk/requests', 'straight to the one page they have');
  assert.doesNotMatch(await text(manager, '/desk/help'), /\/desk\/(board|map|forms|people|reviews|news|answers)/, 'their Help is about requests');
  assert.equal((await post(manager, '/desk/help', { action: 'x' })).status, 403, 'and takes nothing');
});

test('the requests desk works for a requests-only sign-in and links to nothing it cannot open', async () => {
  const { board, manager } = desks();
  const id = await send(board);
  const here = `/desk/r/${id}`;
  await board.DB!.prepare("INSERT INTO people (id, email, created_at) VALUES ('p_owner123', 'owner@example.org', '2026-01-01T00:00:00Z')").run();
  await board.DB!.prepare("UPDATE requests SET opened_by = 'p_owner123' WHERE id = ?").bind(id).run();

  assert.match(await text(board, '/desk/requests'), /href="\/desk\/board\/projects"/);
  assert.match(await text(board, here), /href="\/desk\/people\/p_owner123"/);
  for (const path of ['/desk/requests', here]) {
    const links = [...(await text(manager, path)).matchAll(/(?:href|action)="(\/desk[^"]*)"/g)].map((m) => m[1]);
    assert.ok(links.length > 0);
    for (const link of links) assert.match(link, /^\/desk(\/requests(\?|$)|\/r\/|\/help(#requests)?$|\/sign-out$)/, `${path} links to ${link}`);
  }

  assert.equal((await post(manager, here, { action: 'reply', text: 'Thanks, one question.' })).status, 303);
  assert.equal((await post(manager, here, { action: 'note', text: 'Called the owner.' })).status, 303);
  assert.equal((await post(manager, here, { action: 'start-clock' })).status, 303);
  assert.equal((await post(manager, here, { action: 'status', status: 'reviewing' })).status, 303);
  const page = await text(board, here);
  assert.match(page, /Thanks, one question\./);
  assert.match(page, /manager@example\.org · internal note/);
  assert.match(page, /Being reviewed/);
  const log = await board.DB!.prepare('SELECT DISTINCT actor FROM audit_log').all<{ actor: string }>();
  assert.deepEqual(log.results.map((r) => r.actor), [MANAGER]);
});

test('a requests-only sign-in reads where a request is, but cannot move it on the map', async () => {
  const { board, manager } = desks();
  const id = await send(board);
  const here = `/desk/r/${id}`;
  assert.doesNotMatch(await text(manager, here), /id="h-map"/, 'no spot, no card');
  assert.equal((await post(manager, here, { action: 'map-address', address: `${pack.map!.manifest.areas[0].id}:1` })).status, 422);
  assert.equal((await post(board, here, { action: 'map-address', address: `${pack.map!.manifest.areas[0].id}:1` })).status, 303);
  const area = pack.map!.manifest.areas[0];
  const [lon, lat] = lonlat(area, [area.addresses[1].x, area.addresses[1].y]);
  const page = await text(manager, here);
  assert.match(page, new RegExp(`near ${area.addresses[1].name}`));
  const [, toLat, toLon] = /query=(-?[\d.]+)%2C(-?[\d.]+)"/.exec(page)!;
  assert.ok(Math.abs(Number(toLat) - lat) < 1e-5 && Math.abs(Number(toLon) - lon) < 1e-5, 'latitude first, then longitude');
  assert.equal((await post(manager, here, { action: 'map-remove' })).status, 422);
  assert.match(await text(board, here), /See it on the map/, 'still there');
});

test('people on both lists hear about new requests, and the board is told who reads notes', async () => {
  const { board, manager, sent } = desks();
  const id = await send(board);
  assert.deepEqual(sent.map((m) => m.to), [BOARD, MANAGER]);
  assert.match(await text(board, `/desk/r/${id}`), /including the manager and anyone else who opens requests/);
  assert.doesNotMatch(await text(manager, `/desk/r/${id}`), /including the manager/);

  const alone = desks({ REQUEST_STAFF_EMAILS: undefined });
  const other = await send(alone.board);
  assert.deepEqual(alone.sent.map((m) => m.to), [BOARD]);
  assert.doesNotMatch(await text(alone.board, `/desk/r/${other}`), /including the manager/);
  assert.equal((await get(alone.manager, '/desk')).status, 403, 'on no list, no desk');

  const chosen = desks({ NOTICE_EMAILS: 'inbox@example.org' });
  await send(chosen.board);
  assert.deepEqual(chosen.sent.map((m) => m.to), ['inbox@example.org']);
});

/** Sends a concern for the board alone, and returns its number and its private link. */
async function sendToBoard(env: Env) {
  const res = await post(env, '/request', { kind: 'concern', to: 'board', title: 'Calls not returned', body: 'Three calls, no answer.', spot: 'commons:97.5,36', urgency: 'routine', email: 'owner@example.org' });
  assert.equal(res.status, 303);
  const id = (await env.DB!.prepare('SELECT id FROM requests ORDER BY rowid DESC LIMIT 1').first<{ id: string }>())!.id;
  return { id, link: res.headers.get('location')!.replace(/\?.*/, '') };
}

test("a request for only the board never reaches a requests-only sign-in, by page, list, button or email", async () => {
  const { board, manager, sent } = desks({ NOTICES: 'staff,requester', NOTICE_EMAILS: `office@example.org,${MANAGER}` });
  const { id, link } = await sendToBoard(board);
  assert.deepEqual(sent.map((m) => m.to), [BOARD, 'owner@example.org'], 'not the notice list, which may reach the manager');
  assert.match(sent[0].text!, /Only the board sees this request/);
  assert.match(sent[1].text!, /Only the board can see it\. The manager can't\./);

  assert.match(await text(board, '/desk/requests'), new RegExp(`${id}[\\s\\S]*Only the board`));
  assert.match(await text(board, `/desk/r/${id}`), /Marked by the person who sent this/, 'the board sees the spot they marked');
  for (const path of ['/desk/requests', '/desk/requests?show=closed']) assert.doesNotMatch(await text(manager, path), /Calls not returned|C-0001/, path);
  const missing = await get(manager, '/desk/r/C-0999');
  for (const path of [`/desk/r/${id}`, `/desk/r/${id}/f/f_abcdefghijklmnop`]) {
    const res = await get(manager, path);
    assert.equal(res.status, 404, path);
    assert.doesNotMatch(await res.text(), /Calls not returned/);
  }
  assert.equal(await text(manager, `/desk/r/${id}`), await missing.text(), 'it looks like a number nobody has used');
  for (const action of ['reply', 'note', 'status', 'share']) assert.equal((await post(manager, `/desk/r/${id}`, { action, text: 'Hello', status: 'closed' })).status, 404, action);
  assert.equal((await board.DB!.prepare('SELECT COUNT(*) AS n FROM request_events WHERE request_id = ?').bind(id).first<{ n: number }>())!.n, 1, 'nothing was added');

  const mine = await text(board, link);
  assert.match(mine, /As you asked, only the board sees this request/);
  assert.match(mine, /Message to the board</);
  sent.length = 0;
  assert.equal((await post(board, link, { message: 'One more call today.' })).status, 303);
  assert.deepEqual(sent.map((m) => m.to), [BOARD]);
});

test("the sender's choice stands, and the board can keep any other request to itself", async () => {
  const { board, manager } = desks();
  const { id } = await sendToBoard(board);
  const page = await text(board, `/desk/r/${id}`);
  assert.match(page, /The person who sent this asked for that/);
  assert.doesNotMatch(page, /value="share"|including anyone whose sign-in/);
  assert.equal((await post(board, `/desk/r/${id}`, { action: 'share' })).status, 422);
  assert.equal((await get(manager, `/desk/r/${id}`)).status, 404, 'still closed');

  const other = await send(board);
  const here = `/desk/r/${other}`;
  assert.doesNotMatch(await text(manager, here), /value="board-only"|Who sees this/);
  assert.equal((await post(manager, here, { action: 'board-only' })).status, 422);
  assert.match(await text(board, here), /value="board-only"/);
  assert.equal((await post(board, here, { action: 'board-only' })).status, 303);
  assert.equal((await get(manager, here)).status, 404);
  assert.match(await text(board, here), /internal notes included/, 'sharing it again says what the manager will read');
  assert.equal((await post(board, here, { action: 'share' })).status, 303);
  assert.equal((await get(manager, here)).status, 200);
  assert.deepEqual((await board.DB!.prepare('SELECT action FROM audit_log ORDER BY id').all<{ action: string }>()).results.map((r) => r.action), ['board-only', 'share']);
});

test('the form offers "only the board" only when that is true', async () => {
  const { board } = desks();
  const form = await text(board, '/request?kind=concern&to=board');
  assert.match(form, /name="to" value="board" checked/);
  assert.match(form, /or only to the board if you choose that/);
  assert.match(await text(board, '/request'), /name="to" value="all" checked/);
  assert.equal((await post(board, '/request', { kind: 'concern', to: 'everyone', title: 'T', body: 'B', urgency: 'routine' })).status, 422);

  assert.match(await text(desks({ REQUEST_STAFF_EMAILS: undefined }).board, '/request'), /name="to"/, 'the manager has no sign-in at all');
  const whole = desks({ STAFF_EMAILS: `${BOARD}, ${MANAGER.toUpperCase()}`, REQUEST_STAFF_EMAILS: undefined });
  assert.doesNotMatch(await text(whole.board, '/request'), /name="to"/, 'the manager opens the whole desk');
  // The Ask page points there for a concern, on the same terms.
  const AI = { run: async () => ({ response: 'CONCERN manager' }) };
  const told = async (env: Env) => (await post({ ...env, AI }, '/ask', { q: 'The manager never calls me back' })).text();
  assert.match(await told(board), /href="\/request\?kind=concern&amp;title=[^"]*&amp;to=board">Send it to only the board</);
  assert.doesNotMatch(await told(whole.board), /Send it to only the board/);
  const asked = { kind: 'concern', to: 'board', title: 'T', body: 'B', urgency: 'routine' };
  const back = await post(whole.board, '/request', asked);
  assert.equal(back.status, 422, 'a choice the form offered earlier is never quietly shared');
  assert.match(await back.text(), /can(?:'|&#39;)t keep a request to only the board right now/);
  const count = () => whole.board.DB!.prepare('SELECT COUNT(*) AS n FROM requests').first<{ n: number }>();
  assert.equal((await count())!.n, 0);
  assert.equal((await post(whole.board, '/request', { ...asked, to: '' })).status, 303, 'the form that comes back has no such choice');
  assert.equal((await count())!.n, 1);
  assert.doesNotMatch(await text(desks({ STAFF_EMAILS: '', REQUEST_STAFF_EMAILS: MANAGER }).board, '/request'), /name="to"/, 'nobody on the board would see it');
});

test('a request the board keeps to itself while a manager has it open gives nothing and takes nothing', async () => {
  const { board, manager, sent } = desks({ NOTICES: 'staff,requester' });
  const id = await send(board);
  const here = `/desk/r/${id}`;
  const events = async () => (await board.DB!.prepare('SELECT COUNT(*) AS n FROM request_events WHERE request_id = ?').bind(id).first<{ n: number }>())!.n;

  /** A form whose words arrive only after the board has kept the request to itself. */
  const slowly = async (fields: Record<string, string>) => {
    await post(board, here, { action: 'share' });
    let finish = () => {};
    const asked = new Promise<void>((started) => {
      finish = started;
    });
    let arrive = () => {};
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        finish();
        return new Promise<void>((done) => {
          arrive = () => {
            c.enqueue(new TextEncoder().encode(new URLSearchParams(fields).toString()));
            c.close();
            done();
          };
        });
      },
    }, { highWaterMark: 0 });
    const init = { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body, duplex: 'half' };
    const answer = handle(new Request(`${origin}${here}`, init as RequestInit), manager, pack);
    await asked;
    await post(board, here, { action: 'board-only' });
    await post(board, here, { action: 'note', text: 'Ask the lawyer first.' });
    const before = await events();
    sent.length = 0;
    arrive();
    const res = await answer;
    assert.equal(res.status, 404, fields.action);
    assert.doesNotMatch(await res.text(), /New fence|Ask the lawyer/, fields.action);
    assert.equal(await events(), before, fields.action);
    assert.deepEqual(sent, [], 'and nobody is told');
  };
  for (const action of ['nonsense', 'reply', 'note', 'status', 'start-clock', 'remove-file']) await slowly({ action, text: 'Hello', status: 'closed' });
});

test('every staff action looks again, as it saves, whether a requests-only sign-in may see the request', async () => {
  const { board } = desks();
  const id = await send(board);
  const db = board.DB!;
  await applyStaffAction(db, pack, id, BOARD, { action: 'start-clock' });
  const clock = (await db.prepare('SELECT id FROM clocks').first<{ id: number }>())!.id;
  const state = async () => JSON.stringify(await Promise.all(['requests', 'request_events', 'clocks', 'audit_log'].map(async (t) => (await db.prepare(`SELECT * FROM ${t}`).all()).results)));

  // The board's click lands between the manager's check and the save.
  const between = (after: () => Promise<unknown>) => ({ prepare: db.prepare.bind(db), batch: async (s: Parameters<typeof db.batch>[0]) => (await after(), db.batch(s)) }) as typeof db;
  const actions: StaffAction[] = [{ action: 'reply', text: 'Hello' }, { action: 'note', text: 'Hello' }, { action: 'status', status: 'closed' }, { action: 'stop-clock', clockId: clock }, { action: 'sort', kind: 'architectural', urgency: 'soon', partId: '' }];
  for (const a of actions) {
    await db.prepare('UPDATE requests SET board_only = NULL').run();
    let kept = '';
    const late = between(async () => {
      await db.prepare("UPDATE requests SET board_only = 'board'").run();
      kept = await state();
    });
    assert.match((await applyStaffAction(late, pack, id, MANAGER, a, new Date(), true))!, /no longer exists/, a.action);
    assert.equal(await state(), kept, `${a.action} saved nothing`);
  }
  assert.equal(await applyStaffAction(db, pack, id, BOARD, actions[3]), null, 'the board still can');
  await db.prepare('UPDATE requests SET board_only = NULL').run();
  let kept = '';
  const late = between(async () => {
    await db.prepare("UPDATE requests SET board_only = 'board'").run();
    kept = await state();
  });
  assert.match((await applyStaffAction(late, pack, id, MANAGER, { action: 'start-clock' }, new Date(), true))!, /no longer exists/);
  assert.equal(await state(), kept);
});

test("a manager's earlier replies aren't called the board's when the board keeps a request to itself", async () => {
  const { board, manager } = desks();
  const res = await post(board, '/request', { kind: 'question', title: 'Snow', body: 'Who shovels the path?', urgency: 'routine' });
  const link = res.headers.get('location')!.replace(/\?.*/, '');
  const id = (await board.DB!.prepare('SELECT id FROM requests').first<{ id: string }>())!.id;
  assert.equal((await post(manager, `/desk/r/${id}`, { action: 'reply', text: 'The association does.' })).status, 303);
  assert.equal((await post(board, `/desk/r/${id}`, { action: 'board-only' })).status, 303);
  assert.match(await text(board, link), /Board or manager<\/p>[\s\S]*The association does\./);

  const own = await sendToBoard(board);
  assert.equal((await post(board, `/desk/r/${own.id}`, { action: 'reply', text: 'We will ask.' })).status, 303);
  assert.match(await text(board, own.link), /· Board<\/p>[\s\S]*We will ask\./);
});
