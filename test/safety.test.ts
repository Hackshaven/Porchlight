import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { alertLabel, type Fetcher } from '../src/alerts.ts';
import { today } from '../src/clocks.ts';
import { escapeHtml } from '../src/markdown.ts';
import { allAnnouncements } from '../src/news.ts';
import { timeZoneOf } from '../src/requests.ts';
import { officialPosts, readFeed } from '../src/safety.ts';
import { validatePack } from '../src/validate.ts';
import type { Pack, SafetyPack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const { safety: _, ...rest } = pack;
const without = rest as Pack;
const office = pack.safety!.official!;
const staff = { who: 'board@example.org', canAct: true };

const NOW = new Date('2027-01-05T19:00:00Z');
const hoursAgo = (h: number, from = NOW.getTime()) => new Date(from - h * 3_600_000).toUTCString();
const item = (title: string, at: string, link = 'https://example.org/post') => `<item><title>${title}</title><link>${link}</link><pubDate>${at}</pubDate><description><![CDATA[<p>More words</p>]]></description></item>`;
const feed = (...items: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>The office</title><link>https://example.org</link>${items.join('')}</channel></rss>`;
const alert = (event: string, severity = 'Moderate') => ({ properties: { event, status: 'Actual', messageType: 'Alert', severity, ends: new Date(Date.now() + 3_600_000).toISOString() } });

/** Both sites the home page asks: the feed's, and the Weather Service. */
const outside = (xml: string, ...features: unknown[]): Fetcher => async (url) => (url === office.feed ? new Response(xml) : Response.json({ features: url.includes('/alerts/') ? features : [] }));
const env = (fetcher: Fetcher) => ({ DB: testDatabase(), WEATHER_SERVICE: fetcher }) as Env;
const page = async (e: Env, path: string, p = pack, who = staff) => (await handle(new Request(`http://localhost:8787${path}`), e, p, undefined, who)).text();

test('a feed is read for its headlines, times and safe links', () => {
  const posts = readFeed(feed(
    item('Jan. 5 &#8211; Fire &amp; smoke', hoursAgo(1), 'https://example.org/a?b=1&amp;c=2'),
    item('<![CDATA[Wind &#8217;til noon <script>alert(1)</script>]]>', hoursAgo(2), 'javascript:alert(1)'),
    item('An old address', hoursAgo(3), 'http://example.org/plain'),
    item('No time', 'soon'),
    item('', hoursAgo(1)),
    '<item><title>Cut off',
  ), office.page);
  assert.deepEqual(posts.map((p) => [p.title, p.href]), [
    ['Jan. 5 – Fire & smoke', 'https://example.org/a?b=1&c=2'],
    ['Wind ’til noon', office.page],
    ['An old address', office.page],
  ]);
  assert.equal(posts[0].at, '2027-01-05T18:00:00.000Z');
  assert.deepEqual(readFeed(feed(), office.page), []);
  for (const bad of ['', 'not a feed', '<html><title>Busy</title></html>']) assert.throws(() => readFeed(bad, office.page), /not an RSS feed/);
  // A damaged or hostile feed takes no longer than a tidy one.
  const started = Date.now();
  readFeed(feed('<item><title><![CDATA['.repeat(100_000)), office.page);
  assert.ok(Date.now() - started < 1000);
});

test('only recent posts show, newest first, and trouble with the feed shows none', async () => {
  const logged: unknown[] = [];
  const log = (d: unknown) => void logged.push(d);
  const titles = async (xml: string, p = pack) => (await officialPosts(p, NOW, outside(xml), log)).map((x) => x.title);
  const five = feed(item('Year old', hoursAgo(9000)), item('Yesterday', hoursAgo(23)), item('Newest', hoursAgo(1)), item('Too old', hoursAgo(25)), item('Second', hoursAgo(2)), item('Third', hoursAgo(3)));
  assert.deepEqual(await titles(five), ['Newest', 'Second', 'Third']);
  const hours = (n: number) => ({ ...pack, safety: { ...pack.safety, official: { ...office, hours: n } } }) as Pack;
  assert.deepEqual(await titles(five, hours(2)), ['Newest']);
  assert.deepEqual(await titles(feed(item('Too old', hoursAgo(25))), hours(48)), ['Too old']);
  assert.equal(logged.length, 0);
  assert.deepEqual(await officialPosts(pack, NOW, async () => new Response('busy', { status: 503 }), log), []);
  assert.deepEqual(await officialPosts(pack, NOW, async () => { throw new Error('timed out'); }, log), []);
  assert.deepEqual(logged.map((l) => (l as { event: string }).event), ['official-posts', 'official-posts']);
  // A "back soon" page that says 200 is trouble too, not a feed with no posts.
  assert.deepEqual(await titles('<html><title>Back soon</title></html>'), []);
  assert.match(JSON.stringify(logged[2]), /not an RSS feed/);
  assert.deepEqual(await titles(feed(item('Next month', hoursAgo(-720)), item('Newest', hoursAgo(1)))), ['Newest'], 'a time still to come waits');
  let asked = 0;
  assert.deepEqual(await officialPosts(without, NOW, async () => { asked += 1; return new Response(five); }, log), []);
  assert.equal(asked, 0, 'a pack without a feed asks nobody');
});

test('only the start of a very long feed is read', async () => {
  const parts = [feed(item('Newest', hoursAgo(1))).replace('</channel></rss>', ''), ...Array.from({ length: 50 }, () => ' '.repeat(100_000))].map((s) => new TextEncoder().encode(s));
  let sent = 0;
  let stopped = false;
  const body = new ReadableStream<Uint8Array>({
    pull(c) { if (sent < parts.length) c.enqueue(parts[sent++]); else c.close(); },
    cancel() { stopped = true; },
  });
  const posts = await officialPosts(pack, NOW, async () => new Response(body), () => assert.fail('nothing went wrong'));
  assert.deepEqual(posts.map((p) => p.title), ['Newest']);
  assert.ok(stopped && sent < 12, `${sent} of ${parts.length} parts were read`);
});

test('the home page shows the newest post as one card, after dangerous weather and before the rest', async () => {
  const now = Date.now();
  const e = env(outside(feed(item('Road closed &lt;b&gt;now&lt;/b&gt;', hoursAgo(1, now)), item('Fire near the lake', hoursAgo(2, now), 'https://example.org/fire')), alert('Wind Advisory'), alert('Tornado Warning', 'Extreme')));
  const home = await page(e, '/');
  assert.match(home, /Road closed &lt;b&gt;now&lt;\/b&gt;/);
  assert.match(home, /Posted [^<]+ (today|yesterday)\. This is for all of Example County, so it may not be about Maple Commons\./);
  assert.match(home, /<a href="https:\/\/example\.org\/fire">Fire near the lake<\/a>/);
  const at = ['<h3>Tornado Warning', '<h3>Road closed', '<h3>Wind Advisory', 'Start with a task'].map((words) => home.indexOf(words));
  assert.ok(at.every((n, i) => n > 0 && (!i || n > at[i - 1])), String(at));
  assert.equal(home.split('id="alerts"').length, 2);

  const quiet = await page(env(outside(feed())), '/');
  assert.doesNotMatch(quiet, /Example County/, 'no card, and no word that all is well');
});

test("the community's line goes under its own alert, and other messages aren't called weather", async () => {
  const home = await page(env(outside(feed(), alert('Wind Advisory'), alert('Flood Watch'), alert('Evacuation Immediate'))), '/');
  assert.equal(home.split('<strong>In Maple Commons:</strong>').length, 2);
  assert.match(home, /<h3>Wind Advisory<\/h3><p>Until [^<]+<\/p><p><strong>In Maple Commons:<\/strong> Please bring in umbrellas/);
  assert.match(home, /Public safety alert<\/p><h3>Evacuation Immediate/);
  assert.match(home, /Weather alert<\/p><h3>Flood Watch/);
  assert.equal(alertLabel('Red Flag Warning'), 'Weather alert');
  // A name every object has isn't a line.
  assert.equal((await page(env(outside(feed(), alert('constructor'))), '/')).includes('In Maple Commons:'), false);
});

test('the emergency page has the numbers, what is on now, and what to do ahead of time', async () => {
  const e = env(outside(feed(item('Fire near the lake', hoursAgo(1, Date.now()))), alert('Wind Advisory')));
  const body = await page(e, '/emergency');
  const at = ['Call 911 first', '555-0199', 'Happening now', 'Fire near the lake', 'Who else to call', 'Before anything happens'].map((words) => body.indexOf(words));
  assert.ok(at.every((n, i) => n > 0 && (!i || n > at[i - 1])), String(at));
  for (const c of pack.safety!.call!) assert.ok(body.includes(`href="tel:${c.phone.replace(/\D/g, '')}"`), c.name);
  for (const r of pack.safety!.ready!) assert.ok(body.includes(`<a href="${r.href}">${escapeHtml(r.link)}</a>`), r.title);
  assert.doesNotMatch(await page(env(outside(feed())), '/emergency'), /Happening now/);
  assert.match(await page(env(async () => { throw new Error('down'); }), '/emergency'), /555-0110/, 'the numbers are there when nothing answers');

  for (const path of ['/', '/faq']) assert.match(await page(e, path), /href="\/emergency"/);
  assert.doesNotMatch(await page(e, '/', without), /\/emergency/);
  assert.equal((await handle(new Request('http://localhost:8787/emergency'), e, without)).status, 404);

  // Each part works without the others.
  const only = (safety: SafetyPack) => page(e, '/emergency', { ...pack, safety } as Pack);
  assert.doesNotMatch(await only({}), /Who else to call|Before anything|Example County/);
  assert.match(await only({ intro: 'Read [the plan](/library).' }), /<p class="intro">Read <a href="\/library">the plan<\/a>\.<\/p>/);
});

test('staff can start an announcement from a post, and nothing is published by itself', async () => {
  const e = env(outside(feed(item('Fire &amp; smoke near the lake', hoursAgo(1, Date.now()), 'https://example.org/fire'))));
  const desk = await page(e, '/desk/news');
  const href = /href="(\/desk\/news\/new\?[^"]+)">Write an announcement<span/.exec(desk)?.[1].replace(/&amp;/g, '&');
  assert.ok(href);
  const form = await page(e, href);
  assert.match(form, /value="Fire &amp; smoke near the lake"/);
  assert.match(form, /Example County Emergency Management: Fire &amp; smoke near the lake\s+https:\/\/example\.org\/fire/);
  assert.match(form, new RegExp(`value="${today(timeZoneOf(pack), new Date())}"`));
  assert.equal((await allAnnouncements(e.DB!)).length, 0);

  const looking = await page(e, '/desk/news', pack, { ...staff, canAct: false });
  assert.match(looking, /Fire &amp; smoke/);
  assert.doesNotMatch(looking, /Write an announcement/);
  assert.match(await page(env(outside(feed())), '/desk/news'), /Example County Emergency Management go on the home page by themselves for 24 hours\. There are none right now\./);
  assert.doesNotMatch(await page(e, '/desk/news', without), /Example County/);
});

test('the pack check covers safety.json', () => {
  assert.deepEqual(validatePack(pack), []);
  const problems = (safety: unknown, over: Partial<Pack> = {}) => validatePack({ ...pack, ...over, safety } as Pack).join('\n');
  assert.equal(problems({}), '');
  assert.match(problems([]), /safety\.json must be a group/);
  assert.match(problems({ offical: {} }), /"offical" isn't a setting/);
  assert.match(problems({ official: { ...office, feed: 'http://example.org/feed' } }), /official\.feed must be an https address/);
  assert.match(problems({ official: { ...office, page: undefined, covers: '' } }), /official\.covers[\s\S]*official\.page/);
  for (const hours of [0, 73, 1.5, '24']) assert.match(problems({ official: { ...office, hours } }), /hours must be a whole number/);
  assert.match(problems({ alertLines: { 'Wind Advisory': 'See [this](javascript:x)' } }), /links to "javascript:x"/);
  assert.match(problems({ alertLines: { 'Wind Advisory': 'x'.repeat(241) } }), /240 characters/);
  assert.match(problems({ alertLines: {} }, { weather: { ...pack.weather!, alerts: false } }), /weather\.json needs "alerts": true/);
  assert.match(problems({ call: 'police' }), /safety\.call must be a list/);
  assert.match(problems({ call: [{ name: 'Police', phone: 'ask', when: 'Any time.' }] }), /"Police" needs a phone number/);
  assert.match(problems({ ready: [{ title: 'Alerts', text: 'Sign up.', link: 'Go', href: 'http://example.org' }] }), /"Alerts" needs an href/);
});
