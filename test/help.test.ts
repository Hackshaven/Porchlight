import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { loadSamples } from '../demo/samples.ts';
import { handle, type Env } from '../src/index.ts';
import { stopHref, WELCOME_PATH } from '../src/help.ts';
import { deskHowTos, deskTour, homeTour, siteHowTos, siteTour, type DeskFacts, type HowToGroup, type Says, type Stop, type TourId } from '../src/help-words.ts';
import { deskLanding } from '../src/pages-requests.ts';
import { AREA_IDS, EVERYTHING, LOOK_ONLY, opensSome, readAccess, REQUESTS_ONLY, ROLE_AREAS, type Area, type DeskUser } from '../src/roles.ts';
import { cookie, createSession, SESSION_COOKIE } from '../src/signin.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';
import { setup, visitor } from './helpers/demo.ts';
import { grade, notPlain, spoken } from './helpers/plain.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'https://app.example.org';
const BOARD = 'board@example.org';
const MANAGER = pack.community.contacts.manager!.email!;
const FACTS: DeskFacts = { agents: true, ai: true };
/** The Ask page says it isn't set up without one. */
const AI = { run: async () => { throw new Error('nobody asks anything here'); } } as unknown as Env['AI'];

const only = (access: Partial<Record<Area, 'look' | 'change'>>): DeskUser => ({ who: 'someone@example.org', canAct: true, access: readAccess('test', JSON.stringify(access)) });
/** People who open different parts of the desk. */
const PEOPLE: Record<string, DeskUser> = {
  administrator: { who: BOARD, canAct: true, access: EVERYTHING, offices: ['secretary'] },
  board: { who: BOARD, canAct: true, access: { ...EVERYTHING, accounts: 'none', neighbors: 'none' }, offices: ['secretary'] },
  'holds an address and nothing else': { who: BOARD, canAct: true, access: readAccess('test', '{}'), offices: ['secretary'] },
  manager: { who: MANAGER, canAct: true, access: readAccess('test', JSON.stringify({ requests: 'change', people: 'change', news: 'change', forms: 'change', meetings: 'change', reports: 'change', money: 'look' })) },
  'look only': { who: 'lee.novak@example.org', canAct: false, access: LOOK_ONLY },
  'requests only': { who: MANAGER, canAct: true, requestsOnly: true, access: REQUESTS_ONLY },
  ...Object.fromEntries(ROLE_AREAS.filter((a) => a !== 'private').flatMap((a) => [[`changes ${a}`, only({ [a]: 'change' })], [`looks at ${a}`, only({ [a]: 'look' })]])),
};

/** The site with the made-up records in it, for someone on the desk or a resident. */
async function site() {
  const db = testDatabase();
  db.exec('CREATE TABLE demo_links (request_id TEXT PRIMARY KEY, token TEXT NOT NULL)');
  await loadSamples(db, pack, BOARD, MANAGER);
  const env: Env = {
    DB: db, ASSETS: { fetch: async () => new Response('no', { status: 404 }) }, STAFF_EMAILS: BOARD, CALENDAR_FEEDS: 'on', AGENT_HOST: 'agents.example.org', AGENT_ACCESS_AUD: 'made-up',
    EMAIL: { send: async () => ({}) }, EMAIL_FROM: 'app@example.org', WEATHER_SERVICE: (async () => Response.json({ features: [] })) as Env['WEATHER_SERVICE'], AI,
  };
  const get = (path: string, staff?: DeskUser, cookies = '') => handle(new Request(origin + path, { headers: { cookie: cookies } }), env, pack, undefined, staff);
  const resident = async (email: string) => cookie(SESSION_COOKIE, await createSession(db, email), 60).split(';')[0];
  return { db, env, get, resident };
}

const says = (stop: Stop): string[] => [stop, stop.otherwise].filter((s): s is Says => Boolean(s)).flatMap((s) => [s.title, s.text]);
const steps = (groups: HowToGroup[]): string[] => groups.flatMap((g) => [g.name, ...g.items.flatMap((h) => [h.title, ...h.steps, h.note ?? ''])]).filter(Boolean);
const tourOf = (user: DeskUser): Stop[] => deskTour(pack, user, deskLanding(pack, user), FACTS);
const howTosFor = (user: DeskUser): HowToGroup[] => deskHowTos(pack, user, AREA_IDS, FACTS);
const WORDS: Record<string, string[]> = {
  "the visitor's tour": siteTour(pack, FACTS).flatMap(says),
  "the resident's tour": homeTour(pack).flatMap(says),
  'the how-tos for anyone': steps(siteHowTos(pack, FACTS)),
  ...Object.fromEntries(Object.entries(PEOPLE).flatMap(([name, user]) => [[`the staff tour: ${name}`, tourOf(user).flatMap(says)], [`the staff how-tos: ${name}`, steps(howTosFor(user))]])),
};
const EVERY_WORD = [...new Set(Object.values(WORDS).flat())];

/** What's on a page to press or look for: links, buttons and headings. */
const labelsOn = (html: string): string[] =>
  [...html.matchAll(/<(a|button|summary|h[1-4]|label|th|dt|strong)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => plain(m[2].replace(/<span class="(?:sr|hint)">[\s\S]*?<\/span>/g, '')));
const plain = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
const linksIn = (md: string[]): string[] => [...new Set(md.flatMap((t) => [...t.matchAll(/\]\((\/[^)]*)\)/g)].map((m) => m[1])))];

// ---- The words

test('every word of the tours and how-tos is plain', () => {
  assert.ok(EVERY_WORD.length > 200, 'the words were found');
  for (const text of EVERY_WORD) assert.deepEqual(notPlain(text), [], text);
  for (const [name, texts] of Object.entries(WORDS)) {
    if (!texts.length) continue;
    // Grade 5 is a ten-year-old. Many people here read English as a second language, on a phone, in a hurry.
    assert.ok(grade(texts) < 5, `${name} takes grade ${grade(texts).toFixed(1)} to read`);
  }
  for (const [name, stops] of [["the visitor's tour", siteTour(pack, FACTS)], ["the resident's tour", homeTour(pack)], ...Object.entries(PEOPLE).map(([n, u]) => [n, tourOf(u)] as const)] as const) {
    assert.ok(stops.length >= 2 && stops.length <= 10, `${name} has ${stops.length} stops`);
    assert.equal(new Set(stops.map((s) => s.id)).size, stops.length, `${name} has two stops with one name`);
    for (const s of stops) assert.ok(spoken(s.text).length <= 240, `${name}, ${s.id}: too long for a phone`);
  }
});

test('the check for plain words catches what it should', () => {
  assert.equal(notPlain('Please utilize the form in order to submit a request.').length, 3);
  assert.equal(notPlain('If you would like to make a change to the outside of your home then you should send us a request about it.').length, 1);
  assert.deepEqual(notPlain('Send us a request before you paint.'), []);
  assert.ok(grade(['The association retains responsibility for exterior maintenance obligations.']) > 12);
  assert.ok(grade(['We look after the roof. You look after the door.']) < 3);
});

/** Every button, link and heading on the pages someone can get to, each kind of page once. */
async function labelsFor(s: Awaited<ReturnType<typeof site>>, start: string[], user?: DeskUser, cookies = ''): Promise<Set<string>> {
  const seen = new Set<string>();
  const labels = new Set<string>();
  const next = [...start];
  for (let path = next.shift(); path && seen.size < 700; path = next.shift()) {
    const url = new URL(path, origin);
    const bare = url.pathname;
    // One of each kind of address: what a link fills in for someone (?from=poll) can change what's there.
    const kind = `${bare}?${[...new Set(url.searchParams.keys())].sort()}`;
    // Someone on the desk is there for the desk. The site's own pages are the visitor's.
    if (seen.has(kind) || url.searchParams.has('tour') || (user && !bare.startsWith('/desk'))) continue;
    seen.add(kind);
    const res = await s.get(bare + url.search, user, cookies);
    if (res.status !== 200 || !res.headers.get('content-type')?.startsWith('text/html')) continue;
    // Help itself names every button, so it proves nothing.
    const html = await res.text();
    if (!/\/help$/.test(bare)) for (const l of labelsOn(html)) labels.add(l);
    for (const m of html.matchAll(/href="(\/[^"]*)"/g)) next.push(m[1].replace(/&amp;/g, '&'));
  }
  return labels;
}
const named = (texts: string[]): string[] => [...new Set(texts.flatMap((t) => [...t.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => plain(m[1]))))];

/** Buttons that show only once an earlier step is done, in someone's own inbox, or while someone looks as another role. The made-up records don't have that step waiting for everyone. */
const LATER = ['Send the decision to the owner', "I've checked it", 'Record the approval', 'Save the report', 'File it', "Save what's ticked", 'Back to your own view'];

test('every button a tour or how-to names is on a page that person can open', async () => {
  const s = await site();
  const [jordan, stranger] = [await s.resident('jordan.lee@example.org'), await s.resident('new.owner@example.org')];
  const start = ['/', '/me', '/signin', '/request', ...linksIn(WORDS['the how-tos for anyone'])];
  const anyone = new Set([...await labelsFor(s, ['/signin']), ...await labelsFor(s, start, undefined, jordan), ...await labelsFor(s, ['/me'], undefined, stranger)]);
  const forAnyone = named([...WORDS["the visitor's tour"], ...WORDS["the resident's tour"], ...WORDS['the how-tos for anyone']]);
  assert.ok(forAnyone.length > 12, 'the names were found');
  assert.deepEqual(forAnyone.filter((n) => !anyone.has(n)), []);

  const wrong: string[] = [];
  for (const facts of [FACTS, { ...FACTS, ai: false }]) {
    const desk = facts.ai ? s : { ...s, get: (path: string, staff?: DeskUser, cookies = '') => handle(new Request(origin + path, { headers: { cookie: cookies } }), { ...s.env, AI: undefined }, pack, undefined, staff) };
    for (const [name, user] of Object.entries(PEOPLE)) {
      const landing = deskLanding(pack, user);
      const texts = [...deskTour(pack, user, landing, facts).flatMap(says), ...steps(deskHowTos(pack, user, AREA_IDS, facts))];
      const labels = await labelsFor(desk, [landing, ...linksIn(texts)], user);
      for (const n of named(texts)) if (!labels.has(n) && !LATER.includes(n)) wrong.push(`${name}${facts.ai ? '' : ', without AI'}: ${n}`);
    }
  }
  assert.deepEqual(wrong, []);
  const pages = readdirSync(new URL('../src/', import.meta.url)).filter((f) => /^(?:pages-.*|preview)\.ts$/.test(f)).map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('');
  for (const n of LATER) assert.match(pages, new RegExp(`<button[^>]*>${n}</button>|, '${n}'`), n);
});

test('every link in a tour or how-to opens for the person who gets it', async () => {
  const s = await site();
  const jordan = await s.resident('jordan.lee@example.org');
  for (const path of linksIn([...WORDS["the visitor's tour"], ...WORDS["the resident's tour"], ...WORDS['the how-tos for anyone']])) {
    assert.equal((await s.get(path, undefined, jordan)).status, 200, path);
  }
  for (const [name, user] of Object.entries(PEOPLE)) {
    for (const path of linksIn([...WORDS[`the staff tour: ${name}`], ...WORDS[`the staff how-tos: ${name}`]])) assert.equal((await s.get(path, user)).status, 200, `${name}: ${path}`);
  }
});

// ---- The tours

/** Walks a tour the way someone would, by its Next button, and checks each stop. Gives the names of the stops it saw. */
async function walk(get: (path: string) => Promise<Response>, tour: TourId, stops: Stop[], who: string): Promise<string[]> {
  const titles: string[] = [];
  let href: string | undefined = stopHref(tour, stops[0]);
  for (let i = 0; href; i++) {
    const at: string = `${who}, stop ${i + 1}, ${href}`;
    assert.equal(href, stopHref(tour, stops[i]), at);
    const [path, hash]: string[] = href.split('#');
    const res = await get(path);
    assert.equal(res.status, 200, at);
    assert.equal(res.headers.get('cache-control'), 'no-store', at);
    assert.match(res.headers.get('x-robots-tag') || '', /noindex/, at);
    assert.match(res.headers.getSetCookie().join('\n'), new RegExp(`__Host-toured=[a-z.]*${tour}`), at);
    const html = await res.text();
    const panel = /<section class="tour"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
    assert.match(panel, new RegExp(`<span>Step ${i + 1} of ${stops.length}</span>`), at);
    assert.equal(html.match(/<section class="tour"/g)!.length, 1, at);
    assert.match(html, new RegExp(`<title>Step ${i + 1} of ${stops.length}: `), at);
    // The panel comes first, so a screen reader and the Tab key get to it before the page.
    assert.ok(html.indexOf('<section class="tour"') < html.indexOf('<main'), at);
    titles.push(plain(/<h2 id="h-tour">([\s\S]*?)<\/h2>/.exec(panel)![1]));
    assert.doesNotMatch(html, /class="welcome"/, at);
    // Without a home, there's nothing about neighbors on the page yet, only words about it.
    if (hash && (html.includes(' data-tour') || !stops[i].otherwise)) {
      assert.equal(html.split(` id="${hash}"`).length, 2, `${at}: one thing to go to`);
      const ringed = html.match(/<\w[^>]* data-tour[ >][^>]*>?/g) ?? [];
      assert.ok(ringed.length, `${at}: a ring around something`);
      assert.ok(ringed.some((t) => t.includes('aria-describedby="tour-says"')), at);
    }
    assert.equal(/>Back</.test(panel), i > 0, at);
    href = /<a class="btn light" href="([^"]*)">Next/.exec(panel)?.[1].replace(/&amp;/g, '&');
    if (!href) assert.match(panel, />Done<\/a>/, at);
  }
  assert.equal(titles.length, stops.length, `${who} got to the end`);
  return titles;
}

test("a tour's panel and welcome look the same on every page", async () => {
  const s = await site();
  const jordan = await s.resident('jordan.lee@example.org');
  const every = [...siteTour(pack, FACTS), ...homeTour(pack), ...Object.values(PEOPLE).flatMap(tourOf)];
  for (const path of new Set(every.map((t) => t.at))) {
    const style = /<style>([\s\S]*?)<\/style>/.exec(await (await s.get(path, PEOPLE.administrator, `${jordan}; __Host-toured=site.home.desk`)).text())![1];
    // The panel is one of the bands that keep their colors in the dark, and that's in every page's style.
    assert.doesNotMatch(style.replaceAll('footer.site,.tour', 'footer.site'), /(?:^|[{},])\s*\.(?:tour(?:-[a-z]+)?|welcome|t-past|t-now)(?![\w-])/, `${path} has a style with one of these names`);
  }
});

test('a visitor can take the tour with no sign-in', async () => {
  const s = await site();
  const titles = await walk((path) => s.get(path), 'site', siteTour(pack, FACTS), 'a visitor');
  assert.deepEqual(titles, ['Ask Acorn, or search', 'See who fixes what', 'Ask before you change your home', 'Tell us what you need', 'Look around in 3D', 'Know what’s coming up', 'You know your way around'].map((t) => t.replace(/’/g, "'")));
});

test("a resident's tour fits whether or not their home is linked", async () => {
  const s = await site();
  const [jordan, stranger] = [await s.resident('jordan.lee@example.org'), await s.resident('new.owner@example.org')];
  assert.equal((await walk((path) => s.get(path, undefined, jordan), 'home', homeTour(pack), 'an owner'))[0], 'This is your home');
  assert.equal((await walk((path) => s.get(path, undefined, stranger), 'home', homeTour(pack), 'someone with no home yet'))[0], 'Link your home first');
  const out = await s.get('/me?tour=home.home');
  assert.doesNotMatch(await out.text(), /class="tour"/, 'nothing about a home without a sign-in');
});

test("a staff tour goes only where the person's role does", async () => {
  const s = await site();
  const ids: Record<string, string[]> = {};
  for (const [name, user] of Object.entries(PEOPLE)) {
    const stops = tourOf(user);
    ids[name] = stops.map((t) => t.id);
    await walk((path) => s.get(path, user), 'desk', stops, name);
  }
  assert.deepEqual(ids.administrator, ['home', 'menu', 'requests', 'reviews', 'projects', 'meetings', 'money', 'connect', 'accounts', 'end']);
  assert.deepEqual(ids.board, ids.administrator.filter((i) => i !== 'accounts'));
  assert.deepEqual(ids.manager, ['home', 'menu', 'asked', 'requests', 'meetings', 'reports', 'end']);
  assert.deepEqual(ids['look only'], ids.board);
  assert.deepEqual(ids['requests only'], ['requests', 'end']);
  assert.deepEqual(ids['changes reviews'], ['reviews', 'past', 'end']);
  // Someone who may only look isn't told to press what they don't have.
  for (const [name, user] of Object.entries(PEOPLE).filter(([n]) => /^look/.test(n))) assert.doesNotMatch(tourOf(user).map((t) => `${t.title}. ${t.text}`).join(' '), /reply|pick a role|take it down|keep those|link them|\*\*(?!Menu|Help)[a-z]/i, name);
});

test("a stop shows only on its own page, to someone whose tour it's on", async () => {
  const s = await site();
  for (const [path, user] of [
    ['/faq?tour=site.find', undefined], ['/?tour=site.nothing', undefined], ['/?tour=', undefined], ['/?tour=desk.home', undefined], ['/?tour=<script>', undefined],
    ['/desk/requests?tour=site.request', PEOPLE.board], ['/desk/requests?tour=desk.reviews', PEOPLE.board], ['/desk/accounts?tour=desk.accounts', PEOPLE.board], ['/desk/reviews?tour=desk.reviews', PEOPLE['requests only']],
  ] as const) {
    const res = await s.get(path, user);
    const html = await res.text();
    assert.doesNotMatch(html, /<section class="tour"|data-tour/, path);
    assert.doesNotMatch(res.headers.getSetCookie().join(), /toured/, path);
  }
  // The page's own address stays as it was, without the tour.
  const html = await (await s.get('/explorer?part=gutters&tour=site.fixes')).text();
  assert.match(html, /<a href="\/explorer\?part=gutters&amp;tour=off">End the tour<\/a>/);
});

test('doing what a stop says keeps the tour', async () => {
  const answers = { run: async () => ({ response: 'Up to five feet [1].' }) } as unknown as Env['AI'];
  const { env } = setup({ AI: answers });
  const v = visitor(env);
  const panelOn = (html: string) => /<section class="tour( waits)?"[\s\S]*?<\/section>/.exec(html);
  /** A page someone gets to from a stop: the stop's own page keeps its panel, and any other gets the slim one. */
  const still = async (path: string, step: string, waits: boolean, fields?: Record<string, string>) => {
    const res = await v.go(path, fields);
    const panel = panelOn(res.body);
    assert.ok(panel, `${path}: the tour is still there`);
    assert.equal(Boolean(panel[1]), waits, path);
    assert.match(panel[0], new RegExp(`<span>Step ${step}</span>`), path);
    if (waits) assert.deepEqual(notPlain(plain(/<p>[\s\S]*?<\/p>/.exec(panel[0])![0])), [], path);
    return res.body;
  };
  const stops = siteTour(pack, FACTS);
  const go = (tour: TourId, list: Stop[], id: string) => v.go(stopHref(tour, list.find((t) => t.id === id)!).replace(/#.*$/, ''));

  await go('site', stops, 'find');
  const found = await still('/faq?q=fence', '1 of 7', true);
  assert.match(await still('/ask?q=gutters', '1 of 7', true), /Matches for/, 'with what the search found');
  assert.match(await still('/ask', '1 of 7', true, { q: 'How tall can a fence be?' }), /Up to five feet/, 'with the answer on the page');
  assert.match(await still('/ask', '1 of 7', true, { q: '' }), /role="alert"/, 'or with what to fix');
  assert.ok(found.includes(`href="${stopHref('site', stops[1])}">Next`) && found.includes(`href="${stopHref('site', stops[0])}">Back`), 'on to the next stop, or back to this one');

  // Every number on the picture, and every other way to pick a part, leaves the panel and its ring where they were.
  const picks = [...(await go('site', stops, 'fixes')).body.matchAll(/href="(\/explorer\?[^"#]*)/g)].map((m) => m[1].replace(/&amp;/g, '&')).filter((h) => !h.includes('tour='));
  assert.ok(picks.length > 8);
  for (const path of new Set(picks)) assert.match(await still(path, '2 of 7', false), / data-tour/, path);

  await go('site', stops, 'change');
  await still('/forms/exterior-change', '3 of 7', true);
  await go('site', stops, 'request');
  await still('/request', '4 of 7', false, { name: '' });

  // The way out leads back to the same page without the tour, and it stays gone.
  const out = await v.go('/explorer?part=gutters&tour=off');
  assert.equal(out.status, 303);
  assert.equal(new URL(out.headers.get('location')!).pathname + new URL(out.headers.get('location')!).search, '/explorer?part=gutters');
  for (const path of ['/explorer?part=gutters', '/faq', '/']) assert.equal(panelOn((await v.go(path)).body), null, path);
  // So does a tour someone finished.
  await go('site', stops, 'find');
  await go('site', stops, 'end');
  assert.equal(panelOn((await v.go('/faq')).body), null);

  await v.go('/demo/desk');
  await v.go('/desk/requests?tour=desk.requests');
  await still('/desk/r/D-0001', '3 of 10', true);
  assert.equal(panelOn((await v.go('/faq')).body), null, "the staff tour stays on the desk");
  await v.go('/demo/signin', {});
  await v.go('/me?tour=home.neighbors');
  await still('/neighbors', '3 of 6', true);
  await still('/me', '3 of 6', false);
  // An owner on the visitor's tour keeps that one on their own page, until they start the other.
  await go('site', stops, 'find');
  assert.doesNotMatch(await still('/me', '1 of 7', true), WELCOME);
  // A stop that isn't there, or is on another page, doesn't end it.
  for (const path of ['/faq?tour=home.nothing', '/faq?tour=home.home', '/me?tour=home.nothing', '/faq?tour=desk.home', '/faq?tour=site.nothing']) await still(path, '1 of 7', true);
  await go('home', homeTour(pack), homeTour(pack)[0].id);
  await still('/me', '1 of 6', false);
});

test('a made-up tour cookie does nothing', async () => {
  const s = await site();
  for (const value of ['site.nothing', 'site.end', 'desk.home', 'nonsense', 'site.find<script>']) assert.doesNotMatch(await (await s.get('/faq', undefined, `__Host-tour=${value}`)).text(), /<section class="tour/, value);
  // Nor does one with a stop that's gone keep someone's own page from offering its tour.
  assert.match(await (await s.get('/me', undefined, `${await s.resident('jordan.lee@example.org')}; __Host-tour=site.nothing`)).text(), WELCOME);
  // The way out never leads to another site.
  const res = await s.get('//example.com/?tour=off');
  assert.equal(new URL(res.headers.get('location')!).origin, origin);
  assert.doesNotMatch(await (await s.get('//example.com/', undefined, '__Host-tour=site.find')).text(), /href="\/\/example\.com/);
});

// ---- The welcome

const WELCOME = /<section class="welcome"[\s\S]*?<\/section>/;

test('the welcome shows on a first visit, until someone takes the tour or turns it down', async () => {
  const s = await site();
  const jordan = await s.resident('jordan.lee@example.org');
  for (const [path, staff, tour] of [['/', undefined, 'site'], ['/me', undefined, 'home'], ['/desk', PEOPLE.board, 'desk'], ['/desk/requests', PEOPLE['requests only'], 'desk']] as const) {
    const res = await s.get(path, staff, jordan);
    assert.deepEqual(res.headers.getSetCookie(), [], `${path}: a look around keeps nothing`);
    const box = WELCOME.exec(await res.text())?.[0] ?? '';
    assert.match(box, new RegExp(`href="${path}\\?tour=${tour}\\.`), path);
    assert.match(box, /about (a minute|\d minutes)/, path);
    assert.deepEqual(notPlain(plain(box.replace(/<\/(h2|p|a)>/g, ' '))), [], path);
    assert.doesNotMatch(await (await s.get(path, staff, `${jordan}; __Host-toured=${tour}`)).text(), WELCOME, `${path}, after`);
  }
  // Only the page someone starts on has it.
  assert.doesNotMatch(await (await s.get('/faq')).text(), WELCOME);
  assert.doesNotMatch(await (await s.get('/desk/requests', PEOPLE.board)).text(), WELCOME);
  // Someone who has been on their own page or the desk knows the site, and still gets the welcome to a part that's new to them.
  assert.doesNotMatch(await (await s.get('/', undefined, '__Host-toured=desk')).text(), WELCOME);
  assert.match(await (await s.get('/desk', PEOPLE.board, '__Host-toured=site.home')).text(), WELCOME);
  assert.match(await (await s.get('/', undefined, '__Host-toured=nonsense')).text(), WELCOME);
});

test('"Not now" keeps the welcome away and goes back to the page', async () => {
  const s = await site();
  const press = (fields: Record<string, string>, cookies = '', from = origin) =>
    handle(new Request(origin + WELCOME_PATH, { method: 'POST', headers: { origin: from, referer: `${origin}/desk`, cookie: cookies }, body: new URLSearchParams(fields) }), s.env, pack);
  const res = await press({ tour: 'desk' }, '__Host-toured=site');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `${origin}/desk`);
  const [set] = res.headers.getSetCookie();
  assert.match(set, /^__Host-toured=site\.desk; .*HttpOnly/i);
  assert.match(set, /Secure/i);
  assert.deepEqual((await press({ tour: 'x; Domain=example.org' })).headers.getSetCookie(), []);
  assert.deepEqual((await s.get(WELCOME_PATH)).headers.getSetCookie(), [], 'a link to it does nothing');
});

// ---- The Help pages

test('each Help page has steps for every part someone can open, and pages lead to theirs', async () => {
  const s = await site();
  const site1 = await (await s.get('/help')).text();
  assert.match(site1, /<h1>Help<\/h1>/);
  for (const g of siteHowTos(pack, FACTS)) assert.match(site1, new RegExp(`<section id="${g.id}"`));
  for (const path of ['/', '/faq', '/request', '/signin']) assert.match(await (await s.get(path)).text(), /<a [^>]*href="\/help"/, path);

  for (const [name, user] of Object.entries(PEOPLE)) {
    const html = await (await s.get('/desk/help', user)).text();
    const groups = [...html.matchAll(/<section id="([a-z]+)" aria-labelledby="h-\1">/g)].map((m) => m[1]);
    assert.ok(groups.length, `${name} has no steps`);
    if (user.access) for (const a of AREA_IDS) if (a !== 'private') assert.equal(groups.includes(a), opensSome(user, a) && !(a === 'accounts' && user.access[a] !== 'change'), `${name}: ${a}`);
    const landing = await (await s.get(deskLanding(pack, user), user)).text();
    const link = /<a class="pill page-help" href="\/desk\/help(?:#([a-z]+))?">/.exec(landing);
    assert.ok(link, `${name}: the way to Help`);
    if (link[1]) assert.ok(groups.includes(link[1]), `${name}: Help has a place for ${link[1]}`);
  }
  assert.equal((await handle(new Request(`${origin}/desk/help`), s.env, pack)).status, 403, 'and it takes a sign-in');
  // A page kept under another one in the menu still leads to its own steps.
  const list = await (await s.get('/desk/board/meetings', PEOPLE.board)).text();
  const meeting = /href="(\/desk\/board\/meeting\/[^"?#]+)"/.exec(list)![1];
  for (const [path, part] of [[meeting, 'meetings'], ['/desk/board/calendar', 'board'], ['/desk/board/reports', 'reports'], ['/desk/reviews', 'reviews']]) assert.match(await (await s.get(path, PEOPLE.board)).text(), new RegExp(`href="/desk/help#${part}">`), path);
});

test('a site with no AI has Help that never mentions one', () => {
  const off: DeskFacts = { agents: false, ai: false };
  const texts = [siteTour(pack, off).flatMap(says), steps(siteHowTos(pack, off)), ...Object.values(PEOPLE).flatMap((u) => [deskTour(pack, u, deskLanding(pack, u), off).flatMap(says), steps(deskHowTos(pack, u, AREA_IDS, off))])].flat();
  assert.deepEqual(texts.filter((t) => /\bAI\b|\/ask\b/.test(t) || t.includes(pack.community.assistant!.name)), []);
  for (const text of new Set(texts)) assert.deepEqual(notPlain(text), [], text);
});

test('a small site, with none of the extras, has a tour and Help too', async () => {
  const small = { ...pack, board: undefined, map: undefined, forms: undefined, reviews: undefined, library: undefined, paint: undefined, safety: undefined, maintenance: undefined, community: { ...pack.community, calendar: undefined, signIn: undefined, neighbors: undefined, assistant: undefined } } as unknown as Pack;
  const get = (path: string) => handle(new Request(origin + path), { DB: testDatabase() }, small);
  await walk(get, 'site', siteTour(small), 'a visitor to a small site');
  const html = await (await get('/help')).text();
  assert.match(html, /How do I…/);
  assert.doesNotMatch(html, /undefined|Your home/);
  for (const path of linksIn(steps(siteHowTos(small)))) assert.equal((await get(path)).status, 200, path);
  const desk = deskTour(small, PEOPLE.administrator, deskLanding(small, PEOPLE.administrator));
  assert.ok(desk.every((t) => !t.at.startsWith('/desk/board') && !t.at.startsWith('/desk/map')), desk.map((t) => t.at).join());
});

test('the demo has the tours for each side of it', async () => {
  const { env, copies } = setup({ AI, ASSETS: { fetch: async () => new Response('no', { status: 404 }) } });
  const v = visitor(env);
  assert.match((await v.go('/')).body, WELCOME);
  await walk(async (path) => { const r = await v.go(path); return new Response(r.body, r); }, 'site', siteTour(pack, FACTS), 'a visitor to the demo');
  assert.doesNotMatch((await v.go('/')).body, WELCOME);
  for (const seat of ['', 'manager', 'review', 'look', 'requests']) {
    await v.go(`/demo/desk${seat ? `?as=${seat}` : ''}`);
    const help = await v.go('/desk/help');
    assert.equal(help.status, 200, seat);
    let next: string | undefined = /<ul class="tours"><li><a href="([^"]*)"/.exec(help.body)?.[1].replace(/&amp;/g, '&');
    assert.ok(next, `${seat || 'everything'}: a tour to start`);
    for (let i = 0; next; i++) {
      const page = await v.go(next.replace(/#.*$/, ''));
      assert.equal(page.status, 200, `${seat}: ${next}`);
      assert.match(page.body, new RegExp(`Step ${i + 1} of `), `${seat}: ${next}`);
      next = /<a class="btn light" href="([^"]*)">Next/.exec(page.body)?.[1].replace(/&amp;/g, '&');
    }
  }
  assert.equal((await v.go('/help/welcome', { tour: 'home' })).status, 303);
  assert.equal([...copies.keys()].filter((k) => k.includes('/visitor/')).length, 0, 'taking a tour starts no private copy');
});
