import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { forecastHref, readAlerts, weatherAlerts, type Fetcher } from '../src/alerts.ts';
import { eventTimes, readTime, type BoardItem } from '../src/board.ts';
import { dueDate, today } from '../src/clocks.ts';
import { phoneLinks } from '../src/markdown.ts';
import { addAnnouncement, addDates, allAnnouncements, datesFrom, drift, showing, standing, type Announcement, type PublicDate } from '../src/news.ts';
import { timeZoneOf } from '../src/requests.ts';
import { validatePack } from '../src/validate.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';
import { withoutSwitch } from './helpers/look.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = { who: 'board@example.org', canAct: true };
const by = { actor: staff.who, at: '2027-01-05T18:00:00Z' };
const day = today(timeZoneOf(pack), new Date());
const ahead = (days: number) => dueDate(day, days, 'calendar');

const quiet: Fetcher = async () => Response.json({ features: [] });
const env = (extra: Partial<Env> = {}): Env => ({ DB: testDatabase(), WEATHER_SERVICE: quiet, ...extra }) as Env;
const get = (e: Env, path: string, p = pack, who = staff) => handle(new Request(origin + path), e, p, undefined, who);
const text = async (e: Env, path: string, p = pack) => (await get(e, path, p)).text();
const post = (e: Env, path: string, fields: Record<string, string | string[]>, who = staff) => {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) body.append(k, x);
  return handle(new Request(origin + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin }, body: body.toString() }), e, pack, undefined, who);
};
const notice = (over: Record<string, string> = {}) => ({ title: 'Water off on Tuesday', body: 'From **9 AM** to noon.', show_from: day, show_until: ahead(7), action: 'publish', ...over });
/** Adds a date to the board's own calendar. */
const boardDate = (e: Env, id: string, on: string, fields: Record<string, string>, title = 'Q1 board meeting, budget fight') =>
  e.DB!.prepare("INSERT INTO board_items (kind, id, title, on_date, fields, sort, created_at, updated_at, updated_by) VALUES ('date', ?, ?, ?, ?, 1, ?, ?, ?)").bind(id, title, on, JSON.stringify(fields), by.at, by.at, by.actor).run();
const unfold = (ics: string) => ics.replace(/\r\n /g, '');

test('an announcement shows on the home page once published, on its days only', async () => {
  const e = env();
  assert.doesNotMatch(await text(e, '/'), /News and dates/, 'no heading over nothing');

  const drafted = await post(e, '/desk/news/new', notice({ action: 'draft' }));
  assert.equal(drafted.status, 303);
  assert.doesNotMatch(await text(e, '/'), /Water off/, 'a draft stays with staff');
  assert.match(await text(e, '/desk/news'), /Water off on Tuesday[\s\S]*Draft/);

  assert.equal((await post(e, '/desk/news/1', notice({ seen: '1' }))).status, 303);
  const home = await text(e, '/');
  assert.match(home, /Water off on Tuesday/);
  assert.match(home, /From <strong>9 AM<\/strong> to noon\./);
  assert.ok(home.indexOf('Water off') < home.indexOf('Start with a task'), 'news comes before the tasks');

  await addAnnouncement(e.DB!, { title: 'Next month', body: 'Later.', show_from: ahead(3), show_until: ahead(9) }, true, by);
  await addAnnouncement(e.DB!, { title: 'Last month', body: 'Over.', show_from: ahead(-9), show_until: ahead(-1) }, true, by);
  assert.deepEqual((await showing(e.DB!, day)).map((a) => a.title), ['Water off on Tuesday']);
  assert.deepEqual((await allAnnouncements(e.DB!)).map((a) => standing(a, day)), ['later', 'showing', 'over']);
  assert.doesNotMatch(await text(e, '/'), /Next month|Last month/);

  const seen = String((await showing(e.DB!, day))[0].rev);
  assert.equal((await post(e, '/desk/news/1', { action: 'down', seen })).headers.get('location'), '/desk/news/1?did=down');
  assert.doesNotMatch(await text(e, '/'), /Water off/);
});

test('an announcement is checked, escaped, and never saved over newer words', async () => {
  const e = env();
  for (const [fields, says] of [
    [{ title: '' }, /Give it a title/],
    [{ body: ' ' }, /Write what people need to know/],
    [{ show_until: ahead(-3) }, /last day it shows is before the first/],
    [{ show_from: ahead(-9), show_until: ahead(-3) }, /has passed/],
    [{ show_from: 'soon' }, /Choose the first and last day/],
  ] as const) {
    const res = await post(e, '/desk/news/new', notice(fields));
    assert.equal(res.status, 422);
    assert.match(await res.text(), says);
  }
  assert.equal((await allAnnouncements(e.DB!)).length, 0);
  assert.equal((await post(e, '/desk/news/new', notice({ action: 'x' }))).status, 400);

  await post(e, '/desk/news/new', notice({ title: '<img src=x>', body: 'Hi <script>alert(1)</script>' }));
  assert.doesNotMatch(await text(e, '/'), /<img src=x>|<script>alert/);

  assert.equal((await post(e, '/desk/news/1', notice({ seen: '1', title: 'Theirs' }))).status, 303);
  const late = await post(e, '/desk/news/1', notice({ seen: '1', title: 'Mine' }));
  assert.equal(late.status, 409);
  const page = await late.text();
  assert.match(page, /nothing was saved/);
  assert.match(page, /value="Mine"/, 'the words typed are still there');
  assert.match(page, /name="seen" value="2"/, 'saving again uses them');
  assert.equal((await allAnnouncements(e.DB!))[0].title, 'Theirs');
  assert.equal((await post(e, '/desk/news/1', { action: 'delete', seen: '2' })).headers.get('location'), '/desk/news/1?did=stale', 'a published one can only be taken down');
});

test('a link can fill in an announcement, but saves nothing', async () => {
  const e = env();
  const page = await text(e, `/desk/news/new?title=Snow+day&body=Plows+come+at+7.&show_until=${ahead(2)}`);
  assert.match(page, /value="Snow day"/);
  assert.match(page, /Plows come at 7\./);
  assert.match(page, new RegExp(`name="show_until" type="date" required value="${ahead(2)}"`));
  assert.equal((await allAnnouncements(e.DB!)).length, 0);
});

test('a sign-in that can only look changes nothing', async () => {
  const e = env();
  const viewer = { who: 'viewer', canAct: false };
  assert.equal((await post(e, '/desk/news/new', notice(), viewer)).status, 403);
  const page = await (await get(e, '/desk/news', pack, viewer)).text();
  assert.doesNotMatch(withoutSwitch(page), /<form/);
  assert.match(await (await get(e, '/desk/news/new', pack, viewer)).text(), /can look but not change/);
});

test('board meetings reach residents only when someone picks them, in words meant for residents', async () => {
  const e = env();
  await boardDate(e, 'D-1', ahead(20), { time: '6 to 7:30 PM', category: 'Meeting', note: 'Talk about the lawsuit first.' });
  await boardDate(e, 'D-2', ahead(110), { category: 'Meeting' }, 'Q2 board meeting (6 PM, online)');
  await boardDate(e, 'D-3', ahead(5), { category: 'Finance' }, 'Pay the insurance');
  for (const path of ['/', '/calendar', '/calendar.ics']) assert.doesNotMatch(await text(e, path), /budget fight|lawsuit|insurance|Q2/i, path);

  const desk = await text(e, '/desk/news?pick=D-2');
  assert.match(desk, /value="D-1"/);
  assert.match(desk, /value="D-2" checked/);
  assert.doesNotMatch(desk, /value="D-3"/, 'only meetings are offered');

  assert.equal((await post(e, '/desk/news/dates/meetings', { title: 'Board meeting' })).status, 422, 'none chosen');
  const added = await post(e, '/desk/news/dates/meetings', { pick: ['D-1', 'D-2', 'D-3'], title: 'Board meeting', time: '', place: 'Online', note: 'Ask Sam for the link.' });
  assert.equal(added.headers.get('location'), '/desk/news?did=added');
  assert.deepEqual((await datesFrom(e.DB!, day)).map((d) => [d.board_date, d.title, d.time, d.on_date]), [['D-1', 'Board meeting', '6 PM to 7:30 PM', ahead(20)], ['D-2', 'Board meeting', '6 PM', ahead(110)]]);

  const page = await text(e, '/calendar');
  assert.match(page, /Board meeting/);
  assert.match(page, /Ask Sam for the link\./);
  assert.match(await text(e, '/'), /Coming up[\s\S]*Board meeting/);
  for (const path of ['/', '/calendar', '/calendar.ics', '/calendar/1.ics']) assert.doesNotMatch(await text(e, path), /budget fight|lawsuit|Q2/i, path);
  assert.doesNotMatch(await text(e, '/desk/news'), /residents can't see yet/, 'both are shared now');
  assert.match(await text(e, '/desk/board/calendar/D-1'), /Residents see this on their calendar/);
});

test('a meeting two people share at the same moment is on the calendar once', async () => {
  const e = env();
  await boardDate(e, 'D-1', ahead(20), { time: '6 PM', category: 'Meeting' });
  const share = () => post(e, '/desk/news/dates/meetings', { pick: 'D-1', title: 'Board meeting' });
  assert.deepEqual((await Promise.all([share(), share()])).map((r) => r.headers.get('location')), ['/desk/news?did=added', '/desk/news?did=added']);
  assert.equal((await datesFrom(e.DB!, day)).length, 1);
  // Two things typed in by hand can be alike: say, two walks on one day.
  const walk = { title: 'Garden walk', on_date: ahead(3), time: '', place: '', note: '' };
  await addDates(e.DB!, [walk, walk], by);
  assert.equal((await datesFrom(e.DB!, day)).length, 3);
});

test('a meeting put off after its day went by is changed, not added a second time', async () => {
  const e = env();
  const shared = (id: string, on: string) => ({ title: `Meeting ${id}`, on_date: on, time: '6 PM', place: '', note: '', board_date: id });
  await boardDate(e, 'D-1', ahead(20), { time: '6 PM', category: 'Meeting' });
  await boardDate(e, 'D-2', ahead(-4), { time: '6 PM', category: 'Meeting' });
  await addDates(e.DB!, [shared('D-1', ahead(-3)), shared('D-2', ahead(-4))], by);
  const desk = await text(e, '/desk/news');
  assert.match(desk, /href="\/desk\/news\/dates\/1"[\s\S]*?The board calendar says/);
  assert.doesNotMatch(desk, /name="pick"/, 'it is not offered as a new one');
  assert.doesNotMatch(desk, /Meeting D-2/, 'one that took place is over');

  assert.equal((await post(e, '/desk/news/dates/1', { seen: '1', title: 'Board meeting', on_date: ahead(20), time: '6 PM' })).status, 303);
  assert.equal((await text(e, '/calendar.ics')).match(/BEGIN:VEVENT/g)?.length, 2, 'the same event on its new day');
  assert.match(await text(e, '/calendar'), new RegExp(`datetime="${ahead(20)}"`));

  // The same board entry used for a later meeting: the one ahead counts, and the old one is history.
  await addDates(e.DB!, [shared('D-1', ahead(-90))], by);
  assert.doesNotMatch(await text(e, '/desk/news'), /The board calendar says/);
});

test('staff are told when the board moves a date residents still see', async () => {
  const e = env();
  await boardDate(e, 'D-1', ahead(20), { time: '6 PM', category: 'Meeting' });
  assert.match(await text(e, '/desk/board/calendar/D-1'), /href="\/desk\/news\?pick=D-1#h-meet"/);
  await addDates(e.DB!, [{ title: 'Board meeting', on_date: ahead(20), time: '6 PM', place: '', note: '', board_date: 'D-1' }], by);
  await e.DB!.prepare("UPDATE board_items SET on_date = ? WHERE id = 'D-1'").bind(ahead(27)).run();
  for (const path of ['/desk/news', '/desk/news/dates/1']) assert.match(await text(e, path), /The board calendar says/, path);
  assert.match(await text(e, '/desk/board/calendar/D-1'), /Residents still see[\s\S]*href="\/desk\/news\/dates\/1"/);
  assert.match(await text(e, '/calendar'), new RegExp(`datetime="${ahead(20)}"`), 'and nothing changes by itself');

  const shared = { board_date: 'D-1', on_date: '2027-02-01', time: '6 PM' } as PublicDate;
  const board = (over: Partial<BoardItem>) => ({ title: 'Meeting', on_date: '2027-02-01', fields: { time: '6 PM' }, ...over }) as BoardItem;
  assert.equal(drift(shared, board({}), String), '');
  assert.equal(drift(shared, board({ fields: {} }), String), '', 'a time only residents have is fine');
  assert.match(drift(shared, board({ fields: { time: '7 PM' } }), String), /7 PM/);
  const until = (time: string) => board({ fields: { time } });
  assert.match(drift({ ...shared, time: '6 to 7 PM' }, until('6 to 8 PM'), String), /6 PM to 8 PM/, 'only the end moved');
  assert.match(drift(shared, until('6 to 8 PM'), String), /6 PM to 8 PM/, 'a calendar app shows an hour when no end is written');
  assert.equal(drift(shared, until('6 to 7 PM'), String), '');
  assert.equal(drift({ ...shared, time: '6 to 8 PM' }, until('6 PM'), String), '', 'an end only residents have is fine');
  assert.match(drift({ ...shared, time: '' }, until('6 PM'), String), /6 PM/, 'the board has a time now and residents see all day');
  assert.equal(drift({ ...shared, time: '' }, board({ fields: {} }), String), '');
  assert.match(drift(shared, null, String), /off the board calendar/);
  assert.equal(drift({ ...shared, board_date: null }, null, String), '');
});

test('a date can be added, changed and taken off, and two people cannot undo each other', async () => {
  const e = env();
  const picnic = (over: Record<string, string> = {}) => ({ title: 'Picnic', on_date: ahead(10), time: 'noon to 2 PM', place: 'The green', note: 'Bring a dish.', action: 'save', ...over });
  assert.match(await (await post(e, '/desk/news/dates/new', picnic({ time: 'late', on_date: '' }))).text(), /Choose the day[\s\S]*Write the time like/);
  assert.equal((await post(e, '/desk/news/dates/new', picnic())).status, 303);
  assert.equal((await post(e, '/desk/news/dates/1', picnic({ seen: '1', place: 'The barn' }))).status, 303);
  const late = await post(e, '/desk/news/dates/1', picnic({ seen: '1', place: 'My yard' }));
  assert.equal(late.status, 409);
  assert.match(await late.text(), /They saved: Picnic[^.]*The barn/);
  assert.equal((await post(e, '/desk/news/dates/1', { action: 'remove', seen: '1' })).headers.get('location'), '/desk/news?did=stale');
  assert.equal((await post(e, '/desk/news/dates/1', { action: 'remove', seen: '2' })).headers.get('location'), '/desk/news?did=removed');
  assert.match(await text(e, '/calendar'), /Nothing is on the calendar right now/);
  assert.equal((await get(e, '/desk/news/dates/1')).status, 404);
});

test('calendar apps can follow the calendar by its address', async () => {
  const e = env({ SITE_URL: 'https://hoa.example.org/' });
  await addDates(e.DB!, [
    { title: 'Board meeting', on_date: '2099-07-01', time: '6 to 7:30 PM', place: 'Online', note: 'Ask Sam, please; the link changes.', board_date: 'D-1' },
    { title: 'Cleanup day', on_date: '2099-07-04', time: '', place: '', note: '' },
    { title: 'Long ago', on_date: '2020-01-01', time: '', place: '', note: '' },
  ], by);
  const res = await get(e, '/calendar.ics');
  assert.match(res.headers.get('content-type') || '', /^text\/calendar/);
  assert.match(res.headers.get('cache-control') || '', /no-cache/, 'a change shows the next time an app asks');
  assert.equal(res.headers.get('set-cookie'), null);
  const file = unfold(await res.text());
  assert.match(file, /X-WR-CALNAME:Maple Commons calendar\r\n/);
  assert.match(file, /DTSTART:20990702T000000Z\r\nDTEND:20990702T013000Z\r\n/, '6 PM in Denver in July');
  assert.match(file, /LOCATION:Online\r\n/);
  assert.match(file, /DESCRIPTION:Ask Sam\\, please\\; the link changes\./);
  assert.match(file, /UID:date-1@hoa\.example\.org\r\n/);
  assert.match(file, /DTSTART;VALUE=DATE:20990704\r\n/);
  assert.doesNotMatch(file, /Long ago|D-1/);
  assert.equal(file.match(/BEGIN:VEVENT/g)?.length, 2);

  const page = await text(e, '/calendar');
  assert.match(page, /href="webcal:\/\/hoa\.example\.org\/calendar\.ics"/);
  assert.match(page, /value="https:\/\/hoa\.example\.org\/calendar\.ics"/);
  assert.match(page, /href="https:\/\/calendar\.google\.com\/calendar\/render\?cid=webcal%3A%2F%2Fhoa\.example\.org%2Fcalendar\.ics"/);
  assert.match(page, /action=TEMPLATE&amp;text=Board\+meeting&amp;dates=20990702T000000Z%2F20990702T013000Z/);

  const one = await get(e, '/calendar/2.ics');
  assert.match(unfold(await one.text()), /SUMMARY:Cleanup day/);
  assert.equal((await get(e, '/calendar/9.ics')).status, 404);
  assert.equal((await post(e, '/calendar', {})).status, 405);
});

test('a community without the calendar has no calendar pages', async () => {
  const { calendar: _, ...community } = pack.community;
  const plain = { ...pack, community } as Pack;
  const e = env();
  await addDates(e.DB!, [{ title: 'Picnic', on_date: ahead(3), time: '', place: '', note: '' }], by);
  for (const path of ['/calendar', '/calendar.ics', '/desk/news/dates/new']) assert.equal((await get(e, path, plain)).status, 404, path);
  assert.doesNotMatch(await text(e, '/', plain), /href="\/calendar"|Picnic/);
  assert.doesNotMatch(await text(e, '/desk/news', plain), /Residents' calendar/);
});

test('the home page opens without a database, or when the news cannot be read', async () => {
  assert.equal((await get({ WEATHER_SERVICE: quiet } as Env, '/')).status, 200);
  const broken = { prepare: () => { throw new Error('no such table: announcements'); } } as unknown as Env['DB'];
  const res = await get({ DB: broken, WEATHER_SERVICE: quiet } as Env, '/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Start with a task/);
});

const alert = (over: Record<string, unknown> = {}) => ({ properties: { event: 'Winter Storm Warning', status: 'Actual', messageType: 'Alert', severity: 'Severe', ends: '2027-01-06T06:00:00-07:00', expires: '2027-01-05T12:00:00-07:00', ...over } });
const NOON = new Date('2027-01-05T19:00:00Z');

test('weather alerts: the ones that are on, worst first, one of each kind', () => {
  assert.deepEqual(readAlerts({ features: [
    alert({ event: 'Wind Advisory', severity: 'Moderate', ends: null, expires: '2027-01-05T20:00:00Z' }),
    alert(),
    alert({ ends: '2027-01-07T00:00:00Z' }),
    alert({ event: 'Test', status: 'Test' }),
    alert({ event: 'Flood Watch', messageType: 'Cancel' }),
    alert({ event: 'Dense Fog Advisory', ends: '2027-01-05T18:00:00Z' }),
    { properties: null }, null,
  ] }, NOON), [
    { event: 'Winter Storm Warning', ends: '2027-01-07T00:00:00.000Z', serious: true },
    { event: 'Wind Advisory', ends: '2027-01-05T20:00:00.000Z' },
  ]);
  const [later, sooner] = [alert({ severity: 'Moderate', ends: '2027-01-08T06:00:00Z' }), alert({ severity: 'Severe', ends: '2027-01-06T06:00:00Z' })];
  for (const features of [[later, sooner], [sooner, later]]) assert.deepEqual(readAlerts({ features }, NOON), [{ event: 'Winter Storm Warning', ends: '2027-01-08T06:00:00.000Z', serious: true }], 'the later end and the most severe, in either order');
  for (const bad of [null, 'no', {}, { features: 'x' }]) assert.deepEqual(readAlerts(bad, NOON), []);
  assert.equal(forecastHref([39.123456, -105]), 'https://forecast.weather.gov/MapClick.php?lat=39.1235&lon=-105');
});

test('weather alerts are asked for only when the pack turns them on, and trouble shows none', async () => {
  const logged: unknown[] = [];
  const log = (d: unknown) => void logged.push(d);
  let asked = '';
  const answer: Fetcher = async (url, init) => {
    asked = url;
    assert.match((init.headers as Record<string, string>)['user-agent'], /Porchlight/);
    return Response.json({ features: [alert()] });
  };
  const off = { ...pack, weather: { ...pack.weather!, alerts: false } } as Pack;
  assert.deepEqual(await weatherAlerts(off, NOON, answer, log), []);
  assert.equal(asked, '');
  assert.equal((await weatherAlerts(pack, NOON, answer, log)).length, 1);
  assert.equal(asked, 'https://api.weather.gov/alerts/active?point=39,-103');
  assert.deepEqual(await weatherAlerts(pack, NOON, async () => new Response('busy', { status: 503 }), log), []);
  assert.deepEqual(await weatherAlerts(pack, NOON, async () => { throw new Error('timed out'); }, log), []);
  assert.equal(logged.length, 2);

  const soon = new Date(Date.now() + 3_600_000).toISOString();
  const home = await text(env({ WEATHER_SERVICE: async () => Response.json({ features: [alert({ event: 'Wind <b>Advisory</b>', ends: soon })] }) }), '/');
  assert.match(home, /Wind &lt;b&gt;Advisory/);
  assert.match(home, /https:\/\/forecast\.weather\.gov\/MapClick\.php\?lat=39&amp;lon=-103/);
});

test('every page has a tab icon and says who to contact', async () => {
  const e = env();
  for (const path of ['/', '/faq', '/calendar', '/desk/news']) {
    const page = await text(e, path);
    assert.match(page, /<link rel="icon"[^>]*href="\/logo\.svg"/, path);
    assert.match(page, /<link rel="apple-touch-icon" href="[^"]+\.png/, path);
    assert.match(page, /<footer[\s\S]*mailto:manager@example\.org[\s\S]*tel:[\s\S]*<\/footer>/, path);
  }
  assert.match(await text(e, '/request'), /tel:/, 'the emergency note on the request form has a number to tap');
});

test('phone numbers in plain text become links, and nothing else does', () => {
  assert.equal(phoneLinks('Call 555-010-0199 first.'), 'Call <a href="tel:5550100199">555-010-0199</a> first.');
  assert.equal(phoneLinks('Rule 38-33.3-310 and 2027-01-05'), 'Rule 38-33.3-310 and 2027-01-05');
});

test('the pack check covers the calendar, the icon and the alerts', () => {
  const broken = structuredClone(pack) as Pack & Record<string, never>;
  (broken.community as unknown as Record<string, unknown>).calendar = { intro: '' };
  (broken.weather as unknown as Record<string, unknown>).alerts = 'yes';
  broken.theme.art!.icon = { ...broken.theme.art!.icon!, file: 'art/icon.svg' };
  const errors = validatePack(broken).join('\n');
  assert.match(errors, /calendar\.intro/);
  assert.match(errors, /alerts/);
  assert.match(errors, /icon/);
});

test('times in words become the right moments across daylight saving', () => {
  const at = (d: string) => eventTimes(d, readTime('6 PM'), 'America/Denver')?.start.toISOString();
  assert.equal(at('2027-02-01'), '2027-02-02T01:00:00.000Z');
  assert.equal(at('2027-08-02'), '2027-08-03T00:00:00.000Z');
});
