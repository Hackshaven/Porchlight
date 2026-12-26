import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Pack } from '../src/types.ts';
import { handle, type Env } from '../src/index.ts';
import { asked, spanStart } from '../src/pages-visits.ts';
import { readAccess, type Area, type DeskUser } from '../src/roles.ts';
import { closeDays, countedSince, countVisit, DAILY_MOST, DEEDS, groupOf, pageKind, seen, staffDays, visitDays } from '../src/visits.ts';
import { COUNTER, COPY_HEADER } from '../demo/sandbox.ts';
import { demo } from '../demo/worker.ts';
import { lonlat } from '../viewer/geo.js';
import { testDatabase } from './helpers/d1.ts';
import { origin, setup, visitor } from './helpers/demo.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1';
const LAPTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36';
const OPENING = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'none' };
const director: DeskUser = { who: 'board@example.org', canAct: true };
const manager: DeskUser = { who: 'manager@example.org', canAct: true, requestsOnly: true };

const only = (access: Partial<Record<Area, 'look' | 'change'>>) => readAccess('test', JSON.stringify(access));

/** A browser opening a page. */
const opening = (path: string, extra: Record<string, string> = {}, init: RequestInit = {}) =>
  new Request(`https://pages.example.org${path}`, { ...init, headers: { ...OPENING, 'user-agent': PHONE, 'cf-connecting-ip': '203.0.113.5', ...extra } });
const html = () => new Response('<p>A page</p>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
const movedTo = (location: string) => new Response(null, { status: 303, headers: { location } });
const noon = (day: string, minutes = 0) => new Date(Date.parse(`${day}T19:00:00Z`) + minutes * 60_000);

/** A database, and a way to open pages at a set time. */
function site() {
  const db = testDatabase();
  const open = async (path: string, when: Date, extra: Record<string, string> = {}, user: DeskUser | null = null) => {
    const what = seen(pack, opening(path, extra), html());
    if (what) await countVisit(db, pack, what, user, when);
  };
  const rows = async (sql: string) => (await db.prepare(sql).all<Record<string, unknown>>()).results;
  return { db, open, rows };
}

test('a day adds up to people, visits, time and pages by kind', async () => {
  const { db, open } = site();
  await open('/', noon('2026-03-02'));
  await open('/faq/', noon('2026-03-02', 1));
  await open('/faq', noon('2026-03-02', 4));
  // Back after an hour, for one page.
  await open('/', noon('2026-03-02', 64));
  // Another browser at the same address, and the same browser at another address.
  await open('/map', noon('2026-03-02', 5), { 'user-agent': LAPTOP });
  await open('/map', noon('2026-03-02', 5), { 'cf-connecting-ip': '203.0.113.6' });
  const [day, ...more] = await visitDays(db, '2026-03-01', '2026-03-02');
  assert.equal(more.length, 0);
  assert.deepEqual({ ...day }, {
    day: '2026-03-02', who: 'visitor', people: 3, visits: 4, seconds: 240, one_page: 3, under_1: 0, under_5: 1, under_15: 0, longer: 0,
    counts: { 'page:home': 2, 'page:faq': 2, 'page:map': 2 },
  });
  // The next day it's the same, from the kept row.
  const [kept] = await visitDays(db, '2026-03-01', '2026-03-03');
  assert.deepEqual({ ...kept }, { ...day });
  assert.equal(await countedSince(db), '2026-03-02');
});

test('who was who is forgotten when the day is over, and yesterday\'s visitor is a new one', async () => {
  const { db, open, rows } = site();
  await open('/', noon('2026-03-02'));
  const [before] = await rows('SELECT code FROM visits_today');
  assert.doesNotMatch(JSON.stringify(await rows('SELECT * FROM visits_today')), /203\.0\.113|iPhone/);
  await open('/', noon('2026-03-03'));
  const after = await rows('SELECT day, code FROM visits_today');
  assert.equal(after.length, 1);
  assert.equal(after[0].day, '2026-03-03');
  assert.notEqual(after[0].code, before.code);
  assert.deepEqual((await rows('SELECT day FROM visit_salts')).map((r) => r.day), ['2026-03-03']);
  assert.deepEqual((await rows('SELECT day, people FROM visit_days ORDER BY day')).map((r) => [r.day, r.people]), [['2026-03-02', 1], ['2026-03-03', 0]]);
  // Closing a day twice changes nothing.
  await closeDays(db, '2026-03-04');
  await closeDays(db, '2026-03-04');
  assert.deepEqual((await rows('SELECT day, people FROM visit_days ORDER BY day')).map((r) => [r.day, r.people]), [['2026-03-02', 1], ['2026-03-03', 1]]);
});

test('the day turns over at midnight in the community, not in London', async () => {
  const { open, rows } = site();
  await open('/', new Date('2026-03-03T05:30:00Z'));
  assert.deepEqual((await rows('SELECT day FROM visits_today')).map((r) => r.day), ['2026-03-02']);
});

test('a phone whose long address changes in the back half is still one person', async () => {
  const { db, open } = site();
  await open('/', noon('2026-03-02'), { 'cf-connecting-ip': '2001:db8:12:34:a:b:c:d' });
  await open('/faq', noon('2026-03-02', 1), { 'cf-connecting-ip': '2001:db8:12:34:99:98:97:96' });
  await open('/', noon('2026-03-02', 1), { 'cf-connecting-ip': '2001:db8:12:35::1' });
  await open('/map', noon('2026-03-02', 1), { 'cf-connecting-ip': '2001:db8:12:35:0:0:0:2' });
  assert.equal((await visitDays(db, '2026-03-02', '2026-03-02'))[0].people, 2);
  // Two homes whose addresses are written short, and differ just after the zeros.
  await open('/', noon('2026-03-04'), { 'cf-connecting-ip': '2001::1:2:3:4:5' });
  await open('/', noon('2026-03-04'), { 'cf-connecting-ip': '2001::2:2:3:4:5' });
  assert.equal((await visitDays(db, '2026-03-04', '2026-03-04'))[0].people, 2);
  // The first of them again, written in full.
  await open('/', noon('2026-03-04'), { 'cf-connecting-ip': '2001:0:0:1:9:9:9:9' });
  assert.equal((await visitDays(db, '2026-03-04', '2026-03-04'))[0].people, 2);
});

test('pages that get here late or out of order are added once', async () => {
  const { db, open, rows } = site();
  // The second page is counted before the first.
  await open('/faq', noon('2026-03-02', 1));
  await open('/', noon('2026-03-02'));
  const [before] = await visitDays(db, '2026-03-02', '2026-03-02');
  assert.deepEqual([before.visits, before.seconds], [1, 60]);
  // A page has yesterday's salt when today's first visitor closes yesterday.
  const batch = db.batch.bind(db);
  let closed = false;
  db.batch = (async (work: Parameters<typeof batch>[0]) => {
    if (!closed) {
      closed = true;
      await open('/', noon('2026-03-03'));
    }
    return batch(work);
  }) as typeof db.batch;
  await open('/map', noon('2026-03-02', 2));
  db.batch = batch;
  // And one more that starts only after that.
  await open('/map', noon('2026-03-02', 3));
  assert.deepEqual((await rows('SELECT day FROM visits_today')).map((r) => r.day), ['2026-03-03']);
  assert.deepEqual((await rows('SELECT day FROM visit_salts')).map((r) => r.day), ['2026-03-03']);
  const [after] = await visitDays(db, '2026-03-02', '2026-03-04');
  assert.deepEqual([after.people, after.visits, after.seconds, after.counts], [1, 1, 60, { 'page:faq': 1, 'page:home': 1, 'page:map': 1 }]);
});

test('only a person opening a page in a browser counts', () => {
  const counts = (request: Request, res = html()) => seen(pack, request, res) !== null;
  assert.ok(counts(opening('/')));
  assert.ok(!counts(new Request('https://pages.example.org/', { headers: { 'user-agent': PHONE } })), 'a program that fetches a page');
  assert.ok(!counts(opening('/', { 'sec-fetch-dest': 'image', 'sec-fetch-mode': 'no-cors' })), 'a picture');
  assert.ok(!counts(opening('/', { 'sec-purpose': 'prefetch;prerender' })), 'a page opened ahead of time');
  for (const agent of ['', 'curl/8.5', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 HeadlessChrome/140.0 Safari/537.36']) assert.ok(!counts(opening('/', { 'user-agent': agent })), agent);
  assert.ok(!counts(opening('/nowhere'), new Response('<p>No</p>', { status: 404, headers: { 'content-type': 'text/html' } })), "a page that isn't there");
  assert.ok(!counts(opening('/logo.svg'), new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })));
  assert.ok(!counts(opening('/desk/board/minutes/1/download'), new Response('<p>Minutes</p>', { headers: { 'content-type': 'text/html', 'content-disposition': 'attachment' } })));
});

test('a page is counted by its kind, and a private link never shows', () => {
  for (const [path, kind] of [
    ['/', 'home'], ['/faq', 'faq'], ['/faq/solar-panels', 'faq/solar-panels'], ['/library/rules/3', 'library/rules'], ['/p/our-story', 'p/our-story'],
    ['/r/a-private-link-nobody-should-see', 'r'], ['/me/r/M-0001', 'me'], ['/signin/link/secret', 'signin'], ['/map/list', 'map'], ['/calendar/7', 'calendar'], ['/privacy', 'privacy'],
    ['/forms/repair', 'forms/repair'], ['/forms/rsvp/potluck-on-the-green', 'forms'], ['/forms/something-made-up', 'forms'],
    ['/desk', 'desk'], ['/desk/r/M-0001', 'desk/requests'], ['/desk/board/projects/G-1', 'desk/board/projects'], ['/desk/board/meeting/next', 'desk/board/meetings'], ['/desk/anything-typed', 'desk'],
    ['/typed-by-someone', 'other'],
  ]) assert.equal(pageKind(path, pack), kind, path);
});

test('what someone did is counted, and never what it was about', () => {
  const did = (path: string, res: Response, posted = true) => seen(pack, opening(path, {}, posted ? { method: 'POST' } : {}), res)?.deed;
  assert.equal(did('/faq?q=my+neighbor+is+loud', html(), false), 'search');
  assert.equal(did('/faq?q=+', html(), false), '');
  assert.equal(did('/ask', html()), 'ask');
  for (const path of ['/ask?q=fence', '/ask?q=snow+shovel']) assert.equal(did(path, html(), false), 'search', path);
  for (const path of ['/ask', '/ask?q=', '/ask?q=How+tall+can+a+fence+be', '/ask?q=fence&ask=1']) assert.equal(did(path, html(), false), '', `${path}: nothing until the helper is asked`);
  assert.equal(did('/request', movedTo('/r/abcdefghijklmnopqrstuvwx?new=1')), 'request');
  assert.equal(did('/r/abcdefghijklmnopqrstuvwx', movedTo('/r/abcdefghijklmnopqrstuvwx?added=1#latest')), 'message');
  assert.equal(did('/signin/code', movedTo('/me')), 'signin');
  assert.equal(did('/desk/r/M-0001', movedTo('/desk/r/M-0001')), 'change');
  for (const [path, to] of [
    ['/desk/news/3', '/desk/news/3?did=stale'], ['/desk/answers/fences', '/desk/answers/fences?did=same'], ['/desk/answers/fences', '/desk/answers'],
    ['/desk/neighbors', '/desk/neighbors?did=gone'], ['/desk/accounts/new', '/desk/accounts/4?did=already'], ['/desk/board/feedback', '/desk?did=empty'], ['/desk/board/recording/new', '/desk/board/meeting/D-2?recording=big#h-recording'],
  ]) assert.equal(did(path, movedTo(to)), undefined, `${to}: nothing was saved`);
  for (const to of ['/desk/news?did=saved', '/desk/answers?did=done#notes', '/desk/board/meeting/D-2?recording=added#h-recording']) assert.equal(did('/desk/news', movedTo(to)), 'change', to);
  assert.equal(did('/request', new Response('<p>Please add a title</p>', { status: 422, headers: { 'content-type': 'text/html' } })), undefined, 'a form with something missing');
  assert.doesNotMatch(JSON.stringify(seen(pack, opening('/faq?q=my+neighbor+is+loud'), html())), /neighbor/);
  assert.doesNotMatch(JSON.stringify(seen(pack, opening('/r/abcdefghijklmnopqrstuvwx'), html())), /abcdef/);
});

test('each thing someone does counts once, going by how the site really answers', async () => {
  const { env } = setup();
  const v = visitor(env, { ...OPENING, 'user-agent': PHONE, 'cf-connecting-ip': '203.0.113.5' });
  const done = async () => {
    const page = (await v.go('/demo/visits')).body;
    const list = /<h2 id="h-did">[\s\S]*?<\/section>/.exec(page)![0];
    return Object.fromEntries([...list.matchAll(/<span class="bar-name">([^<]+)<\/span><b>(\d+)<\/b>/g)].map((m) => [m[1], Number(m[2])]));
  };
  await v.go('/faq?q=fence');
  assert.deepEqual(await done(), { [DEEDS.search]: 1 });
  const { location } = await v.go('/request', { kind: 'maintenance', title: 'Loose gutter', body: 'It is loose.', urgency: 'routine', email: 'pat@example.org' });
  await v.go(location);
  await v.go(location.replace(/\?.*/, ''), { message: 'It fell off.' });
  await v.go('/faq/suggest', { text: 'Which days is the pool open?' });
  await v.go('/signin', { email: 'someone@example.org' });
  await v.go('/signin/code', { code: /The code in this one is <strong>(\d{6})/.exec((await v.go('/signin/code')).body)![1] });
  await v.go('/demo/signin', {});
  await v.go('/neighbors/card', { action: 'share', name: 'Jordan', 'show-hello': 'on', hello: 'Hello from Orchard Lane.' });
  await v.go('/calendar/1.ics');
  await v.go('/desk/r/M-0002', { action: 'note', text: 'Called the roofer.' });
  // Nothing was sent: the form says what's missing.
  await v.go('/request', { kind: 'maintenance', title: '' });
  // Nor saved: a note with no words in it.
  assert.match((await v.go('/desk/board/feedback', { text: ' ', page: '/desk/board/calendar' })).location, /did=empty$/);
  assert.deepEqual(await done(), Object.fromEntries((['search', 'request', 'message', 'note', 'signin', 'neighbor', 'date', 'change'] as const).map((d) => [DEEDS[d], 1])));
});

test('a question on the Ask page is one page and one question, whether its script or its form asks', async () => {
  const { db } = site();
  const at = noon('2026-03-02');
  const count = async (request: Request, res = html()) => { const what = seen(pack, request, res); if (what) await countVisit(db, pack, what, null, at); return what; };
  const counts = async () => (await visitDays(db, '2026-03-01', '2026-03-02'))[0]?.counts;
  const script = { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'same-origin' };
  await count(opening('/ask?q=How+tall+can+a+fence+be%3F'));
  assert.deepEqual(await count(opening('/ask', script, { method: 'POST', body: 'q=How+tall+can+a+fence+be' })), { page: '', deed: 'ask', browser: `203.0.113.5 ${PHONE}` });
  assert.deepEqual(await counts(), { 'page:ask': 1, 'did:ask': 1 });
  // Turned away, from another site, or only read by a script: not a question.
  assert.equal(await count(opening('/ask', script, { method: 'POST' }), new Response('<p>Wait a moment</p>', { status: 429, headers: { 'content-type': 'text/html' } })), null);
  assert.equal(await count(opening('/ask', { ...script, 'sec-fetch-site': 'cross-site' }, { method: 'POST' })), null);
  assert.equal(await count(opening('/ask?q=fence', script)), null);
  assert.equal(await count(opening('/ask', { ...script, 'user-agent': 'curl/8.5' }, { method: 'POST' })), null);
  assert.deepEqual(await counts(), { 'page:ask': 1, 'did:ask': 1 });
});

test('what someone saves on the staff map counts, although no page opens', async () => {
  const db = testDatabase();
  const env: Env = { DB: db, ASSETS: { fetch: async () => new Response('no', { status: 404 }) }, STAFF_EMAILS: director.who };
  const [lon, lat] = lonlat(pack.map!.manifest.areas[0], [40, 60]);
  const save = async (fields: Record<string, string>, headers: Record<string, string> = {}) =>
    (await handle(new Request('https://pages.example.org/desk/map/save', { method: 'POST', body: new URLSearchParams(fields), headers: { origin: 'https://pages.example.org', 'user-agent': LAPTOP, 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'same-origin', ...headers } }), env, pack, undefined, director)).status;
  const pin = { do: 'pin', kind: 'problem', title: 'Loose bench', note: '', lon: String(lon), lat: String(lat) };
  assert.equal(await save(pin), 200);
  assert.equal(await save({ ...pin, title: '' }), 422);
  assert.equal(await save(pin, { 'user-agent': 'curl/8.5' }), 200);
  assert.deepEqual((await staffDays(db, '2020-01-01')).map((s) => [s.email, s.pages, s.changes]), [[director.who, 0, 1]]);
  assert.deepEqual((await db.prepare('SELECT counts FROM visit_days').all<{ counts: string }>()).results.map((r) => JSON.parse(r.counts)), [{ 'did:change': 1 }]);
  // The page has it too, in a time when nobody opened anything.
  const page = await (await handle(new Request('https://pages.example.org/desk/visits?who=board'), env, pack, undefined, director)).text();
  assert.match(page, /Nobody opened a page in this time/);
  assert.match(page, /<h2 id="h-did">What they did<\/h2>[\s\S]*Saved something on the staff desk<\/span><b>1<\/b>/);
});

test('neighbor cards are counted only where the community has them', () => {
  const without = { ...pack, community: { ...pack.community, neighbors: undefined } } as Pack;
  const shared = () => movedTo('/neighbors?did=shared');
  assert.equal(seen(pack, opening('/neighbors/hands'), html())?.page, 'neighbors');
  assert.equal(seen(pack, opening('/neighbors/card', {}, { method: 'POST' }), shared())?.deed, 'neighbor');
  for (const path of ['/neighbors', '/neighbors/hands', '/desk/neighbors']) assert.equal(seen(without, opening(path), html()), null, path);
  assert.equal(seen(without, opening('/neighbors/card', {}, { method: 'POST' }), shared()), null);
  // A trial is for the people trying it, so the board's page doesn't give it away either.
  const trial = { ...pack, community: { ...pack.community, neighbors: undefined, neighborsTrial: {} } } as Pack;
  for (const path of ['/neighbors', '/desk/neighbors']) assert.equal(seen(trial, opening(path), html()), null, path);
});

test('staff are counted apart from residents, by person', async () => {
  const { db, open, rows } = site();
  await open('/', noon('2026-03-02'));
  await open('/desk', noon('2026-03-02'), {}, director);
  await open('/faq', noon('2026-03-02', 2), { 'user-agent': LAPTOP }, director);
  await open('/desk/requests', noon('2026-03-02'), {}, manager);
  await open('/desk', noon('2026-03-05'), {}, director);
  const saved = seen(pack, opening('/desk/r/M-0001', {}, { method: 'POST' }), movedTo('/desk/r/M-0001'))!;
  await countVisit(db, pack, saved, director, noon('2026-03-05', 1));
  // A sign-in that only looks is a service checking the site.
  await open('/desk', noon('2026-03-05'), {}, { who: 'service token checker', canAct: false });

  const days = await visitDays(db, '2026-03-01', '2026-03-05');
  assert.deepEqual(days.map((d) => [d.day, d.who, d.people, d.visits]).sort(), [['2026-03-02', 'board', 1, 1], ['2026-03-02', 'manager', 1, 1], ['2026-03-02', 'visitor', 1, 1], ['2026-03-05', 'board', 1, 1]]);
  assert.deepEqual(days.find((d) => d.day === '2026-03-05')!.counts, { 'page:desk': 1, 'did:change': 1 });
  assert.deepEqual((await staffDays(db, '2026-03-01')).map((s) => ({ ...s })), [
    { email: 'board@example.org', who: 'board', days: 2, last: '2026-03-05', pages: 3, changes: 1 },
    { email: 'manager@example.org', who: 'manager', days: 1, last: '2026-03-02', pages: 1, changes: 0 },
  ]);
  // Two years on, the days by person are gone and the totals stay.
  await closeDays(db, '2028-03-03');
  assert.deepEqual((await rows('SELECT day, email FROM staff_days')).map((r) => r.day), ['2026-03-05']);
  assert.equal((await rows('SELECT day FROM visit_days')).length, 4);
});

test('the management company is told apart however they sign in', () => {
  assert.equal(groupOf(director, pack), 'board');
  assert.equal(groupOf(manager, pack), 'manager');
  assert.equal(groupOf({ who: pack.community.contacts.manager!.email!, canAct: true }, pack), 'manager');
  assert.equal(groupOf({ who: 'ellis.grant@example.org', canAct: true, access: only({ reviews: 'change' }) }, pack), 'board');
  assert.equal(groupOf({ who: 'jamie.cole@example.org', canAct: true, access: only({ requests: 'change', reports: 'change' }) }, pack), 'manager');
});

test('a flood of visits stops being counted before it can fill the database', async () => {
  const { db, open, rows } = site();
  await open('/', noon('2026-03-02'));
  db.exec(`UPDATE visit_salts SET counted = ${DAILY_MOST - 1}`);
  await open('/', noon('2026-03-02', 1));
  await open('/', noon('2026-03-02', 2));
  await open('/', noon('2026-03-02', 3));
  assert.deepEqual((await rows('SELECT pages FROM visits_today')).map((r) => r.pages), [2]);
});

test('a director reading the public pages is counted with the board, and only with a sign-in Cloudflare signed', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const { n, e } = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const note = async (email: string) => {
    const text = `${part({ alg: 'RS256', kid: 'k1' })}.${part({ aud: ['tag'], iss: 'https://visits.cloudflareaccess.com', email, exp: Math.floor(Date.now() / 1000) + 600 })}`;
    return `${text}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(text))).toString('base64url')}`;
  };
  const db = testDatabase();
  const env: Env = { DB: db, STAFF_EMAILS: director.who, REQUEST_STAFF_EMAILS: manager.who, ACCESS_TEAM_DOMAIN: 'https://visits.cloudflareaccess.com', ACCESS_AUD: 'tag' };
  const was = globalThis.fetch;
  globalThis.fetch = async (url) => (String(url).startsWith('https://visits.cloudflareaccess.com/') ? Response.json({ keys: [{ kid: 'k1', kty: 'RSA', n, e }] }) : new Response(null, { status: 404 }));
  try {
    const good = await note(director.who);
    await handle(opening('/faq', { cookie: `theme=dark; CF_Authorization=${good}` }), env, pack);
    await handle(opening('/explorer', { 'cf-access-jwt-assertion': await note(manager.who) }), env, pack);
    // Someone Cloudflare let in who has nothing to do with the staff desk, and someone who made the note up.
    await handle(opening('/faq', { cookie: `CF_Authorization=${await note('neighbor@example.org')}` }), env, pack);
    const [head, , signature] = good.split('.');
    await handle(opening('/map/list', { cookie: `CF_Authorization=${head}.${part({ aud: ['tag'], iss: 'https://visits.cloudflareaccess.com', email: manager.who, exp: 9_999_999_999 })}.${signature}` }), env, pack);
  } finally {
    globalThis.fetch = was;
  }
  const counts = Object.fromEntries((await db.prepare('SELECT who, counts FROM visit_days').all<{ who: string; counts: string }>()).results.map((r) => [r.who, Object.keys(JSON.parse(r.counts)).sort()]));
  assert.deepEqual(counts, { board: ['page:faq'], manager: ['page:explorer'], visitor: ['page:faq', 'page:map'] });
  assert.deepEqual((await staffDays(db, '2020-01-01')).map((s) => [s.email, s.who]).sort(), [['board@example.org', 'board'], ['manager@example.org', 'manager']]);
  // Being on the public site isn't being on the desk.
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM staff_accounts WHERE seen_on IS NOT NULL').first<{ n: number }>())!.n, 0);
});

test('nothing is counted until the pack turns it on', async () => {
  const off = { ...pack, community: { ...pack.community, visits: undefined } } as Pack;
  const db = testDatabase();
  const env: Env = { DB: db };
  await handle(opening('/'), env, off);
  assert.equal(await countedSince(db), null);
  assert.equal((await handle(opening('/desk/visits'), env, off, undefined, director)).status, 404);
  assert.doesNotMatch(await (await handle(opening('/desk'), env, off, undefined, director)).text(), /\/desk\/visits/);
  await handle(opening('/'), env, pack);
  assert.notEqual(await countedSince(db), null);
});

test('counting that fails never takes a page with it', async () => {
  const db = testDatabase();
  db.exec('DROP TABLE visit_days');
  const said: string[] = [];
  const was = console.log;
  console.log = (line: string) => said.push(line);
  try {
    assert.equal((await handle(opening('/'), { DB: db }, pack)).status, 200);
  } finally {
    console.log = was;
  }
  assert.match(said.join('\n'), /"event":"visits","step":"failed"/);
});

test('the page shows each group, and only an administrator sees names', async () => {
  const { db, open } = site();
  const env: Env = { DB: db, STAFF_EMAILS: director.who, REQUEST_STAFF_EMAILS: manager.who };
  const now = new Date();
  const page = async (query = '', user = director) => (await handle(new Request(`https://pages.example.org/desk/visits${query}`), env, pack, undefined, user)).text();
  assert.match(await page(), /Nothing has been counted yet/);
  await open('/', now);
  await open('/faq/who-shovels-the-snow', now);
  await open('/desk', now, {}, director);

  const residents = await page();
  assert.match(residents, /<span>People a day<\/span><strong>1<\/strong>/);
  assert.match(residents, /href="\/faq\/who-shovels-the-snow">Who shovels the snow\?<\/a> <small>Question<\/small>/);
  assert.doesNotMatch(residents, /<th scope="row">board@/);

  const board = await page('?who=board&span=week');
  assert.match(board, /<strong>1 of 1<\/strong>/);
  assert.match(board, /<th scope="row">board@<wbr>example\.org<\/th><td class="n">1 of 1<\/td>/);
  // Someone who never came is there too, because that's the question.
  assert.match(await page('?who=manager'), /<th scope="row">manager@<wbr>example\.org<\/th><td class="n">0 of 1<\/td>.*Didn't come/);

  const member: DeskUser = { who: 'priya.shah@example.org', canAct: true, access: only({ requests: 'change', board: 'change' }) };
  const seenByMember = await page('?who=board', member);
  assert.match(seenByMember, /Administrators see this by name/);
  assert.doesNotMatch(seenByMember, /<th scope="row">board@/);
  // The manager's sign-in doesn't open it at all.
  assert.equal((await handle(new Request('https://pages.example.org/desk/visits'), env, pack, undefined, manager)).status, 403);
});

test('the links keep the other choice, and a made-up one falls back', () => {
  assert.deepEqual(asked(new URL('https://x.example.org/desk/visits?who=manager&span=year')), { who: 'manager', span: 'year' });
  assert.deepEqual(asked(new URL('https://x.example.org/desk/visits?who=nobody&span=toString')), { who: 'visitor', span: 'month' });
  assert.equal(spanStart('week', '2026-03-10'), '2026-03-04');
  assert.equal(spanStart('month', '2026-03-10'), '2026-02-09');
  assert.equal(spanStart('year', '2026-03-10'), '2025-04-01');
});

test("the demo counts its own visitors apart from the made-up ones, and names nothing they wrote", async () => {
  const { env, copies } = setup();
  const go = (path: string, extra: Record<string, string> = {}) => demo(new Request(origin + path, { headers: { ...OPENING, 'user-agent': PHONE, 'cf-connecting-ip': '203.0.113.5', ...extra } }), env);
  await go('/');
  await go('/desk/requests');
  await go('/library/rules');
  await demo(new Request(`${origin}/`, { headers: { 'user-agent': 'a check that runs after each release' } }), env);
  const page = await (await go('/demo/visits')).text();
  assert.match(page, /<span>People a day<\/span><strong>1<\/strong>/);
  assert.match(page, /<span>Pages opened<\/span><strong>3<\/strong>/);
  assert.match(page, /Rules and Regulations/);
  assert.doesNotMatch(page, /Whose visits/);
  // What a visitor calls their own answer stays with them.
  const counter = copies.get(COUNTER)!;
  await counter.fetch(new Request('https://demo.invalid/demo/visits', { method: 'POST', headers: { [COPY_HEADER]: 'counter' }, body: JSON.stringify({ page: 'faq/something-rude', deed: '', browser: 'x' }) }));
  assert.doesNotMatch(await (await go('/demo/visits')).text(), /something-rude/);
  // Nobody can send the counter a count from outside.
  assert.notEqual((await demo(new Request(`${origin}/demo/visits`, { method: 'POST', headers: { origin, [COPY_HEADER]: 'counter' }, body: '{}' }), env)).status, 204);

  const madeUp = await (await go('/desk/visits?who=board')).text();
  assert.match(madeUp, /Priya Shah/);
  assert.match(madeUp, /These visits are made up/);
});
