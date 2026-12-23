import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import type { Pack } from '../src/types.ts';
import { lonlat } from '../viewer/geo.js';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const MANAGER = 'manager@example.org';

/** The same records, opened by the board or by a manager who gets requests only. */
function desks(extra: Partial<Env> = {}) {
  const sent: Array<{ to: string; subject: string }> = [];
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
  const closed = listed.filter((p) => p !== '/desk' && !p.startsWith('/desk/r/'));
  assert.ok(closed.length > 20, 'the list was found');
  closed.push('/desk/board/projects.csv', '/desk/board/calendar.ics', '/desk/board/calendar/links', '/desk/board/import?kind=project', '/desk/map/map.json', '/desk/map/added.json', '/desk/forms/rsvp.csv', '/desk/people/p_abcdefgh', '/desk/not-a-page');
  for (const path of closed) {
    const res = await get(manager, path);
    assert.equal(res.status, 403, path);
    assert.match(await res.text(), /Your sign-in opens requests only/, path);
    assert.equal((await post(manager, path, { action: 'x' })).status, 403, `POST ${path}`);
  }
  assert.equal((await get(board, '/desk/board')).status, 200, 'the board still gets in');
  for (const path of ['/desk', `/desk/r/${id}`, '/desk/board']) assert.match(await text(manager, path), /href="\/desk\/sign-out"/, `${path} has a way to sign out`);
  assert.equal((await get({ ...manager, ACCESS_TEAM_DOMAIN: 'https://team.example' }, '/desk/sign-out')).headers.get('location'), '/cdn-cgi/access/logout');
  for (const path of ['/desk', '/desk?show=closed', `/desk/r/${id}`]) assert.equal((await get(manager, path)).status, 200, path);
});

test('the requests desk works for a requests-only sign-in and links to nothing it cannot open', async () => {
  const { board, manager } = desks();
  const id = await send(board);
  const here = `/desk/r/${id}`;
  await board.DB!.prepare("INSERT INTO people (id, email, created_at) VALUES ('p_owner123', 'owner@example.org', '2026-01-01T00:00:00Z')").run();
  await board.DB!.prepare("UPDATE requests SET opened_by = 'p_owner123' WHERE id = ?").bind(id).run();

  assert.match(await text(board, '/desk'), /href="\/desk\/board"/);
  assert.match(await text(board, here), /href="\/desk\/people\/p_owner123"/);
  for (const path of ['/desk', here]) {
    const links = [...(await text(manager, path)).matchAll(/(?:href|action)="(\/desk[^"]*)"/g)].map((m) => m[1]);
    assert.ok(links.length > 0);
    for (const link of links) assert.match(link, /^\/desk(\?|$|\/r\/|\/sign-out$)/, `${path} links to ${link}`);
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
  assert.match(await text(board, `/desk/r/${id}`), /including anyone whose sign-in opens requests only/);
  assert.doesNotMatch(await text(manager, `/desk/r/${id}`), /including anyone whose sign-in/);

  const alone = desks({ REQUEST_STAFF_EMAILS: undefined });
  const other = await send(alone.board);
  assert.deepEqual(alone.sent.map((m) => m.to), [BOARD]);
  assert.doesNotMatch(await text(alone.board, `/desk/r/${other}`), /including anyone whose sign-in/);
  assert.equal((await get(alone.manager, '/desk')).status, 403, 'on no list, no desk');

  const chosen = desks({ NOTICE_EMAILS: 'inbox@example.org' });
  await send(chosen.board);
  assert.deepEqual(chosen.sent.map((m) => m.to), ['inbox@example.org']);
});
