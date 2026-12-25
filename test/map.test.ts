import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { linkHome } from '../src/homes.ts';
import { buildMap } from '../src/map-build.ts';
import { apart, inkOn, inside, keepInside, onPolygon, shapeProblem, standsOn } from '../viewer/geo.js';
import { heart, homeKey } from '../viewer/places.js';
import { isCone } from '../viewer/treelists.js';
import { along, crosses, sayArea, sayFill, sayLength, sayRise, trueGround, within } from '../viewer/sizes.js';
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

test('visitors get the map page, with a script policy of its own', async () => {
  const res = await get('/map');
  assert.equal(res.status, 200);
  const policy = res.headers.get('content-security-policy')!;
  assert.match(policy, /script-src 'self'; connect-src 'self'/);
  assert.doesNotMatch(policy, /unsafe-eval/);
  assert.match((await get('/')).headers.get('content-security-policy')!, /script-src 'none'/);
  const body = await res.text();
  assert.match(body, /<script type="module" src="\/map\/viewer\/viewer-[0-9a-f]{10}\.js">/);
  // the same header, page title, breadcrumbs and footer as every other page
  assert.match(body, /<header class="site">/);
  assert.match(body, /<nav class="crumbs" aria-label="Breadcrumb"><a href="\/">Home<\/a> <span aria-hidden="true">\/<\/span> <span aria-current="page">/);
  assert.match(body, /<footer class="site">/);
  assert.match(body, /<a href="\/map\/list">in a plain list<\/a>/);
  assert.match(body, /<label [^>]*for="find">/);
  assert.match(body, /<button [^>]*id="measure"[^>]*>Measure<\/button>/);
  assert.match(body, /An estimate from the map, not a survey\./);
  assert.match(body, /<noscript> It needs JavaScript\. <a href="\/map\/list">The plain list<\/a>/);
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
  const page = await (await get('/desk/map', staff)).text();
  assert.match(page, /data-base="\/desk\/map"/);
  assert.match(page, /<a href="\/">Home<\/a> <span aria-hidden="true">\/<\/span> <a href="\/desk">Staff desk<\/a>/);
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
  // what a tap on the map says is here too
  assert.match(body, /2 Orchard Lane, 4 Orchard Lane, 6 Orchard Lane, 8 Orchard Lane<\/strong>: 31 ft tall; paint group: Building A; Body: River Stone/);
  assert.match(body, /Mail kiosk<\/strong>: Height: 10\.4 ft; Boxes: 3 cluster units, 13 homes/);
  assert.match(body, /Trees \(5\d\)<\/summary>/);
  assert.match(body, /<strong>Crabapple<\/strong>: \d+ ft tall; \d+ ft wide; Arborist’s visit, 2026: Crabapple, Orchard Lane row; Inventory, 2019: Crabapple, no\. 1; near/);
  assert.match(body, /1\. Roof photo loop<\/strong>: High; Height: 100 ft above takeoff/);
  assert.match(body, /Mill pond<\/strong>: Once held water for the cider mill\. Now it catches storm water/);
  assert.match(body, /Cut back once a year, in late winter\./);
  assert.match(body, /<strong>The Old Maple<\/strong>: Sugar maple; \d+ ft tall/, 'the one the community is named for');
  assert.match(body, /Hackberry or [A-Z]/, 'a tree the two lists disagree about');
  assert.match(body, /High risk \(Zone AE\)<\/strong>: FEMA gives[^<]*; homes in a building that is partly on it: 1 Orchard Lane, 3 Orchard Lane[^<]*10 Maple Court<\/li>/, 'the homes a flood zone reaches, not the home nearest its middle');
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
  // The flat photo goes with the pack's art, because a public form shows it. What only the board reads about the kiosk gets a file of its own.
  assert.equal(output.size, readdirSync(folder).filter((f) => f !== 'map.json' && f !== 'flat.png').length + 1);
  assert.match(pack.art!['map/flat.png'].src, /^\/art\/flat-[0-9a-f]{10}\.png$/);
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
  assert.match(problems((m) => (of(m, 'fence-who').audience = 'board')), /"fence-who" is for the board, but a more open layer uses fences\.json too/);
  assert.match(problems((m) => (of(m, 'fence-condition').by = 'who')), /"fence-condition" is for the board, but its "who" values are in fences\.json/);
  assert.match(problems((m) => (of(m, 'fence-who').facts = 'fence-condition.json')), /"fence-condition" is for the board, but a more open layer uses one of its files too/);
  assert.match(problems((m) => (of(m, 'inventory').audience = 'board')), /"inventory" is for the board, but its tree names \(inventory-2019\)/);
  assert.match(problems((m) => (m.layers = m.layers.filter((l) => l.id !== 'visit'))), /"tree-check" is for the board, but its tree names \(visit-2026\)/);
  assert.match(problems((m) => (of(m, 'streets').audience = 'board')), /"streets" is for the board, but everyone with the map gets the streets/);
  assert.match(problems((m) => (of(m, 'numbers').audience = 'residents')), /"numbers" is for the residents, but everyone with the map gets the addresses/);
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

test('what a tree list for the board calls each tree is in no file others get', async () => {
  const m = structuredClone(source);
  m.trees!.lists!.find((l) => l.id === 'visit-2026')!.audience = 'board';
  of(m, 'visit').audience = 'board';
  const { map: built, output, errors } = buildMap(m, { community: { signIn: {} } as Pack['community'] }, read);
  assert.deepEqual(errors, []);
  const said = (level: MapAudience) => Object.entries(built!.files).filter(([, a]) => a === level).map(([name]) => new TextDecoder().decode(output.get(name))).join('\n');
  // "Pear" is only on that list, and so is where it puts a tree
  assert.doesNotMatch(said('everyone') + said('residents'), /Pear|visit-2026|"where"/);
  assert.match(said('board'), /Pear/);
  assert.match(said('everyone'), /inventory-2019/, 'the other list stays');

  const p = { ...pack, map: { ...built!, viewer: map.viewer } };
  const sent = await (await get('/map/map.json', { ASSETS }, p)).text();
  assert.doesNotMatch(sent, /visit-2026|Pear/);
  assert.deepEqual(((await (await get('/desk/map/map.json', staff, p)).json()) as MapManifest).trees!.lists!.map((l) => l.id), ['visit-2026', 'inventory-2019']);
  assert.doesNotMatch(await (await get('/map/list', { ASSETS }, p)).text(), /Pear|Arborist/);
  assert.match(await (await get('/desk/map/list', staff, p)).text(), /Pear/);

  // a tree's shape doesn't change with who is looking
  const trees = JSON.parse(new TextDecoder().decode(read('trees.json'))) as object[];
  const open = JSON.parse(new TextDecoder().decode(output.get(built!.manifest.areas[0].files.trees))) as object[];
  assert.deepEqual(open.map((t) => isCone({}, t)), trees.map((t) => isCone(source.trees, t)));

  m.trees!.lists!.find((l) => l.id === 'visit-2026')!.audience = 'board';
  of(m, 'visit').audience = 'everyone';
  assert.match(buildMap(m, { community: { signIn: {} } as Pack['community'] }, read).errors.join(), /"visit" shows the tree list "visit-2026" to more people/);
});

test('what only the board may read about a small structure stays with the board', async () => {
  const { more, things } = map.manifest.areas[0].files;
  assert.deepEqual([map.files[things!], map.files[more!]], ['everyone', 'board']);
  assert.doesNotMatch(await (await get(`/map/files/${things}`)).text(), /Replace/);
  assert.equal((await get(`/map/files/${more}`)).status, 404);
  assert.match(await (await get(`/desk/map/files/${more}`, staff)).text(), /Replace/);
  const manifest = (await (await get('/map/map.json')).json()) as MapManifest;
  assert.equal(manifest.areas[0].files.more, undefined, 'not even the name of the file');
  for (const path of ['/map', '/map/list']) assert.doesNotMatch(await (await get(path)).text(), /Replace: about|replacement years/, path);
  const list = await (await get('/desk/map/list', staff)).text();
  assert.match(list, /Replace: about 2034/);
  assert.match(list, /replacement years on the mail kiosk/);
});

test('places and homes have keys that links and the plain list use', async () => {
  assert.equal(map.spots!['mail-kiosk'].title, 'Mail kiosk');
  assert.equal(map.spots!['home-2-orchard-lane'].title, '2 Orchard Lane');
  assert.equal(homeKey('2 Orchard Lane'), 'home-2-orchard-lane');
  const list = await (await get('/map/list')).text();
  assert.match(list, /<a href="\/map\?at=mail-kiosk"><strong>Mail kiosk<\/strong><\/a>/);
  assert.ok(list.indexOf('Mail kiosk') < list.indexOf('<h2>Areas</h2>'), 'places come first');
  // directions go to the curb where the pack names one, latitude first
  const [lon, lat] = map.spots!['mail-kiosk'].arrive!;
  assert.ok(list.includes(`https://www.google.com/maps/dir/?api=1&amp;destination=${lat}%2C${lon}`));
  assert.ok(list.includes(`https://maps.apple.com/directions?destination=${lat},${lon}`));
  // and each home has them too, by its own address
  const home = map.spots!['home-2-orchard-lane'];
  assert.match(list, /Directions to a home \(\d+\)<\/summary>/);
  assert.ok(list.includes(`<a href="/map?at=home-2-orchard-lane"><strong>2 Orchard Lane</strong></a>. Directions: <a href="https://www.google.com/maps/dir/?api=1&amp;destination=${home.at[1]}%2C${home.at[0]}">`));
  assert.equal(list.split('<a href="/map?at=home-').length - 1, map.manifest.areas.flatMap((a) => a.addresses).length);
  assert.doesNotMatch(await (await get('/map')).text(), /Your own layer/, 'opening a file is for staff');
  assert.match(await (await get('/desk/map', staff)).text(), /Your own layer/);
});

test('pins that are close on the screen move apart, and the chosen one stays', () => {
  const near = (list: { x: number; y: number }[]) => Math.min(...list.flatMap((a, i) => list.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
  const three = apart([{ x: 100, y: 100 }, { x: 104, y: 100 }, { x: 100, y: 110 }], 36);
  assert.ok(near(three) > 34, String(near(three)));
  assert.ok(near(apart([{ x: 50, y: 50 }, { x: 50, y: 50 }], 36)) > 34, 'two on the same spot');
  const [chosen, other] = apart([{ x: 10, y: 10, still: true }, { x: 20, y: 10 }], 36);
  assert.deepEqual([chosen.x, chosen.y], [10, 10]);
  assert.ok(Math.abs(other.x - 46) < 0.2);
  const far = [{ x: 0, y: 0 }, { x: 36, y: 0 }, { x: 0, y: 90 }];
  assert.deepEqual(apart(far, 36), far, 'pins with room keep their spots');
});

test('pins make room for each other without leaving the picture', () => {
  const box: [number, number, number, number] = [22, 22, 378, 578];
  const between = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  // beside the chosen pin at each edge and in each corner, and three in one corner
  for (const [x, y, dx, dy] of [[24, 300, -1, 0], [376, 300, 1, 0], [200, 24, 0, -1], [200, 576, 0, 1], [24, 24, -1, -1], [376, 24, 1, -1], [24, 576, -1, 1], [376, 576, 1, 1]]) {
    const [chosen, other] = apart([{ x, y, still: true }, { x: x + dx, y: y + dy }], 40, box);
    assert.deepEqual([chosen.x, chosen.y], [x, y]);
    assert.ok(between(chosen, other) > 39, `${x}, ${y}: ${between(chosen, other)}`);
    assert.ok(other.x >= 22 && other.x <= 378 && other.y >= 22 && other.y <= 578, `${x}, ${y}: ${other.x}, ${other.y}`);
  }
  const three = apart([{ x: 23, y: 23 }, { x: 24, y: 23 }, { x: 23, y: 25 }], 40, box);
  assert.ok(Math.min(between(three[0], three[1]), between(three[0], three[2]), between(three[1], three[2])) > 36);
  assert.ok(three.every((s: { x: number; y: number }) => s.x >= 22 && s.y >= 22));
  const [edge] = apart([{ x: 1, y: 300 }, { x: 2, y: 300, still: true }], 40, box);
  assert.ok(edge.x >= 1 && Math.abs(edge.y - 300) > 38, 'one already over the edge goes no farther');
});

test('the pin of a bent shape is on the shape', () => {
  const a = { origin: [0, 0], toLocal: [[1, 0, 0], [0, 1, 0]] };
  const bent = { geometry: { type: 'Polygon', coordinates: [[[0, 0], [40, 0], [40, 6], [6, 6], [6, 40], [0, 40], [0, 0]]] } };
  const { x, y, r } = heart(a, bent);
  assert.ok(inside(bent.geometry.coordinates[0], x, y), `${x}, ${y}`);
  assert.ok(r > 20);
  // a path around a lawn, thinner than the steps the pin is looked for in
  const square = (low: number, high: number) => [[low, low], [high, low], [high, high], [low, high], [low, low]];
  const thin = heart(a, { geometry: { type: 'Polygon', coordinates: [square(0, 200), square(2, 198)] } });
  assert.ok(inside(square(0, 200), thin.x, thin.y) && !inside(square(2, 198), thin.x, thin.y), `${thin.x}, ${thin.y}`);
});

/** The demo map with one of its JSON files changed. */
test('the build checks what a flat photo covers', () => {
  const flat = (change: (f: { file: string; from: number[]; to: number[] }) => void) => problems((m) => change(m.flat!.areas.commons));
  assert.match(flat((f) => (f.to = [400, 120])), /inside the area/);
  assert.match(flat((f) => (f.from = [160, 0])), /southwest and northeast corners/);
  assert.match(flat((f) => (f.from = ['0', 0] as never)), /southwest and northeast corners/);
  assert.match(flat((f) => (f.to = [80, 120])), /flat\.png is 1280 by 960 pixels, which isn't the shape/);
  const square = new TextEncoder().encode('<svg viewBox="0 0 100 100">');
  assert.match(problems((m) => (m.flat!.areas.commons.file = 'flat.SVG'), { signIn: {} }, (p) => (p === 'flat.SVG' ? square : read(p))), /flat\.SVG is 100 by 100 pixels/, 'any type of picture the pack may use');
  assert.match(problems((m) => (m.flat!.areas = {})), /flat needs areas/);
  assert.match(problems((m) => (m.flat!.areas = { moon: m.flat!.areas.commons })), /"moon" names an unknown area/);
});

const changed = (file: string, change: (data: any) => void) =>
  problems(() => {}, { signIn: {} }, (p) => {
    if (p !== file) return read(p);
    const data = JSON.parse(new TextDecoder().decode(read(p)));
    change(data);
    return new TextEncoder().encode(JSON.stringify(data));
  });

test('the build refuses places that could not be found or linked to', () => {
  const first = (change: (f: any) => void) => changed('places.json', (geo) => change(geo.features[0]));
  assert.match(first((f) => (f.properties.id = 'The Green')), /The green needs an id/);
  assert.match(first((f) => (f.properties.id = 'home-1')), /doesn't start with "home-"/);
  assert.match(first((f) => delete f.properties.id), /The green needs an id/);
  assert.match(first((f) => (f.properties.id = 12)), /The green needs an id/);
  assert.match(first((f) => (f.properties.id = 'guest-parking')), /"guest-parking" is used twice/);
  assert.match(first((f) => (f.properties.icon = 'castle')), /icon "castle"; use one of place,/);
  for (const arrive of [[200, 1], [null, null], ['1', '2'], [1]]) assert.match(first((f) => (f.properties.arrive = arrive)), /a longitude and a latitude/);
  assert.match(first((f) => (f.geometry.coordinates = [5, 5])), /not in any of the areas/);
  assert.match(first((f) => (f.geometry = null)), /needs a Point or a Polygon/);
  assert.match(problems((m) => (of(m, 'numbers').places = true)), /"numbers" has places, so it needs to be of kind/);
  assert.match(problems((m) => (m.trust = [{ text: 'x', audience: 'nobody' as never }])), /a line in trust needs an audience/);
});

test('the build refuses what the viewer could not draw', () => {
  assert.match(changed('buildings.json', (b) => b[0].tones.pop()), /building 1 has walls, so it needs parts, boxes and ten tones/);
  assert.match(changed('buildings.json', (b) => (b[1].parts[0][1] = 10)), /building 2 uses a tone it doesn't have/);
  assert.match(changed('walks.json', (g) => (g.features[0].geometry.coordinates = [0, 0])), /Orchard Lane walk, north side has a LineString whose coordinates don't fit/);
  assert.match(changed('fences.json', (g) => (g.features[0].geometry = { type: 'Point', coordinates: [0, 0] })), /West rail fence, part 1 of 2 is a Point, which a "fence" layer can't draw/);
});

test('a building stands on a shape that is under it, and not on one it only touches', () => {
  const area = { origin: [0, 0], toLocal: [[1, 0, 0], [0, 1, 0]] };
  const square = (x: number, y: number, w: number) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]];
  const on = (coordinates: unknown, type = 'Polygon') => {
    // a flat roof, 10 by 10 meters, as two triangles in centimeters
    const building = { mesh: { v: [0, 0, 300, 1000, 0, 300, 1000, 1000, 300, 0, 0, 300, 1000, 1000, 300, 0, 1000, 300] } };
    return standsOn(area, building, { features: [{ properties: {}, geometry: { type, coordinates } }, { properties: {}, geometry: null }] }).map(([, share]: [unknown, number]) => share).join();
  };
  assert.equal(on([square(-5, -5, 30)]), 'all');
  assert.equal(on([square(5, -5, 30)]), 'part');
  assert.equal(on([square(9.9, -5, 30)]), '', 'a sliver is closer than the lines are exact');
  assert.equal(on([square(20, 20, 5)]), '');
  assert.equal(on([square(-5, -5, 30), square(-1, -1, 12)]), '', 'inside a hole');
  assert.equal(on([[square(-5, -5, 10)], [square(20, 20, 5)]], 'MultiPolygon'), 'part');
  assert.equal(onPolygon(area, [square(0, 0, 9), square(3, 3, 3)], 4, 4), false);
  assert.equal(onPolygon(area, [square(0, 0, 9), square(3, 3, 3)], 1, 1), true);
  assert.match(problems((m) => (of(m, 'fences').homes = true)), /"fences" has homes, so it needs to be of kind "shapes"/);
});

test('shapes are checked before they are drawn', () => {
  const fine: Array<[string, unknown]> = [
    ['Point', [1, 2]],
    ['MultiPoint', [[1, 2]]],
    ['LineString', [[1, 2], [3, 4]]],
    ['MultiLineString', [[[1, 2], [3, 4]]]],
    ['Polygon', [[[0, 0], [1, 0], [1, 1], [0, 0]]]],
    ['MultiPolygon', [[[[0, 0], [1, 0], [1, 1], [0, 0]]]]],
  ];
  for (const [type, coordinates] of fine) assert.equal(shapeProblem({ type, coordinates }), null, type);
  for (const [type, coordinates] of [['LineString', [0, 0]], ['LineString', [[0, 0]]], ['Point', ['a', 'b']], ['Polygon', [[0, 0], [1, 1]]], ['GeometryCollection', undefined]] as const) {
    assert.ok(shapeProblem({ type, coordinates }), type);
  }
});

test('the sign on a pin can be read on any color', () => {
  const light = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  assert.equal(inkOn('#E2A400'), '#000000');
  assert.equal(inkOn('#2B62C9'), '#ffffff');
  for (let v = 0; v < 256; v += 5) {
    const gray = `#${v.toString(16).padStart(2, '0').repeat(3)}`;
    assert.ok(contrast(gray, inkOn(gray)) >= 4.5, gray);
  }
});

test('the middle of the view stays over the community', () => {
  const ell = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  assert.deepEqual(keepInside(ell, 2, 8), [2, 8], 'a spot inside stays put');
  assert.deepEqual(keepInside(ell, -5, 3), [0, 3], 'one outside comes back to the nearest edge');
  assert.deepEqual(keepInside(ell, 20, 20), [10, 4], 'or to a corner');
  assert.deepEqual(keepInside(ell, 5, 9), [4, 9], 'the empty part of an L is outside too');
});

test('measuring adds up lengths and areas', () => {
  const spots = (...list: [number, number][]) => list.map(([x, y]) => ({ x, y, z: 0 }));
  assert.equal(along(spots([0, 0], [3, 4], [3, 10])), 11);
  assert.equal(along(spots([5, 5])), 0);
  assert.equal(along([{ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 12 }]), 5, 'lengths are flat');
  const ell = spots([0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]);
  assert.equal(within(ell), 64);
  assert.equal(within([...ell].reverse()), 64, 'either way around');
  assert.equal(crosses(ell), false);
  assert.equal(crosses(spots([0, 0], [4, 0], [0, 3])), false, 'a triangle has no sides that could cross');
  assert.equal(crosses(spots([0, 0], [10, 10], [10, 0], [0, 10])), true);
  assert.equal(crosses(spots([0, 0], [10, 0], [10, 10], [5, -2])), true, 'the side that closes the shape counts too');
  assert.equal(crosses(spots([0, 0], [10, 0], [10, 10], [0, 10], [10, 0], [10, 10], [0, 10])), true, 'sides on top of each other count the ground twice');
  assert.equal(crosses(spots([0, 0], [10, 0], [10, 10], [5, 0], [0, 10])), true, 'a corner on another side');
  assert.equal(crosses(spots([0, 0], [10, 0], [10, 10], [5, 0.01], [0, 10])), false, 'but close to it is fine');
  assert.equal(crosses(spots([0, 0], [5, 0], [10, 0], [10, 10], [0, 10])), false, 'and so is a corner in the middle of a straight side');
});

test('measuring undoes the stretch of a map projection', () => {
  // a degree is about 111 km north, and less to the east the farther from the equator
  const flat = (lat: number, stretch: number) => {
    const s = Math.sin((lat * Math.PI) / 180);
    const k = 1 - 0.00669437999014 * s * s;
    const north = (111319.4908 * (1 - 0.00669437999014)) / k ** 1.5;
    const east = (111319.4908 * Math.cos((lat * Math.PI) / 180)) / Math.sqrt(k);
    return { origin: [-100, lat], toLocal: [[east * stretch, 0, 0], [0, north * stretch, 0]] };
  };
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
  type Area = { origin: number[]; toLocal: [[number, number], [number, number]] };
  // 30 m east and 40 m north on the ground, put through an area's own numbers and back
  const back = (area: { origin: number[]; toLocal: number[][] }) => {
    const { toLocal: [[ex, nx], [ey, ny]] } = area as Area;
    const { toLocal: [[e1], [, n1]] } = flat(area.origin[1], 1);
    const [lon, lat] = [30 / e1, 40 / n1];
    const p = trueGround(area as Area)({ x: ex * lon + nx * lat, y: ey * lon + ny * lat });
    near(p.x, 30);
    near(p.y, 40);
  };
  for (const [lat, stretch] of [[40, 1], [40, 0.9996], [0, 1.3]]) back(flat(lat, stretch));
  const { origin, toLocal: [[a], [, d]] } = flat(40, 0.9996);
  const [c, s] = [Math.cos(0.4), Math.sin(0.4)];
  back({ origin, toLocal: [[a * c, -d * s, 7], [a * s, d * c, 9]] }); // an area turned on the page
  back({ origin, toLocal: [[a * 2, 0, 0], [0, d / 2, 0]] }); // one stretched more one way than the other
});

test('measuring says sizes the way people do', () => {
  const FOOT = 0.3048;
  assert.equal(sayLength(9.04 * FOOT), '9 ft');
  assert.equal(sayLength(12.34 * FOOT), '12.3 ft');
  assert.equal(sayLength(1234.4 * FOOT), '1,234 ft');
  assert.equal(sayArea(32.4 * FOOT ** 2), '32 sq ft');
  assert.equal(sayArea(1287 * FOOT ** 2), '1,290 sq ft');
  assert.equal(sayArea(21780 * FOOT ** 2), '21,800 sq ft (0.5 acres)');
  assert.equal(sayArea(43700 * FOOT ** 2), '43,700 sq ft (1 acre)');
  assert.equal(sayFill(324 * FOOT ** 2, 1), '1 cubic yard');
  assert.equal(sayFill(1000 * FOOT ** 2, 3), '9.3 cubic yards');
  assert.equal(sayFill(36900 * FOOT ** 2, 3), '342 cubic yards');
  assert.equal(sayFill(0.01, 1), '0.1 cubic yards');
  assert.equal(sayRise(0.05, 10), 'The two ends are about level.');
  assert.equal(sayRise(1, 20), 'The end is 3.3 ft higher than the start, a 5% slope.');
  assert.equal(sayRise(-0.1, 20), 'The end is 0.3 ft lower than the start, a slope under 1%.');
  assert.equal(sayRise(9, 0), 'The end is 29.5 ft higher than the start.', 'no slope for a height');
});
