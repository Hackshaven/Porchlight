import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSamples } from '../demo/samples.ts';
import { addItem, byUrgency, type Need } from '../src/board.ts';
import type { Database, Statement } from '../src/db.ts';
import { deskHomeFor, type DeskHome } from '../src/desk-home.ts';
import { handle, type Env } from '../src/index.ts';
import { deskHome } from '../src/pages-desk-home.ts';
import { EVERYTHING, mayOpenDesk, readAccess, type Access, type DeskUser } from '../src/roles.ts';
import { timeZoneOf } from '../src/requests.ts';
import { dueDate, today } from '../src/clocks.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const MANAGER = 'jamie.cole@example.org';

/** A site, with the demo's made-up records or with none, and a browser signed in as someone. */
async function site(samples = true) {
  const db = testDatabase();
  if (samples) {
    db.exec('CREATE TABLE demo_links (request_id TEXT PRIMARY KEY, token TEXT NOT NULL)');
    await loadSamples(db, pack, BOARD, pack.community.contacts.manager!.email!);
  }
  // Somebody has each of the board's addresses, as on a site that is up and running.
  else for (const o of pack.community.mail!.offices) db.exec(`INSERT INTO mail_holders (office, email, name, started_at, started_by) VALUES ('${o.id}', '${BOARD}', 'Casey Birch', '2026-12-01', '${BOARD}')`);
  const get = (email: string, path = '/desk', p = pack, over: Partial<Env> = {}) =>
    handle(new Request(origin + path), { DB: db, ASSETS: { fetch: async () => new Response('no', { status: 404 }) }, STAFF_EMAILS: BOARD, DEV_STAFF_EMAIL: email, ...over } as unknown as Env, p);
  /** Gives someone a role that opens just this, and signs them in. */
  const withAccess = async (access: Partial<Access>) => {
    db.exec(`INSERT OR REPLACE INTO staff_roles (id, name, access) VALUES ('test', 'Test', '${JSON.stringify(access)}'); INSERT OR IGNORE INTO staff_accounts (email, role, added_at, added_by) VALUES ('someone@example.org', 'test', '2026-12-01T00:00:00Z', '${BOARD}')`);
    return (await get('someone@example.org')).text();
  };
  return { db, get, withAccess, text: async (email: string, path = '/desk') => (await get(email, path)).text() };
}

const user = (access: Partial<Access>): DeskUser => ({ who: 'x', canAct: true, access: readAccess('test', JSON.stringify(access)) });
const day = today(timeZoneOf(pack));
const h1 = (html: string) => /<h1>([^<]*)<\/h1>/.exec(html)?.[1];
const main = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const headings = (html: string) => [...main(html).matchAll(/<h2(?! class="sr")[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
const cards = (html: string) => [...main(html).matchAll(/<li class="need [^"]*"><p class="label">([^<]*)<\/p><h3>([^<]*)<\/h3>/g)].map((m) => m[2]);

test('the board opens the desk on what needs it, with the requests and its own work below', async () => {
  const s = await site();
  const html = await s.text(BOARD);
  assert.match(h1(html)!, /^\d+ things need the board$/);
  assert.ok(cards(html).length >= 6);
  const seen = headings(html).join('\n');
  for (const part of [/^Open requests \(\d+\)$/m, /^Coming up$/m, /^What changed this week$/m, /^Open projects$/m]) assert.match(seen, part);
  assert.match(main(html), /href="\/desk\/requests">All open requests</);
  assert.doesNotMatch(main(html), /Also open to you|What you can open/, 'the menu has every page');
  assert.match(html, /<a href="\/desk" aria-current="page">Home<\/a>/);
});

test('the management company opens the desk on its own part, and nothing there is the board\'s', async () => {
  const s = await site();
  const html = await s.text(MANAGER);
  assert.match(h1(html)!, /^\d+ things? needs? you$/);
  const seen = headings(html);
  assert.ok(seen.some((x) => x.startsWith('Open requests (')));
  for (const part of ['Board meetings', 'Next reports', 'Also open to you']) assert.ok(seen.includes(part), part);
  for (const part of ['Coming up', 'What changed this week', 'Open projects']) assert.ok(!seen.includes(part), part);
  assert.match(cards(html).join('\n'), /financial reports? .*should be in by now/i);
  assert.match(main(html), /Add (?:it|them) here so the board can read (?:it|them)\./);
  // The board's own words are in what it asked, which comes first.
  const asks = /<section class="card asks"[\s\S]*?<\/section>/.exec(html)![0];
  assert.ok(html.indexOf(asks) < html.indexOf('<ul class="needs">'));
  assert.doesNotMatch(main(html).replace(asks, ''), /ask (?:the manager|for the rest)|Trying it out|contract|projects? comes?/i);
  // The next meeting has a draft packet: checking it is one card, and the meeting isn't another.
  assert.equal(cards(html).filter((t) => t.includes('Quarterly board meeting')).length, 1);
  s.db.exec('DELETE FROM board_packets');
  assert.match(await s.text(MANAGER), /<h3>Quarterly board meeting<\/h3><p>No packet yet\.<\/p>/);
  const projects = (await s.db.prepare("SELECT title FROM board_items WHERE kind = 'project'").all<{ title: string }>()).results;
  assert.ok(projects.length > 3);
  for (const p of projects) assert.ok(!html.includes(p.title), p.title);
  assert.ok(!html.includes('C-0002'), 'a request sent to only the board');
});

test('a meeting without a packet is not hidden behind ones that have theirs', async () => {
  const s = await site(false);
  const manager = user({ meetings: 'change' });
  for (const [i, ahead] of [5, 12, 30].entries()) {
    const { id } = await addItem(s.db, 'date', { date: dueDate(day, ahead, 'calendar'), title: `Meeting ${i + 1}`, category: 'Meeting' }, BOARD);
    if (i < 2) await s.db.prepare("INSERT INTO board_packets (meeting_id, summary, drafted_by, status, created_by, updated_by) VALUES (?, '- Budget', 'person', 'checked', 'x', 'x')").bind(id).run();
  }
  assert.deepEqual((await deskHomeFor(s.db, pack, day, manager)).needs.map((n) => n.title), ['Meeting 3']);
});

test('a role with neither the board room nor the meetings hears nothing about the next meeting', async () => {
  const s = await site();
  const html = main(await s.withAccess({ requests: 'change', answers: 'change' }));
  assert.doesNotMatch(html, /meeting/i);
  const home = await deskHomeFor(s.db, pack, day, user({ requests: 'change', answers: 'change' }));
  assert.deepEqual([home.meeting, home.meetings, home.upcoming, home.projects, home.changes], [null, [], [], [], []]);
  assert.match(main(await s.withAccess({ requests: 'change', meetings: 'look' })), /days? to the .* meeting/);
});

test('the first report is on the way when the schedule says where it starts', async () => {
  const s = await site(false);
  const from = day.slice(0, 7);
  const starts = (more: object) => ({ ...pack, board: { ...pack.board!, reports: { financials: { due: 15, ...more } } } }) as Pack;
  const home = await deskHomeFor(s.db, starts({ from }), day, user({ reports: 'change' }));
  assert.deepEqual(home.reports.map((r) => [r.kind, r.period]), [['financial', from]]);
  assert.ok(!home.needs.some((n) => n.tone === 'late'), 'and none is late');
  assert.match(main(await (await s.get(BOARD, '/desk', starts({ from }))).text()), /Nothing needs the board/);
  // A year of months nobody added is still not late on a site that never had a report.
  assert.deepEqual((await deskHomeFor(s.db, starts({ from: '2020-01' }), day, user({ reports: 'change' }))).needs.filter((n) => n.tone === 'late'), []);
  assert.deepEqual((await deskHomeFor(s.db, starts({}), day, user({ reports: 'change' }))).reports, []);
});

test('people outside the board room hear only of what they can do something about', async () => {
  const s = await site();
  assert.ok(cards(await s.withAccess({ requests: 'change', news: 'look' })).length);
  const looking = await s.withAccess({ requests: 'look', reports: 'look', reviews: 'look', answers: 'look', people: 'look' });
  assert.equal(h1(looking), 'Nothing needs you right now');
  assert.deepEqual(cards(looking), []);
  assert.match(main(looking), /When something does, it shows here/);
  assert.ok(headings(looking).some((x) => x.startsWith('Open requests (')), 'they still see the requests');
  // Someone who looks in on the board room sees what the board does.
  const board = await s.withAccess({ board: 'look', requests: 'look' });
  assert.match(h1(board)!, /need the board$/);
  assert.doesNotMatch(main(board), /<form/);
});

test('every link on the front page opens for the person who sees it', async () => {
  const s = await site();
  for (const access of [EVERYTHING, { requests: 'change', meetings: 'change', reports: 'change', money: 'look' }, { board: 'look' }, { reviews: 'change', forms: 'look' }, { answers: 'change', people: 'change' }, { meetings: 'look', money: 'look' }] as Array<Partial<Access>>) {
    const { accounts: _, ...most } = access;
    const html = await s.withAccess(most);
    const links = [...new Set([...html.matchAll(/(?:href|action)="(\/desk[^"#?]*)/g)].map((m) => m[1]))].filter((l) => l !== '/desk/sign-out');
    assert.ok(links.length > 2, JSON.stringify(most));
    for (const link of links) {
      assert.ok(mayOpenDesk(user(most), link), `${JSON.stringify(most)} leads to ${link}`);
      if (!link.endsWith('/feedback')) assert.ok((await s.get('someone@example.org', link)).status < 400, link);
    }
  }
});

test('an empty desk says so in a line for each part', async () => {
  const s = await site(false);
  const html = await s.text(BOARD);
  assert.equal(h1(html), 'Nothing needs the board right now');
  assert.match(main(html), /<p>When something does, it shows here, the most urgent first\.<\/p>/);
  for (const line of ['No open requests.', 'Nothing on the calendar yet.', 'Nothing changed in the last week.']) assert.ok(main(html).includes(`<p>${line}</p>`), line);
  assert.match(main(html), /href="\/desk\/requests\?show=closed">Closed requests</);
  const manager = await s.withAccess({ requests: 'change', meetings: 'change', reports: 'change' });
  assert.equal(h1(manager), 'Nothing needs you right now');
  for (const line of ['No open requests.', 'No meeting is on the calendar yet.', 'No report is on the way.']) assert.ok(main(manager).includes(`<p>${line}</p>`), line);
});

test('a site with no board room has a front page too', async () => {
  const s = await site();
  const { board: _, ...rest } = pack;
  const res = await s.get(BOARD, '/desk', rest as Pack);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(h1(html)!, /need you$/);
  assert.doesNotMatch(html, /\/desk\/board|Trying it out/);
  assert.ok(headings(html).includes('Also open to you'));
});

test('old addresses still lead somewhere', async () => {
  const s = await site();
  const to = async (email: string, path: string) => (await s.get(email, path)).headers.get('location');
  assert.equal(await to(BOARD, '/desk/board'), '/desk');
  assert.equal(await to(BOARD, '/desk?show=closed'), '/desk/requests?show=closed');
  assert.equal(await to('ellis.grant@example.org', '/desk'), '/desk/reviews', 'someone with one part goes straight to it');
  assert.match(await s.text(BOARD, '/desk/requests?show=closed'), /M-0001/);
  assert.equal((await s.get('nobody@example.org')).status, 403);
});

test('reviews, answers and people who wait get a card, once', async () => {
  const s = await site();
  const all = { ...user({}), access: EVERYTHING };
  const about = (h: DeskHome, href: RegExp) => h.needs.filter((n) => href.test(n.href));
  const home = await deskHomeFor(s.db, pack, day, all);
  assert.equal(about(home, /^\/desk\/people$/).length, 1);
  assert.match(about(home, /^\/desk\/people$/)[0].title, /^\d+ (?:person|people) who signed in (?:isn|aren)'t linked to a home$/);
  // An application with a card for its deadline isn't in the reviews' card as well.
  const dated = home.needs.map((n) => /^\/desk\/r\/(A-\d+)$/.exec(n.href)?.[1]).filter(Boolean) as string[];
  for (const n of about(home, /^\/desk\/reviews/)) for (const id of dated) assert.ok(!`${n.text} ${n.href}`.includes(id), id);
  // Nor is one whose deadline is only in the card for the rest of them.
  const soon = dueDate(day, 9, 'calendar');
  for (let i = 1; i <= 6; i++) {
    const id = `A-01${String(i).padStart(2, '0')}`;
    s.db.exec(`INSERT INTO requests (id, kind, title, body, status, tracking_hash) VALUES ('${id}', 'architectural', 'Made-up change ${i}', 'x', 'reviewing', 'hash-${i}');
      INSERT INTO clocks (request_id, rule_id, label, started_on, due_on) VALUES ('${id}', 'architectural-decision', 'Architectural decision', '${day}', '${soon}')`);
  }
  const many = await deskHomeFor(s.db, pack, day, all);
  const rest = many.needs.find((n) => /more request deadlines/.test(n.title))!;
  assert.ok(rest.requests!.some((id) => id.startsWith('A-01')));
  for (const n of about(many, /^\/desk\/reviews/)) for (const id of rest.requests!) assert.ok(!`${n.title} ${n.text} ${n.href}`.includes(id), id);
  const reviewer = await deskHomeFor(s.db, pack, day, user({ reviews: 'change', forms: 'look' }));
  assert.ok(about(reviewer, /^\/desk\/reviews/).length === 1 && reviewer.needs.length === 1, 'and a reviewer who has no requests gets one');
  assert.equal(reviewer.requests, null);
  const { signIn: _, ...noSignIn } = pack.community;
  assert.equal(about(await deskHomeFor(s.db, { ...pack, community: noSignIn as Pack['community'] }, day, all), /people/).length, 0);
});

test('a long list folds after six, and a short one shows whole', () => {
  const need = (i: number): Need => ({ tone: 'info', label: `Label ${i}`, title: `Thing ${i}`, text: '', href: '/desk/news', action: 'Open', when: day });
  const page = (n: number) =>
    deskHome(pack, { staff: BOARD, user: { ...user({}), access: EVERYTHING }, canAct: true, path: '/desk', thanks: false, today: day } as Parameters<typeof deskHome>[1], {
      needs: Array.from({ length: n }, (_, i) => need(i + 1)), projects: [], upcoming: [], meeting: null, meetings: [], packets: [], reports: [], changes: [], requests: [], questions: [], connect: false,
    });
  assert.equal(h1(page(1)), '1 thing needs the board');
  assert.equal(cards(page(9)).length, 9);
  assert.ok(!headings(page(9)).some((x) => x.startsWith('And ')));
  const long = page(12);
  assert.equal(h1(long), '12 things need the board');
  assert.equal(cards(long).length, 6);
  assert.ok(headings(long).includes('And 6 more'));
  for (let i = 1; i <= 12; i++) assert.equal(long.split(`>Thing ${i}<`).length - 1, 1, `thing ${i} is there once`);
});

test('what is late comes first, then what is due soon', () => {
  const need = (tone: Need['tone'], when: string) => ({ tone, when }) as Need;
  const order = [need('info', '2027-01-01'), need('soon', '2027-01-09'), need('late', '2027-01-08'), need('soon', '2027-01-03'), need('late', '2026-12-01')].sort(byUrgency);
  assert.deepEqual(order.map((n) => `${n.tone} ${n.when}`), ['late 2026-12-01', 'late 2027-01-08', 'soon 2027-01-03', 'soon 2027-01-09', 'info 2027-01-01']);
});

test("the front page stays well under the database's limit on questions for one visit", async () => {
  const s = await site();
  let asked = 0;
  const counted = (st: Statement): Statement => ({ bind: (...v) => counted(st.bind(...v)), first: () => (asked++, st.first()), all: () => (asked++, st.all()), run: () => (asked++, st.run()) }) as Statement;
  const DB = { prepare: (sql: string) => counted(s.db.prepare(sql)), batch: (list: Statement[]) => ((asked += list.length), s.db.batch(list)) } as unknown as Database;
  const res = await s.get(BOARD, '/desk', pack, { DB } as Partial<Env>);
  assert.equal(res.status, 200);
  // Cloudflare's free plan allows 50.
  assert.ok(asked > 10 && asked <= 35, `${asked} questions`);
});
