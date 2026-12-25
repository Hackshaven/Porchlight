import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, type Env } from '../src/index.ts';
import { addItem } from '../src/board.ts';
import { createFeed } from '../src/feeds.ts';
import { addDates } from '../src/news.ts';
import type { Pack } from '../src/types.ts';
import demo from '../src/generated/demo.json' with { type: 'json' };
import { testDatabase } from './helpers/d1.ts';

const pack = demo.pack as unknown as Pack;
const staff = 'board@example.org';
const old = 'https://app.example.org';
const site = 'https://example.org';

/** A site that was at app.example.org and is now at example.org, with nobody signed in. */
const movedSite = (more: Partial<Env> = {}) =>
  ({ DB: testDatabase(), SITE_URL: `${site}/`, OLD_HOSTS: 'app.example.org, WWW.example.org', CALENDAR_FEEDS: 'on', STAFF_EMAILS: staff, WEATHER_SERVICE: async () => Response.json({ features: [] }), ...more }) as Env & { DB: ReturnType<typeof testDatabase> };
const visit = (env: Env, url: string, init?: RequestInit) => handle(new Request(url, init), env, pack);
const unfold = (ics: string) => ics.replace(/\r\n /g, '');

test('an old address forwards every page to the same page at the new one', async () => {
  const env = movedSite();
  for (const path of ['/', '/faq?q=bins&topic=a%20b', '/r/abcdefghijklmnopqrstuvwxyz', '/me/r/Q-0001', '/desk', '/desk/board/calendar/D-1', '/signin/link?t=abc', '/calendar', '/calendar/1.ics', '/ask/helper.zip', '//elsewhere.example/x']) {
    for (const host of [old, 'https://www.example.org', 'http://app.example.org']) {
      const res = await visit(env, host + path);
      assert.equal(res.status, 301, host + path);
      assert.equal(res.headers.get('location'), site + path);
      assert.equal(await res.text(), '');
    }
  }
  const head = await visit(env, `${old}/faq`, { method: 'HEAD' });
  assert.equal(head.headers.get('location'), `${site}/faq`);
  assert.equal(head.headers.get('cache-control'), 'private, max-age=3600', 'a browser asks again after an hour, so a site can move back');
});

test('the new address, and any other, never forwards', async () => {
  const env = movedSite();
  for (const host of [site, 'http://localhost:8787', 'https://other.example.org']) assert.equal((await visit(env, `${host}/`)).status, 200, host);
});

test('calendar apps and AI helpers get their files at the old address, with links to the new one', async () => {
  const env = movedSite();
  await addDates(env.DB, [{ title: 'Picnic', on_date: '2099-07-04', time: '', place: '', note: '' }], { actor: staff, at: '2027-01-05T18:00:00Z' });
  await addItem(env.DB, 'date', { date: '2099-07-09', title: 'Budget workshop', category: 'Meeting' }, staff);
  const made = await createFeed(env.DB, 'Casey', false, staff);
  assert.ok('token' in made);

  for (const [path, words] of [['/calendar.ics', /SUMMARY:Picnic/], [`/feed/board/${made.token}.ics`, /SUMMARY:Budget workshop/], ['/faq.md', /### When can trash/]] as const) {
    const before = await visit(env, old + path);
    assert.equal(before.status, 200, path);
    const file = unfold(await before.text());
    assert.match(file, words);
    assert.doesNotMatch(file.replace(/UID:.*/g, ''), /app\.example\.org/, path);
    assert.equal((await visit(env, `${old}${path}/`)).status, 200, `${path}/ is the same file`);
    assert.equal((await visit(env, old.replace('https', 'http') + path)).headers.get('location'), old + path, 'still at the old address, over https');
    const strip = (s: string) => s.replace(/DTSTAMP:.*/g, '');
    assert.equal(strip(file), strip(unfold(await (await visit(env, site + path)).text())), `${path} is the same at both, so an app sees no new dates`);
  }
  assert.match(unfold(await (await visit(env, `${old}/calendar.ics`)).text()), /URL:https:\/\/example\.org\/calendar\r\n/);
  assert.equal((await visit(env, `${old}/feed/board/abcdefghijklmnopqrstuvwxyz012345.ics`)).status, 404, 'a made-up secret still opens nothing');
});

test('a move keeps the ids of calendar events, so nobody sees a date twice', async () => {
  const DB = testDatabase();
  const before = movedSite({ DB, SITE_URL: old, OLD_HOSTS: undefined, DEV_STAFF_EMAIL: staff });
  await addDates(DB, [{ title: 'Picnic', on_date: '2099-07-04', time: '', place: '', note: '' }], { actor: staff, at: '2027-01-05T18:00:00Z' });
  await addItem(DB, 'date', { date: '2099-07-09', title: 'Budget workshop', category: 'Meeting' }, staff);
  const made = await createFeed(DB, 'Casey', false, staff);
  assert.ok('token' in made);
  const ids = async (env: Env, url: string) => unfold(await (await visit(env, url)).text()).match(/^UID:.*$/gm);
  const after = movedSite({ DB });
  for (const path of ['/calendar.ics', '/calendar/1.ics', `/feed/board/${made.token}.ics`]) {
    const was = await ids(before, old + path);
    assert.match(String(was), /@app\.example\.org/, path);
    assert.deepEqual(await ids(after, site + path), was, path);
  }
  // The staff desk's own files, which need a sign-in; localhost stands in for the address there.
  const desk = movedSite({ DB, DEV_STAFF_EMAIL: staff });
  for (const path of ['/desk/board/calendar.ics', '/desk/board/calendar/D-1.ics']) assert.match(String(await ids(desk, `http://localhost:8787${path}`)), /@app\.example\.org/, path);
});

test('a form left open at the old address is told where to go, and nothing is saved', async () => {
  const env = movedSite();
  const body = new URLSearchParams({ kind: 'question', title: 'Gutters', body: 'Who cleans them?', name: 'Pat', email: 'pat@example.org' });
  const res = await visit(env, `${old}/request`, { method: 'POST', headers: { origin: old, 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  assert.equal(res.status, 409);
  assert.match(await res.text(), /has moved to https:\/\/example\.org, so nothing was sent/);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM requests').first<{ n: number }>())!.n, 0);
});

test('a site without a usable new address keeps answering where it is', async () => {
  for (const SITE_URL of [undefined, '', 'example.org', 'http://example.org', 'https://www.example.org']) {
    assert.equal((await visit(movedSite({ SITE_URL }), `${old}/`)).status, 200, String(SITE_URL));
  }
  assert.equal((await visit(movedSite({ OLD_HOSTS: undefined }), `${old}/`)).status, 200);
});

test("the agents' address is never taken for an old one", async () => {
  const env = movedSite({ AGENT_HOST: 'agents.example.org', OLD_HOSTS: 'app.example.org, agents.example.org', AGENT_ACCESS_AUD: 'agents', ACCESS_AUD: 'desk' });
  assert.equal((await visit(env, 'https://agents.example.org/mcp', { method: 'POST' })).status, 401);
  for (const path of ['/faq.md', '/calendar.ics', '/']) {
    const res = await visit(env, `https://agents.example.org${path}`);
    assert.equal(res.status, 404, `${path} isn't the site's there`);
    assert.equal(res.headers.get('location'), null);
  }
});
