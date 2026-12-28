// Seeing the desk as another role: who may, that the pages are that role's, and that nothing is saved.
// Also what the board wrote beside its figures, which the manager's role leaves out. See docs/accounts.md.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadSamples } from '../demo/samples.ts';
import { handle, type Env } from '../src/index.ts';
import type { Pack } from '../src/types.ts';
import { readXlsx } from '../src/xlsx.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const BOARD = 'board@example.org';
const PRIYA = 'priya.shah@example.org';
const JAMIE = 'jamie.cole@example.org';
const PREVIEW = '/desk/accounts/preview';
const MANAGER = '__Host-as=manager';

/** Every page of the desk with an address of its own, from the list the Screenshots script goes through. */
const PAGES = [...new Set([...readFileSync(new URL('../scripts/screenshots.ts', import.meta.url), 'utf8').matchAll(/path: '(\/desk[^']*)'/g)].map((m) => m[1]))];

async function site() {
  const db = testDatabase();
  db.exec('CREATE TABLE demo_links (request_id TEXT PRIMARY KEY, token TEXT NOT NULL)');
  await loadSamples(db, pack, BOARD, pack.community.contacts.manager!.email!);
  const env = {
    DB: db, STAFF_EMAILS: BOARD, NOTICES: 'staff', CALENDAR_FEEDS: 'on',
    ASSETS: { fetch: async () => new Response('no', { status: 404 }) },
    WEATHER_SERVICE: (async () => Response.json({ features: [] })) as Env['WEATHER_SERVICE'],
  } as unknown as Env;
  const as = (email: string, cookie = '') => {
    const go = (path: string, init: RequestInit = {}) => handle(new Request(origin + path, { ...init, headers: { cookie, ...init.headers } }), { ...env, DEV_STAFF_EMAIL: email }, pack);
    return {
      get: (path: string) => go(path),
      post: (path: string, fields: Record<string, string> = {}) => go(path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }),
      text: async (path: string) => (await go(path)).text(),
    };
  };
  return { db, as };
}

/** Every row of the tables someone on the desk can change, to see that nothing did. */
const everything = async (db: ReturnType<typeof testDatabase>) => {
  const { results } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' ORDER BY name").all<{ name: string }>();
  const rows = await Promise.all(results.filter((t) => !/^(?:visit|seen|rate)/.test(t.name)).map(async (t) => [t.name, (await db.prepare(`SELECT * FROM "${t.name}"`).all()).results]));
  return JSON.stringify(rows);
};
const main = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
/** A page without what only looking adds: the marks on its forms. */
const unmarked = (html: string) => main(html).replace(/\?preview=1|&amp;preview=1/g, '').replaceAll(BOARD, 'someone').replaceAll(JAMIE, 'someone');

test('an administrator sees the desk as a role, and goes back', async () => {
  const s = await site();
  const list = await s.as(BOARD).text('/desk/accounts');
  assert.match(list, /<form class="seeas" method="post" action="\/desk\/accounts\/preview"><input type="hidden" name="role" value="manager"><button[^>]*>See the desk as this role<span class="sr">: Community manager<\/span>/);
  assert.doesNotMatch(list, /name="role" value="admin"/, 'they see what Administrator opens already');
  assert.doesNotMatch(list, /class="looking"/);

  const start = await s.as(BOARD).post(PREVIEW, { role: 'manager' });
  assert.deepEqual([start.status, start.headers.get('location')], [303, '/desk']);
  // It ends with the browser and never by itself: the next press would count.
  assert.equal(start.headers.get('set-cookie'), '__Host-as=manager; Path=/; HttpOnly; Secure; SameSite=Lax');

  const home = await s.as(BOARD, MANAGER).text('/desk');
  assert.match(home, /role="region" aria-label="Looking as another role"><p>You're seeing the desk as <strong>Community manager<\/strong>\. Nothing you press here is saved\.<\/p>/);
  assert.equal((await s.as(BOARD, MANAGER).get('/desk/board/contracts')).status, 403);
  assert.equal((await s.as(BOARD, MANAGER).get('/desk/accounts')).status, 403);
  assert.equal((await s.as(BOARD).get('/desk/board/contracts')).status, 200);

  const stop = await s.as(BOARD, MANAGER).post(PREVIEW);
  assert.deepEqual([stop.status, stop.headers.get('location')], [303, '/desk/accounts/roles/manager']);
  assert.match(stop.headers.get('set-cookie')!, /^__Host-as=; Path=\/; Max-Age=0;/);
});

test("each page is the one that role's people get", async () => {
  const s = await site();
  // Someone with the role and no shared address, which goes with a person and not a role.
  s.db.exec(`UPDATE mail_holders SET ended_at = '2026-12-01T00:00:00Z' WHERE email = '${JAMIE}' AND ended_at IS NULL`);
  const [me, jamie] = [s.as(BOARD, MANAGER), s.as(JAMIE)];
  let opened = 0;
  for (const path of PAGES) {
    const [mine, theirs] = [await me.get(path), await jamie.get(path)];
    assert.equal(mine.status, theirs.status, path);
    if (theirs.status === 200) opened++;
    if (!theirs.headers.get('content-type')?.startsWith('text/html')) continue;
    assert.equal(unmarked(await mine.text()), unmarked(await theirs.text()), path);
  }
  assert.ok(opened > 20, `${opened} pages open`);
});

test('nothing sent while looking is saved, whatever the form', async () => {
  const s = await site();
  const id = (await s.db.prepare("SELECT id FROM requests ORDER BY id LIMIT 1").first<{ id: string }>())!.id;
  const before = await everything(s.db);
  const me = s.as(BOARD, MANAGER);
  for (const [path, fields] of [
    [`/desk/requests/${id}`, { note: 'Made up', status: 'closed' }],
    ['/desk/board/reports/asked', { id: '2', answer: 'Yes' }],
    ['/desk/accounts/new', { email: 'new@example.org', role: 'admin' }],
    ['/desk/accounts/roles/manager', { name: 'Changed' }],
    ['/desk/map/save', {}],
    ['/desk/nothing-here', {}],
  ] as const) {
    const res = await me.post(path, fields);
    assert.equal(res.status, 403, path);
    const html = await res.text();
    assert.match(html, /<h1>Nothing was saved<\/h1>/, path);
    assert.match(html, /class="looking"/, path);
  }
  assert.equal(await everything(s.db), before);
});

test('a page left open from looking saves nothing after going back', async () => {
  const s = await site();
  const pages = ['/desk/requests', ...PAGES.filter((p) => /^\/desk\/(?:requests|board)\//.test(p))];
  let forms = 0;
  for (const path of pages) {
    const html = await s.as(BOARD, MANAGER).text(path);
    for (const [tag] of html.matchAll(/<form\b[^>]*method="post"[^>]*>/g)) {
      // Switching light and dark, or signing out, is the site's own and not the desk's.
      if (!/action="\/desk/.test(tag)) { assert.match(tag, /action="\//, tag); continue; }
      forms++;
      if (!tag.includes(PREVIEW)) assert.match(tag, /action="[^"]*[?;]preview=1[^"]*"/, `${path}: ${tag}`);
    }
  }
  assert.ok(forms > 10, `${forms} forms`);
  const before = await everything(s.db);
  const res = await s.as(BOARD).post('/desk/board/projects/new?preview=1', { title: 'A made-up project' });
  assert.equal(res.status, 403);
  assert.match(await res.text(), /That page was from when you were seeing the desk as another role/);
  assert.equal(await everything(s.db), before);
});

test('only an administrator can look as a role, and only as one there is', async () => {
  const s = await site();
  const board = await s.as(PRIYA).post(PREVIEW, { role: 'manager' });
  assert.deepEqual([board.status, board.headers.get('set-cookie')], [403, null]);
  // The cookie alone does nothing for anyone else, and can't open more for them.
  for (const role of ['manager', 'admin', 'look']) {
    const html = await s.as(PRIYA, `__Host-as=${role}`).text('/desk');
    assert.doesNotMatch(html, /class="looking"/);
    assert.equal(unmarked(html), unmarked(await s.as(PRIYA).text('/desk')));
  }
  assert.equal((await s.as(JAMIE, '__Host-as=board').get('/desk/board/contracts')).status, 403);
  for (const role of ['admin', '../x', '']) {
    assert.doesNotMatch(await s.as(BOARD, `__Host-as=${role}`).text('/desk'), /class="looking"/, role);
    assert.equal((await s.as(BOARD).post(PREVIEW, { role })).headers.get('location'), '/desk/accounts', role);
  }
});

test('a role deleted while someone looks as it leaves them looking until they go back', async () => {
  const s = await site();
  s.db.exec("INSERT INTO staff_roles (id, name, access) VALUES ('helper', 'Helper', '{\"requests\":\"change\"}')");
  const me = s.as(BOARD, '__Host-as=helper');
  assert.match(await me.text('/desk/requests'), /seeing the desk as <strong>Helper/);
  s.db.exec("DELETE FROM staff_roles WHERE id = 'helper'");
  const before = await everything(s.db);
  // A form from before they started looking has no mark, and the cookie alone has to stop it.
  const press = await me.post('/desk/board/projects/new', { title: 'A made-up project' });
  assert.equal(press.status, 403);
  assert.match(await press.text(), /Nothing was saved[\s\S]*a role that has been deleted/);
  assert.equal(await everything(s.db), before);
  const home = await me.get('/desk');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /The role you were looking as was deleted\. Nothing you press here is saved\.[\s\S]*Back to your own view/);
  assert.equal((await me.get('/desk/requests')).status, 403);
  const stop = await me.post(PREVIEW);
  assert.deepEqual([stop.status, stop.headers.get('location')], [303, '/desk/accounts']);
  assert.match(stop.headers.get('set-cookie')!, /Max-Age=0/);
});

test("the map can't be changed while looking, and the board's shared addresses stay with their people", async () => {
  const s = await site();
  const [me, board] = [s.as(BOARD, '__Host-as=board'), s.as(BOARD)];
  assert.match(await board.text('/desk/map'), /id="add-pin"/);
  assert.doesNotMatch(await me.text('/desk/map'), /id="add-pin"/);
  assert.match(await s.as(JAMIE).text('/desk'), /href="\/desk\/mail"/);
  assert.doesNotMatch(await s.as(BOARD, MANAGER).text('/desk'), /href="\/desk\/mail"/);
});

test("what the board wrote beside its figures stays off the manager's pages", async () => {
  const s = await site();
  const money = '/desk/board/money';
  const said = 'Ask the manager why';
  for (const t of ['money_funds', 'money_work', 'money_cover', 'money_accounts', 'money_homes', 'money_groups', 'money_plans', 'money_lines']) s.db.exec(`UPDATE ${t} SET note = '${said} (${t})'`);
  s.db.exec(`UPDATE money_funds SET held_note = '${said} (held)', held_cents = 100000`);
  const first = async (t: string, where = '1') => (await s.db.prepare(`SELECT id FROM ${t} WHERE ${where} ORDER BY id LIMIT 1`).first<{ id: number }>())!.id;
  const [plan, fund] = [await first('money_plans'), await first('money_funds')];
  const work = (await s.db.prepare('SELECT id, fund_id FROM money_work LIMIT 1').first<{ id: number; fund_id: number }>())!;
  const account = (await s.db.prepare('SELECT code FROM money_accounts LIMIT 1').first<{ code: string }>())!.code;
  // A note someone changed is in the page's history too.
  s.db.exec(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new) VALUES ('fund', '${fund}', '2026-12-01T00:00:00Z', '${BOARD}', 'changed', 'note', '${said} (old)', '${said} (new)')`);
  const pages = [
    `${money}/reserves/${fund}`, `${money}/reserves/${fund}?history=all`, `${money}/reserves/${work.fund_id}/work/${work.id}`, `${money}/insurance`, `${money}/insurance/${await first('money_cover')}`, `${money}/accounts/${account}`,
    `${money}/dues/${plan}`, `${money}/dues/${plan}/costs/${await first('money_lines', `plan_id = ${plan}`)}`, `${money}/dues/rules/homes/${await first('money_homes')}`, `${money}/dues/rules/groups/${await first('money_groups')}`,
  ];
  for (const path of pages) {
    const theirs = await s.as(JAMIE).get(path);
    assert.equal(theirs.status, 200, path);
    assert.ok(!(await theirs.text()).includes(said), path);
    assert.ok((await s.as(PRIYA).text(path)).includes(said), `${path}, for the board`);
    assert.ok(!(await s.as(BOARD, MANAGER).text(path)).includes(said), `${path}, as the manager`);
  }
  // Notes are left out before the history is cut, so a page full of them doesn't hide the rest or the link to it.
  for (let n = 0; n < 101; n++) s.db.exec(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new) VALUES ('fund', '${fund}', '2026-12-${n % 2 ? '03' : '02'}T00:00:00Z', '${BOARD}', 'changed', 'note', '', '${said}'), ('fund', '${fund}', '2026-11-01T00:00:00Z', '${BOARD}', 'changed', 'name', 'Made up ${n}', 'Older')`);
  const cut = await s.as(JAMIE).text(pages[0]);
  assert.ok(!cut.includes(said));
  assert.equal(/<ul class="history">([\s\S]*?)<\/ul>/.exec(cut)![1].match(/<li>/g)!.length, 100);
  assert.match(cut, /Show the whole history/);
  assert.equal((await s.as(JAMIE).text(pages[1])).match(/<del>Made up \d+<\/del>/g)?.length, 101);
  // The spreadsheet of a dues plan has a column of notes.
  const book = async (email: string) => {
    const sheets = await readXlsx(new Uint8Array(await (await s.as(email).get(`${money}/dues/${plan}.xlsx`)).arrayBuffer()));
    return (await Promise.all(sheets.map(async (x) => [...(await x.rows()).values()].flatMap((r) => [...r.values()].map(String))))).flat().join('\n');
  };
  assert.ok((await book(PRIYA)).includes(said));
  const theirs = await book(JAMIE);
  assert.ok(theirs.length > 500 && !theirs.includes(said));
  // The figure itself stays.
  assert.match(await s.as(JAMIE).text(pages[0]), /\$1,000/);
  // Whoever keeps these pages reads the notes, with or without the contracts.
  s.db.exec(`UPDATE staff_roles SET access = '{"money":"change"}' WHERE id = 'manager'`);
  assert.ok((await s.as(JAMIE).text(pages[0])).includes(said));
});
