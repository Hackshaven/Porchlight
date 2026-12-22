import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { parseCsv, toCsv } from '../src/csv.ts';
import { applyImport, boardSummary, getItem, listItems, planImport, readCsv, readDate, statusGroup, addItem, changesFor } from '../src/board.ts';
import { dueDate, today } from '../src/clocks.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { DeskUser } from '../src/access.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const day = (ahead: number) => dueDate(today(timeZoneOf(pack)), ahead, 'calendar');
const written = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));

function envWithDb(): Env {
  return { DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff };
}

const get = (env: Env, path: string, p: Pack = pack, as?: DeskUser) => handle(new Request(`${origin}${path}`), env, p, undefined, as);
const post = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

/** A tracker the way the demo's spreadsheet would save it. */
function trackerCsv(meeting: string): string {
  return toCsv([
    ['ID', 'Project', 'Type', 'Vendor', 'Cost', 'Lead', 'Status', 'Next step', 'Due', 'Updated', 'Links', 'Notes nobody uses'],
    ['T-1', 'Prune the street trees', 'Grounds', 'Example Tree Care', '$5,100', 'Casey', 'In progress', 'Pick a dry week.\nTell the owners.', `${written(meeting)} meeting`, '2026-12-01', 'Bid: https://example.org/bid', 'x'],
    ['T-2', 'Fix the pool gate', 'Amenities', '', '', 'Morgan', 'On hold', 'Wait for spring.', '', '', '', ''],
    ['F-1', 'Renew the snow contract', 'Finance', '', '=SUM(A1)', 'Casey', 'Done', '', '', '', '', ''],
  ]);
}

test('CSV reads quotes, line breaks and a byte order mark, and writes them back', () => {
  const text = '\ufeffID,Project,Note\r\nT-1,"Fence, north side","Two\nlines and ""quotes"""\r\n\r\nT-2,Gate,\n';
  const rows = parseCsv(text);
  assert.deepEqual(rows, [['ID', 'Project', 'Note'], ['T-1', 'Fence, north side', 'Two\nlines and "quotes"'], ['T-2', 'Gate', '']]);
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});

test('CSV exports keep spreadsheets from running a cell as a formula', () => {
  const out = toCsv([['=HYPERLINK("https://example.org")', '+1', '-2', '@x', 'plain']]);
  assert.match(out, /^"'=HYPERLINK\(""https:\/\/example.org""\)",'\+1,'-2,'@x,plain\r\n$/);
  assert.deepEqual(parseCsv(out), [['=HYPERLINK("https://example.org")', '+1', '-2', '@x', 'plain']]);
});

test('dates are read from the ways people write them', () => {
  assert.equal(readDate('Mar 4, 2027 meeting'), '2027-03-04');
  assert.equal(readDate('March 4 2027'), '2027-03-04');
  assert.equal(readDate('2027-05-03'), '2027-05-03');
  assert.equal(readDate('due 11/1/2027'), '2027-11-01');
  assert.equal(readDate('Feb 30, 2027'), null);
  assert.equal(readDate('next meeting'), null);
  assert.equal(readDate(''), null);
});

test('statuses group into active, paused and finished from the pack', () => {
  assert.equal(statusGroup(pack, 'On hold'), 'waiting');
  assert.equal(statusGroup(pack, 'done'), 'done');
  assert.equal(statusGroup(pack, 'Waiting on bids'), 'active');
  assert.equal(statusGroup(pack, null), 'active');
});

test('a spreadsheet import shows what would change, then makes the changes and records them', async () => {
  const db = testDatabase();
  const meeting = day(10);
  const parsed = readCsv(pack, 'project', trackerCsv(meeting));
  assert.deepEqual(parsed.ignored, ['Notes nobody uses'], 'computed columns are skipped quietly; unknown ones are named');
  assert.equal(parsed.rows.length, 3);
  const plan = await planImport(db, 'project', parsed.rows);
  assert.equal(plan.adds.length, 3);
  assert.equal((await listItems(db, 'project')).length, 0, 'planning changes nothing');

  assert.deepEqual(await applyImport(db, 'project', parsed.rows, staff), { added: 3, changed: 0 });
  const t1 = (await getItem(db, 'project', 'T-1'))!;
  assert.equal(t1.on_date, meeting, "a project's date comes from its due text");
  assert.equal(t1.owner, 'Casey');
  assert.equal(t1.fields.vendor, 'Example Tree Care');
  assert.equal(t1.fields.next, 'Pick a dry week.\nTell the owners.');
  assert.equal((await getItem(db, 'project', 'F-1'))!.fields.amount, '=SUM(A1)', 'kept as text, never run');

  const again = await planImport(db, 'project', readCsv(pack, 'project', trackerCsv(meeting)).rows);
  assert.equal(again.unchanged, 3, 'the same file changes nothing');

  const edited = trackerCsv(meeting).replace('In progress', 'Approved');
  const second = readCsv(pack, 'project', edited);
  const plan2 = await planImport(db, 'project', second.rows);
  assert.equal(plan2.changes.length, 1);
  assert.deepEqual(plan2.changes[0].changes, [{ key: 'status', old: 'In progress', new: 'Approved' }]);
  assert.deepEqual(await applyImport(db, 'project', second.rows, staff), { added: 0, changed: 1 });
  const history = await changesFor(db, 'project', 'T-1');
  assert.equal(history[0].field, 'status');
  assert.equal(history[0].via, 'import');
});

test('imports leave out rows they cannot use and say why', async () => {
  const csv = toCsv([['ID', 'Project'], ['T-1', 'Fence'], ['T-1', 'Gate'], ['bad id!', 'Pond'], ['', '']]);
  const parsed = readCsv(pack, 'project', csv);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.problems.length, 2);
  assert.match(parsed.problems.join(' '), /Row 3 was left out: Another row already has the ID T-1/);
  assert.match(readCsv(pack, 'project', 'Owner,Status\nCasey,Open\n').problems[0], /needs a "Project" column/);
  assert.match(readCsv(pack, 'date', 'Date,What\nsoon,Budget\n').problems[0], /Row 2 was left out/);
});

test('the front page puts the next meeting, late projects and close deadlines first', async () => {
  const db = testDatabase();
  const meeting = day(10);
  await applyImport(db, 'project', readCsv(pack, 'project', trackerCsv(meeting)).rows, staff);
  await addItem(db, 'project', { id: 'L-1', title: 'Late thing', status: 'Open', due: written(day(-2)) }, staff);
  await addItem(db, 'date', { date: meeting, title: 'Quarterly board meeting', category: 'Meeting' }, staff);
  await addItem(db, 'date', { date: day(5), title: 'Insurance certificates', category: 'Insurance', note: 'Send them. Then file.' }, staff);
  await addItem(db, 'date', { date: day(90), title: 'Far away', category: 'Finance' }, staff);
  const s = await boardSummary(db, pack, today(timeZoneOf(pack)));
  assert.deepEqual(s.needs.map((n) => n.title), ['Late thing', 'Insurance certificates', '1 project comes to the Quarterly board meeting']);
  assert.equal(s.needs[0].tone, 'late');
  assert.equal(s.needs[1].text, 'Send them.');
  assert.deepEqual(s.meeting?.projects.map((p) => p.id), ['T-1'], 'paused and finished projects stay off the agenda');
  assert.deepEqual(s.projects.map((p) => p.id), ['L-1', 'T-1', 'T-2'], 'finished projects are left out');
  assert.ok(s.changes.some((c) => c.includes('T-1 was added from the spreadsheet')));
});

test('the board room needs the pack, a database and a staff sign-in', async () => {
  const env = envWithDb();
  const { board: _, ...noBoard } = pack;
  assert.equal((await get(env, '/desk/board', noBoard as Pack)).status, 404);
  assert.equal((await handle(new Request('https://hoa.example.org/desk/board'), env, pack)).status, 403);
  const res = await get(env, '/desk/board');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.text();
  assert.match(body, /Nothing needs the board right now/);
  assert.match(body, /Prototype/);
  assert.match(body, /Ideas for later/);
  assert.match(await (await get(env, '/desk')).text(), /href="\/desk\/board"/, 'the desk links to it');
});

test('staff add, change and archive a project, and every change is kept', async () => {
  const env = envWithDb();
  const add = await post(env, '/desk/board/projects/new', { action: 'save', id: 'G-9', title: 'Pond pump', owner: 'Casey', status: 'Open', due: written(day(10)), links: 'Bid: https://example.org/bid\njavascript:alert(1)' });
  assert.equal(add.status, 303);
  assert.equal(add.headers.get('location'), '/desk/board/projects/G-9?saved=1');
  const page = await (await get(env, '/desk/board/projects/G-9')).text();
  assert.match(page, /G-9: Pond pump/);
  assert.match(page, /<a href="https:\/\/example.org\/bid" rel="noreferrer">Bid<\/a>/);
  assert.doesNotMatch(page, /href="javascript/);
  const dup = await post(env, '/desk/board/projects/new', { action: 'save', id: 'G-9', title: 'Again' });
  assert.equal(dup.status, 422);
  assert.match(await dup.text(), /already has the ID G-9/);

  assert.equal((await post(env, '/desk/board/projects/G-9', { action: 'save', title: 'Pond pump', status: 'Approved' })).status, 303);
  const changed = await (await get(env, '/desk/board/projects/G-9')).text();
  assert.match(changed, /<strong>Status<\/strong> <del>Open<\/del> → Approved/);
  const blank = await post(env, '/desk/board/projects/G-9', { action: 'save', title: '' });
  assert.equal(blank.status, 422);
  assert.match(await blank.text(), /Give the project a name/);

  await post(env, '/desk/board/projects/G-9', { action: 'archive' });
  assert.doesNotMatch(await (await get(env, '/desk/board/projects')).text(), /Pond pump/);
  assert.match(await (await get(env, '/desk/board/projects?show=archived')).text(), /Pond pump/);
  assert.equal((await get(env, '/desk/board/projects/nope')).status, 404);
});

test('a viewer sees the board room without its forms', async () => {
  const env = envWithDb();
  await post(env, '/desk/board/projects/new', { action: 'save', title: 'Pond pump' });
  const viewer = { who: 'service token (read-only)', canAct: false };
  const body = await (await get(env, '/desk/board/projects/P-1', pack, viewer)).text();
  assert.match(body, /P-1: Pond pump/);
  assert.doesNotMatch(body, /<form method="post"/);
  assert.equal((await post(env, '/desk/board/feedback', { text: 'hi', page: '/desk/board' }, viewer)).status, 403);
});

test('feedback goes back to the page it came from, and only to a board page', async () => {
  const env = envWithDb();
  const res = await post(env, '/desk/board/feedback', { text: 'Show last meeting too.', page: '/desk/board/calendar' });
  assert.equal(res.headers.get('location'), '/desk/board/calendar?thanks=1');
  assert.match(await (await get(env, '/desk/board/calendar?thanks=1')).text(), /Your note is saved/);
  const away = await post(env, '/desk/board/feedback', { text: 'Elsewhere', page: 'https://example.org/' });
  assert.equal(away.headers.get('location'), '/desk/board?thanks=1');
  await post(env, '/desk/board/feedback', { text: 'Would help', page: '/desk/board', about: 'minutes' });
  let list = await (await get(env, '/desk/board/feedback')).text();
  assert.match(list, /Show last meeting too/);
  assert.match(list, /about Minutes drafts/);
  assert.match(list, /aria-label="3 not done"/);
  await post(env, '/desk/board/feedback', { action: 'done', id: '1' });
  list = await (await get(env, '/desk/board/feedback')).text();
  assert.match(list, /aria-label="2 not done"/);
});

test('a meeting page lists its projects and records decisions', async () => {
  const env = envWithDb();
  const meeting = day(10);
  await post(env, '/desk/board/calendar/new', { action: 'save', date: meeting, title: 'Quarterly board meeting', category: 'Meeting' });
  await post(env, '/desk/board/projects/new', { action: 'save', id: 'T-1', title: 'Prune the trees', status: 'Open', due: `${written(meeting)} meeting` });
  const next = await get(env, '/desk/board/meeting/next');
  assert.equal(next.status, 200);
  const page = await next.text();
  assert.match(page, /Projects that come to this meeting \(1\)/);
  assert.match(page, /Prune the trees/);
  const bad = await post(env, '/desk/board/decisions', { decided_on: meeting, text: '', result: 'Passed', back: `/desk/board/meeting/${meeting}` });
  assert.equal(bad.status, 422);
  const ok = await post(env, '/desk/board/decisions', { decided_on: meeting, text: 'Approved the pruning for $5,100.', result: 'Passed', vote: '3 to 0', project_id: 'T-1', back: `/desk/board/meeting/${meeting}` });
  assert.equal(ok.headers.get('location'), `/desk/board/meeting/${meeting}`);
  assert.match(await (await get(env, `/desk/board/meeting/${meeting}`)).text(), /Approved the pruning for \$5,100\./);
  assert.match(await (await get(env, '/desk/board/projects/T-1')).text(), /Approved the pruning/);
  await post(env, '/desk/board/decisions', { action: 'remove', id: '1' });
  assert.doesNotMatch(await (await get(env, '/desk/board/decisions')).text(), /Approved the pruning/);
  assert.equal((await get(env, `/desk/board/meeting/${day(11)}`)).status, 404);
});

test('the tracker comes in from a pasted spreadsheet and goes back out as one', async () => {
  const env = envWithDb();
  const csv = trackerCsv(day(10));
  const preview = await post(env, '/desk/board/import?kind=project', { step: 'preview', text: csv });
  assert.equal(preview.status, 200);
  const body = await preview.text();
  assert.match(body, /3 to add, 0 to change, 0 the same/);
  assert.match(body, /Notes nobody uses/);
  assert.equal((await get(env, '/desk/board/projects')).status, 200);
  const apply = await post(env, '/desk/board/import?kind=project', { step: 'apply', csv });
  assert.equal(apply.headers.get('location'), '/desk/board/projects?imported=3-0');
  assert.match(await (await get(env, '/desk/board/projects?imported=3-0')).text(), /3 added, 0 changed/);

  const out = await get(env, '/desk/board/projects.csv');
  assert.equal(out.headers.get('content-type'), 'text/csv; charset=utf-8');
  assert.match(out.headers.get('content-disposition') || '', /^attachment; filename="projects-\d{4}-\d{2}-\d{2}\.csv"$/);
  const rows = parseCsv(await out.text());
  assert.deepEqual(rows[0], ['ID', 'Project', 'Type', 'Vendor', 'Cost', 'Lead', 'Status', 'Next step', 'Due', 'Updated', 'Links']);
  assert.equal(rows.find((r) => r[0] === 'F-1')![4], '=SUM(A1)', 'read back as text');
  assert.match(await (await get(env, '/desk/board/projects.csv')).text(), /'=SUM\(A1\)/, 'guarded in the file');
});

test('the pack check catches board settings the board room cannot use', async () => {
  const { boardProblems } = await import('../src/validate.ts');
  assert.deepEqual(boardProblems(pack.board!), []);
  const errors = boardProblems({
    prototype: '',
    projects: { columns: [{ key: 'id', label: 'ID' }, { key: 'id', label: 'Id' }, { key: 'Bad Key', label: 'x' }, { key: 'date', label: 'When' }], waiting: ['On hold', 3 as unknown as string] },
    calendar: { columns: [{ key: 'title', label: 'Item' }] },
    coming: [{ id: 'x', title: 'X', text: 'x' }, { id: 'x', title: 'Y', text: 'y' }],
  });
  for (const want of [/prototype/, /"id" twice/, /label "Id" twice/, /"Bad Key" needs a key/, /needs a "title" column/, /use "due"/, /lists of words/, /needs a "date" column/, /"x" twice/]) {
    assert.ok(errors.some((e) => want.test(e)), `${want} in ${errors.join(' | ')}`);
  }
});

test('two meetings in the next weeks each get a card, so the one with projects is not hidden', async () => {
  const db = testDatabase();
  await addItem(db, 'date', { date: day(12), title: 'Organizational meeting', category: 'Meeting' }, staff);
  await addItem(db, 'date', { date: day(41), title: 'First quarter meeting', category: 'Meeting' }, staff);
  await addItem(db, 'date', { date: day(41), title: 'Tax forms due', category: 'Taxes' }, staff);
  await addItem(db, 'project', { id: 'T-2', title: 'Pruning bids', status: 'Deferred', due: `${written(day(41))} meeting` }, staff);
  await addItem(db, 'project', { id: 'E-1', title: 'Meter pedestal', status: 'Tabled', due: `${written(day(41))} meeting` }, staff);
  await addItem(db, 'project', { id: 'G-1', title: 'Ratify officers', status: 'Open', due: `${written(day(41))} meeting` }, staff);
  const s = await boardSummary(db, pack, today(timeZoneOf(pack)));
  assert.deepEqual(s.needs.map((n) => n.title), ['Organizational meeting', '3 projects come to the First quarter meeting']);
  assert.equal(s.needs[1].text, 'T-2, E-1, G-1', 'paused projects still come to the meeting they are due at');
});

test('every address in a documents cell becomes a link', async () => {
  const env = envWithDb();
  await post(env, '/desk/board/projects/new', { action: 'save', id: 'F-4', title: 'Reserve study', links: 'https://docs.google.com/document/d/abc/edit https://drive.google.com/drive/folders/xyz\nScorecard: https://docs.google.com/spreadsheets/d/def/edit' });
  const page = await (await get(env, '/desk/board/projects/F-4')).text();
  for (const name of ['>Document</a>', '>Folder</a>', '>Scorecard</a>']) assert.ok(page.includes(name), name);
});
