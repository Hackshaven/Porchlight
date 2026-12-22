import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { linkHome } from '../src/homes.ts';
import { buildMap } from '../src/map-build.ts';
import { mayFetch, sameForAll, type BuiltMap, type MapAudience, type MapManifest } from '../src/map.ts';
import type { OutgoingEmail } from '../src/signin.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const root = new URL('../', import.meta.url);
const pack = JSON.parse(readFileSync(new URL('src/generated/pack.json', root), 'utf8')) as Pack;
const map = pack.map!;
const origin = 'http://localhost:8787';
const files = new URL('src/generated/public', root);

/** Cloudflare's static files, from the folder the build wrote. */
const ASSETS = {
  asked: [] as string[],
  async fetch(request: Request) {
    const { pathname } = new URL(request.url);
    this.asked.push(pathname);
    const file = new URL(`.${pathname}`, `${files}/`);
    return existsSync(file) ? new Response(readFileSync(file)) : new Response('no', { status: 404 });
  },
};
const staff: Env = { ASSETS, DEV_STAFF_EMAIL: 'manager@example.org', STAFF_EMAILS: 'manager@example.org' };
const get = (path: string, env: Env = { ASSETS }, p: Pack = pack, headers: Record<string, string> = {}) => handle(new Request(`${origin}${path}`, { headers }), env, p);

/** The demo pack with its map changed. */
function withMap(change: (m: BuiltMap) => void): Pack {
  const p = structuredClone(pack);
  change(p.map!);
  return p;
}

const layer = (id: string, m: BuiltMap = map) => m.manifest.layers.find((l) => l.id === id)!;
const CONDITION = layer('fence-condition').facts!;
const SHUTOFFS = layer('shutoffs').data as string;
const FENCES = layer('fences').data as string;

// ---------- who may see what

test('visitors get the map page, with a script policy no other page has', async () => {
  const res = await get('/map');
  assert.equal(res.status, 200);
  const policy = res.headers.get('content-security-policy')!;
  assert.match(policy, /script-src 'self'; connect-src 'self'/);
  assert.doesNotMatch(policy, /unsafe-eval/);
  assert.match((await get('/')).headers.get('content-security-policy')!, /script-src 'none'/);
  const body = await res.text();
  assert.match(body, /<script type="module" src="\/map\/viewer\/viewer-[0-9a-f]{10}\.js">/);
  assert.match(body, /<a class="btn" href="\/map\/list">View as a list<\/a>/);
  assert.match(body, /<label for="find">/);
  assert.ok(existsSync(new URL(`${files}/map/viewer/${map.viewer.js}`)));
});

test('each level is sent only its own layers', async () => {
  const ids = async (path: string, env?: Env) => ((await (await get(path, env)).json()) as MapManifest).layers.map((l) => l.id);
  const everyone = await ids('/map/map.json');
  assert.ok(everyone.includes('fences'));
  for (const id of ['shutoffs', 'fence-condition', 'tree-bid', 'tree-check']) assert.ok(!everyone.includes(id), id);
  const board = await ids('/desk/map/map.json', staff);
  assert.equal(board.length, map.manifest.layers.length);
});

test('nothing about the board’s layers reaches a visitor', async () => {
  const secret = ['Fence condition', 'Tree care bid', 'posts leaning', 'Sprinkler lines', CONDITION, 'Water shutoff'];
  for (const path of ['/map', '/map/list', '/map/map.json']) {
    const body = await (await get(path)).text();
    for (const words of secret) assert.ok(!body.includes(words), `${path} says "${words}"`);
  }
  const list = await (await get('/desk/map/list', staff)).text();
  for (const words of ['Fence condition', 'posts leaning', 'Sprinkler lines', 'Water shutoff', 'Board only.']) assert.ok(list.includes(words), words);
});

test('the Worker checks every map file', async () => {
  assert.deepEqual([map.files[FENCES], map.files[SHUTOFFS], map.files[CONDITION]], ['everyone', 'residents', 'board']);
  const open = await get(`/map/files/${FENCES}`);
  assert.equal(open.status, 200);
  assert.equal(open.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal(((await open.json()) as { type: string }).type, 'FeatureCollection');

  ASSETS.asked = [];
  for (const name of [SHUTOFFS, CONDITION, `${'0'.repeat(32)}.json`, '../viewer/viewer.js', 'constructor']) {
    assert.equal((await get(`/map/files/${name}`)).status, 404, name);
  }
  assert.deepEqual(ASSETS.asked, [], 'a refused file is never read');

  const board = await get(`/desk/map/files/${CONDITION}`, staff);
  assert.equal(board.status, 200);
  assert.equal(board.headers.get('cache-control'), 'private, no-cache');
  const etag = board.headers.get('etag')!;
  const again = await get(`/desk/map/files/${CONDITION}`, staff, pack, { 'if-none-match': etag });
  assert.equal(again.status, 304);
  assert.equal((await get(`/map/files/${CONDITION}`, { ASSETS }, pack, { 'if-none-match': etag })).status, 404, 'knowing the name is not enough');
});

test('the desk’s map needs a staff sign-in', async () => {
  for (const path of ['/desk/map', '/desk/map/list', '/desk/map/map.json', `/desk/map/files/${CONDITION}`]) {
    const res = await get(path);
    assert.equal(res.status, 403, path);
    assert.doesNotMatch(await res.text(), /Fence condition|posts leaning/);
  }
  assert.match(await (await get('/desk/map', staff)).text(), /data-base="\/desk\/map"/);
});

test('a board-only map is nowhere on the public site', async () => {
  const p = withMap((m) => {
    m.manifest.audience = 'board';
    for (const name of Object.keys(m.files)) m.files[name] = 'board';
  });
  for (const path of ['/map', '/map/list', '/map/map.json', `/map/files/${FENCES}`]) assert.equal((await get(path, { ASSETS }, p)).status, 404, path);
  assert.doesNotMatch(await (await get('/', { ASSETS }, p)).text(), /href="\/map"/);
  assert.equal((await get('/desk/map', staff, p)).status, 200);
  assert.equal((await get(`/desk/map/files/${FENCES}`, staff, p)).status, 200);
  assert.match(await (await get('/desk', { ...staff, DB: testDatabase() }, p)).text(), /<a href="\/desk\/map">Map<\/a>/);
});

test('residents get their layers once staff link their home', async () => {
  const sent: OutgoingEmail[] = [];
  const db = testDatabase();
  const env: Env = { ...staff, DB: db, EMAIL: { send: async (m: OutgoingEmail) => (sent.push(m), { messageId: 'm' }) }, EMAIL_FROM: 'signin@example.org' };
  const post = (path: string, fields: Record<string, string>, cookie = '') =>
    handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack);
  const jar = (res: Response) => res.headers.getSetCookie().filter((c) => !/Max-Age=0\b/.test(c)).map((c) => c.split(';')[0]).join('; ');
  const asked = await post('/signin', { email: 'owner@example.org' });
  const cookie = jar(await post('/signin/code', { code: /is (\d{6})$/m.exec(sent[0].text)![1] }, jar(asked)));

  assert.equal((await get(`/map/files/${SHUTOFFS}`, env, pack, { cookie })).status, 404, 'signed in, but no home yet');
  assert.doesNotMatch(await (await get('/me', env, pack, { cookie })).text(), /Open the 3D map/);
  const strict = withMap((m) => (m.manifest.audience = 'residents'));
  assert.equal((await get('/map', env, strict, { cookie })).status, 403);
  const visitor = await get('/map', env, strict);
  assert.deepEqual([visitor.status, visitor.headers.get('location')], [303, '/signin?notice=needed']);
  assert.equal((await get('/map/map.json', env, strict)).status, 404);

  const person = await db.prepare('SELECT id FROM people').first<{ id: string }>();
  await linkHome(db, 'manager@example.org', person!.id, { label: '3 Orchard Lane', homeType: 'rowhome', paintGroup: 'B', role: 'owner' });
  const file = await get(`/map/files/${SHUTOFFS}`, env, pack, { cookie });
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('cache-control'), 'private, no-cache');
  assert.equal((await get(`/map/files/${CONDITION}`, env, pack, { cookie })).status, 404, 'still not the board’s');
  const page = await get('/map', env, strict, { cookie });
  assert.deepEqual([page.status, page.headers.get('cache-control')], [200, 'no-store']);
  assert.match(await (await get('/map/list', env, pack, { cookie })).text(), /Water shutoff/);
  assert.match(await (await get('/me', env, pack, { cookie })).text(), /Open the 3D map/);
});

test('pages are kept only when every visitor gets the same one', () => {
  assert.equal(sameForAll(map), false, 'the demo has a layer for residents');
  assert.equal(sameForAll(withMap((m) => (m.manifest.layers = m.manifest.layers.filter((l) => l.audience !== 'residents'))).map!), true);
  assert.equal(mayFetch(map, 'toString', 'board'), false);
});

test('no map in the pack, or no files connected', async () => {
  const bare = structuredClone(pack);
  delete bare.map;
  assert.equal((await get('/map', { ASSETS }, bare)).status, 404);
  assert.doesNotMatch(await (await get('/', {}, bare)).text(), /href="\/map"/);
  const off = await get('/map', {});
  assert.equal(off.status, 503);
  assert.match(await off.text(), /isn't turned on/);
  assert.equal((await get('/map/list', {})).status, 200, 'the list needs no files');
});

test('the home page and header link to a map for everyone', async () => {
  const body = await (await get('/')).text();
  assert.match(body, /<a href="\/map">Map<\/a>/);
  assert.match(body, /Neighborhood map/);
});

// ---------- the plain list

test('the list says what the map shows', async () => {
  const body = await (await get('/desk/map/list', staff)).text();
  assert.match(body, /West rail fence<\/strong> \(2\): 256 ft; Three-rail wood fence; height: about 3\.5 ft; maintained by: Association/, 'a fence drawn in parts is one line');
  assert.match(body, /Yard fence at 3 Orchard Lane<\/strong>:(?!.*near 3 Orchard Lane<\/li>)/, 'no address twice');
  assert.match(body, /4\. Deep water the new trees<\/strong>: \$300; Waiting for the board; The bid does not say which trees\.; not placed on the map yet/);
  assert.match(body, /Association<\/strong> \(6\): Lane, court or parking<\/li>/);
  assert.match(body, /13 addresses: 2 Orchard Lane, 4 Orchard Lane/);
  assert.match(body, /Hackberry or [A-Z]/, 'a tree the two lists disagree about');
});

// ---------- the build's checks

const folder = new URL('packs/demo/map/', root);
const source = JSON.parse(readFileSync(new URL('map.json', folder), 'utf8')) as MapManifest;
const read = (path: string): Uint8Array | undefined => (existsSync(new URL(path, folder)) ? readFileSync(new URL(path, folder)) : undefined);
function problems(change: (m: MapManifest) => void, community: Partial<Pack['community']> = { signIn: {} }, reader = read): string {
  const m = structuredClone(source);
  change(m);
  return buildMap(m, { community: community as Pack['community'] }, reader).errors.join('\n');
}
const of = (m: MapManifest, id: string) => m.layers.find((l) => l.id === id)!;

test('the demo map passes, and every file in its folder is used', () => {
  assert.equal(problems(() => {}), '');
  const { output } = buildMap(source, { community: { signIn: {} } as Pack['community'] }, read);
  assert.equal(output.size, readdirSync(folder).filter((f) => f !== 'map.json').length);
});

test('a file is as open as its most open layer, but never more open than the map', () => {
  const levels = (audience: MapAudience) => {
    const m = structuredClone(source);
    m.audience = audience;
    m.layers = m.layers.filter((l) => l.kind !== 'trees' || l.mode === 'close');
    const { map: built, errors } = buildMap(m, { community: { signIn: {} } as Pack['community'] }, read);
    assert.deepEqual(errors, []);
    return built!.files;
  };
  assert.deepEqual([...new Set(Object.values(levels('everyone')))].sort(), ['board', 'everyone', 'residents']);
  assert.deepEqual([...new Set(Object.values(levels('residents')))].sort(), ['board', 'residents']);
  assert.deepEqual([...new Set(Object.values(levels('board')))], ['board']);
});

test('the build refuses layers that would leak a stricter layer’s facts', () => {
  assert.match(problems((m) => (of(m, 'fence-who').audience = 'board')), /"fence-who" is for the board, but its "who" values are in fences\.json/);
  assert.match(problems((m) => (of(m, 'inventory').audience = 'board')), /"inventory" is for the board, but its tree names/);
  assert.match(problems(() => {}, {}), /community\.signIn is needed/);
});

test('the build explains bad paths, files and settings', () => {
  assert.match(problems((m) => (of(m, 'walks').data = '../community.json')), /inside the map folder/);
  assert.match(problems((m) => (of(m, 'walks').data = 'notes.txt')), /must be a \.json/);
  assert.match(problems((m) => (of(m, 'walks').data = 'nowhere.json')), /nowhere\.json is missing/);
  assert.match(problems(() => {}, { signIn: {} }, (p) => (p === 'ground.png' ? new Uint8Array([1, 2, 3]) : read(p))), /readable picture/);
  assert.match(problems((m) => (of(m, 'walks').kind = 'lava' as never)), /kind "lava"/);
  assert.match(problems((m) => (of(m, 'walks').colors = { 'Shared walk': 'red;}' })), /#rrggbb/);
  assert.match(problems((m) => (of(m, 'walks').colors = { 'Shared walk': '#ffffff' })), /has what "Garden path", which has no color/);
  assert.match(problems((m) => delete (of(m, 'snow') as { audience?: string }).audience), /needs an audience/);
  assert.match(problems((m) => (of(m, 'visit').list = 'lost')), /unknown tree list "lost"/);
  assert.match(problems((m) => m.layers.push({ ...of(m, 'walks') })), /listed twice/);
  assert.match(problems((m) => (m.areas = [])), /at least one area/);
});
