// The suggested questions under the box on the home page: the pack's to start with, then the staff's.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { handle, type Env } from '../src/index.ts';
import type { Pack } from '../src/types.ts';
import { actOn, deskAnswer, packAnswers, saveVersions } from '../src/answers.ts';
import { addLink, homeLinks, inSeason, LINKS_MAX, LINKS_SHOWN, linkChoices, linkStates, linksNow, removeLink, saveLink } from '../src/home-links.ts';
import { season } from '../src/pages-home-links.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const HERE = '/desk/answers/suggested';
const staff = { who: 'manager@example.org', canAct: true };
const by = { actor: staff.who, at: '2027-01-05T18:00:00Z' };
const own = pack.community.porch!.quickLinks!.map((l) => l.label);
const SNOW = 'who-shovels-the-snow';

/** A site where staff have brought the pack's answers in. */
async function site() {
  const db = testDatabase();
  await saveVersions(db, packAnswers(pack).answers.map((a) => ({ ...a, seen: 0 })), { ...by, publish: true, how: 'file', keepChecked: true, today: '2027-01-05' });
  const env: Env = { DB: db };
  const get = async (path: string, who: typeof staff | undefined = staff) => (await handle(new Request(origin + path), env, pack, undefined, who)).text();
  const post = (fields: Record<string, string>, who = staff) => handle(new Request(origin + HERE, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin }, body: new URLSearchParams(fields).toString() }), env, pack, undefined, who);
  /** The buttons on the home page, as a visitor sees them. */
  const shown = async () => [...(/<ul class="quick"[^>]*>([\s\S]*?)<\/ul>/.exec(await get('/', undefined))?.[1] ?? '').matchAll(/<a class="pill" href="([^"]+)">([^<]+)</g)].map((m) => m[2]);
  const id = async (label: string) => String((await homeLinks(db, pack)).find((l) => l.label === label)!.id);
  return { db, env, get, post, shown, id };
}

test('the pack decides the suggested questions until staff change one', async () => {
  const s = await site();
  assert.deepEqual(await s.shown(), own);
  await s.get(HERE);
  assert.deepEqual((await s.db.prepare('SELECT id FROM home_links').all()).results, [], 'looking copies nothing');

  const res = await s.post({ action: 'add', label: '  Who shovels   the snow? ', href: `/faq/${SNOW}`, from_month: '', to_month: '' });
  assert.deepEqual([res.status, res.headers.get('location')], [303, `${HERE}?did=added`]);
  assert.deepEqual(await s.shown(), [...own, 'Who shovels the snow?'], "the pack's come along");
  const [first, last] = [(await homeLinks(s.db, pack))[0], (await homeLinks(s.db, pack)).at(-1)!];
  assert.deepEqual([first.changed_by, last.changed_by], [staff.who, staff.who]);
  assert.match(await s.get(HERE), /Changed [^<]*, manager@example\.org/);
});

test('staff can reword, move and take off a suggested question', async () => {
  const s = await site();
  assert.equal((await s.post({ action: 'save', id: await s.id(own[0]), label: 'Gutters & drains', href: pack.community.porch!.quickLinks![0].href, from_month: '', to_month: '' })).status, 303, 'an address from the pack may stay');
  assert.deepEqual(await s.shown(), ['Gutters &amp; drains', ...own.slice(1)]);
  await s.post({ action: 'down', id: await s.id('Gutters & drains') });
  assert.deepEqual(await s.shown(), [own[1], 'Gutters &amp; drains', ...own.slice(2)]);
  await s.post({ action: 'up', id: await s.id(own[2]) });
  assert.deepEqual((await s.shown()).slice(0, 3), [own[1], own[2], 'Gutters &amp; drains']);
  await s.post({ action: 'up', id: await s.id(own[1]) });
  assert.equal((await s.shown())[0], own[1], 'the first stays first');
  for (const label of [own[1], own[2], 'Gutters & drains', ...own.slice(3)]) await s.post({ action: 'remove', id: await s.id(label) });
  assert.deepEqual(await s.shown(), [], "taking every one off doesn't bring the pack's back");
  assert.match(await s.get(HERE), /There are none yet/);
  // Someone else took it off a moment ago.
  const gone = await s.post({ action: 'save', id: '1', label: 'Too late', href: '/request' });
  assert.equal(gone.status, 422);
  assert.match(await gone.text(), /isn’t on the list any more/);
});

test('one for a season comes and goes by itself', async () => {
  assert.ok([11, 12, 1, 3].every((m) => inSeason({ from_month: 11, to_month: 3 }, m)) && ![4, 10].some((m) => inSeason({ from_month: 11, to_month: 3 }, m)));
  assert.ok(inSeason({ from_month: 5, to_month: 9 }, 5) && !inSeason({ from_month: 5, to_month: 9 }, 10));
  assert.ok(inSeason({ from_month: null, to_month: null }, 7) && inSeason({ from_month: 7, to_month: 7 }, 7) && !inSeason({ from_month: 7, to_month: 7 }, 8));
  assert.deepEqual([season({ from_month: 11, to_month: 3 }), season({ from_month: 7, to_month: 7 }), season({ from_month: null, to_month: null })], ['November to March, every year', 'Each July', 'All year']);

  const { db } = await site();
  await addLink(db, pack, { label: 'Snow', href: `/faq/${SNOW}`, from_month: 11, to_month: 3 }, by);
  const labels = async (month: number) => (await linksNow(db, pack, month)).map((l) => l.label);
  assert.deepEqual([(await labels(1)).includes('Snow'), (await labels(6)).includes('Snow')], [true, false]);
  assert.deepEqual((await linkStates(db, pack, await homeLinks(db, pack), 6)).map((l) => l.state).at(-1), 'season');
});

test('one whose answer leaves the site drops off, and comes back with it', async () => {
  const s = await site();
  await addLink(s.db, pack, { label: 'Snow', href: `/faq/${SNOW}`, from_month: null, to_month: null }, by);
  const act = async (what: 'hide' | 'publish') => actOn(s.db, SNOW, what, (await deskAnswer(s.db, SNOW))!.rev, { ...by, today: '2027-01-05' });
  assert.ok((await s.shown()).includes('Snow'));
  assert.ok(await act('hide'));
  assert.ok(!(await s.shown()).includes('Snow'));
  assert.match(await s.get(HERE), /Not showing: what it opens is off the site/);
  assert.ok(await act('publish'));
  assert.ok((await s.shown()).includes('Snow'));
});

test("an address from the pack can have more on its end, and still counts as the answer, part or page it opens", async () => {
  const s = await site();
  const started = structuredClone(pack);
  started.community.porch!.quickLinks = [{ label: 'Snow', href: `/faq/${SNOW}#answer` }, { label: 'Gutters', href: '/explorer?type=townhome&part=gutters#answer' }, { label: 'Our story', href: '/p/our-story?from=home#top' }];
  const states = async () => (await linkStates(s.db, started, await homeLinks(s.db, started), 1)).map((l) => l.state);
  assert.deepEqual(await states(), ['shown', 'shown', 'shown']);
  const get = async (path: string) => (await handle(new Request(origin + path), s.env, started, undefined, staff)).text();
  assert.match(await get(`/desk/answers/${SNOW}`), /The button says “Snow”/);
  const list = await get(HERE);
  assert.match(list, />Gutters[^<]* \(Who fixes this\?\)<\/a>/);
  assert.match(list, />Our story<\/a>/);
  assert.ok(await actOn(s.db, SNOW, 'hide', (await deskAnswer(s.db, SNOW))!.rev, { ...by, today: '2027-01-05' }));
  assert.deepEqual(await states(), ['gone', 'shown', 'shown']);
});

test('one whose page leaves the site drops off, and leaves its place to the next', async () => {
  const { db } = await site();
  const pages = linkChoices(pack, []).filter((c) => c.group === 'Pages').map((c) => c.href);
  for (const page of ['/p/our-story', '/paint', '/calendar', '/map']) assert.ok(pages.includes(page), page);
  const without = (change: (p: Pack) => void): Pack => { const p = structuredClone(pack); change(p); return p; };
  const state = async (p: Pack, href: string) => (await linkStates(db, p, [{ id: 1, label: 'One', href, from_month: null, to_month: null, changed_at: '', changed_by: '' }], 1))[0].state;
  for (const href of [...pages, '/p/our-story#top', '/library?q=fence', '/faq?q=bins', '/help', 'https://example.org/']) assert.equal(await state(pack, href), 'shown', href);
  assert.equal(await state(without((p) => { p.community.pages = []; }), '/p/our-story'), 'gone');
  assert.equal(await state(without((p) => { p.forms = []; }), pages.find((h) => h.startsWith('/forms/'))!), 'gone');
  assert.equal(await state(without((p) => { delete p.paint; }), '/paint'), 'gone');
  assert.equal(await state(without((p) => { delete p.community.calendar; }), '/calendar'), 'gone');
  // Residents can still open a map that's only for them.
  assert.equal(await state(without((p) => { p.map!.manifest.audience = 'residents'; }), '/map'), 'shown');
  assert.equal(await state(without((p) => { p.map!.manifest.audience = 'board'; }), '/map'), 'gone');
});

test('the home page shows a few, and the list has an end', async () => {
  const s = await site();
  const choices = linkChoices(pack, packAnswers(pack).answers.filter((a) => a.id !== SNOW)).filter((c) => !pack.community.porch!.quickLinks!.some((l) => l.href === c.href));
  for (let i = own.length; i < LINKS_MAX; i++) await addLink(s.db, pack, { label: `Number ${i + 1}`, href: choices[i].href, from_month: null, to_month: null }, by);
  assert.equal((await s.shown()).length, LINKS_SHOWN);
  const page = await s.get(HERE);
  assert.match(page, new RegExp(`Waiting: ${LINKS_SHOWN} others come first`));
  assert.match(page, /The list is full/);
  assert.equal((await s.post({ action: 'add', label: 'One more', href: `/faq/${SNOW}` })).status, 422);
  assert.match(await s.get(`/desk/answers/${SNOW}`), /The list is full/);
});

test('what staff type is checked, and kept in the form', async () => {
  const s = await site();
  const bad = async (fields: Record<string, string>, says: RegExp) => {
    const res = await s.post({ action: 'add', label: 'A good label', href: '/request', ...fields });
    const body = await res.text();
    assert.equal(res.status, 422, says.source);
    assert.match(body, says);
    return body;
  };
  await bad({ label: ' ' }, /Write what the button says/);
  assert.match(await bad({ label: 'x'.repeat(61) }, /under 60 characters/), new RegExp(`value="${'x'.repeat(61)}"`));
  for (const href of ['', 'https://example.org/', '//example.org', 'javascript:alert(1)', '/faq/no-such-answer', '/desk', '/explorer?part=moat']) await bad({ href }, /Choose what it opens/);
  assert.match(await bad({ from_month: '5' }, /both the first and the last month/), /<option value="5" selected>May/);
  await bad({ from_month: '5', to_month: '13' }, /both the first and the last month/);
  await bad({ href: pack.community.porch!.quickLinks!.at(-1)!.href }, /already opens that/);
  assert.match(await bad({ label: '<b>x</b>', href: '' }, /Choose what it opens/), /value="&lt;b&gt;x&lt;\/b&gt;"/);
  assert.equal((await s.post({ action: 'toss', id: '1' })).status, 400);
  assert.deepEqual(await s.shown(), own, 'none of that was saved');
});

test('two people changing the list at once never leave two buttons for one thing', async () => {
  const s = await site();
  const snow = { action: 'add', label: 'Who shovels the snow?', href: `/faq/${SNOW}` };
  const both = await Promise.all([s.post(snow), s.post({ ...snow, label: 'Snow' })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [303, 422]);
  assert.equal((await homeLinks(s.db, pack)).filter((l) => l.href === `/faq/${SNOW}`).length, 1);
  // The database says no even to someone whose page was right when they opened it.
  const link = { label: 'Snow again', href: `/faq/${SNOW}`, from_month: null, to_month: null };
  assert.equal(await addLink(s.db, pack, link, by), false);
  const [first] = await homeLinks(s.db, pack);
  assert.equal(await saveLink(s.db, pack, first.id, link, by), false);
  assert.equal(await saveLink(s.db, pack, first.id, { ...link, label: 'New words', href: first.href }, by), true, 'its own address is no clash');
  await removeLink(s.db, pack, first.id, by);
  assert.equal(await saveLink(s.db, pack, first.id, { ...link, href: first.href }, by), false, 'one that was taken off stays off');
  assert.equal(await addLink(s.db, pack, { ...link, href: first.href }, by), true, 'and can be added again');
});

test("an answer's own page can put it on the home page", async () => {
  const s = await site();
  const page = await s.get(`/desk/answers/${SNOW}`);
  assert.match(page, new RegExp(`<form class="stack" method="post" action="${HERE}"><input type="hidden" name="answer" value="${SNOW}">`));
  const res = await s.post({ action: 'add', answer: SNOW, label: 'Who shovels the snow?', from_month: '', to_month: '' });
  assert.equal(res.headers.get('location'), `/desk/answers/${SNOW}?did=suggested`);
  assert.ok((await s.shown()).includes('Who shovels the snow?'));
  const after = await s.get(`/desk/answers/${SNOW}`);
  assert.match(after, /The button says “Who shovels the snow\?”\.<br>When it shows: All year\./);
  assert.doesNotMatch(after, /Show on the home page/);
  assert.match(await s.get('/desk/answers'), /<h2 id="h-suggested"[^>]*>Suggested questions on the home page<\/h2>[\s\S]*?Who shovels the snow\?[\s\S]*?>Change the suggested questions</);
  // A link from the pack is named in words, not as an address.
  const list = await s.get(HERE);
  assert.match(list, />Gutters \(Who fixes this\?\)<\/a>/);
  assert.match(list, />A search for “bins”<\/a>/);
});

test('looking is not changing, and nobody else gets in', async () => {
  const s = await site();
  const look = { who: 'robot', canAct: false };
  const page = await s.get(HERE, look);
  assert.match(page, /Suggested questions/);
  assert.doesNotMatch(page, /<form[^>]*action="\/desk\/answers\/suggested"/);
  assert.equal((await s.post({ action: 'remove', id: '1' }, look)).status, 403);
  assert.doesNotMatch(await s.get(`/desk/answers/${SNOW}`, look), /Show on the home page/);
  assert.notEqual((await handle(new Request(origin + HERE), s.env, pack)).status, 200);
  assert.deepEqual(await s.shown(), own);
});

test("the home page opens with the pack's questions when the list can't be read", async () => {
  const s = await site();
  s.db.exec('DROP TABLE home_links');
  assert.deepEqual(await s.shown(), own);
});
