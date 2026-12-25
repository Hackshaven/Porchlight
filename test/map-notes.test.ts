import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import type { DeskUser } from '../src/access.ts';
import { addressChoice, addressPlace, nearWords, spotOn, type notesForViewer } from '../src/map-notes.ts';
import type { Pack } from '../src/types.ts';
import { local, lonlat } from '../viewer/geo.js';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const map = pack.map!;
const area = map.manifest.areas[0];
const origin = 'http://localhost:8787';
const STAFF = 'manager@example.org';
const other: DeskUser = { who: 'casey@example.org', canAct: true };
const viewer: DeskUser = { who: 'viewer', canAct: false };

type Added = ReturnType<typeof notesForViewer> & { saved?: { kind: string; id: string }; problem?: string };
interface Feature {
  geometry: { coordinates: [number, number] };
  properties: Record<string, unknown>;
}

const newEnv = (): Env & { DB: ReturnType<typeof testDatabase> } => ({ DB: testDatabase(), ASSETS: { fetch: async () => new Response('no', { status: 404 }) }, STAFF_EMAILS: STAFF, DEV_STAFF_EMAIL: STAFF });
const get = (env: Env, path: string, as?: DeskUser) => handle(new Request(`${origin}${path}`), env, pack, undefined, as);
const post = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser, from = origin) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin: from, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

async function save(env: Env, fields: Record<string, string>, as?: DeskUser): Promise<Added & { status: number }> {
  const res = await post(env, '/desk/map/save', fields, as);
  return { status: res.status, ...((await res.json()) as Added) };
}
const added = async (env: Env, as?: DeskUser) => (await (await get(env, '/desk/map/added.json', as)).json()) as Added;
const features = (a: Added, which: string) => (a.layers.find((l) => l.added === which)!.geo as { features: Feature[] }).features;
const at = (x: number, y: number) => {
  const [lon, lat] = lonlat(area, [x, y]);
  return { lon: String(lon), lat: String(lat) };
};
const pin = (more: Record<string, string> = {}) => ({ do: 'pin', kind: 'problem', title: 'Loose bench', note: '', ...at(40, 60), ...more });
const log = async (env: Env) => (await env.DB!.prepare('SELECT actor, action, target FROM audit_log ORDER BY id').all<Record<string, string>>()).results.map((r) => `${r.actor} ${r.action} ${r.target}`);

/** Sends a request the way a resident does, and returns its number. */
async function send(env: Env, where: string, title = 'Broken sprinkler'): Promise<string> {
  const res = await post(env, '/request', { kind: 'maintenance', title, body: 'It sprays the walk.', where, urgency: 'soon', email: 'jordan@example.org' });
  assert.equal(res.status, 303);
  return (await env.DB!.prepare('SELECT id FROM requests ORDER BY rowid DESC LIMIT 1').first<{ id: string }>())!.id;
}

test('a spot goes to longitude and latitude and back', () => {
  // a map that is turned and squeezed, like a real one
  const turned = { ...area, origin: [-105, 40], toLocal: [[85000, 1200, 30], [-900, 111000, 12]] } as typeof area;
  for (const spot of [[0, 0], [40.5, 60.25], [159, 119]] as [number, number][]) {
    const back = local(turned, lonlat(turned, spot) as [number, number]);
    assert.ok(Math.hypot(back[0] - spot[0], back[1] - spot[1]) < 1e-6);
  }
});

test('spots are named by the closest address, and addresses are matched however they are written', () => {
  const [lon, lat] = lonlat(area, [area.addresses[1].x, area.addresses[1].y]);
  assert.equal(nearWords(map, lon, lat), area.addresses[1].name);
  assert.equal(spotOn(map, 12, 34), null);
  const choice = addressChoice(map, 'by the pond', '4 orchard ln, Unit A');
  assert.equal(choice, `${area.id}:1`);
  assert.equal(addressChoice(map, 'the big tree', null), '');
  assert.ok(Math.hypot(addressPlace(map, choice)![0] - lon, addressPlace(map, choice)![1] - lat) < 1e-9);
  for (const bad of ['', 'nowhere:1', `${area.id}:999`, `${area.id}:-1`, `${area.id}:x`]) assert.equal(addressPlace(map, bad), null);
});

test('staff add, change, remove and put back a pin, and each step is logged', async () => {
  const env = newEnv();
  const first = await save(env, pin({ title: '  Loose   bench ', note: 'Two bolts\r\nmissing' }));
  assert.equal(first.status, 200);
  assert.deepEqual(first.saved, { kind: 'pin', id: '1' });
  const [f] = features(first, 'pins');
  assert.equal(f.properties.title, 'Loose bench');
  assert.equal(f.properties.note, 'Two bolts\nmissing');
  assert.equal(f.properties.kind, 'Problem');
  assert.equal(f.properties.created_by, STAFF);
  const spot = local(area, f.geometry.coordinates);
  assert.ok(Math.hypot(spot[0] - 40, spot[1] - 60) < 0.02);

  await new Promise((done) => setTimeout(done, 2));
  const moved = await save(env, pin({ id: '1', seen: String(f.properties.updated_at), title: 'Bench bolted down', kind: 'note', ...at(50, 60) }), other);
  assert.equal(moved.status, 200);
  const now = features(moved, 'pins')[0].properties;
  assert.deepEqual([now.title, now.kind, now.created_by, now.updated_by], ['Bench bolted down', 'Note', STAFF, other.who]);

  const gone = await save(env, { do: 'pin-remove', id: '1', seen: String(now.updated_at) });
  assert.equal(features(gone, 'pins').length, 0);
  const back = await save(env, { do: 'pin-restore', id: '1' });
  assert.equal(features(back, 'pins')[0].properties.title, 'Bench bolted down');
  assert.deepEqual(await log(env), [`${STAFF} map:pin-add pin 1`, `${other.who} map:pin-change pin 1`, `${STAFF} map:pin-remove pin 1`, `${STAFF} map:pin-restore pin 1`]);
});

test('a pin someone else changed meanwhile is not overwritten, and the answer has their version', async () => {
  const env = newEnv();
  const seen = String(features(await save(env, pin()), 'pins')[0].properties.updated_at);
  await new Promise((done) => setTimeout(done, 2));
  await save(env, pin({ id: '1', seen, title: 'Theirs' }), other);
  for (const fields of [pin({ id: '1', seen, title: 'Mine' }), { do: 'pin-remove', id: '1', seen }]) {
    const late = await save(env, fields);
    assert.equal(late.status, 409);
    assert.match(late.problem!, /Someone else changed this/);
    assert.equal(features(late, 'pins')[0].properties.title, 'Theirs');
  }
  assert.equal((await log(env)).length, 2);
});

test('a pin needs a name, a kind and a spot on the map', async () => {
  const env = newEnv();
  const cases: Array<[Record<string, string>, RegExp]> = [
    [pin({ title: '  ' }), /Give the pin a name/],
    [pin({ title: 'x'.repeat(121) }), /under 120/],
    [pin({ note: 'x'.repeat(1001) }), /under 1000/],
    [pin({ kind: 'toString' }), /Choose what kind/],
    [pin({ lon: '12', lat: '34' }), /isn't on the map/],
    [pin({ lon: '', lat: '' }), /isn't on the map/],
    [pin({ lon: 'NaN' }), /isn't on the map/],
    [{ do: 'pin-restore', id: '9' }, /no longer exists/],
    [{ do: 'anything' }, /Unknown action/],
  ];
  for (const [fields, says] of cases) {
    const res = await save(env, fields);
    assert.equal(res.status, 422);
    assert.match(res.problem!, says);
  }
  assert.equal(features(await added(env), 'pins').length, 0);
  assert.deepEqual(await log(env), []);
});

test('of two changes sent at the same moment from one sign-in, one is saved and the other is told', async () => {
  const env = newEnv();
  const flag = (note: string) => ({ do: 'flag', layer: 'fence-condition', section: 'F5', state: 'Watch', note, seen: '0' });
  const flags = await Promise.all(['One post', 'Two posts'].map((note) => save(env, flag(note))));
  assert.deepEqual(flags.map((r) => r.status).sort(), [200, 409]);
  assert.equal(flags.find((r) => r.saved)!.flags['fence-condition'].F5.note, flags[0].saved ? 'One post' : 'Two posts');

  const seen = String(features(await save(env, pin()), 'pins')[0].properties.updated_at);
  await new Promise((done) => setTimeout(done, 2));
  const pins = await Promise.all(['Mine', 'Also mine'].map((title) => save(env, pin({ id: '1', seen, title }))));
  assert.deepEqual(pins.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await log(env)).length, 3, 'only what was saved is logged');
});

test('everything saved is shown, however much there is', async () => {
  const env = newEnv();
  const many = (n: number, sql: string) => env.DB.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${n}) ${sql} FROM n`);
  const { lon, lat } = at(40, 60);
  many(1200, `INSERT INTO map_pins (lon, lat, kind, title, created_at, created_by, updated_at, updated_by) SELECT ${lon}, ${lat}, 'note', 'Pin ' || i, '2026-01-01', 'x', '2026-01-01', 'x'`);
  many(400, "INSERT INTO requests (id, kind, tracking_hash, where_text, title, body, status) SELECT printf('M-%04d', i), 'maintenance', 'h' || i, '4 Orchard Lane', 'Request ' || i, 'x', 'new'");
  const now = await added(env);
  assert.equal(features(now, 'pins').length, 1200);
  assert.equal(now.unplaced.length, 400);
  assert.ok(now.unplaced.every((r) => r.at));
});

test('staff set the condition of a fence section; the newest counts and the older ones are kept', async () => {
  const env = newEnv();
  const flag = (state: string, seen = 0, more = {}) => ({ do: 'flag', layer: 'fence-condition', section: 'F5', state, note: 'Two posts', seen: String(seen), ...more });
  const first = await save(env, flag('Needs repair'));
  assert.equal(first.status, 200);
  const one = first.flags['fence-condition'].F5;
  assert.deepEqual([one.state, one.note, one.actor], ['Needs repair', 'Two posts', STAFF]);
  assert.equal((await save(env, flag('Good'), other)).status, 409, 'made without seeing the first');
  const second = await save(env, flag('Good', one.id, { note: '' }), other);
  assert.deepEqual([second.flags['fence-condition'].F5.state, second.flags['fence-condition'].F5.note], ['Good', null]);
  const rows = (await env.DB.prepare('SELECT state, section_title FROM map_flags ORDER BY id').all<Record<string, string>>()).results;
  assert.deepEqual(rows.map((r) => r.state), ['Needs repair', 'Good']);
  assert.equal(rows[0].section_title, map.sections!['fence-condition'].F5.title);
  assert.deepEqual(await log(env), [`${STAFF} map:flag:Needs repair fence-condition F5`, `${other.who} map:flag:Good fence-condition F5`]);
  for (const bad of [{ section: 'F999' }, { section: 'constructor' }, { layer: 'fences' }, { layer: 'nope' }, { state: 'Purple' }]) {
    assert.equal((await save(env, flag('Good', 2, bad))).status, 422);
  }
});

test('an open request is placed, moved and taken off, and a closed one leaves the map', async () => {
  const env = newEnv();
  const id = await send(env, '4 Orchard Lane');
  const before = await added(env);
  assert.equal(before.unplaced[0].id, id);
  assert.deepEqual(before.unplaced[0].at, addressPlace(map, `${area.id}:1`));
  const placed = await save(env, { do: 'place', request: id, ...at(35, 70) });
  assert.deepEqual(placed.saved, { kind: 'request', id });
  assert.equal(placed.unplaced.length, 0);
  const [f] = features(placed, 'requests');
  assert.deepEqual([f.properties.id, f.properties.n, f.properties.urgency], [id, 'M1', 'Soon']);
  assert.ok(!JSON.stringify(placed).includes('jordan@example.org'), 'the map does not need the sender’s contact details');
  assert.equal(features(await save(env, { do: 'place', request: id, ...at(80, 70) }), 'requests').length, 1);
  assert.equal((await save(env, { do: 'place', request: 'M-9999', ...at(80, 70) })).status, 422);
  assert.equal((await save(env, { do: 'place', request: id, lon: '12', lat: '34' })).status, 422);
  const off = await save(env, { do: 'unplace', request: id });
  assert.deepEqual([features(off, 'requests').length, off.unplaced.length], [0, 1]);
  await save(env, { do: 'unplace', request: id });
  assert.equal((await log(env)).filter((l) => l.includes('map:unplace')).length, 1, 'taking off what isn’t there is not logged');

  await save(env, { do: 'place', request: id, ...at(35, 70) });
  await post(env, `/desk/r/${id}`, { action: 'status', status: 'closed' });
  const after = await added(env);
  assert.deepEqual([features(after, 'requests').length, after.unplaced.length], [0, 0]);
});

test('only staff see or change what was added, and a read-only sign-in changes nothing', async () => {
  const env = newEnv();
  await save(env, pin({ title: 'Secret spot' }));
  const outsider: Env = { ...env, DEV_STAFF_EMAIL: undefined };
  assert.equal((await get(outsider, '/desk/map/added.json')).status, 403);
  assert.equal((await post(outsider, '/desk/map/save', pin())).status, 403);
  for (const path of ['/map/added.json', '/map/save']) assert.equal((await get(outsider, path)).status, 404);
  assert.ok((await post(outsider, '/map/save', pin())).status >= 400);
  for (const path of ['/map', '/map/list', '/map.json', '/map/map.json']) {
    const text = await (await get(outsider, path)).text();
    assert.ok(!text.includes('Secret spot') && !text.includes('data-added') && !text.includes('add-pin'), path);
  }

  assert.equal((await post(env, '/desk/map/save', pin(), viewer)).status, 403);
  assert.equal(features(await added(env, viewer), 'pins').length, 1);
  const page = await (await get(env, '/desk/map', viewer)).text();
  assert.match(page, /data-added="view"/);
  assert.doesNotMatch(page, /id="add-pin"/);
  assert.match(await (await get(env, '/desk/map')).text(), /data-added="edit"[\s\S]*id="add-pin"/);

  assert.equal((await post(env, '/desk/map/save', pin(), undefined, 'https://example.org')).status, 403, 'a form on another site');
  const answer = await get(env, '/desk/map/added.json');
  assert.match(answer.headers.get('cache-control')!, /no-store/);
});

test('the desk’s map still works without the records database', async () => {
  const { DB: _, ...env } = newEnv();
  assert.match(await (await get(env, '/desk/map')).text(), /data-added="view"/);
  assert.equal(features(await added(env), 'pins').length, 0);
  assert.equal((await post(env, '/desk/map/save', pin())).status, 503);
  assert.equal((await get(env, '/desk/map/list')).status, 200);
});

test('the plain list has what staff added, in words, with text people typed escaped', async () => {
  const env = newEnv();
  const id = await send(env, '4 Orchard Lane', 'Broken <b>sprinkler</b>');
  const waiting = await send(env, 'By the pond', 'Goose trouble');
  await save(env, pin({ title: 'Loose <i>bench</i>', note: '<script>x</script>' }));
  await save(env, { do: 'flag', layer: 'fence-condition', section: 'F5', state: 'Repair under way', note: 'Posts are in', seen: '0' });
  await save(env, { do: 'place', request: id, ...at(35, 70) });
  const text = await (await get(env, '/desk/map/list')).text();
  assert.match(text, /<a href="\/desk\/map\?pin=1"><strong>Loose &lt;i&gt;bench&lt;\/i&gt;<\/strong><\/a>: Problem; near /);
  assert.ok(!text.includes('<script>x') && !text.includes('<b>sprinkler'));
  assert.match(text, /\/desk\/map\?section=F5"><strong>East privacy fence<\/strong><\/a>: Repair under way; near .*Posts are in/);
  assert.match(text, new RegExp(`/desk/map\\?request=${id}"`));
  assert.match(text, new RegExp(`/desk/r/${waiting}"><strong>${waiting} Goose trouble</strong></a>: By the pond`));
  assert.doesNotMatch(await (await get(env, '/map/list')).text(), /Added by the board/);
});

test('a request’s page puts it on the map without a script: at an address, or where a photo was taken', async () => {
  const env = newEnv();
  const id = await send(env, '4 Orchard Ln');
  const page = async (as?: DeskUser) => (await get(env, `/desk/r/${id}`, as)).text();
  assert.match(await page(), new RegExp(`<option value="${area.id}:1" selected>4 Orchard Lane</option>`));
  assert.doesNotMatch(await page(viewer), /On the map/);
  const res = await post(env, `/desk/r/${id}`, { action: 'map-address', address: `${area.id}:1` });
  assert.equal(res.headers.get('location'), `/desk/r/${id}#h-map`);
  assert.match(await page(), /Placed at an address, near 4 Orchard Lane, by manager@example\.org/);
  assert.match(await page(viewer), /Placed at an address/);
  assert.doesNotMatch(await page(viewer), /Take it off the map/);

  const [lon, lat] = lonlat(area, [100, 50]);
  const photo = (file: string, where: [number, number], removed: string | null = null) =>
    env.DB.prepare(`INSERT INTO request_files (id, request_id, added_by, kind, content_type, bytes, sha256, lat, lon, created_at, removed_at) VALUES (?, ?, 'requester', 'photo', 'image/jpeg', 1, ?, ?, ?, '2026-01-02T00:00:00Z', ?)`)
      .bind(file, id, file, where[1], where[0], removed).run();
  await photo('photo-on-the-map-1', [lon, lat]);
  await photo('photo-far-away-22', [12, 34]);
  await photo('photo-taken-down-3', [lon, lat], '2026-01-03T00:00:00Z');
  const buttons = (await page()).match(/Use where photo \d+ was taken/g);
  assert.deepEqual(buttons, ['Use where photo 1 was taken']);
  assert.equal((await post(env, `/desk/r/${id}`, { action: 'map-photo', file: 'photo-taken-down-3' })).status, 422);
  assert.equal((await post(env, `/desk/r/${id}`, { action: 'map-photo', file: 'photo-far-away-22' })).status, 422);
  assert.equal((await post(env, `/desk/r/${id}`, { action: 'map-photo', file: 'photo-on-the-map-1' })).status, 303);
  assert.match(await page(), /Placed where a photo was taken, near /);
  assert.equal((await post(env, `/desk/r/${id}`, { action: 'map-address', address: '' })).status, 422);
  await post(env, `/desk/r/${id}`, { action: 'map-remove' });
  assert.match(await page(), /isn't on the map yet/);
  assert.equal((await post(env, `/desk/r/${id}`, { action: 'map-remove' }, viewer)).status, 403);
});

test('the sender is never shown where staff placed a request', async () => {
  const env = newEnv();
  const sent = await post(env, '/request', { kind: 'maintenance', title: 'Broken sprinkler', body: 'It sprays.', where: '4 Orchard Lane', urgency: 'soon' });
  const mine = sent.headers.get('location')!;
  const { id } = (await env.DB.prepare('SELECT id FROM requests').first<{ id: string }>())!;
  await save(env, { do: 'place', request: id, ...at(35, 70) });
  const text = await (await get(env, mine)).text();
  assert.match(text, /Broken sprinkler/);
  assert.doesNotMatch(text, /[Oo]n the map|Placed/);
});
