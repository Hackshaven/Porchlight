import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ACCOUNTS, loadSamples } from '../demo/samples.ts';
import { commitOf } from '../scripts/commit.ts';
import { handle, type Env } from '../src/index.ts';
import { layout } from '../src/render.ts';
import { accessWords, areaOf, AREA_IDS, AREAS, atPath, EVERYTHING, mayOpenDesk, openLinks, readAccess, ROLE_AREAS, type Access, type Area, type DeskUser } from '../src/roles.ts';
import { reopenDecision, saveChecks, saveDecision, saveFirstRead, saveLetter, saveView, sendLetter, setFacts, setFinished } from '../src/reviews.ts';
import { addRecords, archiveRecords, getRecords, readRecords, updateRecords } from '../src/records.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';
import { withoutSwitch } from './helpers/look.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const MANAGER = pack.community.contacts.manager!.email!;
const PRIYA = 'priya.shah@example.org';
const ELLIS = 'ellis.grant@example.org';

/** The desk's pages, from the list the Screenshots script goes through. A page added there is checked here too. */
const LISTED = [...new Set([...readFileSync(new URL('../scripts/screenshots.ts', import.meta.url), 'utf8').matchAll(/path: '(\/desk[^']*)'/g)].map((m) => m[1]))];
const PAGES = [
  ...LISTED, '/desk/requests?show=closed', '/desk/board/projects.csv', '/desk/board/calendar.csv', '/desk/board/calendar.ics', '/desk/board/calendar/links', '/desk/board/contracts.csv', '/desk/map/map.json', '/desk/map/added.json',
  '/desk/forms/rsvp/potluck-on-the-green.csv', '/desk/people/p_sample-jordan', '/desk/accounts/roles/new',
];

/** The pages that everyone with a way in has, whatever their role. */
const FOR_ALL = ['/desk', '/desk/help'];

type Db = ReturnType<typeof testDatabase>;

async function site(extra: Partial<Env> = {}, samples = false) {
  const sent: Array<{ to: string | string[]; subject: string }> = [];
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
    WEATHER_SERVICE: (async () => Response.json({ features: [] })) as Env['WEATHER_SERVICE'],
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
  // The front page and Help are in none, because everyone with a way in has them.
  for (const path of FOR_ALL) assert.equal(areaOf(path), null);
  for (const path of PAGES.map((p) => p.replace(/\?.*$/, '')).filter((p) => !FOR_ALL.includes(p))) assert.ok(areaOf(path), path);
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
  const roles: Array<Partial<Access>> = [
    ...ROLE_AREAS.filter((a) => a !== 'private').map((a) => ({ [a]: 'change' })),
    { people: 'look', news: 'look' }, { board: 'change', reports: 'look' }, { board: 'look', meetings: 'change' }, { meetings: 'look', reports: 'look', contracts: 'look' },
    { requests: 'change', meetings: 'change', reports: 'change', money: 'look' },
  ];
  for (const access of roles) {
    const me = await withAccess(s, access);
    const user: DeskUser = { who: 'x', canAct: true, access: readAccess('test', JSON.stringify(access)) };
    const name = JSON.stringify(access);
    for (const path of PAGES) {
      const bare = path.replace(/\?.*$/, '');
      if (FOR_ALL.includes(bare)) continue;
      const res = await me.get(path);
      const area = areaOf(bare)!;
      if (!access[area]) {
        // An application leads to its review, and its page stays closed.
        if (area === 'requests' && access.reviews && res.status === 303) assert.match(res.headers.get('location')!, /^\/desk\/reviews\//, `${name} ${path}`);
        else assert.equal(res.status, 403, `${name} ${path}`);
        assert.equal((await me.post(bare, { action: 'x' })).status, 403, `${name} POST ${path}`);
        continue;
      }
      // A form with every cost of a plan, or for bringing a spreadsheet back, is no use to someone who only looks, so they get the plan's page.
      if (access[area] === 'look' && /\/(costs|spreadsheet)$/.test(bare)) {
        assert.equal(res.headers.get('location')?.replace(/^https?:\/\/[^/]+/, ''), bare.replace(/\/(costs|spreadsheet)$/, ''), `${name} ${path}`);
        assert.equal((await me.post(bare, { action: 'x' })).status, 403, `${name} POST ${path}`);
        continue;
      }
      // Requests sent to only the board aren't there for these roles, and an inbox is its owner's alone.
      assert.equal(res.status, ['/desk/r/C-0002', '/desk/board/inbox/2'].includes(bare) ? 404 : 200, `${name} ${path}`);
      if (!res.headers.get('content-type')!.startsWith('text/html')) continue;
      const html = await res.text();
      for (const link of deskLinks(html)) assert.ok(link === '/desk/sign-out' || mayOpenDesk(user, link), `${name} ${path} leads to ${link}`);
      assert.equal(menuOn(html).filter((n) => n.endsWith('*')).length, 1, `${name} ${path} marks where it is`);
      if (access[area] === 'look') {
        // The pages for adding something aren't linked to for them, and turn away what's sent.
        if (!/\/(new|add|import)$/.test(bare)) assert.doesNotMatch(withoutSwitch(html), /<form[^>]*method="post"/, `${name} ${path} has a form`);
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
  assert.deepEqual(deskLinks(two.slice(two.indexOf('<main'))).filter((l) => l !== '/desk/sign-out' && l !== '/desk'), ['/desk/news', '/desk/forms']);
  const look = await s.as('lee.novak@example.org').get('/desk');
  assert.equal(look.status, 200);
  assert.match(await s.as('lee.novak@example.org').text('/desk/accounts'), /Your sign-in doesn&#39;t open this page|Your sign-in doesn't open this page/);
  assert.equal((await s.as('nobody@example.org').get('/desk')).status, 403);
});

/** The staff menu on a page: the names in it, with a star at the one it marks. It's there twice, for wide and narrow windows. */
function menuOn(html: string): string[] {
  const names = [/<nav class="side"[\s\S]*?<\/nav>/, /<nav class="main" aria-label="Staff desk"[\s\S]*?<\/nav>/]
    .map((r) => [...(r.exec(html)?.[0] || '').matchAll(/<li><a([^>]*)>([^<]*?) ?</g)].map((m) => m[2] + (m[1].includes('aria-current') ? '*' : '')));
  assert.deepEqual(names[0], names[1]);
  return names[0];
}

test('every page of the desk has the staff menu, with only what the role opens', async () => {
  const s = await site({}, true);
  const all = [
    'Home',
    'Help',
    'Requests', 'Reviews', 'People', 'Mail',
    'Projects', 'Calendar', 'Decisions', 'Minutes', 'Records', 'Your inbox',
    'Budget and reserves', 'Reports', 'Contracts',
    'News', 'Questions', 'Forms', 'Visits',
    'Map', 'Cards to check', 'Climate',
    'Accounts', 'AI agents', 'Feedback',
  ];
  const board = s.as(BOARD);
  for (const path of PAGES) {
    const res = await board.get(path);
    if (res.status !== 200 || !res.headers.get('content-type')!.startsWith('text/html')) continue;
    const html = await res.text();
    assert.deepEqual(menuOn(html).map((n) => n.replace('*', '')), all, path);
    assert.equal(menuOn(html).filter((n) => n.endsWith('*')).length, 1, `${path} marks where it is`);
    assert.equal(html.match(/<nav class="(main|side|board-nav)"/g)!.length, 2, `${path} has another menu`);
    assert.doesNotMatch(html, /aria-label="Main"/, `${path} has the residents' menu too`);
    assert.doesNotMatch(html, /class="door"/, path);
    assert.match(html, /Signed in as <span>board@example\.org<\/span><\/p><a href="\/desk\/sign-out">Sign out<\/a><a class="away" href="\/desk\/help(#[a-z]+)?">Help with this page<\/a><a class="away" href="\/">Main site<\/a>/, path);
  }
  const marked = async (path: string) => menuOn(await board.text(path)).find((n) => n.endsWith('*'));
  assert.equal(await marked('/desk'), 'Home*');
  assert.equal(await marked('/desk/requests?show=closed'), 'Requests*');
  assert.equal(await marked('/desk/r/C-0002'), 'Requests*');
  assert.equal(await marked('/desk/board/money/reserves'), 'Budget and reserves*');
  assert.equal(await marked('/desk/board/packets/1'), 'Calendar*', "a meeting's packet is under the calendar");
  assert.equal(await marked('/desk/board/filed/1'), 'Calendar*', 'and so is what was filed with one');
  assert.match(await board.text('/desk/news'), /<a href="\/desk\/news" aria-current="page">News<\/a>/);
  assert.match(await board.text('/desk/news/new'), /<a href="\/desk\/news" aria-current="true">News<\/a>/);

  // What neighbors report is closed to a role until an administrator opens it, the board's included.
  assert.deepEqual(menuOn(await s.as(PRIYA).text('/desk')), ['Home*', ...all.slice(1).filter((n) => n !== 'Accounts' && n !== 'Cards to check')]);
  assert.deepEqual(menuOn(await s.as(ELLIS).text('/desk/reviews')), ['Reviews*', 'Help']);
  const manager = await withAccess(s, { requests: 'change' });
  assert.deepEqual(menuOn(await manager.text('/desk/requests')), ['Requests*', 'Help'], 'someone with one page has no other to go home to');
  // Someone at a page that's closed to them still gets a way on.
  assert.deepEqual(menuOn(await manager.text('/desk/board/projects')), ['Requests', 'Help']);
  assert.deepEqual(menuOn(await (await handle(new Request(`${origin}/desk/requests`), { ...s.env, STAFF_EMAILS: '', REQUEST_STAFF_EMAILS: MANAGER, DEV_STAFF_EMAIL: MANAGER }, pack)).text()), ['Requests*', 'Help']);
});

test("no page's own styles reach into the menu or the header", async () => {
  const s = await site({}, true);
  const styleOf = (html: string) => /<style>([\s\S]*?)<\/style>/.exec(html)![1];
  const shared = styleOf(layout(pack, 'A page with no styles of its own', '', ''));
  for (const path of [...LISTED, '/', '/faq', '/library', '/request', '/forms', '/paint', '/explorer', '/calendar', '/no-such-page']) {
    const html = await s.as(BOARD).text(path);
    const style = styleOf(html);
    assert.ok(style.startsWith(shared), path);
    const menu = [...html.matchAll(/<nav class="side"[\s\S]*?<\/nav>|<header class="site">[\s\S]*?<\/header>/g)].join('');
    assert.match(menu, /<header/, path);
    const classes = new Set([...menu.matchAll(/ class="([^"]+)"/g)].flatMap((m) => m[1].split(' ')).filter((c) => c !== 'icon'));
    // A selector that starts with one of these class names would change the menu on this page alone.
    for (const name of classes) assert.doesNotMatch(style.slice(shared.length), new RegExp(`(?:^|[{},])\\s*\\.${name}(?![\\w-])`), `.${name} on ${path}`);
  }
});

test('the staff menu says what waits, on every page, to someone who opens it', async () => {
  const s = await site({}, true);
  const at = new Date().toISOString();
  await s.db.prepare("INSERT INTO feedback (page, text, actor, created_at) VALUES ('/desk', 'A made-up note', ?, ?)").bind(PRIYA, at).run();
  const waiting = async (who: string, path: string) => [...(await s.as(who).text(path)).matchAll(/([A-Z][a-z ]+) <span class="count" aria-label="(\d+ [a-z ]+)">/g)].map((m) => `${m[1]}: ${m[2]}`);
  const mine = (await s.db.prepare('SELECT COUNT(*) AS n FROM intake_items WHERE owner = ?').bind(BOARD).first<{ n: number }>())!.n;
  const notes = (await s.db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE done_at IS NULL').first<{ n: number }>())!.n;
  const reported = (await s.db.prepare('SELECT COUNT(*) AS n FROM neighbor_reports WHERE settled_at IS NULL').first<{ n: number }>())!.n;
  const all = ['Mail: 1 waiting', ...(mine ? [`Your inbox: ${mine} waiting`] : []), `Cards to check: ${reported} reported`, `Feedback: ${notes} not done`];
  for (const path of ['/desk', '/desk/news', '/desk/board/projects']) assert.deepEqual(await waiting(BOARD, path), [...all, ...all], path);
  assert.deepEqual(await waiting(ELLIS, '/desk/reviews'), [], 'someone without the board room learns nothing about it');
});

test("the residents' menu is the same behind the button as in the row", async () => {
  const s = await site({}, true);
  const html = await s.as('nobody@example.org').text('/faq');
  const nav = /<nav class="main" aria-label="Main">([\s\S]*?)<\/header>/.exec(html)![1];
  const [row, folded] = nav.split('<details>');
  const hrefs = (part: string) => [...part.matchAll(/<a[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  // The portal and "Your home" sit beside the name in a wide window.
  const wide = [...hrefs(row), ...hrefs(folded.split('</details>')[1])].sort();
  assert.deepEqual(hrefs(folded.split('</details>')[0]).sort(), [...wide, '/desk'].sort());
  assert.equal(html.match(/<a href="\/faq" aria-current="page">Questions<\/a>/g)!.length, 2);
});

test('the way in to the desk is at the foot of every public page, the same for everyone', async () => {
  const s = await site({}, true);
  for (const path of ['/', '/request', '/faq', '/forms', '/signin', '/no-such-page']) {
    const html = await s.as(BOARD).text(path);
    assert.match(html, /<footer[\s\S]*<a class="door" href="\/desk">Board and manager sign-in<\/a>[\s\S]*<\/footer>/, path);
    assert.equal(html, await s.as('nobody@example.org').text(path), `${path} doesn't change with who is looking`);
    assert.doesNotMatch(html, /aria-label="Staff desk"/, path);
  }
  const alone = structuredClone(pack);
  delete alone.community.contacts.manager;
  assert.match(await (await handle(new Request(origin), s.env, alone)).text(), /<a class="door" href="\/desk">Board sign-in<\/a>/);
  // Someone the desk doesn't know learns nothing about it.
  const closed = await s.as('nobody@example.org').text('/desk');
  assert.doesNotMatch(closed, /aria-label="Staff desk"|\/desk\/(?!sign-out)/);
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
  const home = await (await withAccess(s, { board: 'look' })).text('/desk');
  const whole = await s.as(PRIYA).text('/desk');
  assert.match(whole, /contract/i);
  assert.match(whole, /href="\/desk\/board\/money"/);
  // The calendar has its own dates about money, which stay.
  assert.doesNotMatch(home, /contract|reserve fund|board\/(money|reports|contracts)/i);
});

test("the manager opens the packets, the reports and the money, and nothing of the board's own on those pages", async () => {
  const s = await site({}, true);
  const [me, board] = [s.as('jamie.cole@example.org'), s.as(BOARD)];
  assert.deepEqual(menuOn(await me.text('/desk')), ['Home*', 'Help', 'Requests', 'Mail', 'Meetings', 'Budget and reserves', 'Reports'], 'and the mail of the address they hold');
  assert.match(await me.text('/desk/board/projects'), /It opens Requests, Meetings and packets, The manager(&#39;|')s reports, Money and Board mail\./);
  for (const path of ['/desk/board', '/desk/board/calendar', '/desk/board/projects', '/desk/board/minutes', '/desk/board/contracts', '/desk/board/contracts.csv', '/desk/board/reports/questions', '/desk/board/reports/questions/1/f/x']) {
    assert.equal((await me.get(path)).status, 403, path);
  }

  // Whatever the board wrote, looked for on every page the manager opens.
  await board.post('/desk/board/reports/questions', { 'form-action': 'own', text: 'Why did the made-up gutter bill double?' });
  await board.post('/desk/board/decisions', { decided_on: '2026-01-05', text: 'Ask two other companies for a price', result: 'Approved' });
  const words = async (sql: string) => (await s.db.prepare(sql).all<{ t: string }>()).results.map((r) => r.t).filter((t) => t && t.length > 5);
  const own = [
    ...await words("SELECT title AS t FROM board_items WHERE kind = 'project'"), ...await words('SELECT text AS t FROM board_decisions'), ...await words('SELECT text AS t FROM board_questions WHERE asked_on IS NULL'), ...await words('SELECT answer AS t FROM board_questions'),
    ...await words('SELECT title AS t FROM board_filed'), ...await words('SELECT text AS t FROM feedback'), ...await words("SELECT json_extract(fields, '$.note') AS t FROM board_items WHERE kind = 'date'"),
  ];
  assert.ok(own.length > 15, `${own.length} things to look for`);
  const vendors = await words('SELECT vendor AS t FROM board_contracts');
  const escaped = (t: string) => t.replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/"/g, '&quot;');
  let [mine, seen] = [0, 0];
  const user: DeskUser = { who: 'x', canAct: true, access: readAccess('manager', (await s.db.prepare("SELECT access FROM staff_roles WHERE id = 'manager'").first<{ access: string }>())!.access) };
  for (const path of [...PAGES, '/desk/board/meeting/2026-01-05', '/desk/board/reports/1'].filter((p) => (p === '/desk' || p.startsWith('/desk/board')) && mayOpenDesk(user, p.replace(/\?.*$/, '')))) {
    const [html, whole] = [await me.text(path), await board.text(path)];
    mine++;
    for (const t of own) {
      if (whole.includes(escaped(t.split('\n')[0]))) seen++;
      assert.ok(!html.includes(escaped(t.split('\n')[0])), `${path} shows "${t}"`);
    }
    if (path.startsWith('/desk/board/money')) for (const v of vendors) assert.ok(!html.includes(escaped(v)), `${path} names ${v}`);
    assert.doesNotMatch(html, /Worth asking about|suggested question|ready to send|Matched to the board|Decisions recorded|h-minutes|h-filed|Take this report off/, path);
  }
  assert.ok(mine >= 15 && seen >= 5, `${mine} pages, and the board sees its own words on them ${seen} times`);

  // They add a packet, and can't change the money or take a report away.
  const added = await me.post('/desk/board/packets/new?meeting=D-2&by=hand', { step: 'hand', summary: '# Budget\n- The draft budget (p. 3)', source: '' });
  assert.match(added.headers.get('location') || '', /^\/desk\/board\/packets\/\d+$/);
  assert.match(await me.text('/desk/board/reports/add'), /<form method="post" action="\/desk\/board\/reports\/add/);
  assert.equal((await me.post('/desk/board/reports/5', { 'form-action': 'remove' })).status, 403);
  assert.equal((await board.get('/desk/board/reports/5')).status, 200);
  assert.equal((await me.post('/desk/board/money/insurance/new', { name: 'x' })).status, 403);
  assert.equal((await board.post('/desk/board/reports/5', { 'form-action': 'remove' })).status, 303);
});

test('someone who keeps the money up to date hears that coverage is from before the policy, without seeing the policy', async () => {
  const s = await site({}, true);
  s.db.exec("UPDATE money_cover SET state = 'yes', checked_on = '2020-01-01' WHERE id = 1");
  const me = await withAccess(s, { money: 'change' });
  const insurance = '/desk/board/money/insurance';
  const vendor = (await s.db.prepare("SELECT vendor FROM board_contracts WHERE service LIKE '%insur%'").first<{ vendor: string }>())!.vendor;
  assert.ok((await s.as(BOARD).text(insurance)).includes(vendor));
  const mine = await me.text(insurance);
  assert.match(mine, /From before the policy that began/);
  assert.ok(!mine.includes(vendor));
  assert.match(await me.text(`${insurance}/1`), /This is from before the policy[\s\S]*It still holds<\/button>/);
});

test("splitting the board room leaves each role with what it had, and opens the manager's only when nobody has it", () => {
  const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort();
  const at = files.findIndex((f) => f.startsWith('0028'));
  const sql = (f: string) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8');
  const after = (more = '') => {
    const db = new DatabaseSync(':memory:');
    for (const f of files.slice(0, at)) db.exec(sql(f));
    db.exec(`INSERT INTO staff_roles (id, name, access) VALUES
      ('no-money', 'A', '{"requests":"look","board":"change"}'), ('treasurer', 'B', '{"board":"look","money":"change"}'), ('odd', 'C', '{"news":"look","money":"change"}'), ('broken', 'D', 'not json');${more}`);
    db.exec(sql(files[at]));
    return (id: string) => {
      const row = db.prepare('SELECT access, rev FROM staff_roles WHERE id = ?').get(id) as { access: string; rev: number };
      const access = readAccess(id, row.access);
      return [AREA_IDS.filter((a) => access[a] !== 'none').map((a) => `${a}:${access[a]}`).join(' '), row.rev];
    };
  };
  const role = after();
  assert.deepEqual(role('no-money'), ['requests:look board:change meetings:change', 2]);
  assert.deepEqual(role('treasurer'), ['board:look meetings:look reports:change money:change contracts:change', 2]);
  assert.deepEqual(role('odd'), ['news:look', 2]);
  assert.deepEqual(role('broken'), ['', 1]);
  assert.deepEqual(role('review'), ['reviews:change', 1]);
  // An area added since stays closed until someone opens it for a role.
  const then = ROLE_AREAS.filter((a) => a !== 'neighbors' && a !== 'mail');
  assert.equal(role('board')[0], then.map((a) => `${a}:change`).join(' '));
  assert.equal(role('look')[0], then.filter((a) => a !== 'private').map((a) => `${a}:look`).join(' '));
  const opened = 'requests:change meetings:change reports:change money:look';
  assert.deepEqual(role('manager'), [opened, 2]);
  const has = (ended: string) => `INSERT INTO staff_accounts (email, role, added_at, added_by, ended_at) VALUES ('m@example.org', 'manager', 'x', 'x', ${ended});`;
  assert.deepEqual(after(has('NULL'))('manager'), ['requests:change', 1], 'someone has it');
  assert.deepEqual(after(has("'x'"))('manager'), [opened, 2], 'someone had it');
  assert.deepEqual(after(`UPDATE staff_roles SET rev = 2 WHERE id = 'manager';`)('manager'), ['requests:change', 2], 'the board looked it over');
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
  for (const bad of ['', 'null', '[]', '{"requests":"all"}', '{"accounts":"change"}', '{"private":"change"}']) {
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

/** Runs something just before the database gets a statement with these words in it, as if someone else had clicked then. */
function justBefore(db: Db, words: string, run: () => void): Db {
  let done = false;
  const prepare = (sql: string) => {
    if (!done && sql.includes(words)) {
      done = true;
      run();
    }
    return db.prepare(sql);
  };
  return new Proxy(db, { get: (t, k) => (k === 'prepare' ? prepare : typeof t[k as keyof Db] === 'function' ? (t[k as keyof Db] as unknown as () => unknown).bind(t) : t[k as keyof Db]) });
}

test('a request for only the board and a role for the manager, saved at the same moment, never meet', async () => {
  const s = await site();
  const ask = { kind: 'concern', title: 'About the manager', body: 'Please read this yourselves.', urgency: 'routine', to: 'board', where: '', email: '' };
  const count = async (table: string) => (await s.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
  const send = (db: Db) => handle(new Request(`${origin}/request`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(ask) }), { ...s.env, DB: db }, pack);
  await add(s, MANAGER, 'manager');

  // The manager gets the board's role while the form is on its way: nothing is saved, and the form says why.
  const late = await send(justBefore(s.db, 'INSERT INTO counters', () => s.db.exec(`UPDATE staff_accounts SET role = 'board' WHERE email = '${MANAGER}'`)));
  assert.equal(late.status, 409);
  const page = await late.text();
  assert.match(page, /can(&#39;|')t keep a request to only the board right now/);
  assert.match(page, /Please read this yourselves\./);
  assert.doesNotMatch(page, /name="to" value="board"/);
  assert.deepEqual([await count('requests'), await count('request_events')], [0, 0]);
  s.db.exec(`UPDATE staff_accounts SET role = 'manager' WHERE email = '${MANAGER}'`);

  // The other way around: such a request comes in while an administrator is saving.
  const board = (db: Db) => (path: string, fields: Record<string, string>) =>
    handle(new Request(origin + path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), { ...s.env, DB: db, DEV_STAFF_EMAIL: BOARD }, pack);
  const comesIn = (action: string) => justBefore(s.db, `'access:${action}'`, () => s.db.exec("INSERT INTO requests (id, kind, tracking_hash, title, body, urgency, status, board_only, created_at, updated_at) VALUES ('C-0099', 'concern', 'x', 'About the manager', 'x', 'routine', 'new', 'sender', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"));
  const here = `/desk/accounts/${await idOf(s.db, MANAGER)}`;
  const changes = await count('audit_log');
  for (const [action, path, fields] of [
    ['change', here, { action: 'save', seen: '1', role: 'board' }],
    ['role', '/desk/accounts/roles/manager', { action: 'save', seen: '1', name: 'Community manager', 'area-requests': 'change', 'area-private': 'change' }],
  ] as Array<[string, string, Record<string, string>]>) {
    const res = await board(comesIn(action))(path, fields);
    assert.equal(res.status, 409, action);
    s.db.exec("DELETE FROM requests WHERE id = 'C-0099'");
  }
  assert.equal((await s.db.prepare('SELECT role FROM staff_accounts WHERE email = ?').bind(MANAGER).first<{ role: string }>())!.role, 'manager');
  assert.equal(await count('audit_log'), changes, 'what was not saved is not in the list of changes');
  s.db.exec(`DELETE FROM staff_accounts WHERE email = '${MANAGER}'`);
  const added = await board(comesIn('add'))('/desk/accounts/new', { email: MANAGER, role: 'board' });
  assert.equal(added.status, 409);
  assert.match(await added.text(), /the form promised/);
  assert.equal(await count('staff_accounts'), 0);
});

test('nothing on a review is saved or sent once the board kept the request to itself', async () => {
  const s = await site({}, true);
  await add(s, 'reviewer@example.org', 'review');
  const { id } = (await s.db.prepare("SELECT id FROM requests WHERE kind = 'architectural' AND status <> 'closed' AND board_only IS NULL AND NOT EXISTS (SELECT 1 FROM review_decisions d WHERE d.request_id = requests.id)").first<{ id: string }>())!;
  const now = new Date();
  const decision = { outcome: 'approved' as const, changes: [], about: 'A new door', place: null, decided_on: '2026-12-20', how: null, vote: null, conditions: null, reasons: null, variance: null, finish_by: null, source: null };
  assert.ok(await saveDecision(s.db, id, decision, 0, BOARD, now, true));
  s.db.exec(`UPDATE requests SET board_only = 'board' WHERE id = '${id}'`);
  const all = async () => JSON.stringify([...(await s.db.prepare('SELECT * FROM review_decisions').all()).results, ...(await s.db.prepare('SELECT * FROM request_events').all()).results, ...(await s.db.prepare('SELECT * FROM audit_log').all()).results, ...(await s.db.prepare('SELECT * FROM review_views').all()).results, ...(await s.db.prepare('SELECT * FROM review_checks').all()).results, ...(await s.db.prepare('SELECT * FROM reviews').all()).results]);
  const before = await all();
  const who = 'reviewer@example.org';
  assert.equal(await sendLetter(s.db, pack, id, 'Your request is approved.', 1, who, now, true), null);
  assert.equal(await saveLetter(s.db, id, 'Your request is approved.', 1, who, now, true), false);
  assert.equal(await saveDecision(s.db, id, decision, 1, who, now, true), false);
  assert.equal(await reopenDecision(s.db, id, 'Second thoughts', 1, who, now, true), false);
  assert.equal(await setFacts(s.db, id, [], null, who, now, true), false);
  assert.equal(await saveChecks(s.db, id, [{ item: 'x', answer: 'yes', note: null }], who, now, true), false);
  assert.equal(await saveView(s.db, id, who, 'approve', null, now, true), false);
  assert.equal(await saveFirstRead(s.db, id, { text: 'x', sources: [], model: 'x' }, who, now, true), false);
  assert.equal(await all(), before);

  // Someone who opens what only the board sees goes on as before.
  assert.ok(await sendLetter(s.db, pack, id, 'Your request is approved.', 1, BOARD, now));
  assert.equal(await setFinished(s.db, id, '2026-12-22', 2, who, now, true), false);
  assert.equal(await setFinished(s.db, id, '2026-12-22', 2, BOARD, now), true);

  // From the page: the request goes private while the reviewer's click is on its way.
  s.db.exec(`UPDATE requests SET board_only = NULL, status = 'reviewing' WHERE id = '${id}'; UPDATE review_decisions SET replaced_at = 'then' WHERE request_id = '${id}'`);
  const db = justBefore(s.db, 'INSERT INTO review_views', () => s.db.exec(`UPDATE requests SET board_only = 'board' WHERE id = '${id}'`));
  const res = await handle(new Request(`${origin}/desk/reviews/${id}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'view', view: 'approve', comment: 'Fine' }) }), { ...s.env, DB: db, DEV_STAFF_EMAIL: who }, pack);
  assert.equal(res.status, 404);
  assert.equal(await s.db.prepare('SELECT 1 FROM review_views WHERE request_id = ? AND who = ?').bind(id, who).first(), null);
});

test('nothing on the map or the records log is changed or shown once the board kept the request to itself', async () => {
  const s = await site({}, true);
  const who = 'someone@example.org';
  await withAccess(s, { requests: 'change', board: 'change', map: 'change' }, who);
  const only = (id: string, by: string | null) => s.db.exec(`UPDATE requests SET board_only = ${by ? `'${by}'` : 'NULL'} WHERE id = '${id}'`);
  /** A click on its way when the board keeps the request to itself, just as the database gets these words. */
  const click = async (id: string, words: string, path: string, fields?: Record<string, string>) => {
    only(id, null);
    const db = justBefore(s.db, words, () => only(id, 'board'));
    const res = await handle(new Request(origin + path, fields && { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), { ...s.env, DB: db, DEV_STAFF_EMAIL: who }, pack);
    assert.equal((await s.db.prepare('SELECT board_only FROM requests WHERE id = ?').bind(id).first<{ board_only: string | null }>())!.board_only, 'board', `${path} got as far as "${words}"`);
    return res;
  };
  const all = async (...tables: string[]) => JSON.stringify(await Promise.all(tables.map(async (t) => (await s.db.prepare(`SELECT * FROM ${t}`).all()).results)));

  const tree = 'M-0001';
  const [first, second] = [0, 1].map((n) => ({ action: 'map-address', address: `${pack.map!.manifest.areas[0].id}:${n}` }));
  assert.equal((await s.as(who).post(`/desk/r/${tree}`, first)).status, 303);
  const [lon, lat] = Object.values((await s.db.prepare('SELECT lon, lat FROM map_places WHERE request_id = ?').bind(tree).first<Record<string, number>>())!).map(String);
  const map = await all('map_places', 'audit_log');
  assert.equal((await click(tree, 'INSERT INTO map_places', `/desk/r/${tree}`, second)).status, 404);
  assert.equal((await click(tree, "'map:unplace'", `/desk/r/${tree}`, { action: 'map-remove' })).status, 404);
  assert.equal((await click(tree, 'INSERT INTO map_places', '/desk/map/save', { do: 'place', request: tree, lon, lat })).status, 422);
  assert.equal((await click(tree, "'map:unplace'", '/desk/map/save', { do: 'unplace', request: tree })).status, 422);
  assert.equal(await all('map_places', 'audit_log'), map);

  const asked = 'D-0001';
  s.db.exec(`DELETE FROM records_requests WHERE request_id = '${asked}'`);
  const typed: Record<string, string> = { asked_on: '2026-12-01', what: 'Minutes', came: 'site', outcome: 'open' };
  const { row } = readRecords(pack, '2026-12-20', (k) => typed[k], () => []);
  only(asked, 'board');
  assert.equal(await addRecords(s.db, row!, asked, who, new Date(), true), null);
  const id = (await addRecords(s.db, row!, asked, BOARD))!;
  const here = `/desk/board/records/requests/${id}`;
  const was = (await getRecords(s.db, id))!;
  const log = await all('records_requests', 'board_changes');
  assert.equal(await updateRecords(s.db, pack, was, { ...row!, note: 'Mine' }, who, new Date(), true), false);
  await archiveRecords(s.db, id, true, who, new Date(), true);
  assert.equal((await click(asked, "'changed'", here, { ...typed, note: 'Mine', 'form-seen': String(was.revision) })).status, 404);
  assert.equal((await click(asked, 'UPDATE records_requests SET archived', here, { 'form-action': 'archive' })).status, 303);
  assert.equal(await all('records_requests', 'board_changes'), log);
  assert.equal((await click(asked, 'FROM board_changes', here)).status, 404, 'not shown either');
  // Someone who opens what only the board sees goes on as before.
  assert.equal(await updateRecords(s.db, pack, was, { ...row!, note: 'Ours' }, BOARD), true);
});

test('a role that changes while someone is being given it is not given', async () => {
  const s = await site();
  const count = async () => (await s.db.prepare('SELECT COUNT(*) AS n FROM audit_log').first<{ n: number }>())!.n;
  const post = (db: Db, path: string, fields: Record<string, string>) =>
    handle(new Request(origin + path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), { ...s.env, DB: db, DEV_STAFF_EMAIL: BOARD }, pack);
  // "Look only" opens the board room when the administrator picks it, and is closed to it when it's saved.
  const closes = (action: string) => justBefore(s.db, `'access:${action}'`, () => s.db.exec(`UPDATE staff_roles SET access = '{"requests":"look"}', rev = rev + 1 WHERE id = 'look'`));
  await add(s, PRIYA, 'board');
  const priya = s.as(PRIYA);
  await priya.post('/desk/board/calendar/links', { 'form-action': 'make', label: 'Phone', only: 'all' });
  const before = await count();
  assert.equal((await post(closes('change'), `/desk/accounts/${await idOf(s.db, PRIYA)}`, { action: 'save', seen: '1', role: 'look' })).status, 409);
  assert.equal((await priya.get('/desk/board/projects')).status, 200, 'still a board member');
  const res = await post(closes('add'), '/desk/accounts/new', { email: ELLIS, role: 'look' });
  assert.equal(res.status, 409);
  assert.match(await res.text(), /ellis\.grant@example\.org/, 'what was typed comes back');
  assert.equal(await s.db.prepare('SELECT 1 FROM staff_accounts WHERE email = ?').bind(ELLIS).first(), null);
  assert.equal(await count(), before);
  // The next try has the role as it is now, and it closes the calendar link.
  assert.equal((await post(s.db, `/desk/accounts/${await idOf(s.db, PRIYA)}`, { action: 'save', seen: '1', role: 'look' })).status, 303);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM calendar_feeds WHERE turned_off_at IS NULL').first<{ n: number }>())!.n, 0);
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

test('a calendar link made just as its maker loses the board room opens nothing', async () => {
  const s = await site();
  await add(s, PRIYA, 'board');
  const id = await idOf(s.db, PRIYA);
  const db = justBefore(s.db, 'INSERT INTO calendar_feeds', () => s.db.exec(`UPDATE staff_accounts SET ended_at = '2026-12-20T00:00:00Z' WHERE id = ${id}`));
  const made = await handle(new Request(`${origin}/desk/board/calendar/links`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ 'form-action': 'make', label: 'Phone', only: 'all' }) }), { ...s.env, DB: db, DEV_STAFF_EMAIL: PRIYA }, pack);
  const link = /\/feed\/board\/[A-Za-z0-9_-]+\.ics/.exec(await made.text())![0];
  assert.equal((await handle(new Request(origin + link), s.env, pack)).status, 404);
  assert.equal((await s.db.prepare('SELECT COUNT(*) AS n FROM calendar_feeds WHERE turned_off_at IS NULL').first<{ n: number }>())!.n, 1, 'it was made after the others were turned off');
});

test('a file is not sent or removed once the board kept its request to itself', async () => {
  const s = await site({}, true);
  const who = 'someone@example.org';
  await withAccess(s, { requests: 'change' }, who);
  const [id, file] = ['M-0002', 'f_1234567890abcdef'];
  s.db.exec(`INSERT INTO request_files (id, request_id, added_by, kind, content_type, bytes, sha256, created_at) VALUES ('${file}', '${id}', 'requester', 'pdf', 'application/pdf', 4, 'x', '2026-12-01T00:00:00Z')`);
  const only = (by: string | null) => s.db.exec(`UPDATE requests SET board_only = ${by ? `'${by}'` : 'NULL'} WHERE id = '${id}'`);
  let [meanwhile, deleted] = [() => {}, 0];
  s.env.FILES = { get: async () => (meanwhile(), { body: new Response('%PDF').body!, size: 4 }), put: async () => undefined, delete: async () => void deleted++ } as unknown as Env['FILES'];
  const path = `/desk/r/${id}/f/${file}`;
  assert.equal((await s.as(who).get(path)).status, 200);
  meanwhile = () => only('board');
  assert.equal((await s.as(who).get(path)).status, 404);
  assert.equal((await s.as(BOARD).get(path)).status, 200, 'the board still gets it');

  only(null);
  const db = justBefore(s.db, 'FROM request_files f', () => only('board'));
  const body = new URLSearchParams({ action: 'remove-file', file });
  await handle(new Request(`${origin}/desk/r/${id}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body }), { ...s.env, DB: db, DEV_STAFF_EMAIL: who }, pack);
  const left = async () => (await s.db.prepare('SELECT removed_at FROM request_files WHERE id = ?').bind(file).first<{ removed_at: string | null }>())!.removed_at;
  assert.deepEqual([deleted, await left()], [0, null]);
  await s.as(BOARD).post(`/desk/r/${id}`, { action: 'remove-file', file });
  assert.equal(deleted, 1);
  assert.ok(await left());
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
    assert.doesNotMatch(withoutSwitch(await res.text()), /<form/, path);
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
  const lines = logged.mock.calls.map((c: { arguments: unknown[] }) => String(c.arguments[0])).join('\n');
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

test('two changes to the list at once both count, and a turn nobody gave back ends by itself', async () => {
  const cf = cloudflare([BOARD]);
  const s = await site(KEYS);
  // Cloudflare takes a moment, so both would read the same list if they didn't wait for each other.
  const quick = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
    const res = await quick(...args);
    await new Promise((done) => setTimeout(done, 20));
    return res;
  });
  const both = await Promise.all([add(s, ELLIS, 'review'), add(s, PRIYA, 'board')]);
  assert.deepEqual(both.map((r) => /did=added$/.test(r.headers.get('location')!)), [true, true]);
  assert.deepEqual(onList(cf).sort(), [BOARD, ELLIS, PRIYA].sort());
  assert.equal(await s.db.prepare('SELECT 1 FROM signin_list_turn').first(), null);

  const here = `/desk/accounts/${await idOf(s.db, ELLIS)}`;
  s.db.exec("INSERT INTO signin_list_turn (id, holder, until) VALUES (1, 'someone', unixepoch() + 60)");
  assert.match((await s.as(BOARD).post(here, { action: 'end' })).headers.get('location')!, /ended-still-listed/);
  assert.ok(onList(cf).includes(ELLIS));
  s.db.exec('UPDATE signin_list_turn SET until = unixepoch()');
  await s.as(BOARD).post(here, { action: 'unlist' });
  assert.ok(!onList(cf).includes(ELLIS));
});

test('the page never says someone can sign in when the list keeps them out or asks for more', async () => {
  const s = await site(KEYS);
  cloudflare([BOARD, ELLIS], { exclude: [{ email: { email: ELLIS } }] });
  const here = (await add(s, ELLIS, 'review')).headers.get('location')!.replace(/\?.*/, '');
  const kept = await s.as(BOARD).text(here);
  assert.match(kept, /They can't sign in\./);
  assert.doesNotMatch(kept, /so they can sign in/);
  assert.match(await s.as(BOARD).text('/desk/accounts'), /Can't sign in yet/);
  for (const more of [{ require: [{ geo: { country_code: 'US' } }] }, { exclude: [{ geo: { country_code: 'US' } }] }]) {
    mock.restoreAll();
    cloudflare([BOARD, ELLIS], more);
    const page = await s.as(BOARD).text(here);
    assert.match(page, /asks for more than an address/);
    assert.doesNotMatch(page, /so they can sign in/);
  }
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
  assert.equal((await s.as(PRIYA).get('/desk/board/projects')).status, 200);
});

test('the sample accounts have roles the site comes with', async () => {
  const { db } = await site();
  const roles = (await db.prepare('SELECT id, name, access FROM staff_roles').all<{ id: string; name: string; access: string }>()).results;
  for (const a of ACCOUNTS) assert.equal(roles.find((r) => r.id === a.role)?.name, a.roleName, a.email);
  for (const r of roles) for (const area of Object.keys(JSON.parse(r.access))) assert.ok(Object.hasOwn(AREAS, area), `${r.id} ${area}`);
});

// ---- Which version the site runs

test('the accounts page says which commit the site runs, and no other page does', async () => {
  const s = await site({}, true);
  const env = { ...s.env, DEV_STAFF_EMAIL: BOARD };
  // Late in the evening in the community's own time zone, and already the next day in UTC.
  const id = 'c0ffee1'.padEnd(40, '0');
  const known = { ...pack, commit: { id, at: '2027-01-16T03:00:00.000Z' } };
  const text = async (path: string, p: Pack = known) => (await handle(new Request(origin + path), env, p)).text();
  const html = await text('/desk/accounts');
  assert.ok(html.includes(`<a href="https://github.com/Hackshaven/Porchlight/commit/${id}">c0ffee1</a>, from <span>Jan 15, 2027</span>`));
  for (const path of ['/', '/help', '/privacy', ...PAGES.filter((p) => p !== '/desk/accounts')]) assert.ok(!(await text(path)).includes('c0ffee1'), path);
  assert.match(await text('/desk/accounts', { ...pack, commit: undefined }), /wasn't built from a Git checkout/);
});

test("a build knows its own commit, and doesn't take another repository's for it", () => {
  const top = mkdtempSync(join(tmpdir(), 'porchlight-commit-'));
  try {
    assert.equal(commitOf(top), undefined, 'a plain folder');
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: top, encoding: 'utf8', env: { ...process.env, GIT_COMMITTER_DATE: '2027-01-15T20:00:00-07:00' } }).trim();
    git('init', '--quiet');
    assert.equal(commitOf(top), undefined, 'nothing committed yet');
    git('commit', '--quiet', '--allow-empty', '-m', 'Start');
    assert.deepEqual(commitOf(top), { id: git('rev-parse', 'HEAD'), at: '2027-01-16T03:00:00.000Z' });
    mkdirSync(join(top, 'app'));
    assert.equal(commitOf(join(top, 'app')), undefined, 'a copy inside another repository');
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
