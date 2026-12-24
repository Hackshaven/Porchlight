import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCOUNTS, loadSamples } from '../demo/samples.ts';
import { handle, type Env } from '../src/index.ts';
import { accessWords, areaOf, AREA_IDS, AREAS, atPath, EVERYTHING, mayOpenDesk, openLinks, readAccess, ROLE_AREAS, type Access, type Area, type DeskUser } from '../src/roles.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const MANAGER = pack.community.contacts.manager!.email!;
const PRIYA = 'priya.shah@example.org';
const ELLIS = 'ellis.grant@example.org';

/** The desk's pages, from the list the Screenshots script goes through. A page added there is checked here too. */
const LISTED = [...new Set([...readFileSync(new URL('../scripts/screenshots.ts', import.meta.url), 'utf8').matchAll(/path: '(\/desk[^']*)'/g)].map((m) => m[1]))];
const PAGES = [
  ...LISTED, '/desk?show=closed', '/desk/board/projects.csv', '/desk/board/calendar.csv', '/desk/board/calendar.ics', '/desk/board/calendar/links', '/desk/board/contracts.csv', '/desk/map/map.json', '/desk/map/added.json',
  '/desk/forms/rsvp/potluck-on-the-green.csv', '/desk/people/p_sample-jordan', '/desk/accounts/roles/new',
];

type Db = ReturnType<typeof testDatabase>;

async function site(extra: Partial<Env> = {}, samples = false) {
  const sent: Array<{ to: string; subject: string }> = [];
  const db = testDatabase();
  if (samples) {
    db.exec('CREATE TABLE demo_links (request_id TEXT PRIMARY KEY, token TEXT NOT NULL)');
    await loadSamples(db, pack, BOARD, MANAGER);
  }
  const env: Env = {
    DB: db,
    ASSETS: { fetch: async () => new Response('no', { status: 404 }) },
    EMAIL: { send: async (m) => (sent.push(m), {}) },
    EMAIL_FROM: 'app@example.org',
    NOTICES: 'staff',
    STAFF_EMAILS: BOARD,
    CALENDAR_FEEDS: 'on',
    AGENT_HOST: 'agents.example.org',
    AGENT_ACCESS_AUD: 'made-up',
    WEATHER_ALERTS: (async () => Response.json({ features: [] })) as Env['WEATHER_ALERTS'],
    ...extra,
  };
  /** A browser signed in as someone. */
  const as = (email: string) => {
    const mine = { ...env, DEV_STAFF_EMAIL: email };
    const get = (path: string) => handle(new Request(origin + path), mine, pack);
    const post = (path: string, fields: Record<string, string>) =>
      handle(new Request(origin + path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), mine, pack);
    return { get, post, text: async (path: string) => (await get(path)).text() };
  };
  return { env, db, sent, as };
}

const idOf = async (db: Db, email: string) => (await db.prepare('SELECT id FROM staff_accounts WHERE email = ?').bind(email).first<{ id: number }>())!.id;
/** Gives someone a role that opens just this, and signs them in. */
async function withAccess(s: Awaited<ReturnType<typeof site>>, access: Partial<Access>, email = 'someone@example.org') {
  s.db.exec(`INSERT OR REPLACE INTO staff_roles (id, name, access) VALUES ('test', 'Test', '${JSON.stringify(access)}'); INSERT OR IGNORE INTO staff_accounts (email, role, added_at, added_by) VALUES ('${email}', 'test', '2026-12-01T00:00:00Z', '${BOARD}')`);
  return s.as(email);
}
const add = (s: Awaited<ReturnType<typeof site>>, email: string, role: string, more: Record<string, string> = {}) => s.as(BOARD).post('/desk/accounts/new', { email, role, ...more });
const deskLinks = (html: string) => [...html.matchAll(/(?:href|action)="(\/desk[^"#]*)/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/\?.*$/, ''));

afterEach(() => mock.restoreAll());

// ---- What a role opens

test('every page of the desk belongs to an area, and an address that belongs to none is closed', () => {
  assert.ok(LISTED.length > 60, 'the list was found');
  for (const path of PAGES) assert.ok(areaOf(path.replace(/\?.*$/, '')), path);
  for (const path of ['/desk/new-page', '/desk/board/new-page', '/desk/boardroom', '/desk/r/nothing', '/desk/constructor', '/desk/board/constructor', '/desk/__proto__', '/elsewhere']) {
    assert.equal(areaOf(path), null, path);
    const almost: DeskUser = { who: 'x', canAct: true, access: { ...EVERYTHING, forms: 'none' } };
    assert.equal(mayOpenDesk(almost, path), false, path);
    assert.equal(atPath(almost, path).canAct, false, path);
    assert.equal(mayOpenDesk({ who: 'x', canAct: true }, path), true, `${path} for someone who opens everything`);
  }
});

test('a role opens its own part of the desk and no other, and no page leads to a closed one', async () => {
  const s = await site({}, true);
  // Money is part of the board room, so its role has both.
  const roles: Array<[Area, Partial<Access>]> = [...ROLE_AREAS.filter((a) => a !== 'private').map((a): [Area, Partial<Access>] => [a, a === 'money' ? { board: 'change', money: 'change' } : { [a]: 'change' }]), ['people', { people: 'look', news: 'look' }]];
  for (const [, access] of roles) {
    const me = await withAccess(s, access);
    const user: DeskUser = { who: 'x', canAct: true, access: readAccess('test', JSON.stringify(access)) };
    const name = JSON.stringify(access);
    for (const path of PAGES) {
      const bare = path.replace(/\?.*$/, '');
      if (bare === '/desk') continue;
      const res = await me.get(path);
      const area = areaOf(bare)!;
      if (!access[area]) {
        // An application leads to its review, and its page stays closed.
        if (area === 'requests' && access.reviews && res.status === 303) assert.match(res.headers.get('location')!, /^\/desk\/reviews\//, `${name} ${path}`);
        else assert.equal(res.status, 403, `${name} ${path}`);
        assert.equal((await me.post(bare, { action: 'x' })).status, 403, `${name} POST ${path}`);
        continue;
      }
      // Requests sent to only the board aren't there for these roles, and an inbox is its owner's alone.
      assert.equal(res.status, ['/desk/r/C-0002', '/desk/board/inbox/2'].includes(bare) ? 404 : 200, `${name} ${path}`);
      if (!res.headers.get('content-type')!.startsWith('text/html')) continue;
      const html = await res.text();
      for (const link of deskLinks(html)) assert.ok(link === '/desk/sign-out' || mayOpenDesk(user, link), `${name} ${path} leads to ${link}`);
      if (access[area] === 'look') {
        assert.doesNotMatch(html, /<form[^>]*method="post"/, `${name} ${path} has a form`);
        assert.equal((await me.post(bare, { action: 'x' })).status, 403, `${name} POST ${path}`);
      }
    }
  }
});

test('the front of the desk goes to the one part someone opens, or lists them', async () => {
  const s = await site({}, true);
  assert.equal((await s.as(ELLIS).get('/desk')).headers.get('location'), '/desk/reviews');
  const two = await (await withAccess(s, { forms: 'look', news: 'change' })).text('/desk');
  assert.match(two, /What you can open/);
  assert.deepEqual(deskLinks(two).filter((l) => l !== '/desk/sign-out' && l !== '/desk'), ['/desk/forms', '/desk/news']);
  const look = await s.as('lee.novak@example.org').get('/desk');
  assert.equal(look.status, 200);
  assert.match(await s.as('lee.novak@example.org').text('/desk/accounts'), /Your sign-in doesn&#39;t open this page|Your sign-in doesn't open this page/);
  assert.equal((await s.as('nobody@example.org').get('/desk')).status, 403);
});

test("a request sent to only the board shows nowhere to a role that leaves those out", async () => {
  const s = await site({}, true);
  const { title } = (await s.db.prepare("SELECT title FROM requests WHERE id = 'C-0002'").first<{ title: string }>())!;
  await s.db.prepare("UPDATE requests SET opened_by = 'p_sample-jordan' WHERE id = 'C-0002'").run();
  // Everything else, so any page that shows it by mistake is caught.
  const { private: _, accounts: __, ...rest } = EVERYTHING;
  const me = await withAccess(s, rest);
  const board = s.as(PRIYA);
  let seen = 0;
  for (const path of [...PAGES, '/desk/r/C-0002', '/desk/board/meeting/D-2', '/desk/map/list'].filter((p) => !p.startsWith('/desk/accounts'))) {
    const [mine, theirs] = [await (await me.get(path)).text(), await (await board.get(path)).text()];
    assert.doesNotMatch(mine, /C-0002/, path);
    assert.ok(!mine.includes(title), path);
    if (theirs.includes('C-0002')) seen++;
  }
  assert.ok(seen >= 4, `the board sees it on ${seen} pages`);
  for (const action of ['share', 'reply', 'note']) assert.equal((await me.post('/desk/r/C-0002', { action, text: 'Hello' })).status, 404, action);
});

test('money stays out of the board room for a role without it', async () => {
  const s = await site({}, true);
  const home = await (await withAccess(s, { board: 'look' })).text('/desk/board');
  const whole = await s.as(PRIYA).text('/desk/board');
  assert.match(whole, /contract/i);
  assert.match(whole, /href="\/desk\/board\/money"/);
  // The calendar has its own dates about money, which stay.
  assert.doesNotMatch(home, /contract|reserve fund|board\/(money|reports|contracts)/i);
});

test('someone who works on reviews gets an application with its files, and no other request', async () => {
  const s = await site({}, true);
  const ellis = s.as(ELLIS);
  assert.equal((await ellis.get('/desk/r/A-0001')).headers.get('location'), '/desk/reviews/A-0001');
  assert.equal((await ellis.get('/desk/r/M-0002')).status, 403);
  s.db.exec("INSERT INTO request_files (id, request_id, added_by, kind, content_type, bytes, sha256, created_at) VALUES ('f_1234567890abcdef', 'A-0001', 'requester', 'pdf', 'application/pdf', 4, 'x', '2026-12-01T00:00:00Z'), ('f_1234567890abcdee', 'M-0002', 'requester', 'pdf', 'application/pdf', 4, 'x', '2026-12-01T00:00:00Z')");
  s.env.FILES = { get: async () => ({ body: new Response('%PDF').body!, size: 4 }), put: async () => undefined, delete: async () => undefined } as unknown as Env['FILES'];
  assert.equal((await s.as(ELLIS).get('/desk/r/A-0001/f/f_1234567890abcdef')).status, 200);
  assert.equal((await s.as(ELLIS).get('/desk/r/M-0002/f/f_1234567890abcdee')).status, 404);
});

test('what a role opens reads as a sentence, and what is written wrong is closed', () => {
  assert.equal(accessWords(readAccess('admin', '{}')), 'Everything.');
  assert.equal(accessWords(readAccess('x', '{"requests":"change"}')), 'Requests.');
  assert.equal(accessWords(readAccess('x', '{"requests":"change","forms":"look"}')), 'Requests. Can look at Forms.');
  assert.equal(accessWords(readAccess('x', '{}')), 'Nothing.');
  for (const bad of ['', 'null', '[]', '{"requests":"all"}', '{"accounts":"change"}', '{"money":"change"}', '{"private":"change"}']) {
    assert.ok(AREA_IDS.every((a) => readAccess('x', bad)[a] === 'none'), bad);
  }
});

test('a link to a closed page becomes plain words, and a button goes', () => {
  const user: DeskUser = { who: 'x', canAct: true, access: readAccess('x', '{"requests":"change"}') };
  assert.equal(openLinks('<p>See <a href="/desk/board/projects/G-1#x">the <b>gate</b></a>. <a class="btn" href="/desk/news">News</a><a href="/desk/r/M-0001">M-0001</a><a href="/desk/sign-out">Out</a><a href="/faq">FAQ</a></p>', user),
    '<p>See the <b>gate</b>. <a href="/desk/r/M-0001">M-0001</a><a href="/desk/sign-out">Out</a><a href="/faq">FAQ</a></p>');
});

// ---- The page

test('an administrator adds someone, changes their role and takes their access away', async () => {
  const s = await site();
  const [board, ellis] = [s.as(BOARD), s.as(ELLIS)];
  assert.equal((await ellis.get('/desk')).status, 403);
  const added = await add(s, ' Ellis.Grant@Example.org ', 'review', { name: 'Ellis Grant' });
  const here = added.headers.get('location')!.replace(/\?.*/, '');
  assert.match(added.headers.get('location')!, /^\/desk\/accounts\/\d+\?did=added$/);
  assert.equal((await ellis.get('/desk/reviews')).status, 200);
  assert.equal((await ellis.get('/desk/forms')).status, 403);

  const page = await board.text(here);
  assert.match(page, /One more step/);
  assert.match(page, /add <strong>ellis\.grant@example\.org<\/strong>/);
  assert.match(page, /mailto:ellis\.grant@example\.org\?subject=/);
  assert.match(page, new RegExp(`${origin}/desk`));
  assert.match(page, /Last here/);

  assert.equal((await board.post(here, { action: 'save', seen: '1', name: 'Ellis Grant', role: 'look' })).headers.get('location'), `${here}?did=saved`);
  assert.equal((await ellis.get('/desk/forms')).status, 200, 'it counts from the next click');
  assert.equal((await ellis.post('/desk/forms/new', { title: 'x' })).status, 403);
  const stale = await board.post(here, { action: 'save', seen: '1', name: 'Ellis', role: 'board' });
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /nothing was saved/);

  assert.equal((await board.post(here, { action: 'end' })).headers.get('location'), `${here}?did=ended`);
  assert.equal((await ellis.get('/desk')).status, 403);
  assert.match(await board.text('/desk/accounts'), /No longer have access \(1\)/);
  assert.equal((await board.post(here, { action: 'end' })).status, 409, 'a second press changes nothing');

  const again = await board.text(`/desk/accounts/new?again=${here.split('/').pop()}`);
  assert.match(again, /value="ellis\.grant@example\.org"/);
  assert.equal((await add(s, ELLIS, 'review')).headers.get('location'), `${here}?did=added`, 'the same line comes back');
  assert.equal((await add(s, ELLIS, 'board')).headers.get('location'), `${here}?did=already`, 'adding twice changes no role');
  assert.equal((await ellis.get('/desk/board')).status, 403);
  const log = (await s.db.prepare("SELECT actor, action, target FROM audit_log WHERE action LIKE 'access:%' ORDER BY id").all<Record<string, string>>()).results.map((r) => `${r.actor} ${r.action} ${r.target}`);
  assert.deepEqual(log, [`${BOARD} access:add ${ELLIS}: Review committee`, `${BOARD} access:change ${ELLIS}: now Look only`, `${BOARD} access:end ${ELLIS}`, `${BOARD} access:add ${ELLIS}: Review committee`]);
});

test('what is missing or wrong comes back with the form', async () => {
  const s = await site();
  for (const [fields, says] of [
    [{ email: 'not an email', role: 'look' }, /Give one email address/],
    [{ email: 'a@example.org, b@example.org', role: 'look' }, /Give one email address/],
    [{ email: 'a@example.org', role: 'nothing' }, /Choose a role/],
    [{ email: 'a@example.org', role: 'look', name: 'x'.repeat(100) }, /Keep the name to 80/],
    [{ email: BOARD.toUpperCase(), role: 'look' }, /named in the site&#39;s settings|named in the site's settings/],
  ] as Array<[Record<string, string>, RegExp]>) {
    const res = await s.as(BOARD).post('/desk/accounts/new', fields);
    assert.equal(res.status, 422);
    assert.match(await res.text(), says);
  }
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM staff_accounts').first<{ n: number }>())!.n, 0);
});

test('nobody changes their own access or locks out the people the settings name', async () => {
  const s = await site();
  await add(s, PRIYA, 'admin');
  const priya = s.as(PRIYA);
  const mine = `/desk/accounts/${await idOf(s.db, PRIYA)}`;
  assert.match(await priya.text(mine), /This is your own access/);
  assert.equal((await priya.post(mine, { action: 'end' })).status, 403);
  assert.equal((await priya.post(mine, { action: 'save', seen: '1', role: 'look' })).status, 403);
  assert.equal((await priya.post('/desk/accounts/new', { email: BOARD, role: 'look' })).status, 422);
  assert.equal((await priya.post('/desk/accounts/roles/admin', { action: 'save', name: 'Administrator', 'area-requests': 'look' })).status, 403);
  assert.equal((await priya.post('/desk/accounts/roles/admin', { action: 'delete' })).status, 403);
  // Even an account and a role written straight into the records can't narrow what the settings say.
  s.db.exec(`INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('${BOARD}', 'look', '2026-12-01T00:00:00Z', 'x'); UPDATE staff_roles SET access = '{}' WHERE id = 'admin'`);
  assert.equal((await s.as(BOARD).get('/desk/accounts')).status, 200);
  assert.equal((await priya.get('/desk/board/money')).status, 200);
  assert.match(await priya.text(`/desk/accounts/${await idOf(s.db, BOARD)}`), /The settings come first/);
});

test('only an administrator opens accounts, and a role never gives them out', async () => {
  const s = await site();
  await add(s, PRIYA, 'board');
  const priya = s.as(PRIYA);
  for (const path of ['/desk/accounts', '/desk/accounts/new', '/desk/accounts/1', '/desk/accounts/roles/board']) assert.equal((await priya.get(path)).status, 403, path);
  assert.equal((await priya.post('/desk/accounts/new', { email: 'x@example.org', role: 'admin' })).status, 403);
  assert.doesNotMatch(await priya.text('/desk'), /Accounts and roles/);
  assert.match(await s.as(BOARD).text('/desk'), /href="\/desk\/accounts"/);
  await s.as(BOARD).post('/desk/accounts/roles/board', { action: 'save', seen: '1', name: 'Board member', 'area-board': 'change', 'area-accounts': 'change' });
  assert.equal((await priya.get('/desk/accounts')).status, 403);
});

test('a form that arrives after someone lost their access does nothing', async () => {
  const s = await site();
  await add(s, PRIYA, 'admin');
  const body = new ReadableStream({
    async pull(c) {
      // The rest of the form is on its way while another administrator takes the role back.
      s.db.exec(`UPDATE staff_accounts SET role = 'look' WHERE email = '${PRIYA}'`);
      c.enqueue(new TextEncoder().encode('email=friend%40example.org&role=admin'));
      c.close();
    },
  }, { highWaterMark: 0 });
  const res = await handle(new Request(`${origin}/desk/accounts/new`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body, duplex: 'half' } as RequestInit), { ...s.env, DEV_STAFF_EMAIL: PRIYA }, pack);
  assert.equal(res.status, 403);
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM staff_accounts WHERE email = 'friend@example.org'").first<{ n: number }>())!.n, 0);
});

test('a role can be changed, added from another one, and deleted when nobody has it', async () => {
  const s = await site();
  const board = s.as(BOARD);
  await add(s, ELLIS, 'review');
  const saved = await board.post('/desk/accounts/roles/review', { action: 'save', seen: '1', name: 'Design committee', about: 'Reviews', 'area-reviews': 'change', 'area-forms': 'look' });
  assert.equal(saved.headers.get('location'), '/desk/accounts/roles/review?did=role-saved');
  assert.equal((await s.as(ELLIS).get('/desk/forms')).status, 200, 'everyone with the role gets it');
  assert.equal((await board.post('/desk/accounts/roles/review', { action: 'save', seen: '1', name: 'Older', 'area-reviews': 'change' })).status, 409);
  assert.equal((await board.post('/desk/accounts/roles/review', { action: 'delete' })).status, 409, 'Ellis has it');

  const from = await board.text('/desk/accounts/roles/new?from=review');
  assert.match(from, /id="area-forms"[^>]*>.*?<option value="look" selected>/);
  assert.match(from, /id="name"[^>]*value=""/);
  for (const [fields, says] of [
    [{ name: 'design committee', 'area-forms': 'look' }, /Another role has that name/],
    [{ name: 'Nothing' }, /Open at least one part/],
    [{ name: 'Treasurer', 'area-money': 'change' }, /inside the board room/],
    [{ name: 'Odd', 'area-private': 'change', 'area-forms': 'look' }, /needs/],
  ] as Array<[Record<string, string>, RegExp]>) {
    const res = await board.post('/desk/accounts/roles/new', { action: 'save', ...fields });
    assert.equal(res.status, 422, fields.name);
    assert.match(await res.text(), says);
  }
  const made = (await board.post('/desk/accounts/roles/new', { action: 'save', name: 'Newsletter', 'area-news': 'change' })).headers.get('location')!;
  assert.match(made, /^\/desk\/accounts\/roles\/r-[0-9a-f]{12}\?did=role-added$/);
  assert.equal((await board.post(made.replace(/\?.*/, ''), { action: 'delete' })).headers.get('location'), '/desk/accounts?did=role-deleted');
  assert.match(await board.text('/desk/accounts'), /Changed the role Design committee: renamed from Review committee, Forms look/);
});

test("the manager can't get a role that breaks what the form promised, and the form stops promising it", async () => {
  const s = await site();
  const board = s.as(BOARD);
  const offers = async () => /name="to" value="board"/.test(await board.text('/request?kind=concern'));
  await add(s, MANAGER, 'manager');
  assert.equal(await offers(), true);
  await board.post('/request', { kind: 'concern', title: 'About the manager', body: 'Please read this yourselves.', urgency: 'routine', to: 'board', where: '', email: '' });
  const { id, board_only } = (await s.db.prepare('SELECT id, board_only FROM requests').first<{ id: string; board_only: string }>())!;
  assert.equal(board_only, 'sender');
  assert.equal((await s.as(MANAGER).get(`/desk/r/${id}`)).status, 404);

  const here = `/desk/accounts/${await idOf(s.db, MANAGER)}`;
  for (const res of [
    await board.post(here, { action: 'save', seen: '1', role: 'board' }),
    await board.post('/desk/accounts/roles/manager', { action: 'save', seen: '1', name: 'Community manager', 'area-requests': 'change', 'area-private': 'change' }),
  ]) {
    assert.equal(res.status, 422);
    assert.match(await res.text(), /the form promised/);
  }
  await board.post(here, { action: 'end' });
  assert.equal((await add(s, MANAGER, 'admin')).status, 422);

  // Without such a request, the board may choose it. From then on the form doesn't offer what isn't true.
  s.db.exec('UPDATE requests SET board_only = NULL');
  assert.equal((await add(s, MANAGER, 'admin')).status, 303);
  assert.equal(await offers(), false);
});

test("taking access away stops someone's calendar links and inbox address", async () => {
  const s = await site({ INTAKE_ADDRESS: 'boardroom@example.org' });
  for (const how of ['end', 'look at requests only']) {
    await add(s, PRIYA, 'board');
    const priya = s.as(PRIYA);
    const link = /\/feed\/board\/[A-Za-z0-9_-]+\.ics/.exec(await (await priya.post('/desk/board/calendar/links', { 'form-action': 'make', label: 'Phone', only: 'all' })).text())![0];
    assert.equal((await priya.get('/desk/board/inbox')).status, 200);
    await priya.post('/desk/board/inbox', { 'form-action': 'address' });
    const feed = () => handle(new Request(origin + link), s.env, pack);
    assert.equal((await feed()).status, 200);
    const id = await idOf(s.db, PRIYA);
    const { rev } = (await s.db.prepare('SELECT rev FROM staff_accounts WHERE id = ?').bind(id).first<{ rev: number }>())!;
    assert.match(await s.as(BOARD).text(`/desk/accounts/${id}`), /The calendar link they made stops working/);
    await s.as(BOARD).post(`/desk/accounts/${id}`, how === 'end' ? { action: 'end' } : { action: 'save', seen: String(rev), role: 'manager' });
    assert.notEqual((await feed()).status, 200, how);
    assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM intake_addresses WHERE owner = ? AND turned_off_at IS NULL').bind(PRIYA).first<{ n: number }>())!.n, 0, how);
  }
});

test('people with an account get request emails when they ask for them and may read the request', async () => {
  const s = await site();
  await add(s, PRIYA, 'board', { notices: '1' });
  await add(s, 'quiet@example.org', 'board');
  await add(s, ELLIS, 'review', { notices: '1' });
  await add(s, MANAGER, 'manager', { notices: '1' });
  const send = async (fields: Record<string, string>) => {
    s.sent.length = 0;
    await s.as(BOARD).post('/request', { title: 'Something', body: 'Please look at this.', where: '4 Orchard Lane', urgency: 'routine', email: '', ...fields });
    return s.sent.map((m) => m.to).sort();
  };
  assert.deepEqual(await send({ kind: 'maintenance' }), [BOARD, MANAGER, PRIYA].sort());
  assert.deepEqual(await send({ kind: 'architectural' }), [BOARD, MANAGER, PRIYA, ELLIS].sort());
  assert.deepEqual(await send({ kind: 'concern', to: 'board' }), [BOARD, PRIYA].sort(), 'never the manager');
  await s.as(BOARD).post(`/desk/accounts/${await idOf(s.db, PRIYA)}`, { action: 'end' });
  assert.deepEqual(await send({ kind: 'maintenance' }), [BOARD, MANAGER].sort());
});

test('a sign-in that only looks sees accounts and has no way to change them', async () => {
  const s = await site({}, true);
  const viewer: DeskUser = { who: 'viewer', canAct: false };
  const go = (path: string, init?: RequestInit) => handle(new Request(origin + path, init), s.env, pack, undefined, viewer);
  for (const path of ['/desk/accounts', '/desk/accounts/1', '/desk/accounts/2', '/desk/accounts/new', '/desk/accounts/roles/new', '/desk/accounts/roles/board']) {
    const res = await go(path);
    assert.equal(res.status, 200, path);
    assert.doesNotMatch(await res.text(), /<form/, path);
  }
  assert.equal((await go('/desk/accounts/2', { method: 'POST', headers: { origin }, body: new URLSearchParams({ action: 'end' }) })).status, 403);
  assert.equal((await go('/desk/r/C-0002')).status, 200, 'it could always look at everything');
});

// ---- Cloudflare's sign-in list

const KEYS = { ACCESS_ACCOUNT_ID: 'a'.repeat(32), ACCESS_POLICY_ID: '11111111-2222-3333-4444-555555555555', ACCESS_POLICY_TOKEN: 'made-up-key' };

/** Cloudflare's side: one policy, kept the way its API keeps it. A save replaces the whole thing. */
function cloudflare(emails: string[], more: Record<string, unknown> = {}) {
  const state = {
    policy: {
      id: KEYS.ACCESS_POLICY_ID, uid: KEYS.ACCESS_POLICY_ID, name: 'Staff', decision: 'allow', reusable: true, app_count: 1, created_at: 'then', updated_at: 'then', precedence: null, session_duration: '24h',
      include: emails.map((email) => ({ email: { email } })) as Array<Record<string, unknown>>, exclude: [] as Array<Record<string, unknown>>, require: [], ...more,
    } as Record<string, unknown> & { include: Array<Record<string, unknown>> },
    calls: [] as string[],
    status: 200,
  };
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(String(url), `https://api.cloudflare.com/client/v4/accounts/${KEYS.ACCESS_ACCOUNT_ID}/access/policies/${KEYS.ACCESS_POLICY_ID}`);
    assert.equal((init.headers as Record<string, string>).authorization, 'Bearer made-up-key');
    state.calls.push(init.method!);
    if (state.status !== 200) return Response.json({ success: false, errors: [{ message: `no: ${emails[0]}` }] }, { status: state.status });
    if (init.method === 'PUT') {
      const { id, uid, reusable, app_count, created_at } = state.policy;
      state.policy = { id, uid, reusable, app_count, created_at, updated_at: 'now', ...JSON.parse(String(init.body)) };
    }
    return Response.json({ success: true, result: state.policy });
  });
  return state;
}
const onList = (state: ReturnType<typeof cloudflare>) => state.policy.include.map((r) => (r.email as { email: string } | undefined)?.email);

test("adding someone puts them on Cloudflare's list, taking access away takes them off, and nothing else in the policy changes", async () => {
  const cf = cloudflare([BOARD]);
  const s = await site(KEYS);
  const added = (await add(s, ELLIS, 'review')).headers.get('location')!;
  assert.match(added, /did=added$/);
  assert.deepEqual(onList(cf), [BOARD, ELLIS]);
  assert.equal(cf.policy.session_duration, '24h', 'a save would clear what it leaves out');
  assert.equal(cf.policy.name, 'Staff');
  const here = added.replace(/\?.*/, '');
  assert.match(await s.as(BOARD).text(here), /so they can sign in/);
  await s.as(BOARD).post(here, { action: 'end' });
  assert.deepEqual(onList(cf), [BOARD]);
  assert.match(await s.as(BOARD).text('/desk/accounts'), /Took off the sign-in list: ellis\.grant@example\.org/);
});

test('someone who was on the list before keeps their place until an administrator says otherwise', async () => {
  const cf = cloudflare([BOARD, 'Ellis.Grant@example.org']);
  const s = await site(KEYS);
  const here = (await add(s, ELLIS, 'review')).headers.get('location')!.replace(/\?.*/, '');
  assert.deepEqual(cf.calls, ['GET'], 'nothing to save');
  await s.as(BOARD).post(here, { action: 'end' });
  assert.equal(cf.policy.include.length, 2);
  assert.match(await s.as(BOARD).text(here), /They were on it before they were added here/);
  assert.equal((await s.as(BOARD).post(here, { action: 'unlist' })).headers.get('location'), `${here}?did=unlisted`);
  assert.deepEqual(onList(cf), [BOARD]);
});

test("when Cloudflare doesn't answer, the role still counts and the page offers to try again", async () => {
  const cf = cloudflare([BOARD]);
  const logged = mock.method(console, 'log', () => undefined);
  const s = await site(KEYS);
  cf.status = 403;
  const added = (await add(s, ELLIS, 'review')).headers.get('location')!;
  assert.match(added, /did=added-not-listed$/);
  const here = added.replace(/\?.*/, '');
  assert.equal((await s.as(ELLIS).get('/desk/reviews')).status, 200);
  assert.match(await s.as(BOARD).text(here), /couldn&#39;t be read|couldn't be read/);
  assert.match(await s.as(BOARD).text('/desk/accounts'), /Roles still work/);
  const retry = await s.as(BOARD).post(here, { action: 'list' });
  assert.equal(retry.status, 502);
  assert.match(await retry.text(), /accept the key/);
  cf.status = 200;
  assert.match(await s.as(BOARD).text(here), /They can(&#39;|')t sign in yet/);
  assert.match(await s.as(BOARD).text('/desk/accounts'), /Can't sign in yet/);
  assert.equal((await s.as(BOARD).post(here, { action: 'list' })).headers.get('location'), `${here}?did=listed`);
  assert.deepEqual(onList(cf), [BOARD, ELLIS]);

  cf.status = 500;
  assert.match((await s.as(BOARD).post(here, { action: 'end' })).headers.get('location')!, /ended-still-listed/);
  assert.equal((await s.as(ELLIS).get('/desk')).status, 403, 'the desk closes whatever Cloudflare says');
  cf.status = 200;
  assert.match(await s.as(BOARD).text('/desk/accounts'), /Still on the sign-in list/);
  await s.as(BOARD).post(here, { action: 'unlist' });
  assert.deepEqual(onList(cf), [BOARD]);
  const lines = logged.mock.calls.map((c) => String(c.arguments[0])).join('\n');
  assert.match(lines, /"event":"signin-list"/);
  assert.doesNotMatch(lines, /@example\.org|made-up-key/, 'no address and no key in the log');
});

test('the app leaves alone a list it could empty, one that is not a sign-in list, and an address it keeps out', async () => {
  const s = await site(KEYS);
  let cf = cloudflare([]);
  const here = (await add(s, ELLIS, 'review')).headers.get('location')!.replace(/\?.*/, '');
  assert.deepEqual(onList(cf), [ELLIS]);
  assert.match((await s.as(BOARD).post(here, { action: 'end' })).headers.get('location')!, /ended-still-listed/);
  assert.match(await (await s.as(BOARD).post(here, { action: 'unlist' })).text(), /a list can(&#39;|')t be empty/);
  assert.deepEqual(onList(cf), [ELLIS]);

  mock.restoreAll();
  cf = cloudflare([BOARD], { decision: 'non_identity' });
  assert.match((await add(s, ELLIS, 'review')).headers.get('location')!, /not-listed/);
  assert.match(await (await s.as(BOARD).post(here, { action: 'list' })).text(), /isn(&#39;|')t an Allow policy/);
  assert.ok(!cf.calls.includes('PUT'));

  mock.restoreAll();
  cf = cloudflare([BOARD], { exclude: [{ email: { email: ELLIS } }] });
  assert.match(await (await s.as(BOARD).post(here, { action: 'list' })).text(), /keeps it out/);
  assert.ok(!cf.calls.includes('PUT'));
});

test('the page names addresses that can sign in and have no role, and says when the list has wider rules', async () => {
  cloudflare([BOARD, 'old.director@example.org'], { include: [{ email: { email: BOARD } }, { email: { email: 'old.director@example.org' } }, { email_domain: { domain: 'example.org' } }] });
  const s = await site(KEYS);
  await add(s, ELLIS, 'review');
  const page = await s.as(BOARD).text('/desk/accounts');
  assert.match(page, /have no role, so the staff desk is closed to them: <strong>old\.director@example\.org<\/strong>/);
  assert.match(page, /such as a whole domain/);
});

test('someone the settings name stays on the sign-in list when a leftover account ends', async () => {
  const cf = cloudflare([BOARD, PRIYA]);
  const s = await site(KEYS);
  await add(s, PRIYA, 'look');
  s.db.exec('UPDATE staff_accounts SET listed = 1');
  s.env.STAFF_EMAILS = `${BOARD},${PRIYA}`;
  const here = `/desk/accounts/${await idOf(s.db, PRIYA)}`;
  await s.as(BOARD).post(here, { action: 'end' });
  assert.deepEqual(onList(cf), [BOARD, PRIYA]);
  assert.equal((await s.as(BOARD).post(here, { action: 'unlist' })).status, 409);
  assert.equal((await s.as(PRIYA).get('/desk/board')).status, 200);
});

test('the sample accounts have roles the site comes with', async () => {
  const { db } = await site();
  const roles = (await db.prepare('SELECT id, name, access FROM staff_roles').all<{ id: string; name: string; access: string }>()).results;
  for (const a of ACCOUNTS) assert.equal(roles.find((r) => r.id === a.role)?.name, a.roleName, a.email);
  for (const r of roles) for (const area of Object.keys(JSON.parse(r.access))) assert.ok(Object.hasOwn(AREAS, area), `${r.id} ${area}`);
});
