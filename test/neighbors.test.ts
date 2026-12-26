import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { dueDate, today } from '../src/clocks.ts';
import { addPost, casesWaiting, MOST, openCases, report, settle, TALK_PAGE, tidy, writeTo } from '../src/neighbors.ts';
import { finds, hasPhrase, inGroup, listed, mayBeOurs, stops, tooMuch } from '../src/neighbor-words.ts';
import { QUILT_PATH, quiltPicture, QUILTS } from '../src/quilts.ts';
import { timeZoneOf } from '../src/requests.ts';
import { cookie, createSession, SESSION_COOKIE, type OutgoingEmail } from '../src/signin.ts';
import { validatePack } from '../src/validate.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';
import { withoutSwitch } from './helpers/look.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const off: Pack = { ...pack, community: { ...pack.community, neighbors: undefined } };
const origin = 'http://localhost:8787';
const checker = { who: 'checker@example.org', canAct: true };
const day = today(timeZoneOf(pack), new Date());

type Fields = Record<string, string | string[]>;
interface Page {
  status: number;
  to: string;
  body: string;
  headers: Headers;
}

function site(extra: Partial<Env> = {}) {
  const sent: OutgoingEmail[] = [];
  const db = testDatabase();
  const env = { DB: db, EMAIL: { send: async (m: OutgoingEmail) => void sent.push(m) }, EMAIL_FROM: 'signin@example.org', NOTICES: 'staff', ...extra } as Env;
  const ask = async (path: string, as: string, fields?: Fields, p = pack, staff?: typeof checker): Promise<Page> => {
    const headers: Record<string, string> = { origin, ...(as ? { cookie: as } : {}) };
    const body = fields && new URLSearchParams(Object.entries(fields).flatMap(([k, v]) => [v].flat().map((one) => [k, one])));
    const res = await handle(new Request(origin + path, body ? { method: 'POST', headers, body } : { headers }), env, p, undefined, staff);
    return { status: res.status, to: res.headers.get('location') || '', body: await res.text(), headers: res.headers };
  };
  let n = 0;
  /** Someone signed in, and linked to a home unless `home` is ''. */
  const person = async (email: string, home = `${++n * 2} Orchard Lane`) => {
    const as = cookie(SESSION_COOKIE, await createSession(db, email), 60).split(';')[0];
    const { id } = (await db.prepare('SELECT id FROM people WHERE email = ?').bind(email).first<{ id: string }>())!;
    if (home) {
      await db.prepare("INSERT INTO homes (id, label, home_type, created_at) VALUES (?, ?, 'rowhome', '2026-12-01T00:00:00Z')").bind(`h-${email}`, home).run();
      await db.prepare("INSERT INTO memberships (person_id, home_id, role, verified_at) VALUES (?, ?, 'owner', '2026-12-01T00:00:00Z')").bind(id, `h-${email}`).run();
    }
    const get = (path: string) => ask(path, as);
    const post = (path: string, fields: Fields) => ask(path, as, fields);
    /** Shares a card with this name. Every line is showing unless `fields` says otherwise. */
    const share = async (name: string, fields: Fields = {}) => {
      const res = await post('/neighbors/card', { name, ...lines(), action: 'share', ...fields });
      assert.equal(res.status, 303, res.body.match(/class="(?:problems|warn)"[\s\S]{0,300}/)?.[0]);
      return (await db.prepare('SELECT id FROM neighbor_cards WHERE person_id = ?').bind(id).first<{ id: number }>())!.id;
    };
    return { id, as, get, post, share };
  };
  const desk = (path = '/desk/neighbors', fields?: Fields) => ask(path, '', fields, pack, checker);
  return { env, db, sent, ask, person, desk };
}
type Person = Awaited<ReturnType<ReturnType<typeof site>['person']>>;

/** The switches as a browser sends them: on, but for the lines named here. */
const lines = (...hidden: string[]): Fields => Object.fromEntries(['ask', 'likes', 'pets', 'langs'].flatMap((l) => [[`has_${l}`, '1'], ...(hidden.includes(l) ? [] : [[`show_${l}`, '1']])]));
/** What a page says, without its styles and the switch for light and dark. */
const main = (p: Page) => withoutSwitch(p.body).replace(/<style>[\s\S]*?<\/style>/g, '').replace(/^[\s\S]*<div class="frame">/, '');

test('a pack turns neighbor cards on, and without it there is no trace of them', async () => {
  const s = site();
  const rosa = await s.person('rosa@example.org');
  for (const path of ['/neighbors', '/neighbors/card', '/neighbors/hands', '/neighbors/messages', '/neighbors/c/1', QUILT_PATH]) assert.equal((await s.ask(path, rosa.as, undefined, off)).status, 404, path);
  assert.equal((await s.ask('/desk/neighbors', '', undefined, off, checker)).status, 404);
  assert.equal((await s.ask('/neighbors/card', rosa.as, { action: 'share', name: 'Rosa' }, off)).status, 405);
  for (const path of ['/', '/me', '/signin', '/faq']) assert.doesNotMatch((await s.ask(path, rosa.as, undefined, off)).body, /neighbor card|href="\/neighbors/i, path);
  for (const path of ['/desk', '/desk/accounts', '/desk/accounts/roles/new']) assert.doesNotMatch((await s.ask(path, '', undefined, off, checker)).body, /Cards to check|Neighbor cards/, path);

  assert.match((await rosa.get('/')).body, /<a href="\/neighbors">Neighbors<\/a>/);
  assert.match((await rosa.get('/me')).body, /See neighbor cards/);
  assert.match((await s.desk('/desk')).body, /href="\/desk\/neighbors"/);
});

test('a trial is there for whoever checks reports, and nobody else sees a trace of it', async () => {
  const s = site({ STAFF_EMAILS: 'chris@example.org, alex@example.org' });
  const trial: Pack = { ...off, community: { ...off.community, neighborsTrial: { intro: 'A quiet try.' } } };
  const [chris, alex, rosa] = [await s.person('chris@example.org'), await s.person('alex@example.org'), await s.person('rosa@example.org')];
  await s.db.prepare("INSERT INTO staff_accounts (email, role, notices, added_at, added_by) VALUES ('rosa@example.org', 'board', 0, 'x', 'x')").run();
  const as = (who: Person | null, path: string, fields?: Fields) => s.ask(path, who?.as ?? '', fields, trial);
  const paths = ['/neighbors', '/neighbors/card', '/neighbors/hands', '/neighbors/messages', '/neighbors/c/1', QUILT_PATH];

  // A tester finds it on their own page, and it works from there.
  assert.match((await as(chris, '/me')).body, /your neighbors can't see it yet[\s\S]*See neighbor cards/);
  assert.equal((await as(chris, '/neighbors/card', { name: 'Chris', ...lines(), ask: 'old maps', action: 'share' })).status, 303);
  assert.match((await as(alex, '/neighbors')).body, /A quiet try\.[\s\S]*You're trying this out[\s\S]*Chris/);
  assert.equal((await as(alex, QUILT_PATH)).status, 200);
  await as(alex, '/neighbors/c/1/report', { part: 'ask:old maps', why: '0' });
  const desk = await s.ask('/desk/neighbors', '', undefined, trial, checker);
  assert.match(desk.body, /This is a trial[\s\S]*Old maps|This is a trial[\s\S]*old maps/);

  // A director, a visitor and someone signed out get what they'd get with it off, word for word.
  for (const who of [rosa, null]) {
    for (const path of [...paths, '/me', '/', '/help', '/faq', '/signin', '/privacy']) {
      const [now, before] = [await as(who, path), await s.ask(path, who?.as ?? '', undefined, off)];
      assert.deepEqual([now.status, now.to, now.body], [before.status, before.to, before.body], path);
    }
    assert.equal((await as(who, '/neighbors/card', { name: 'Rosa', ...lines(), action: 'share' })).status, 405);
  }
  assert.match((await s.ask('/privacy', '')).body, /If you make a neighbor card/);
  assert.doesNotMatch((await as(null, '/privacy')).body, /neighbor card/i);
  // Nothing an administrator has on screen gives it away either, but for their own page and the list of what a role opens.
  for (const path of ['/', '/help', '/faq', '/privacy']) assert.equal((await as(chris, path)).body, (await s.ask(path, chris.as, undefined, off)).body, path);
  for (const path of ['/desk', '/desk/help', '/desk/people']) assert.equal((await s.ask(path, '', undefined, trial, checker)).body, (await s.ask(path, '', undefined, off, checker)).body, path);
  assert.match((await s.ask('/desk/accounts/roles/new', '', undefined, trial, checker)).body, /Neighbor cards/);
  // Nothing kept by a browser or a cache outlives the check of who is asking.
  const plain = (p: Pack): Pack => ({ ...p, theme: { ...p.theme, dark: undefined } });
  for (const who of [alex, rosa, null]) assert.equal((await s.ask(QUILT_PATH, who?.as ?? '', undefined, plain(trial))).headers.get('cache-control'), 'no-store');
  assert.equal((await s.ask('/neighbors', '', undefined, plain(trial))).headers.get('cache-control'), 'no-store');
  assert.match((await s.ask(QUILT_PATH, '', undefined, plain(pack))).headers.get('cache-control')!, /public/, 'on for everyone, the picture is kept as before');
});

test('someone who leaves a trial is out at once, and so is what they shared', async () => {
  const s = site({ STAFF_EMAILS: 'chris@example.org, alex@example.org' });
  const trial: Pack = { ...off, community: { ...off.community, neighborsTrial: {} } };
  const [chris, alex] = [await s.person('chris@example.org'), await s.person('alex@example.org')];
  const as = (who: Person, path: string, fields?: Fields) => s.ask(path, who.as, fields, trial);
  for (const [who, name] of [[chris, 'Chris'], [alex, 'Alex']] as const) await as(who, '/neighbors/card', { name, ...lines(), own: name === 'Chris' ? 'Kite building' : '', action: 'share' });
  assert.match((await s.ask('/desk/neighbors', '', undefined, trial, checker)).body, /Kite building/);
  await as(chris, '/neighbors/hands/new', { kind: 'offer', title: 'A tall ladder', span: '14', action: 'post' });
  const { id } = (await s.db.prepare('SELECT id FROM neighbor_cards WHERE person_id = ?').bind(chris.id).first<{ id: number }>())!;
  assert.match((await as(alex, '/neighbors')).body, /Chris/);
  assert.match((await as(alex, '/neighbors/hands')).body, /A tall ladder/);
  const talk = (await as(alex, `/neighbors/c/${id}`, { action: 'send', text: 'Hello there' })).to.split('?')[0];
  assert.match(talk, /^\/neighbors\/messages\/\d+$/);
  assert.deepEqual(s.sent.map((m) => m.to), ['chris@example.org']);
  await as(chris, talk);

  s.env.STAFF_EMAILS = 'alex@example.org';
  assert.equal((await as(chris, '/neighbors')).status, 404);
  assert.doesNotMatch(main(await as(alex, '/neighbors')), /Chris/);
  assert.doesNotMatch(main(await s.ask('/desk/neighbors', '', undefined, trial, checker)), /Chris|Kite building/);
  assert.doesNotMatch((await as(alex, '/neighbors/hands')).body, /A tall ladder/);
  assert.equal((await as(alex, `/neighbors/c/${id}`, { action: 'send', text: 'Still there?' })).status, 404);
  assert.equal((await as(alex, talk, { action: 'send', text: 'Still there?' })).status, 409);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_messages').first<{ n: number }>())!.n, 1);
  // What comes down later isn't emailed to someone who couldn't open the page about it.
  s.env.STAFF_EMAILS = 'chris@example.org, alex@example.org';
  assert.match((await as(alex, `/neighbors/c/${id}/report`, { part: 'card', why: '0' })).to, /did=reported-card/);
  s.env.STAFF_EMAILS = 'alex@example.org';
  await s.ask('/desk/neighbors', '', { report: '1', action: 'off' }, trial, checker);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_reports WHERE settled_at IS NOT NULL').first<{ n: number }>())!.n, 1);
  assert.equal(s.sent.length, 1);

  // A form still on its way when its sender leaves saves nothing.
  const { id: alexs } = (await s.db.prepare('SELECT id FROM neighbor_cards WHERE person_id = ?').bind(alex.id).first<{ id: number }>())!;
  s.env.STAFF_EMAILS = 'chris@example.org, alex@example.org';
  const slow = new ReadableStream({
    pull(c) {
      s.env.STAFF_EMAILS = 'alex@example.org';
      c.enqueue(new TextEncoder().encode('action=send&text=One+more'));
      c.close();
    },
  }, { highWaterMark: 0 });
  const headers = { origin, cookie: chris.as, 'content-type': 'application/x-www-form-urlencoded' };
  const late = await handle(new Request(`${origin}/neighbors/c/${alexs}`, { method: 'POST', headers, body: slow, duplex: 'half' } as RequestInit), s.env, trial);
  assert.equal(late.status, 404);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_messages').first<{ n: number }>())!.n, 1);
});

test('the pack is checked: it needs sign-in, and its quilt colors must be whole', () => {
  const problems = (neighbors: unknown, community: Partial<Pack['community']> = {}) => validatePack({ ...pack, community: { ...pack.community, ...community, neighbors: neighbors as never } }).filter((p) => p.includes('neighbors'));
  const colors = { name: 'Red', main: '#aa0000', center: '#ffffff', accent: '#00aa00', ground: '#eeeeee' };
  assert.deepEqual(problems({}), []);
  const both = validatePack({ ...pack, community: { ...pack.community, neighbors: {}, neighborsTrial: { intro: '' } } }).filter((p) => p.includes('neighborsTrial'));
  assert.equal(both.length, 2, 'one or the other, and the same checks for both');
  assert.deepEqual(problems({ intro: 'Hello.', quilts: Array(4).fill(colors) }), []);
  assert.equal(problems({}, { signIn: undefined }).length, 1);
  assert.equal(problems(true).length, 1);
  assert.equal(problems({ intro: 'x'.repeat(201) }).length, 1);
  assert.equal(problems({ quilts: [colors] }).length, 1);
  assert.equal(problems({ quilts: [colors, colors, colors, { ...colors, ground: 'white' }] }).length, 1);
});

test('only someone signed in and linked to a home gets in, and no page may be kept', async () => {
  const s = site();
  const rosa = await s.person('rosa@example.org');
  const id = await rosa.share('Rosa', { ask: 'tomatoes' });
  const paths = ['/neighbors', '/neighbors/card', `/neighbors/c/${id}`, `/neighbors/c/${id}/report`, '/neighbors/hands', '/neighbors/hands/new', '/neighbors/messages', '/neighbors/messages/1', '/neighbors/nothing'];
  const visitor = await s.person('visitor@example.org', '');
  for (const path of paths) {
    const out = await s.ask(path, '');
    assert.deepEqual([out.status, out.to], [303, '/signin?notice=neighbors'], path);
    const unlinked = await visitor.get(path);
    assert.equal(unlinked.status, 403, path);
    assert.doesNotMatch(unlinked.body, /Rosa|tomatoes/, path);
    assert.equal((await visitor.post(path, { action: 'share', name: 'V' })).status, 403, path);
  }
  assert.match((await s.ask('/signin?notice=neighbors', '')).body, /Sign in to see neighbor cards/);
  const walt = await s.person('walt@example.org');
  for (const path of paths.slice(0, 7)) assert.match((await walt.get(path)).headers.get('cache-control')!, /no-store/, path);
  // Nothing about a card is on a public page or in what the site gives to AI helpers.
  for (const path of ['/', '/api/pack', '/faq.md', '/sitemap.xml', '/llms.txt']) assert.doesNotMatch((await s.ask(path, '')).body, /tomatoes/, path);
});

test('a card starts blank, shows only the lines its owner chose, and never an address', async () => {
  const s = site();
  const [rosa, walt] = [await s.person('rosa@example.org', '12 Orchard Lane, unit 3'), await s.person('walt@example.org')];
  assert.match((await rosa.get('/neighbors')).body, /You don't have a card, and that's fine/);
  const blank = main(await rosa.get('/neighbors/card'));
  assert.match(blank, /Nothing yet\. Your card is blank/);
  assert.match(blank, /value="street:Orchard Lane"[\s\S]*Just &quot;rowhome&quot;/);
  assert.doesNotMatch(blank, /12 Orchard|unit 3/);

  await rosa.share('Rosa', { ask: 'tomatoes that give up', likes: ['Gardening', 'Books'], pets: 'Dot, a cat', langs: 'English and Spanish', place: 'street:Orchard Lane', block: '6', color: '3', ...lines('pets'), show_pets: [] });
  const seen = main(await walt.get('/neighbors'));
  assert.match(seen, /<h2>Rosa<\/h2><p class="where">Orchard Lane<\/p>/);
  assert.match(seen, /tomatoes that give up/);
  assert.match(seen, /<dd>Gardening, books<\/dd>/);
  assert.match(seen, /aria-label="Barn quilt: Sunflower, gold"/);
  assert.doesNotMatch(seen, /Dot|Pets|rosa@example|12 Orchard/, 'a hidden line leaves no trace');
  assert.match((await rosa.get('/neighbors/card')).body, /value="Dot, a cat"/, 'its owner still has it');
  assert.doesNotMatch(main(await walt.get('/neighbors?q=Dot')), /<h2>Rosa/, 'and search finds nothing that is hidden');

  // A place someone doesn't live in isn't taken, and one they moved from says nothing.
  await rosa.share('Rosa', { place: 'street:Maple Court' });
  assert.match(main(await walt.get('/neighbors')), /<h2>Rosa<\/h2><p class="where">A neighbor/);
  await rosa.share('Rosa', { place: 'street:Orchard Lane' });
  await s.db.prepare("UPDATE homes SET label = '9 Maple Court' WHERE id = 'h-rosa@example.org'").run();
  assert.doesNotMatch(main(await walt.get('/neighbors')), /Orchard Lane/);

  assert.equal((await rosa.post('/neighbors/card', { name: 'Rosa', action: 'hide' })).to, '/neighbors?did=hidden');
  assert.doesNotMatch(main(await walt.get('/neighbors')), /Rosa/);
  assert.match(main(await rosa.get('/neighbors')), /Only you can see your card/);
  await s.db.prepare("DELETE FROM memberships WHERE person_id = ?").bind(rosa.id).run();
});

test("a card goes away with its owner's home, and they can still delete it", async () => {
  const s = site();
  const [rosa, walt] = [await s.person('rosa@example.org'), await s.person('walt@example.org')];
  await rosa.share('Rosa');
  await rosa.post('/neighbors/hands/new', { kind: 'offer', title: 'A stepladder', span: '7', action: 'post' });
  await s.db.prepare('DELETE FROM memberships WHERE person_id = ?').bind(rosa.id).run();
  assert.doesNotMatch(main(await walt.get('/neighbors')), /Rosa/);
  assert.doesNotMatch(main(await walt.get('/neighbors/hands')), /stepladder/);
  assert.match((await rosa.get('/neighbors')).body, /You have a card from before/);
  assert.equal((await rosa.get('/neighbors/card/delete')).status, 200);
  assert.equal((await rosa.post('/neighbors/card/delete', {})).to, '/me');
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_cards').first<{ n: number }>())!.n, 0);
});

test('contact details, addresses, selling and unkind words stay off a card, and nothing typed is lost', async () => {
  const s = site();
  const rosa = await s.person('rosa@example.org');
  const bad: Fields[] = [{ ask: 'call 303-555-0142' }, { pets: 'found? me@example.org' }, { ask: 'the roses at 12 Orchard Lane' }, { langs: 'English, see www.example.org' }, { ask: 'my stupid lawn' }, { pets: "a cat, while we're away until June" }, { likes: ['Gardening', 'selling eggs'] }, { name: 'Rosa 303 555 0142' }];
  for (const fields of bad) {
    const res = await rosa.post('/neighbors/card', { name: 'Rosa', ...lines(), ask: 'soup', ...fields, action: 'share' });
    assert.equal(res.status, 422, JSON.stringify(fields));
    assert.match(res.body, /One line needs a change before you share/);
    assert.match(res.body, /class="warn"/);
  }
  const unnamed = await rosa.post('/neighbors/card', { ask: 'soup', ...lines(), action: 'share' });
  assert.match(unnamed.body, /Add a first name[\s\S]*value="soup"/);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_cards').first<{ n: number }>())!.n, 0);

  // Hiding always works, even with a line that can't go up. A name shows on posts and messages, so it's checked.
  await rosa.share('Rosa');
  assert.equal((await rosa.post('/neighbors/card', { name: 'Rosa', ask: 'my stupid lawn', action: 'hide' })).status, 303);
  await rosa.share('Rosa');
  assert.equal((await rosa.post('/neighbors/card', { name: 'A stupid name', action: 'hide' })).status, 422);
  assert.deepEqual({ ...(await s.db.prepare('SELECT name, shared_at FROM neighbor_cards').first()) }, { name: 'Rosa', shared_at: null });
});

test('the checks leave everyday words alone', () => {
  for (const fine of ['a 20 minute drive', '10 years in a row', 'my 1998 truck', 'the 5 best trail runs', 'good places to vacation', 'Dumbbells', 'trucks older than I am', '2 dogs, 1 way to walk them', 'a phone from 1995-1998', 'Hello from Chatham']) assert.equal(stops(fine, []), '', fine);
  for (const no of ['555 010 2222', '4 Maple Court', '12 Old Orchard Lane', "I'll be on vacation", 'gone until Friday', 'https://example.org', 'only $5']) assert.notEqual(stops(no, []), '', no);
  assert.match(tooMuch('write to me@example.org'), /email/);
  assert.equal(tooMuch('selling eggs'), '', 'a message to one neighbor can say that');
  assert.ok(hasPhrase("June's  Terrible piano!", ["june's terrible piano"]) && !hasPhrase('pianos', ['piano']));
  assert.ok(mayBeOurs('Clean my gutters') && !mayBeOurs('Roofus the dog'));
  assert.equal(listed(['Old films', 'Gardening', 'Czech puppets']), 'Old films, gardening, Czech puppets');
});

test('people add their own words, and search finds them by other names for the same thing', async () => {
  const s = site();
  const [rosa, walt] = [await s.person('rosa@example.org'), await s.person('walt@example.org')];
  const add = (own: string, likes: string[] = []) => rosa.post('/neighbors/card', { name: 'Rosa', ...lines(), likes, own, action: 'add' });
  assert.match((await add('fiddle tunes', ['Books'])).body, /value="fiddle tunes" checked[\s\S]*Added\./);
  assert.match((await add('gardening')).body, /value="Gardening" checked[\s\S]*was on the list above/);
  assert.match((await add('BOOKS', ['Books'])).body, /already on your card/);
  assert.match((await add('call 303-555-0142')).body, /id="own"[^>]*value="call 303-555-0142"[\s\S]*looks like a phone number/);
  assert.match((await add('six', ['one', 'two', 'three', 'four', 'five'])).body, /5 of your own already/);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_cards').first<{ n: number }>())!.n, 0, 'nothing is saved yet');

  // A word still in the box goes along when the card is shared.
  await rosa.share('Rosa', { likes: ['Trails'], own: 'fly fishing' });
  assert.match(main(await walt.get('/neighbors')), /Trails, fly fishing/);
  // The next person is offered it, with how many cards have it, once someone has put it on the list.
  assert.doesNotMatch(main(await walt.get('/neighbors/card')), /Neighbors already use/);
  await s.desk(undefined, { action: 'list', word: 'fly fishing' });
  assert.match(main(await walt.get('/neighbors/card')), /<option value="Fly fishing">[\s\S]*Neighbors already use[\s\S]*Fly fishing<i>1<\/i>/);

  for (const q of ['hiking', 'TRAILS', 'fish', 'rosa', 'Orchard']) assert.ok(finds(q, ['Rosa', 'Orchard Lane', 'Trails', 'fly fishing']), q);
  assert.ok(finds('espanol', ['Español']) && finds('ladder', ['An 8-foot stepladder']) && !finds('cat', ['education']) && finds('', []));
  assert.ok(inGroup('outdoors', ['Trails']) && inGroup('cooking', ['Sourdough']) && !inGroup('dogs', ['Hot sauce']));
});

test('a long list is searched, narrowed and read six at a time', async () => {
  const s = site();
  const people: Person[] = [];
  for (const [i, name] of ['Ana', 'Bo', 'Cy', 'Dee', 'Eli', 'Flo', 'Gus', 'Hal', 'Ida'].entries()) {
    const p = await s.person(`${name}@example.org`.toLowerCase());
    await p.share(name, { likes: i % 2 ? ['Gardening'] : ['Dogs', 'chess'] });
    people.push(p);
  }
  const names = (p: Page) => [...main(p).matchAll(/<h2>(\w+)<\/h2><p class="where"/g)].map((m) => m[1]);
  const [ana] = people;
  const first = await ana.get('/neighbors');
  assert.deepEqual([names(first).length, names(first)[0]], [6, 'Ana'], 'their own card comes first');
  assert.match(first.body, /9 neighbors with a card\.[\s\S]*href="\/neighbors\?n=12#card-\d+">Show 3 more/);
  assert.equal(names(await ana.get('/neighbors?n=12')).length, 9);
  assert.deepEqual(names(await ana.get('/neighbors?like=gardening')).sort(), ['Bo', 'Dee', 'Flo', 'Hal']);
  assert.deepEqual(names(await ana.get('/neighbors?like=gardening&q=flo')), ['Flo']);
  assert.match(main(await ana.get('/neighbors?q=%3Cb%3E')), /&lt;b&gt;/);
  assert.match((await ana.get('/neighbors?q=accordion')).body, /No cards match (?:"|&quot;)accordion(?:"|&quot;)[\s\S]*Ask the neighborhood/);
  assert.doesNotMatch(first.body, /\?like=cooking/, 'a button that would find nobody is not there');
});

test('a message goes through the site: no address, no words in the email, and one email until it is read', async () => {
  const s = site();
  const [rosa, walt, theo] = [await s.person('rosa@example.org'), await s.person('walt@example.org'), await s.person('theo@example.org')];
  const card = await rosa.share('Rosa', { ask: 'my tomatoes' });
  assert.match((await walt.get(`/neighbors/c/${card}?say=about`)).body, /Could I ask you about your tomatoes\?/);
  const nameless = await walt.post(`/neighbors/c/${card}`, { action: 'send', text: 'Hello there' });
  assert.match(nameless.body, /Add a first name[\s\S]*Hello there<\/textarea>/);
  const hello = await walt.post(`/neighbors/c/${card}`, { action: 'send', name: 'Walt', text: 'Hello there <b>Rosa</b>' });
  assert.equal(hello.to, '/neighbors/messages/1?did=sent');
  assert.doesNotMatch(main(await rosa.get('/neighbors')), /<h2>Walt/, 'a name for messages puts up no card');

  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].to, 'rosa@example.org');
  assert.match(s.sent[0].text, /\/neighbors\/messages\/1/);
  assert.doesNotMatch(JSON.stringify(s.sent[0]), /Walt|Hello there|walt@/);
  await walt.post('/neighbors/messages/1', { action: 'send', text: 'One more thing' });
  assert.equal(s.sent.length, 1, 'no second email before the first is read');
  assert.match((await rosa.get('/me')).body, /You have 2 new messages from neighbors/);
  assert.match(main(await rosa.get('/neighbors/messages')), /2 new/);
  const thread = main(await rosa.get('/neighbors/messages/1'));
  assert.match(thread, /Hello there &lt;b&gt;Rosa&lt;\/b&gt;[\s\S]*One more thing/);
  assert.doesNotMatch(thread, /walt@example/);
  assert.doesNotMatch((await rosa.get('/me')).body, /new messages/);
  await rosa.post('/neighbors/messages/1', { action: 'send', text: 'Hi Walt' });
  assert.equal(s.sent.at(-1)!.to, 'walt@example.org');
  await walt.get('/neighbors/messages/1');
  await walt.post(`/neighbors/c/${card}`, { action: 'send', text: 'Same conversation' });
  assert.equal(s.sent.length, 3);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_talks').first<{ n: number }>())!.n, 1);

  assert.equal((await theo.get('/neighbors/messages/1')).status, 404, "someone else's conversation isn't there");
  assert.equal((await theo.post('/neighbors/messages/1', { action: 'send', name: 'Theo', text: 'Me too' })).status, 404);
  assert.equal((await theo.get('/neighbors/messages/1/report')).status, 404);
});

test('a message with a phone number gets a reminder, and its writer decides', async () => {
  const s = site();
  const [rosa, walt] = [await s.person('rosa@example.org'), await s.person('walt@example.org')];
  const card = await rosa.share('Rosa');
  const fields = { name: 'Walt', text: 'Call me at 303-555-0142' };
  const asked = await walt.post(`/neighbors/c/${card}`, { ...fields, action: 'send' });
  assert.equal(asked.status, 422);
  assert.match(asked.body, /looks like a phone number[\s\S]*Send it anyway/);
  assert.equal((await walt.post(`/neighbors/c/${card}`, { ...fields, action: 'send-anyway' })).status, 303);
});

test('hiding a card from one person works both ways, and never says so', async () => {
  const s = site();
  const [rosa, gil, walt] = [await s.person('rosa@example.org'), await s.person('gil@example.org'), await s.person('walt@example.org')];
  const [r, g] = [await rosa.share('Rosa'), await gil.share('Gil')];
  await gil.post(`/neighbors/c/${r}`, { action: 'send', text: 'Hello' });
  await rosa.post('/neighbors/hands/new', { kind: 'offer', title: 'A stepladder', span: '7', action: 'post' });
  assert.match((await rosa.post(`/neighbors/c/${g}`, { action: 'hide' })).to, /did=hid$/);

  assert.doesNotMatch(main(await gil.get('/neighbors')), /Rosa/);
  assert.doesNotMatch(main(await gil.get('/neighbors/hands')), /stepladder/);
  assert.equal((await gil.get(`/neighbors/c/${r}`)).status, 404);
  const thread = main(await gil.get('/neighbors/messages/1'));
  assert.match(thread, /Rosa isn't taking messages right now/);
  assert.doesNotMatch(thread, /hidden (?:your|their|from)|<textarea/);
  assert.equal((await gil.post('/neighbors/messages/1', { action: 'send', text: 'Hey' })).status, 409);
  assert.match(main(await walt.get('/neighbors')), /Rosa/, 'everyone else still sees it');

  assert.match(main(await rosa.get(`/neighbors/c/${g}`)), /neither of you can write to the other[\s\S]*Take that back/);
  assert.equal((await rosa.post(`/neighbors/c/${g}`, { action: 'send', text: 'Hey' })).status, 409);
  assert.match(main(await rosa.get('/neighbors/messages')), /People you've hidden your card from[\s\S]*Gil/);
  await rosa.post('/neighbors/messages', { action: 'unhide', who: String(g) });
  assert.equal((await gil.post('/neighbors/messages/1', { action: 'send', text: 'Hey' })).status, 303);
});

test('Lend a hand: a post goes up, gets an answer, and comes down by itself', async () => {
  const s = site();
  const [june, walt] = [await s.person('june@example.org'), await s.person('walt@example.org')];
  const typed = { kind: 'ask', title: 'Clear my patio after a big snow', more: 'Cocoa provided.', span: '30' };
  assert.match((await june.post('/neighbors/hands/new', { ...typed, action: 'post' })).body, /Add a first name/);
  assert.match((await june.post('/neighbors/hands/new', { ...typed, action: 'preview' })).body, /How it will look[\s\S]*Clear my patio/);
  const up = await june.post('/neighbors/hands/new', { ...typed, name: 'June', action: 'post' });
  assert.equal(up.to, '/neighbors/hands?did=posted&days=30');
  assert.match((await june.get(up.to)).body, /Your post is up until [A-Z][a-z]{2} \d+\./);

  assert.match(main(await walt.get('/neighbors/hands')), /Could use a hand[\s\S]*Clear my patio[\s\S]*Offer to help/);
  const answer = await walt.post('/neighbors/hands/1', { action: 'send', name: 'Walt', text: 'Happy to.' });
  assert.equal(answer.status, 303);
  assert.match(main(await june.get('/neighbors/messages/1')), /About "Clear my patio after a big snow"/);
  assert.equal((await walt.post('/neighbors/hands/1', { action: 'down' })).status, 422, "it isn't theirs to take down");
  assert.match(main(await june.get('/neighbors/hands')), /Take it down/);

  await tidy(s.db, dueDate(day, 30, 'calendar'), new Date());
  assert.match(main(await walt.get('/neighbors/hands')), /Clear my patio/, 'its last day counts');
  await tidy(s.db, dueDate(day, 31, 'calendar'), new Date());
  assert.doesNotMatch(main(await walt.get('/neighbors/hands')), /Clear my patio/);
});

test('a post about something the association may fix points there first, and one person has only a few up', async () => {
  const s = site();
  const june = await s.person('june@example.org');
  await june.share('June');
  const gutter = { kind: 'ask', title: 'Clean out a gutter', span: '7' };
  const asked = await june.post('/neighbors/hands/new', { ...gutter, action: 'post' });
  assert.match(asked.body, /The association may look after that[\s\S]*Post it anyway/);
  assert.equal((await june.post('/neighbors/hands/new', { ...gutter, action: 'post-anyway' })).status, 303);
  assert.equal((await june.post('/neighbors/hands/new', { kind: 'offer', title: 'Eggs for sale', action: 'post' })).status, 422);
  for (let i = 1; i < MOST.posts; i++) assert.equal((await june.post('/neighbors/hands/new', { kind: 'offer', title: `Tool ${i}`, action: 'post' })).status, 303);
  assert.match((await june.post('/neighbors/hands/new', { kind: 'offer', title: 'One too many', action: 'post' })).body, /5 posts up already/);
});

test('one report hides one line until someone has looked, and nobody learns who sent it', async () => {
  const s = site();
  const [gil, june, walt] = [await s.person('gil@example.org'), await s.person('june@example.org'), await s.person('walt@example.org')];
  const card = await gil.share('Gil', { ask: 'old trucks', likes: ['Dogs'], own: "June's terrible piano" });
  await walt.share('Walt', { own: "june's terrible piano" });
  const form = main(await june.get(`/neighbors/c/${card}/report`));
  assert.match(form, /The whole card[\s\S]*Ask me about[\s\S]*Dogs[\s\S]*June&#39;s terrible piano/);
  assert.equal((await june.post(`/neighbors/c/${card}/report`, { part: "likes:June's terrible piano", why: '1' })).to, '/neighbors?did=reported-line');
  assert.match((await june.post(`/neighbors/c/${card}/report`, { part: "likes:June's terrible piano", why: '1' })).to, /did=line-gone$/, 'a second press leaves the rest of the card alone');

  const seen = main(await walt.get(`/neighbors/c/${card}`));
  assert.match(seen, /old trucks/);
  assert.doesNotMatch(seen, /piano/);
  const own = main(await gil.get('/neighbors/card'));
  assert.match(own, /hidden from everyone while someone checks a report about it/);
  assert.doesNotMatch(own, /june@|June[^&]/);

  assert.equal(await casesWaiting(s.db), 1);
  const desk = await s.desk();
  assert.match(desk.body, /On Gil&#39;s card, under Enjoys|On Gil's card, under Enjoys/);
  assert.match(desk.body, /It&#39;s about another neighbor/);
  assert.doesNotMatch(desk.body, new RegExp(`june@example|${june.id}`));
  assert.match((await s.desk('/desk')).body, /Neighbors reported 1 thing/);

  await s.desk(undefined, { report: '1', action: 'back' });
  assert.match(main(await walt.get(`/neighbors/c/${card}`)), /piano/);
  assert.equal((await june.post(`/neighbors/c/${card}/report`, { part: "likes:June's terrible piano", why: '1' })).to, '/neighbors?did=reported', 'put back once, it stays up while someone looks again');
  assert.match(main(await walt.get(`/neighbors/c/${card}`)), /piano/);

  const mail = s.sent.length;
  await s.desk(undefined, { report: '2', action: 'ban' });
  for (const who of [june, gil]) assert.doesNotMatch(main(await who.get('/neighbors')).replace(/<section class="callout"[\s\S]*?<\/section>/, ''), /piano/, 'it is off every card');
  assert.match(main(await gil.get('/neighbors')), /came off your card after someone checked[\s\S]*It&#39;s about another neighbor/);
  assert.deepEqual(s.sent.slice(mail).map((m) => m.to).sort(), ['gil@example.org', 'walt@example.org']);
  assert.doesNotMatch(JSON.stringify(s.sent.slice(mail)), /piano|June/);
  assert.equal((await gil.post('/neighbors/card', { name: 'Gil', own: "June's terrible piano", action: 'share' })).status, 422, 'and it can’t come back');
  await gil.post('/neighbors/card', { action: 'read' });
  assert.doesNotMatch(main(await gil.get('/neighbors')), /piano/);
});

test('a reported card, post or conversation can come down, and a person can be stopped and let back', async () => {
  const s = site();
  const [gil, june, walt] = [await s.person('gil@example.org'), await s.person('june@example.org'), await s.person('walt@example.org')];
  const card = await gil.share('Gil', { ask: 'old trucks' });
  await june.share('June');
  await gil.post('/neighbors/hands/new', { kind: 'offer', title: 'Opinions about June', action: 'post' });
  assert.equal((await june.post('/neighbors/hands/1/report', { why: '1' })).to, '/neighbors/hands?did=reported-post');
  assert.doesNotMatch(main(await walt.get('/neighbors/hands')), /Opinions/);
  assert.match(main(await gil.get('/neighbors/hands')), /Opinions/, 'its owner still has it');
  await june.post(`/neighbors/c/${card}/report`, { part: 'card', why: '0' });
  assert.doesNotMatch(main(await walt.get('/neighbors')), /Gil/);
  assert.match(main(await gil.get('/neighbors')), /Your card is hidden for now/);

  await s.desk(undefined, { report: '1', action: 'off' });
  await s.desk(undefined, { report: '2', action: 'off' });
  assert.doesNotMatch(main(await gil.get('/neighbors/hands')), /Opinions/);
  const told = main(await gil.get('/neighbors'));
  assert.match(told, /Your post “Opinions about June” came down[\s\S]*Your card came down/);
  await gil.share('Gil');
  assert.match(main(await walt.get('/neighbors')), /Gil/, 'they can share again');

  const again = (await s.db.prepare('SELECT id FROM neighbor_cards WHERE person_id = ?').bind(june.id).first<{ id: number }>())!.id;
  await gil.post(`/neighbors/c/${again}`, { action: 'send', text: 'You again' });
  const sent = s.sent.length;
  assert.equal((await june.post('/neighbors/messages/1/report', { why: '0' })).to, '/neighbors/messages?did=reported-talk');
  assert.doesNotMatch(main(await gil.get('/neighbors/messages/1')), /reported|hidden (?:your|their|from)/);
  assert.match((await s.desk()).body, /A conversation with Gil[\s\S]*You again/);
  await s.desk(undefined, { report: '3', action: 'stop' });
  assert.doesNotMatch(main(await walt.get('/neighbors')), /Gil/);
  assert.equal((await gil.post('/neighbors/card', { name: 'Gil', action: 'share' })).status, 403);
  assert.equal((await gil.get('/neighbors/hands/new')).to, '/neighbors/hands');
  assert.equal((await gil.post('/neighbors/messages/1', { action: 'send', text: 'Hey' })).status, 409);
  await s.desk(undefined, { report: '3', action: 'off' });
  assert.equal(s.sent.length, sent, 'an email about a conversation would say who reported it');
  assert.match(main(await june.get('/neighbors/messages/1')), /isn't taking messages right now/);
  assert.match((await s.desk()).body, /People who can't share or write for now[\s\S]*Gil/);
  await s.desk(undefined, { person: gil.id, action: 'let-back' });
  assert.match(main(await walt.get('/neighbors')), /Gil/);

  const log = await s.db.prepare("SELECT group_concat(action || ' ' || target, '|') AS all_of FROM audit_log").first<{ all_of: string }>();
  assert.match(log!.all_of, /neighbors:off report 1\|neighbors:off report 2\|neighbors:stop/);
  assert.doesNotMatch(log!.all_of, /Opinions|again/);
});

test("whoever checks reports can't settle one about themselves", async () => {
  const s = site();
  const [me, june] = [await s.person(checker.who), await s.person('june@example.org')];
  const card = await me.share('Chris', { ask: 'nothing' });
  await june.post(`/neighbors/c/${card}/report`, { part: 'ask:nothing', why: '0' });
  assert.match((await s.desk()).body, /This one is about you/);
  assert.equal((await s.desk(undefined, { report: '1', action: 'back' })).status, 403);
  assert.equal(await casesWaiting(s.db), 1);
});

test('when both people report a conversation, it is about both of them', async () => {
  for (const about of ['checker', 'others']) {
    const s = site();
    const [gil, june] = [await s.person('gil@example.org'), await s.person(about === 'checker' ? checker.who : 'june@example.org')];
    const card = await gil.share('Gil');
    await june.share('June');
    await june.post(`/neighbors/c/${card}`, { action: 'send', text: 'Hello Gil' });
    // The first report is about Gil, and the second about June.
    await june.post('/neighbors/messages/1/report', { why: '0' });
    await gil.post('/neighbors/messages/1/report', { why: '0' });
    const desk = (await s.desk()).body;
    assert.equal(await casesWaiting(s.db), 1);
    assert.match(desk, /A conversation with Gil and June/);
    if (about === 'checker') {
      assert.match(desk, /This one is about you/);
      for (const action of ['off', 'back', 'stop', 'stop-other']) assert.equal((await s.desk(undefined, { report: '1', action })).status, 403, action);
      continue;
    }
    assert.match(desk, /value="stop">Stop Gil[\s\S]*value="stop-other">Stop June/);
    await s.desk(undefined, { report: '1', action: 'stop-other' });
    assert.match((await s.desk()).body, /value="stop">Stop Gil(?![\s\S]*Stop June)[\s\S]*for now[\s\S]*June/);
    await s.desk(undefined, { report: '1', action: 'back' });
    assert.equal(await casesWaiting(s.db), 0, 'both reports are settled');
  }
});

test('the first decision about a report is the one that counts', async () => {
  const s = site();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  const card = await gil.share('Gil', { ask: 'old trucks', own: 'loud engines' });
  await june.post(`/neighbors/c/${card}/report`, { part: 'ask:old trucks', why: '0' });
  await june.post(`/neighbors/c/${card}/report`, { part: 'likes:loud engines', why: '0' });
  // Two people have the page open, with the same two things on it.
  const [ask, word] = await openCases(s.db);
  const [one, two] = [{ actor: 'one@example.org', at: '2026-12-25T18:00:00Z' }, { actor: 'two@example.org', at: '2026-12-25T18:00:00Z' }];
  assert.deepEqual(await settle(s.db, ask, 'back', one), []);
  assert.deepEqual(await settle(s.db, word, 'back', one), []);
  assert.equal(await settle(s.db, ask, 'off', two), null);
  assert.equal(await settle(s.db, word, 'ban', two), null);
  const mine = main(await gil.get('/neighbors/card'));
  assert.match(mine, /value="old trucks"[\s\S]*value="loud engines" checked/);
  assert.doesNotMatch(main(await gil.get('/neighbors')), /came off your card/);
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM neighbor_words WHERE state = 'blocked'").first<{ n: number }>())!.n, 0);
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE actor = 'two@example.org'").first<{ n: number }>())!.n, 0);
});

test('two decisions about one card at the same moment both hold, and so does what its owner just changed', async () => {
  const s = site();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  const card = await gil.share('Gil', { likes: ['Dogs', 'Books', 'Trails'] });
  await june.post(`/neighbors/c/${card}/report`, { part: 'likes:Dogs', why: '0' });
  await june.post(`/neighbors/c/${card}/report`, { part: 'likes:Books', why: '0' });
  // The card changes after both have read it and before either saves.
  const slow = { ...s.db, batch: async (work: Parameters<typeof s.db.batch>[0]) => {
    await new Promise((r) => setTimeout(r, 5));
    await s.db.prepare("UPDATE neighbor_cards SET likes = json_insert(likes, '$[#]', 'chess') WHERE likes NOT LIKE '%chess%'").run();
    return s.db.batch(work);
  } } as typeof s.db;
  const by = { actor: 'one@example.org', at: '2026-12-25T18:00:00Z' };
  await Promise.all((await openCases(s.db)).map((c) => settle(slow, c, 'off', by)));
  assert.equal((await s.db.prepare('SELECT likes FROM neighbor_cards WHERE id = ?').bind(card).first<{ likes: string }>())!.likes, '["Trails","chess"]');
});

test("limits hold when several things are sent at the same moment", async () => {
  const s = site();
  const now = new Date();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  const many = <T>(n: number, one: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => one(i)));
  const count = async (table: string) => (await s.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

  const posts = await many(MOST.posts + 2, (i) => addPost(s.db, gil.id, { kind: 'ask', title: `Post ${i}`, more: '' }, day, day, now));
  assert.equal(posts.filter(Boolean).length, MOST.posts);
  assert.equal(await count('neighbor_posts'), MOST.posts);

  const sent = await many(MOST.messages + 2, (i) => writeTo(s.db, gil.id, june.id, '', `Hello ${i}`, now));
  assert.equal(sent.filter(Boolean).length, MOST.messages);
  assert.equal(sent.filter((m) => m?.tell).length, 1);
  const others = await many(MOST.talks + 2, (i) => s.person(`p${i}@example.org`));
  const started = await Promise.all(others.map((p) => writeTo(s.db, june.id, p.id, '', 'Hello', now)));
  assert.equal(started.filter(Boolean).length, MOST.talks);
  assert.equal(await count('neighbor_talks'), MOST.talks + 1, 'a message that is not sent starts nothing');

  const about = { person: gil.id, name: 'Gil' } as Parameters<typeof report>[2]['about'];
  const took = await many(MOST.reports + 2, (i) => report(s.db, june.id, { kind: 'line', ref: 1, field: 'likes', text: `Word ${i}`, why: 'Something else', about }, now));
  assert.deepEqual([took.filter((r) => r.took).length, took.filter((r) => r.hidden).length, took.filter((r) => r.first).length], [MOST.reports, MOST.hides, 1]);
});

test('taking a line down takes it in any capitals, and leaves new words alone', async () => {
  const s = site();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  const card = await gil.share('Gil', { ask: 'old trucks', pets: 'a goat' });
  await june.post(`/neighbors/c/${card}/report`, { part: 'ask:old trucks', why: '0' });
  await june.post(`/neighbors/c/${card}/report`, { part: 'pets:a goat', why: '0' });
  await gil.share('Gil', { ask: 'Old Trucks', pets: 'a goat named Pickles' });
  await s.desk(undefined, { report: '1', action: 'off' });
  await s.desk(undefined, { report: '2', action: 'off' });
  assert.deepEqual({ ...(await s.db.prepare('SELECT ask, pets FROM neighbor_cards WHERE id = ?').bind(card).first()) }, { ask: '', pets: 'a goat named Pickles' });
});

test("a word that isn't allowed is gone from the app's own list too, and the audit log doesn't repeat it", async () => {
  const s = site();
  const gil = await s.person('gil@example.org');
  await gil.share('Gil', { likes: ['Dogs', 'Books'], own: 'big dogs, small gardens' });
  await s.desk(undefined, { action: 'block', word: 'dogs' });
  assert.equal((await s.db.prepare('SELECT likes FROM neighbor_cards').first<{ likes: string }>())!.likes, '["Books"]', 'and from any longer line with it');
  assert.doesNotMatch(main(await gil.get('/neighbors/card')), /value="Dogs"/);
  assert.match(main(await gil.get('/neighbors/card')), /value="Books" checked/);
  assert.equal((await gil.post('/neighbors/card', { name: 'Gil', ...lines(), likes: ['Dogs'], action: 'share' })).status, 422);
  await s.desk(undefined, { action: 'allow', word: 'dogs' });
  assert.match(main(await gil.get('/neighbors/card')), /value="Dogs"/);
  const { results } = await s.db.prepare("SELECT action || ' ' || target AS line FROM audit_log WHERE action LIKE 'neighbors:word%' ORDER BY id").all<{ line: string }>();
  assert.deepEqual(results.map((r) => r.line), ['neighbors:word-blocked word 1', 'neighbors:word-allowed word 1']);
});

test('a card goes a year after its owner has no home here, however long ago they last changed it', async () => {
  const s = site();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  await gil.share('Gil');
  await june.share('June');
  await s.db.prepare("UPDATE neighbor_cards SET updated_at = '2020-01-01T00:00:00Z'").run();
  const later = (days: number) => tidy(s.db, day, new Date(Date.now() + days * 86_400_000));
  const left = async () => (await s.db.prepare('SELECT name FROM neighbor_cards ORDER BY id').all<{ name: string }>()).results.map((r) => r.name);
  const home = (await s.db.prepare('SELECT * FROM memberships WHERE person_id = ?').bind(gil.id).first<{ home_id: string }>())!.home_id;
  const unlink = () => s.db.prepare('DELETE FROM memberships WHERE person_id = ?').bind(gil.id).run();
  await unlink();
  await later(0);
  await later(364);
  assert.deepEqual(await left(), ['Gil', 'June']);
  // Linked again, and the year starts over the next time.
  await s.db.prepare("INSERT INTO memberships (person_id, home_id, role, verified_at) VALUES (?, ?, 'owner', '2026-12-01T00:00:00Z')").bind(gil.id, home).run();
  await later(366);
  await unlink();
  await later(367);
  await later(700);
  assert.deepEqual(await left(), ['Gil', 'June']);
  await later(733);
  assert.deepEqual(await left(), ['June']);
});

test('every message in a long conversation can be read', async () => {
  const s = site();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  await gil.post(`/neighbors/c/${await june.share('June')}`, { action: 'send', name: 'Gil', text: 'Message 1.' });
  for (let i = 2; i <= TALK_PAGE + 1; i++) await s.db.prepare("INSERT INTO neighbor_messages (talk_id, from_id, about, body, at) VALUES (1, ?, '', ?, '2026-12-25T18:00:00Z')").bind(gil.id, `Message ${i}.`).run();
  const newest = main(await june.get('/neighbors/messages/1'));
  assert.doesNotMatch(newest, /Message 1\.|Newest messages/);
  const earlier = newest.match(/href="(\/neighbors\/messages\/1\?before=\d+)">Earlier messages/)![1];
  const first = main(await june.get(earlier));
  assert.match(first, /Message 1\.[\s\S]*Newest messages/);
  assert.doesNotMatch(first, /Message 2\.|Earlier messages/);
});

test('one person can only report so much in a day, and past the first few nothing is hidden', async () => {
  const s = site();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  const likes = ['Dogs', 'Books', 'Trails', 'Gardening', 'Cooking', 'Bikes'];
  const card = await gil.share('Gil', { ask: 'one', likes });
  const went: string[] = [];
  for (let i = 0; i < MOST.reports + 1; i++) went.push((await june.post(`/neighbors/c/${card}/report`, { part: `likes:${likes[Math.min(i, 5)]}`, why: '0' })).to.split('=')[1]);
  assert.deepEqual(went.slice(0, 5), Array(5).fill('reported-line'));
  assert.equal(await casesWaiting(s.db), 6, 'one that stays up is one case, however often it is reported');
  assert.equal(went[5], 'reported');
});

test('deleting a card takes everything off the site, for the other person too, but not an open report', async () => {
  const s = site();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  const card = await gil.share('Gil', { ask: 'old trucks' });
  const hers = await june.share('June');
  await gil.post('/neighbors/hands/new', { kind: 'offer', title: 'Truck advice', action: 'post' });
  await gil.post(`/neighbors/c/${hers}`, { action: 'send', text: 'Hello June' });
  await june.post(`/neighbors/c/${card}/report`, { part: 'ask:old trucks', why: '0' });
  assert.match((await gil.get('/neighbors/card/delete')).body, /your messages with neighbors, for them too/);
  assert.equal((await gil.post('/neighbors/card/delete', {})).to, '/neighbors?did=deleted');
  for (const table of ['neighbor_posts', 'neighbor_talks', 'neighbor_messages']) assert.equal((await s.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n, 0, table);
  assert.doesNotMatch(main(await june.get('/neighbors/messages')), /Hello June/);
  assert.match((await s.desk()).body, /Old trucks/, 'the open report keeps its copy');
  await s.desk(undefined, { report: '1', action: 'off' });
  const quiet = new Date(Date.now() + 91 * 86_400_000);
  await tidy(s.db, day, quiet);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_reports').first<{ n: number }>())!.n, 0, 'and goes a while after it is settled');
});

test('the person who checks reports hears about the first one, and a volunteer role opens nothing else', async () => {
  const s = site();
  await s.db.prepare("INSERT INTO staff_roles (id, name, access) VALUES ('friend', 'Volunteer', '{\"neighbors\":\"change\"}')").run();
  await s.db.prepare("INSERT INTO staff_accounts (email, role, notices, added_at, added_by) VALUES ('friend@example.org', 'friend', 1, 'x', 'x'), ('board@example.org', 'board', 1, 'x', 'x')").run();
  const [gil, june] = [await s.person('gil@example.org'), await s.person('june@example.org')];
  const card = await gil.share('Gil', { ask: 'old trucks', pets: 'a goat' });
  assert.match((await s.desk()).body, /Nothing to check/);
  assert.doesNotMatch((await s.desk()).body, /Nobody gets an email/);
  await june.post(`/neighbors/c/${card}/report`, { part: 'ask:old trucks', why: '0' });
  await june.post(`/neighbors/c/${card}/report`, { part: 'pets:a goat', why: '0' });
  assert.deepEqual(s.sent.map((m) => m.to), ['friend@example.org'], 'one email, and none to a role that leaves this closed');
  assert.doesNotMatch(JSON.stringify(s.sent), /trucks|Gil/);

  const other = site({ NOTICES: '' });
  assert.match((await other.desk()).body, /Nobody gets an email when something is reported/);
});

test('emails about neighbors stop at the hourly limit, and a failed one changes nothing', async () => {
  const s = site({ NOTICE_HOURLY_LIMIT: '1' });
  const [rosa, walt, theo] = [await s.person('rosa@example.org'), await s.person('walt@example.org'), await s.person('theo@example.org')];
  const card = await rosa.share('Rosa');
  await walt.post(`/neighbors/c/${card}`, { action: 'send', name: 'Walt', text: 'Hello' });
  await theo.post(`/neighbors/c/${card}`, { action: 'send', name: 'Theo', text: 'Hello' });
  assert.equal(s.sent.length, 1);
  // Two at the same moment: the first takes the hour's only place before it's on its way.
  const busy = site({ NOTICE_HOURLY_LIMIT: '1' });
  const [ann, bea, cal] = [await busy.person('ann@example.org'), await busy.person('bea@example.org'), await busy.person('cal@example.org')];
  const hers = await ann.share('Ann');
  const his = await cal.share('Cal');
  await Promise.all([bea.post(`/neighbors/c/${hers}`, { action: 'send', name: 'Bea', text: 'Hello' }), ann.post(`/neighbors/c/${his}`, { action: 'send', text: 'Hello' })]);
  assert.equal(busy.sent.length, 1);
  const broken = site({ EMAIL: { send: async () => { throw Object.assign(new Error('no'), { code: 'E_RECIPIENT_PLAN_RESTRICTED' }); } } } as never);
  const [a, b] = [await broken.person('a@example.org'), await broken.person('b@example.org')];
  const id = await a.share('Ana');
  assert.equal((await b.post(`/neighbors/c/${id}`, { action: 'send', name: 'Bo', text: 'Hello' })).status, 303);
  assert.deepEqual({ ...(await broken.db.prepare('SELECT ok, error FROM neighbor_mail').first()) }, { ok: 0, error: 'E_RECIPIENT_PLAN_RESTRICTED' });
});

test('the quilts are one picture with a square for each pattern and set of colors', async () => {
  const s = site();
  const res = await s.ask(QUILT_PATH, '');
  assert.equal(res.headers.get('content-type'), 'image/svg+xml; charset=utf-8');
  assert.equal(res.body, quiltPicture(pack));
  assert.equal(res.body.match(/<g transform="translate\(\d+ \d+\)"><path d="M0 0H240/g)!.length, QUILTS.length * 4);
  assert.doesNotMatch(res.body, /NaN|undefined/);
  const colors = { name: 'Plum', main: '#123456', center: '#ffffff', accent: '#00aa00', ground: '#eeeeee' };
  assert.match(quiltPicture({ ...pack, community: { ...pack.community, neighbors: { quilts: Array(4).fill(colors) } } }), /#123456/);
});
