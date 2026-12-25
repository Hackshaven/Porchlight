import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { dueDate, today } from '../src/clocks.ts';
import type { MapSpot } from '../src/map.ts';
import { addAnnouncement, addDates, allAnnouncements, announcement, datesFrom, publicDate } from '../src/news.ts';
import { choices, DAYS_AHEAD, keysOf, mapHref, newsSpots, placeNames, readOnMap, SPOTS_MAX } from '../src/news-map.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = { who: 'board@example.org', canAct: true };
const by = { actor: staff.who, at: '2027-01-05T18:00:00Z' };
const day = today(timeZoneOf(pack), new Date());
const ahead = (days: number) => dueDate(day, days, 'calendar');

const env = (): Env => ({ DB: testDatabase(), WEATHER_SERVICE: async () => Response.json({ features: [] }) }) as unknown as Env;
const get = (e: Env, path: string, p = pack, who?: typeof staff) => handle(new Request(origin + path), e, p, undefined, who);
const text = async (e: Env, path: string, p = pack, who?: typeof staff) => (await get(e, path, p, who)).text();
/** The pins the map is sent. */
const spots = async (e: Env, path = '/map/news.json', p = pack, who?: typeof staff) => {
  type Pin = { geometry: { coordinates: number[] }; properties: { id: string; kind: string; news: { title: string; pin: string; when: string; text: string }[] } };
  const { layers } = (await (await get(e, path, p, who)).json()) as { layers: { geo: { features: Pin[] } }[] };
  return layers.flatMap((l) => l.geo.features).map((f) => ({ key: f.properties.id, kind: f.properties.kind, at: f.geometry.coordinates, news: f.properties.news }));
};
const post = (e: Env, path: string, fields: Record<string, string | string[]>, p = pack) => {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) body.append(k, x);
  return handle(new Request(origin + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin }, body: body.toString() }), e, p, undefined, staff);
};
const notice = (over: Record<string, string | string[]> = {}) => ({ title: 'Guest parking is plowed', body: 'The **four spots** are clear. [More](/faq)', show_from: day, show_until: ahead(2), action: 'publish', ...over });
const at = (...keys: string[]) => JSON.stringify(keys);
/** The demo with a map only the board can open. */
const boardOnly = (() => {
  const p = structuredClone(pack);
  p.map!.manifest.audience = 'board';
  for (const s of Object.values(p.map!.spots!)) s.audience = 'board';
  return p;
})();

test('a notice put on the map shows there while it is up', async () => {
  const e = env();
  assert.deepEqual(await spots(e), []);
  assert.equal((await post(e, '/desk/news/new', notice({ action: 'draft', spot: 'guest-parking', pin: 'snow' }))).status, 303);
  assert.deepEqual(await spots(e), [], 'a draft stays with staff');
  const [a] = await allAnnouncements(e.DB!);
  assert.deepEqual([keysOf(a), a.pin], [['guest-parking'], 'snow']);

  assert.equal((await post(e, '/desk/news/1', notice({ seen: String(a.rev), spot: ['guest-parking', 'home-2-orchard-lane'], pin: 'snow' }))).status, 303);
  const seen = await spots(e);
  assert.deepEqual(seen.map((s) => s.key), ['guest-parking', 'home-2-orchard-lane']);
  assert.deepEqual(seen[0].at, pack.map!.spots!['guest-parking'].at);
  assert.equal(seen[0].kind, 'Snow and parking');
  assert.equal(seen[0].news[0].text, 'The four spots are clear. More', 'plain words, and no links');
  assert.match(await text(e, '/'), new RegExp(`id="news-${a.id}"[\\s\\S]*href="/map\\?at=guest-parking"`));
  assert.match(await text(e, '/map/list'), /Happening now[\s\S]*Guest parking is plowed/);

  const { rev } = (await announcement(e.DB!, a.id))!;
  await post(e, '/desk/news/1', { action: 'down', seen: String(rev) });
  assert.deepEqual(await spots(e), []);
  assert.doesNotMatch(await text(e, '/map/list'), /Happening now/);
});

test('dates show on the map from two months ahead, and what is on today comes first', async () => {
  const e = env();
  const date = (title: string, on_date: string, keys: string[]) => ({ title, on_date, time: '', place: '', note: '', spots: at(...keys), pin: '' });
  await addDates(e.DB!, [
    date('Far off', ahead(DAYS_AHEAD + 1), ['the-green']),
    date('Next week', ahead(7), ['the-green']),
    date('Today', day, ['the-green']),
    date('Yesterday', ahead(-1), ['the-green']),
    { title: 'Nowhere', on_date: day, time: '', place: '', note: '' },
  ], by);
  await addAnnouncement(e.DB!, { title: 'Bring a chair', body: 'Or two.', show_from: day, show_until: ahead(1), spots: at('the-green'), pin: '' }, true, by);
  const [green, ...others] = await spots(e);
  assert.deepEqual(others, []);
  assert.deepEqual(green.news.map((n) => [n.title, n.pin]), [['Today', 'Event'], ['Bring a chair', 'News'], ['Next week', 'Event']]);
  assert.match(green.news[0].when, /^Today/);

  const off = structuredClone(pack);
  delete off.community.calendar;
  assert.deepEqual((await spots(e, '/map/news.json', off))[0].news.map((n) => n.title), ['Bring a chair'], 'dates need the calendar they link to');

  const { layers } = (await (await get(e, '/map/news.json')).json()) as { layers: { colors: object }[] };
  assert.deepEqual(Object.keys(layers[0].colors), ['Event'], 'the key names only what is on the map');
});

test('a form keeps only places that are on the map, and fills in where it is', async () => {
  const e = env();
  const add = (over: Record<string, string | string[]>) => post(e, '/desk/news/dates/new', { action: 'save', title: 'Potluck', on_date: ahead(5), time: '5 PM', place: '', note: '', ...over });
  assert.equal((await add({ spot: ['the-green', 'the-moon', 'constructor', 'the-green'], pin: 'party' })).status, 303);
  const first = (await datesFrom(e.DB!, day))[0];
  assert.deepEqual([keysOf(first), first.pin, first.place], [['the-green'], '', 'The green']);
  assert.match(await text(e, '/calendar'), /href="\/map\?at=the-green"/);

  assert.equal((await add({ title: 'Cleanup', place: 'By the gate', spot: 'the-green', pin: 'work' })).status, 303);
  const second = (await datesFrom(e.DB!, day)).find((d) => d.title === 'Cleanup')!;
  assert.deepEqual([second.place, second.pin], ['By the gate', 'work'], 'words someone typed stay');
  assert.equal((await publicDate(e.DB!, second.id))!.spots, at('the-green'));

  const many = Array.from({ length: SPOTS_MAX + 5 }, (_, i) => `p${i}`);
  const map = structuredClone(pack.map!);
  for (const k of many) map.spots![k] = { ...map.spots!['the-green'], title: k };
  assert.equal(keysOf(readOnMap(map, many, '')).length, SPOTS_MAX);
  assert.deepEqual(keysOf({ spots: 'not json', pin: '' }), []);
  assert.deepEqual(keysOf({ spots: '[1,"a"]', pin: '' }), ['a']);
});

test('a link can fill in the map fields, and a person saves them', async () => {
  const e = env();
  const page = await text(e, '/desk/news/new?title=Paving&spot=guest-parking&pin=work', pack, staff);
  assert.match(page, /<summary>Show it on the map/);
  assert.match(page, /value="guest-parking"[^>]*(checked|selected)/);
  assert.match(page, /value="work"[^>]*(checked|selected)/);
  assert.deepEqual(await allAnnouncements(e.DB!), []);
});

test('without a map residents can open, news has nothing about one', async () => {
  const e = env();
  assert.doesNotMatch(await text(e, '/desk/news/new', boardOnly, staff), /Show it on the map/);
  assert.equal((await post(e, '/desk/news/new', notice({ spot: 'guest-parking', pin: 'snow' }), boardOnly)).status, 303);
  assert.equal((await allAnnouncements(e.DB!))[0].spots, '[]');
  // news saved while the map was open keeps its places, and they lead nowhere
  await addAnnouncement(e.DB!, { title: 'Older', body: 'x', show_from: day, show_until: day, spots: at('the-green'), pin: '' }, true, by);
  assert.equal((await get(e, '/map/news.json', boardOnly)).status, 404);
  assert.doesNotMatch(await text(e, '/', boardOnly), /\/map\?at=/);
  assert.deepEqual(await spots(e, '/desk/map/news.json', boardOnly, staff), []);
  const none = structuredClone(pack);
  delete none.map;
  assert.equal(mapHref(none.map, { spots: at('the-green'), pin: '' }), '');
});

test('a place for the board is in nothing residents or their forms see', () => {
  const map = structuredClone(pack.map!);
  map.spots!['pump-room'] = { ...(map.spots!['the-green'] as MapSpot), title: 'Pump room', audience: 'board' };
  assert.ok(!choices(map).some(([key]) => key === 'pump-room'));
  assert.deepEqual(keysOf(readOnMap(map, ['pump-room'], '')), []);
  const row = { id: 1, title: 'x', body: 'y', show_from: day, show_until: day, spots: at('pump-room'), pin: '' } as Parameters<typeof newsSpots>[2][number];
  assert.deepEqual(newsSpots(map, 'everyone', [row], [], day), []);
  assert.equal(newsSpots(map, 'board', [row], [], day).length, 1);
  // news saved before the place was closed links to the next place, or to none
  assert.equal(mapHref(map, row), '');
  assert.equal(mapHref(map, { spots: at('pump-room', 'the-green'), pin: '' }), '/map?at=the-green');
  map.spots!['pump-room'].audience = 'residents';
  assert.equal(mapHref(map, row), '', 'everyone reads the home page, so it names no place only residents see');
  assert.deepEqual(placeNames(map, { spots: at('pump-room', 'the-green', 'the-moon'), pin: '' }), ['The green'], 'and neither does a date on the calendar');
});

test('the news on the map is never kept by a browser or a shared cache', async () => {
  const e = env();
  for (const [path, who] of [['/map/news.json', undefined], ['/desk/map/news.json', staff]] as const) {
    const res = await get(e, path, pack, who);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('cache-control')!, /no-cache|no-store/, path);
  }
  assert.equal((await get(e, '/desk/map/news.json')).status, 403);
  assert.match((await get(e, '/map/list')).headers.get('cache-control')!, /no-cache|no-store/);
});
