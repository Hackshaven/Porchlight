import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { giveOffice } from '../src/mail.ts';
import { parseCsv, toCsv } from '../src/csv.ts';
import { applyImport, boardSummary, getItem, listItems, planImport, readCsv, readDate, readTime, statusGroup, addItem, changesFor, pickedTime, updateItem, OTHER, setArchived, STALE_EDIT } from '../src/board.ts';
import { dueDate, today, wallTime } from '../src/clocks.ts';
import { calendarFile } from '../src/ics.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { DeskUser } from '../src/access.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';
import { withoutSwitch } from './helpers/look.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
/** The demo's pack with an idea that isn't built yet. */
const withIdea = { ...pack, board: { ...pack.board!, coming: [{ id: 'votes', title: 'Votes between meetings', text: 'A place to vote by email.' }] } } as Pack;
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
  assert.match(parsed.problems.join(' '), /Row 3 was left out: It's the same project as row 2/);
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
  for (const o of pack.community.mail!.offices) await giveOffice(env.DB!, o.id, staff, 'Casey Birch', staff);
  const { board: _, ...noBoard } = pack;
  assert.equal((await get(env, '/desk/board', noBoard as Pack)).status, 404);
  assert.equal((await handle(new Request('https://hoa.example.org/desk/board'), env, pack)).status, 403);
  const old = await get(env, '/desk/board');
  assert.deepEqual([old.status, old.headers.get('location')], [303, '/desk'], 'the front page was here once');
  const res = await get(env, '/desk');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.text();
  assert.match(body, /Nothing needs the board right now/);
  assert.match(body, /Trying it out/);
  assert.doesNotMatch(body, /Ideas for later/, 'only the ideas a pack lists');
  assert.match(await (await get(env, '/desk', withIdea)).text(), /Ideas for later[\s\S]*Votes between meetings/);
  assert.match(body, /href="\/desk\/board\/projects"/, 'the desk links to it');
});

test('staff add, change and archive a project, and every change is kept', async () => {
  const env = envWithDb();
  const add = await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'G-9', title: 'Pond pump', owner: 'Casey', status: 'Open', due: written(day(10)), links: 'Bid: https://example.org/bid\njavascript:alert(1)' });
  assert.equal(add.status, 303);
  assert.equal(add.headers.get('location'), '/desk/board/projects/G-9?saved=1');
  const page = await (await get(env, '/desk/board/projects/G-9')).text();
  assert.match(page, /G-9: Pond pump/);
  assert.match(page, /<a href="https:\/\/example.org\/bid" rel="noreferrer">Bid<\/a>/);
  assert.doesNotMatch(page, /href="javascript/);
  const dup = await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'G-9', title: 'Again' });
  assert.equal(dup.status, 422);
  assert.match(await dup.text(), /already has the ID G-9/);

  assert.equal((await post(env, '/desk/board/projects/G-9', { 'form-action': 'save', title: 'Pond pump', status: 'Approved' })).status, 303);
  const changed = await (await get(env, '/desk/board/projects/G-9')).text();
  assert.match(changed, /<strong>Status<\/strong> <del>Open<\/del> → Approved/);
  const blank = await post(env, '/desk/board/projects/G-9', { 'form-action': 'save', title: '' });
  assert.equal(blank.status, 422);
  assert.match(await blank.text(), /Give the project a name/);

  await post(env, '/desk/board/projects/G-9', { 'form-action': 'archive' });
  assert.doesNotMatch(await (await get(env, '/desk/board/projects')).text(), /Pond pump/);
  assert.match(await (await get(env, '/desk/board/projects?show=archived')).text(), /Pond pump/);
  assert.equal((await get(env, '/desk/board/projects/nope')).status, 404);
});

test('a viewer sees the board room without its forms', async () => {
  const env = envWithDb();
  await post(env, '/desk/board/projects/new', { 'form-action': 'save', title: 'Pond pump' });
  const viewer = { who: 'service token (read-only)', canAct: false };
  const body = await (await get(env, '/desk/board/projects/P-1', pack, viewer)).text();
  assert.match(body, /P-1: Pond pump/);
  assert.doesNotMatch(withoutSwitch(body), /<form method="post"/);
  assert.equal((await post(env, '/desk/board/feedback', { text: 'hi', page: '/desk' }, viewer)).status, 403);
});

test('feedback goes back to the page it came from, and only to a board page', async () => {
  const env = envWithDb();
  const res = await post(env, '/desk/board/feedback', { text: 'Show last meeting too.', page: '/desk/board/calendar' });
  assert.equal(res.headers.get('location'), '/desk/board/calendar?thanks=1');
  assert.match(await (await get(env, '/desk/board/calendar?thanks=1')).text(), /Your note is saved/);
  const away = await post(env, '/desk/board/feedback', { text: 'Elsewhere', page: 'https://example.org/' });
  assert.equal(away.headers.get('location'), '/desk?thanks=1');
  assert.match(await (await get(env, '/desk?thanks=1')).text(), /Your note is saved/);
  assert.equal((await post(env, '/desk/board/feedback', { text: 'Would help', page: '/desk', about: 'votes' })).headers.get('location'), '/desk?thanks=1');
  let list = await (await get(env, '/desk/board/feedback', withIdea)).text();
  assert.match(list, /Show last meeting too/);
  assert.match(list, /about Votes between meetings/);
  assert.match(list, /aria-label="3 not done"/);
  await post(env, '/desk/board/feedback', { action: 'done', id: '1' });
  list = await (await get(env, '/desk/board/feedback')).text();
  assert.match(list, /aria-label="2 not done"/);
});

test('a meeting page lists its projects and records decisions', async () => {
  const env = envWithDb();
  const meeting = day(10);
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: meeting, title: 'Quarterly board meeting', category: 'Meeting' });
  await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'T-1', title: 'Prune the trees', status: 'Open', due: `${written(meeting)} meeting` });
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

test('a menu keeps one spelling, offers what is in use, and takes something new', async () => {
  const env = envWithDb();
  const db = env.DB!;
  await addItem(db, 'date', { date: day(5), title: 'Tax forms', category: 'Taxes', owner: 'Casey' }, staff);
  const form = await (await get(env, '/desk/board/calendar/new')).text();
  const menu = /<select id="f-category"[\s\S]*?<\/select>/.exec(form)![0];
  assert.deepEqual([...menu.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]), ['', 'Meeting', 'Deadline', 'Taxes', '+']);
  assert.match(form, /<option value="Casey">Casey<\/option>/, 'leads come from what is in use');
  assert.match(form, /<label for="f-category-other">/);

  const add = async (fields: Record<string, string>) => post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: day(6), title: 'Something', time: '', 'time-end': '', ...fields });
  const at = async (r: Response) => (await getItem(db, 'date', /calendar\/([^?]+)/.exec(r.headers.get('location')!)![1]))!;
  assert.equal((await at(await add({ category: '+', 'other-category': ' taxes ' }))).fields.category, 'Taxes', 'the spelling already in use');
  assert.equal((await at(await add({ category: '+', 'other-category': 'Picnic' }))).fields.category, 'Picnic');
  const blank = await add({ category: '+', 'other-category': '' });
  assert.equal(blank.status, 422);
  assert.match(await blank.text(), /Type the kind, or choose one from the menu\./);
  assert.equal((await listItems(db, 'date')).length, 3);
});

test('times are picked, and saving something else leaves the time as it was written', async () => {
  assert.deepEqual(pickedTime('18:00', ''), { text: '6 PM' });
  assert.deepEqual(pickedTime('18:00', '19:30'), { text: '6 PM to 7:30 PM' });
  assert.deepEqual(pickedTime('00:15', '12:00'), { text: '12:15 AM to 12 PM' });
  assert.deepEqual(pickedTime('', ''), { text: '' });
  assert.equal(pickedTime('18:00', '19:30', '6 to 7:30 PM').text, '6 to 7:30 PM');
  assert.equal(pickedTime('22:00', '01:00', '10 PM to 1 AM').problem, undefined);
  assert.match(pickedTime('18:00', '17:00').problem!, /ends before it starts/);
  assert.match(pickedTime('', '17:00').problem!, /when it starts/);

  const env = envWithDb();
  const { id } = await addItem(env.DB!, 'date', { date: day(5), time: '6 to 7:30 PM', title: 'Board meeting', category: 'Meeting' }, staff);
  const shown = await (await get(env, `/desk/board/calendar/${id}`)).text();
  assert.match(shown, /name="time" type="time" value="18:00"[\s\S]*name="time-end" type="time" value="19:30"/);
  const save = (fields: Record<string, string>) => post(env, `/desk/board/calendar/${id}`, { 'form-action': 'save', date: day(5), title: 'Board meeting', category: 'Meeting', time: '18:00', 'time-end': '19:30', ...fields });
  await save({ note: 'Online' });
  assert.deepEqual((await changesFor(env.DB!, 'date', id!)).filter((c) => c.what === 'changed').map((c) => c.field), ['note']);
  const early = await save({ 'time-end': '17:00' });
  assert.equal(early.status, 422);
  assert.match(await early.text(), /name="time" type="time" value="18:00"[\s\S]*name="time-end" type="time" value="17:00"/, 'both times are still there to fix');
  for (const path of ['new', 'new?kind=meeting']) {
    const half = await post(env, `/desk/board/calendar/${path}`, { 'form-action': 'save', date: day(6), title: 'Walk', time: '', 'time-end': '17:00' });
    assert.equal(half.status, 422);
    assert.match(await half.text(), /name="time" type="time" value=""[\s\S]*name="time-end" type="time" value="17:00"/, 'an end without a start is kept');
  }
  await save({ 'time-end': '' });
  assert.equal((await getItem(env.DB!, 'date', id!))!.fields.time, '6 PM');
});

test("a project's own time column stays plain text", async () => {
  const env = envWithDb();
  const custom = { ...pack, board: { ...pack.board!, projects: { ...pack.board!.projects, columns: [...pack.board!.projects!.columns!, { key: 'time', label: 'Time spent' }] } } } as Pack;
  await addItem(env.DB!, 'project', { id: 'G-9', title: 'Paint the gate', time: 'two weekends' }, staff);
  const form = await (await get(env, '/desk/board/projects/G-9', custom)).text();
  assert.match(form, /name="time" type="text"[^>]*value="two weekends"/);
  assert.doesNotMatch(form, /time-end/);
});

test('a meeting is added from a short form, and can go straight to its minutes', async () => {
  const env = envWithDb();
  const form = await (await get(env, '/desk/board/calendar/new?kind=meeting&then=minutes')).text();
  assert.deepEqual([...form.matchAll(/<input id="f-[^"]*" name="([^"]+)"/g)].map((m) => m[1]), ['date', 'time', 'time-end', 'place', 'title']);
  const fields = { 'form-action': 'save', date: day(-7), time: '11:00', 'time-end': '', place: 'Online', title: 'Board meeting' };
  const made = await post(env, '/desk/board/calendar/new?kind=meeting&then=minutes', fields);
  const to = made.headers.get('location')!;
  assert.match(to, /^\/desk\/board\/minutes\/new\?meeting=D-\d+$/);
  const item = (await listItems(env.DB!, 'date'))[0];
  assert.deepEqual([item.fields.category, item.fields.time, item.fields.place], ['Meeting', '11 AM', 'Online']);
  assert.match(await (await get(env, `${to}&by=hand`)).text(), /name="place"[^>]*value="Online"/, 'the minutes start with the place');
  assert.equal((await post(env, '/desk/board/calendar/new?kind=meeting', { ...fields, date: '' })).status, 422);
  assert.match((await post(env, '/desk/board/calendar/new?kind=meeting', { ...fields, date: day(9) })).headers.get('location')!, /^\/desk\/board\/calendar\/D-\d+\?saved=1$/);
  assert.match(await (await get(env, '/desk/board/minutes')).text(), /calendar\/new\?kind=meeting&amp;then=minutes/);
});

test('the pack check catches board settings the board room cannot use', async () => {
  const { boardProblems } = await import('../src/validate.ts');
  assert.deepEqual(boardProblems(pack.board!), []);
  const errors = boardProblems({
    prototype: '',
    projects: { columns: [{ key: 'id', label: 'ID' }, { key: 'id', label: 'Id' }, { key: 'Bad Key', label: 'x' }, { key: 'date', label: 'When' }], waiting: ['On hold', 3 as unknown as string] },
    calendar: { columns: [{ key: 'title', label: 'Item', more: true }, { key: 'note', label: 'Notes', long: true, choices: [] }, { key: 'category', label: 'Kind', choices: ['Meeting', 'meeting'] }] },
    coming: [{ id: 'x', title: 'X', text: 'x' }, { id: 'x', title: 'Y', text: 'y' }],
  });
  for (const want of [/prototype/, /"id" twice/, /label "Id" twice/, /"Bad Key" needs a key/, /needs a "title" column/, /use "due"/, /lists of words/, /needs a "date" column/, /"title" can't be under More/, /"note" can't be a menu/, /"category" has the same choice twice/, /"x" twice/]) {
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
  await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'F-4', title: 'Reserve study', links: 'https://docs.google.com/document/d/abc/edit https://drive.google.com/drive/folders/xyz\nScorecard: https://docs.google.com/spreadsheets/d/def/edit' });
  const page = await (await get(env, '/desk/board/projects/F-4')).text();
  for (const name of ['>Document</a>', '>Folder</a>', '>Scorecard</a>']) assert.ok(page.includes(name), name);
});

test('a quote that never closes stops the import instead of swallowing the rows after it', () => {
  const parsed = readCsv(pack, 'project', 'ID,Project,Next step\nT-1,Fence,"Call the vendor\nT-2,Gate,Paint\n');
  assert.equal(parsed.rows.length, 0);
  assert.match(parsed.problems[0], /quoted cell that starts on line 2 never closes/);
});

test('a row cut short leaves the cells it does not have alone', async () => {
  const db = testDatabase();
  await addItem(db, 'project', { id: 'T-1', title: 'Fence', owner: 'Casey', next: 'Call the vendor' }, staff);
  const parsed = readCsv(pack, 'project', 'ID,Project,Lead,Next step\nT-1,Fence,Morgan\n');
  await applyImport(db, 'project', parsed.rows, staff);
  const item = (await getItem(db, 'project', 'T-1'))!;
  assert.equal(item.owner, 'Morgan');
  assert.equal(item.fields.next, 'Call the vendor');
  await applyImport(db, 'project', readCsv(pack, 'project', 'ID,Project,Lead,Next step\nT-1,Fence,Morgan,\n').rows, staff);
  assert.equal((await getItem(db, 'project', 'T-1'))!.fields.next || '', '', 'a cell that is there but empty does clear it');
});

test('a heading matches a column by label before key, and each column only once', () => {
  const board = { ...pack.board!, projects: { ...pack.board!.projects!, columns: [{ key: 'id', label: 'ID' }, { key: 'title', label: 'Project' }, { key: 'owner', label: 'Title' }] } };
  const custom = { ...pack, board } as Pack;
  const parsed = readCsv(custom, 'project', 'Project,Title,Project\nFence,Casey,Gate\n');
  assert.deepEqual(parsed.rows[0].values, { title: 'Fence', owner: 'Casey' });
  assert.deepEqual(parsed.ignored, ['Project']);
});

test('a save from a form opened before someone else saved changes nothing', async () => {
  const env = envWithDb();
  await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'G-9', title: 'Pond pump', status: 'Open' });
  const form = await (await get(env, '/desk/board/projects/G-9')).text();
  const seen = /name="form-seen" value="([^"]+)"/.exec(form)![1];
  const db = env.DB!;
  await updateItem(db, 'project', 'G-9', { title: 'Pond pump', status: 'Approved' }, 'board@example.org', new Date(Date.now() + 1000));
  const stale = await post(env, '/desk/board/projects/G-9', { 'form-action': 'save', 'form-seen': seen, title: 'Pond pump', status: 'Waiting' });
  assert.equal(stale.status, 409);
  const body = await stale.text();
  assert.ok(body.includes(STALE_EDIT.slice(0, 40)));
  assert.match(body, /value="Waiting"/, 'what they typed stays in the form');
  // The same goes for a form that also has a mistake in it: the page it brings back would save over the other person's change.
  const both = await post(env, '/desk/board/projects/G-9', { 'form-action': 'save', 'form-seen': seen, title: 'Pond pump', status: OTHER, 'other-status': '' });
  assert.equal(both.status, 409);
  assert.match(await both.text(), /Someone saved a change to this.*Type the status/s);
  const item = (await getItem(db, 'project', 'G-9'))!;
  assert.equal(item.status, 'Approved');
  assert.equal((await changesFor(db, 'project', 'G-9')).filter((c) => c.field === 'status').length, 1, 'no history for the refused save');
  assert.equal(await updateItem(db, 'project', 'G-9', { title: 'Pond pump', status: 'Waiting' }, staff, new Date(Date.now() + 2000), item.updated_at).then((p) => p.length), 0, 'a save from the latest version works');
});

test('a preview that went out of date is shown again instead of applied', async () => {
  const env = envWithDb();
  const csv = toCsv([['ID', 'Project', 'Status'], ['T-1', 'Fence', 'Open'], ['', 'Gate', 'Open']]);
  const preview = await (await post(env, '/desk/board/import?kind=project', { step: 'preview', text: csv })).text();
  const version = /name="version" value="([^"]+)"/.exec(preview)![1];
  assert.match(preview, /enctype="multipart\/form-data"/);
  await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'X-1', title: 'Someone else' });
  const stale = await post(env, '/desk/board/import?kind=project', { step: 'apply', version, csv });
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /changed the projects after you looked/);
  assert.equal((await listItems(env.DB!, 'project')).length, 1, 'nothing was brought in');
});

test('made-up IDs skip ones that are taken, also by the file itself', async () => {
  const db = testDatabase();
  await addItem(db, 'project', { id: 'P-1', title: 'Already here' }, staff);
  const csv = toCsv([['ID', 'Project'], ['', 'One'], ['P-2', 'Two'], ['', 'Three'], ['', 'Four']]);
  const done = await applyImport(db, 'project', readCsv(pack, 'project', csv).rows, staff);
  assert.equal(done.added, 4);
  const ids = (await listItems(db, 'project')).map((p) => `${p.id} ${p.title}`).sort();
  assert.deepEqual(ids, ['P-1 Already here', 'P-2 Two', 'P-3 One', 'P-4 Three', 'P-5 Four']);
  assert.match((await addItem(db, 'project', { id: 'new', title: 'Clash' }, staff)).problems.join(' '), /"new" can't be an ID/);
});

test('rows that match more than one item, or the same item twice, are left out and named', async () => {
  const db = testDatabase();
  await addItem(db, 'project', { id: 'A-1', title: 'Paint' }, staff);
  await addItem(db, 'project', { id: 'A-2', title: 'Paint' }, staff);
  await addItem(db, 'project', { id: 'B-1', title: 'Gate' }, staff);
  await addItem(db, 'project', { id: 'B-2', title: 'Gate' }, staff);
  await setArchived(db, 'project', 'B-2', true, staff);
  const csv = toCsv([['ID', 'Project', 'Status'], ['', 'Paint', 'Open'], ['', 'Gate', 'Open'], ['B-1', 'Gate', 'Done'], ['', 'Gate', 'Again']]);
  const parsed = readCsv(pack, 'project', csv);
  assert.match(parsed.problems.join(' '), /Row 5 was left out: It's the same project as row 3/);
  const plan = await planImport(db, 'project', parsed.rows);
  assert.match(plan.problems.join(' '), /Row 2 was left out: it matches 2 projects/);
  assert.match(plan.problems.join(' '), /Row 4 was left out: it matches the same project as row 3/);
  assert.equal(plan.matched.size, 1, 'the live Gate wins over the archived one');
  assert.equal([...plan.matched.values()][0].id, 'B-1');
  assert.equal(plan.adds.length, 0);
});

test('archived dates have a list, long histories a link to the rest, and meetings on one day link each other', async () => {
  const env = envWithDb();
  const meeting = day(20);
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: meeting, title: 'Quarterly board meeting', category: 'Meeting' });
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: meeting, title: 'Election setup', category: 'Meeting' });
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: day(30), title: 'Old deadline', category: 'Taxes' });
  await post(env, '/desk/board/calendar/D-3', { 'form-action': 'archive' });
  assert.doesNotMatch(await (await get(env, '/desk/board/calendar')).text(), /Old deadline/);
  const archived = await (await get(env, '/desk/board/calendar?show=archived')).text();
  assert.match(archived, /Old deadline/);
  const page = await (await get(env, `/desk/board/meeting/${meeting}`)).text();
  assert.match(page, /Also on the calendar that day/);
  assert.match(page, /<h1>Quarterly board meeting<\/h1>/);
  assert.match(page, new RegExp(`href="/desk/board/meeting/${meeting}/D-2">Election setup</a>`));
  const second = await (await get(env, `/desk/board/meeting/${meeting}/D-2`)).text();
  assert.match(second, /<h1>Election setup<\/h1>/, 'the second meeting that day has its own page');
  assert.equal((await get(env, `/desk/board/meeting/${meeting}/D-3`)).status, 404, 'not a meeting');
  const db = env.DB!;
  for (let i = 0; i < 105; i++) await updateItem(db, 'date', 'D-2', { date: meeting, title: 'Election setup', note: `Try ${i}` }, staff, new Date(Date.now() + i * 1000));
  const short = await (await get(env, '/desk/board/calendar/D-2')).text();
  assert.match(short, /Show the whole history/);
  assert.doesNotMatch(short, /Try 0</);
  const whole = await (await get(env, '/desk/board/calendar/D-2?history=all')).text();
  assert.match(whole, /Try 0</);
  assert.doesNotMatch(whole, /Show the whole history/);
});

test('a decision can be about an archived project', async () => {
  const env = envWithDb();
  await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'F-1', title: 'Snow contract' });
  await post(env, '/desk/board/projects/F-1', { 'form-action': 'archive' });
  assert.match(await (await get(env, '/desk/board/decisions')).text(), /<option value="F-1">F-1: Snow contract \(archived\)<\/option>/);
});

test('a form sent without a length is read only up to the limit', async () => {
  const env = envWithDb();
  const send = (size: number) => {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(`text=${'a'.repeat(size)}&page=%2Fdesk%2Fboard`));
        c.close();
      },
    });
    return handle(new Request(`${origin}/desk/board/feedback`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body, duplex: 'half' } as RequestInit), env, pack);
  };
  assert.equal((await send(100)).status, 303);
  assert.equal((await send(70_000)).status, 400);
});

test('the pack check wants board ideas as a list', async () => {
  const { boardProblems } = await import('../src/validate.ts');
  assert.match(boardProblems({ coming: { id: 'x' } as unknown as [] }).join(' '), /must be a list/);
  assert.match(boardProblems({ coming: [{ id: 3, title: 'X', text: 'x' } as unknown as { id: string; title: string; text: string }] }).join(' '), /needs an id/);
  assert.match(boardProblems({ projects: { columns: [{ key: 'id', label: 'ID' }, { key: 'title', label: 'Project' }, { key: 'owner', label: ' project ' }] } }).join(' '), /label " project " twice/);
  assert.match(boardProblems({ minutes: [] as unknown as object }).join(' '), /board\.minutes must be a group/);
  assert.match(boardProblems({ minutes: { namedVotes: { words: ['a'], source: 'Policy [4]' } } }).join(' '), /namedVotes\.words must be .*namedVotes\.source must name the rule/);
  assert.match(boardProblems({ minutes: { namedVotes: null as unknown as { words: string[]; source: string } } }).join(' '), /namedVotes\.words must be/);
  assert.deepEqual(boardProblems({ minutes: { namedVotes: { words: ['foreclos'], source: 'State law, section 4' } } }), []);
});

test('past four request deadlines, one more card counts the rest, and a reply after a waiting status counts', async () => {
  const db = testDatabase();
  const insert = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args).run();
  for (let i = 1; i <= 6; i++) {
    const id = `M-000${i}`;
    await insert("INSERT INTO requests (id, kind, tracking_hash, title, body, status) VALUES (?, 'maintenance', ?, ?, 'x', ?)", id, `h${i}`, `Request ${i}`, i === 6 ? 'waiting' : 'reviewing');
    await insert("INSERT INTO clocks (request_id, rule_id, label, started_on, due_on) VALUES (?, 'r', 'Answer', ?, ?)", id, day(-20), day(i));
  }
  await insert("INSERT INTO request_events (request_id, at, actor, kind) VALUES ('M-0006', '2026-01-01T00:00:00Z', 'requester', 'opened')");
  await insert("INSERT INTO request_events (request_id, at, actor, kind, detail) VALUES ('M-0006', '2026-01-02T00:00:00Z', ?, 'status', 'waiting')", staff);
  await insert("INSERT INTO request_events (request_id, at, actor, kind) VALUES ('M-0006', '2026-01-03T00:00:00Z', 'requester', 'message')");
  const s = await boardSummary(db, pack, today(timeZoneOf(pack)));
  const more = s.needs.find((n) => /more request deadlines/.test(n.title));
  assert.equal(more?.title, '2 more request deadlines in the next two weeks');
  assert.equal(more?.text, 'M-0005, M-0006.');
  const waiting = s.needs.find((n) => n.label === 'Waiting for a reply');
  assert.equal(waiting?.text, 'M-0006', 'the requester wrote after it was marked as waiting on them');
});

test('an apostrophe a cell really starts with survives a download and a bring-in', () => {
  const cells = ["'-5 is not a formula", "'quoted'", 'plain', '=SUM(A1)'];
  assert.deepEqual(parseCsv(toCsv([cells])), [cells]);
  assert.deepEqual(parseCsv("'Tis the season,'x\n"), [["'Tis the season", "'x"]], 'a file from elsewhere keeps its apostrophes');
});

test('calendar files escape text, fold long lines and end all-day events the next day', () => {
  const file = calendarFile('Board, calendar', [
    { uid: 'board-date-D-1@example.org', date: '2026-12-31', title: 'Taxes; file, then pay', description: 'Line one\nLine two \\ done', categories: ['Taxes'], url: 'https://example.org/desk/board/calendar/D-1', changed: '2026-12-01T10:00:00Z' },
    { uid: 'board-date-D-2@example.org', date: '2027-02-28', title: `Long ${'é'.repeat(60)}` },
  ], new Date('2026-12-22T18:00:00.123Z'));
  assert.ok(file.endsWith('\r\n'));
  const lines = file.split('\r\n').slice(0, -1);
  assert.ok(lines.every((l) => new TextEncoder().encode(l).length <= 75), 'no line is longer than 75 bytes');
  assert.ok(!file.replace(/\r\n/g, '').includes('\n'), 'every line break is CRLF');
  const unfolded = file.replace(/\r\n /g, '');
  assert.match(unfolded, /X-WR-CALNAME:Board\\, calendar\r\n/);
  assert.match(unfolded, /SUMMARY:Taxes\\; file\\, then pay\r\n/);
  assert.match(unfolded, /DESCRIPTION:Line one\\nLine two \\\\ done\r\n/);
  assert.match(unfolded, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n/);
  assert.match(unfolded, /DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301\r\n/);
  assert.match(unfolded, /DTSTAMP:20261222T180000Z\r\n/);
  assert.match(unfolded, /LAST-MODIFIED:20261201T100000Z\r\n/);
  assert.match(unfolded, new RegExp(`SUMMARY:Long ${'é'.repeat(60)}\r\n`), 'folding never splits a character');
  assert.equal(file.match(/BEGIN:VEVENT/g)?.length, 2);
});

test('times of day are read from plain words', () => {
  const t = (text: string) => readTime(text);
  assert.deepEqual(t('Q1 board meeting (6 PM, Zoom)'), { start: 18 * 60, end: null }, 'no end written');
  assert.deepEqual(t('6:30 pm'), { start: 18 * 60 + 30, end: null });
  assert.deepEqual(t('Due by 5 p.m.'), { start: 17 * 60, end: null });
  assert.deepEqual(t('18:00'), { start: 18 * 60, end: null });
  assert.deepEqual(t('noon'), { start: 12 * 60, end: null });
  assert.deepEqual(t('6 to 7:30 PM'), { start: 18 * 60, end: 19 * 60 + 30 });
  assert.deepEqual(t('9am-5pm'), { start: 9 * 60, end: 17 * 60 });
  assert.deepEqual(t('11-1 PM'), { start: 11 * 60, end: 13 * 60 }, 'a range across noon starts in the morning');
  assert.deepEqual(t('10 AM to noon'), { start: 10 * 60, end: 12 * 60 });
  assert.deepEqual(t('22:00-01:00'), { start: 22 * 60, end: 25 * 60 }, 'a range past midnight ends the next day');
  assert.deepEqual(t('6 PM to 8'), { start: 18 * 60, end: 20 * 60 }, 'the end takes the start\'s PM');
  assert.deepEqual(t('11 AM to 1'), { start: 11 * 60, end: 13 * 60 }, 'a range across noon ends in the afternoon');
  assert.deepEqual(t('Meeting 2027-02-01 (6 to 8 PM)'), { start: 18 * 60, end: 20 * 60 }, 'a date in the text is passed over');
  assert.equal(t('6 PM to 25 PM'), null, 'a range with an end that is not a time is refused, not cut short');
  for (const none of ['Bylaws §3.6', '1099-NEC forms for 2026', '2027 annual meeting', 'Deadline: Dec 31', 'Takes 2 to 3 weeks', '13 PM', 'Section 3.13']) {
    assert.equal(t(none), null, none);
  }
});

test('a wall-clock time follows summer time in the community\'s zone', () => {
  assert.equal(wallTime('2027-02-01', 18 * 60, 'America/Denver').toISOString(), '2027-02-02T01:00:00.000Z', 'winter: 7 hours behind UTC');
  assert.equal(wallTime('2027-08-02', 18 * 60, 'America/Denver').toISOString(), '2027-08-03T00:00:00.000Z', 'summer: 6 hours behind UTC');
  assert.equal(wallTime('2027-02-01', 25 * 60, 'America/Denver').toISOString(), '2027-02-02T08:00:00.000Z', 'past midnight runs into the next day');
  assert.equal(wallTime('2027-02-01', 18 * 60, 'UTC').toISOString(), '2027-02-01T18:00:00.000Z');
});

test('a time with no end lasts an hour of real time, even when the clocks change', async () => {
  const env = envWithDb();
  const denver = { ...pack, community: { ...pack.community, timeZone: 'America/Denver' } };
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: '2027-03-14', time: '1:30 AM', title: 'Night check' });
  const text = (await (await get(env, '/desk/board/calendar.ics', denver)).text()).replace(/\r\n /g, '');
  // 1:30 AM is 08:30 UTC; clocks jump from 2 to 3 AM that night, so 2:30 AM on the clock would be the same moment.
  assert.match(text, /DTSTART:20270314T083000Z\r\nDTEND:20270314T093000Z\r\n/);
});

test('calendar files write a timed event in UTC and name the calendar\'s zone', () => {
  const file = calendarFile('Board', [
    { uid: 'board-date-D-1@example.org', date: '2027-02-01', start: new Date('2027-02-02T01:00:00Z'), end: new Date('2027-02-02T02:00:00Z'), busy: true, title: 'Board meeting' },
    { uid: 'board-date-D-2@example.org', date: '2027-02-03', title: 'Deadline' },
  ], new Date('2026-12-22T18:00:00Z'), undefined, 'America/Denver');
  assert.match(file, /X-WR-TIMEZONE:America\/Denver\r\n/);
  assert.match(file, /DTSTART:20270202T010000Z\r\nDTEND:20270202T020000Z\r\nSUMMARY:Board meeting\r\nTRANSP:OPAQUE\r\n/);
  assert.match(file, /DTSTART;VALUE=DATE:20270203\r\nDTEND;VALUE=DATE:20270204\r\nSUMMARY:Deadline\r\nTRANSP:TRANSPARENT\r\n/);
  assert.doesNotMatch(calendarFile('Board', []), /X-WR-TIMEZONE/, 'no zone, no line');
});

test('a date with a time is a timed event in calendar files', async () => {
  const env = envWithDb();
  const zone = timeZoneOf(pack);
  const meeting = day(10);
  const typed = await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: meeting, time: '6:30 to 8 PM', title: 'Quarterly board meeting', category: 'Meeting' });
  assert.equal(typed.status, 303);
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: day(12), title: 'Budget workshop (7 PM, online)', category: 'Finance' });
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: day(13), title: 'Insurance renewal', category: 'Insurance' });
  const bad = await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: day(14), time: 'after dinner', title: 'Walk the grounds' });
  assert.equal(bad.status, 422);
  assert.match(await bad.text(), /&quot;after dinner&quot; isn&#39;t a time this can read/);
  assert.match(await (await get(env, '/desk/board/calendar/D-1')).text(), /6:30 to 8 PM/, "the date's page shows its time");
  assert.match(await (await get(env, '/desk/board/calendar?view=list')).text(), /<small>Time: 6:30 to 8 PM<\/small>/, 'the list shows it too');
  assert.match(await (await get(env, `/desk/board/meeting/${meeting}`)).text(), /, 6:30 to 8 PM, in \d+ days\./, "the meeting's page shows it too");

  const text = (await (await get(env, '/desk/board/calendar.ics')).text()).replace(/\r\n /g, '');
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  assert.match(text, new RegExp(`X-WR-TIMEZONE:${zone.replace('/', '\\/')}\r\n`));
  assert.match(text, new RegExp(`DTSTART:${stamp(wallTime(meeting, 18 * 60 + 30, zone))}\r\nDTEND:${stamp(wallTime(meeting, 20 * 60, zone))}\r\nSUMMARY:Quarterly board meeting\r\n`), 'the Time column sets the start and end');
  assert.match(text, new RegExp(`DTSTART:${stamp(wallTime(day(12), 19 * 60, zone))}\r\nDTEND:${stamp(wallTime(day(12), 20 * 60, zone))}\r\nSUMMARY:Budget workshop`), 'a time in the title counts when the Time column is empty');
  assert.match(text, /SUMMARY:Insurance renewal/);
  assert.match(text, new RegExp(`DTSTART;VALUE=DATE:${day(13).replace(/-/g, '')}\r\n`), 'a date with no time stays all day');
  assert.doesNotMatch(text, /Time: 6:30/, 'a time already in the event is left out of its notes');
  const events = text.split('BEGIN:VEVENT').slice(1);
  assert.match(events.find((ev) => ev.includes('Quarterly board meeting'))!, /TRANSP:OPAQUE/, 'a meeting at a set time shows as busy');
  assert.match(events.find((ev) => ev.includes('Budget workshop'))!, /TRANSP:TRANSPARENT/, "something that isn't a meeting stays free time");
  assert.match(await (await get(env, '/desk/board/calendar/D-1.ics')).text(), /DTSTART:\d{8}T\d{6}Z\r\n/, 'the one-date file has the time too');
});

test('the calendar shows a month, keeps the list, and downloads calendar files', async () => {
  const env = envWithDb();
  const meeting = day(10);
  const month = meeting.slice(0, 7);
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: meeting, title: 'Quarterly board meeting', category: 'Meeting', note: 'Clubhouse, 7 PM' });
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: day(12), title: 'Insurance renewal', category: 'Insurance' });
  await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'T-1', title: 'Prune the trees', status: 'In progress', due: `${written(meeting)} meeting` });
  await post(env, '/desk/board/projects/new', { 'form-action': 'save', id: 'T-2', title: 'Fix the gate', status: 'In progress', due: written(day(11)), category: 'Amenities' });

  const page = await (await get(env, `/desk/board/calendar?month=${month}`)).text();
  assert.match(page, /<table class="month">/);
  const cell = new RegExp(`<a href="#day-${meeting}">(.*?)</a>`).exec(page)![1].replace(/<[^>]*>/g, '');
  assert.match(cell, /^[A-Z][a-z]+day, [A-Z][a-z]+ \d+, board meetingQuarterly board meeting1 entry$/, "a day's link is named by what it shows, with the weekday and month for a screen reader");
  assert.match(page, new RegExp(`<li id="day-${meeting}">`), 'the day in the grid points at its line in the list');
  assert.match(page, /1 project comes to this meeting/);
  if (day(11).startsWith(month)) assert.match(page, /Due: T-2 Fix the gate/, 'a project due on another day shows on its day');
  assert.doesNotMatch(page, /Due: T-1/, 'a project due at a meeting is counted on the meeting');
  assert.match(page, /href="\/desk\/board\/calendar\.ics\?only=meetings"/);
  assert.match(await (await get(env, '/desk/board/calendar?month=nonsense')).text(), /<table class="month">/, 'a bad month shows this month');
  const list = await (await get(env, '/desk/board/calendar?view=list')).text();
  assert.doesNotMatch(list, /<table class="month">/);
  assert.match(list, /Insurance renewal/);
  assert.match(list, /aria-current="page">List</);
  const empty = await (await get(env, '/desk/board/calendar?month=2001-01')).text();
  assert.match(empty, /Nothing on the calendar in January 2001\. The next date is <a href="\/desk\/board\/calendar\?month=/);

  const all = await get(env, '/desk/board/calendar.ics');
  assert.equal(all.status, 200);
  assert.equal(all.headers.get('content-type'), 'text/calendar; charset=utf-8');
  assert.match(all.headers.get('content-disposition') || '', /^inline; filename="board-calendar-\d{4}-\d{2}-\d{2}\.ics"$/);
  const text = (await all.text()).replace(/\r\n /g, '');
  assert.equal(text.match(/BEGIN:VEVENT/g)?.length, 3, 'two dates and the project due on a day with no meeting');
  assert.match(text, /UID:board-date-D-1@localhost:8787\r\n/);
  assert.match(text, /SUMMARY:Due: T-2 Fix the gate\r\n/);
  assert.match(text, /DESCRIPTION:Type: Amenities\\n\\n/, "a project's category stays in its notes, under the pack's label");
  assert.match(text, /CATEGORIES:Amenities\r\n/);
  assert.match(text, /DESCRIPTION:1 project comes to this meeting\.\\n\\n[^\r]*Notes: Clubhouse\\, 7 PM/);
  assert.match(text, new RegExp(`URL:http://localhost:8787/desk/board/meeting/${meeting}/D-1\r\n`));
  const meetings = (await (await get(env, '/desk/board/calendar.ics?only=meetings')).text());
  assert.equal(meetings.match(/BEGIN:VEVENT/g)?.length, 1);
  assert.match(meetings, /X-WR-CALNAME:[^\r]*board meetings/);

  const one = await get(env, '/desk/board/calendar/D-2.ics');
  assert.equal(one.status, 200);
  assert.match(one.headers.get('content-disposition') || '', /filename="D-2\.ics"/);
  assert.match(await one.text(), /SUMMARY:Insurance renewal/);
  assert.match(await (await get(env, '/desk/board/calendar/D-2')).text(), /href="\/desk\/board\/calendar\/D-2\.ics"/);
  assert.match(await (await get(env, `/desk/board/meeting/${meeting}`)).text(), /href="\/desk\/board\/calendar\/D-1\.ics"/);
  assert.equal((await get(env, '/desk/board/calendar/D-9.ics')).status, 404);
  await post(env, '/desk/board/calendar/D-2', { 'form-action': 'archive' });
  assert.equal((await get(env, '/desk/board/calendar/D-2.ics')).status, 404, 'a date taken off the calendar has no file');
  assert.equal((await post(env, '/desk/board/calendar.ics', {})).status, 405);
});

test('live calendar links are off unless turned on', async () => {
  const env = envWithDb();
  assert.equal((await get(env, '/desk/board/calendar/links')).status, 404);
  assert.equal((await get(env, '/feed/board/abcdefghijklmnopqrstuvwxyz012345.ics')).status, 404);
  assert.doesNotMatch(await (await get(env, '/desk/board/calendar')).text(), /live calendar link/);
});

test('a live calendar link follows the calendar until it is turned off', async () => {
  const env: Env = { ...envWithDb(), CALENDAR_FEEDS: 'on' };
  const meeting = day(10);
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: meeting, title: 'Quarterly board meeting', category: 'Meeting' });
  assert.match(await (await get(env, '/desk/board/calendar')).text(), /href="\/desk\/board\/calendar\/links">make a live calendar link</);
  assert.equal((await post(env, '/desk/board/calendar/links', { 'form-action': 'make', label: '  ', only: 'all' })).status, 422);

  const made = await (await post(env, '/desk/board/calendar/links', { 'form-action': 'make', label: 'Casey  Example', only: 'all' })).text();
  assert.match(made, /<input id="feed-url"[^>]* readonly[^>]*><button [^>]*data-copy="feed-url" style="display:none">Copy<span class="sr"> the link<\/span>[\s\S]*<script type="module" src="\/copy\/copy-/, 'with a button that copies it');
  const link = /value="(http:\/\/localhost:8787\/feed\/board\/([A-Za-z0-9_-]+)\.ics)"/.exec(made);
  assert.ok(link, 'the new link is shown once');
  assert.match(made, /The link for Casey Example/);
  assert.match(made, new RegExp(`href="webcal://localhost:8787/feed/board/${link[2]}\\.ics"`));
  const stored = await env.DB!.prepare('SELECT token_hash FROM calendar_feeds').first<{ token_hash: string }>();
  assert.notEqual(stored!.token_hash, link[2], 'only a hash of the secret is kept');
  assert.doesNotMatch(await (await get(env, '/desk/board/calendar/links')).text(), new RegExp(link[2]), 'the link is never shown again');

  // Calendar apps come without any sign-in.
  const site: Env = { DB: env.DB, CALENDAR_FEEDS: 'on', STAFF_EMAILS: env.STAFF_EMAILS };
  const res = await handle(new Request(link[1]), site, pack);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/calendar; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.text();
  assert.match(body, /SUMMARY:Quarterly board meeting/);
  assert.match(body, /REFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n/);
  await post(env, '/desk/board/calendar/new', { 'form-action': 'save', date: day(12), title: 'Insurance renewal', category: 'Insurance' });
  assert.match(await (await handle(new Request(link[1]), site, pack)).text(), /SUMMARY:Insurance renewal/, 'a change shows the next time the app checks');
  assert.match(await (await get(env, '/desk/board/calendar/links')).text(), /Last checked/);

  const meetingsPage = await (await post(env, '/desk/board/calendar/links', { 'form-action': 'make', label: 'Riley', only: 'meetings' })).text();
  const meetingsLink = /value="(http:\/\/localhost:8787\/feed\/board\/[A-Za-z0-9_-]+\.ics)"/.exec(meetingsPage)![1];
  const meetingsOnly = await (await handle(new Request(meetingsLink), site, pack)).text();
  assert.match(meetingsOnly, /Quarterly board meeting/);
  assert.doesNotMatch(meetingsOnly, /Insurance renewal/);

  const off = await post(env, '/desk/board/calendar/links', { 'form-action': 'off', id: '1' });
  assert.equal(off.headers.get('location'), '/desk/board/calendar/links?off=1');
  assert.equal((await handle(new Request(link[1]), site, pack)).status, 404, 'a link turned off stops working');
  assert.equal((await handle(new Request(meetingsLink), site, pack)).status, 200, 'the other link keeps working');
  assert.equal((await handle(new Request(meetingsLink), { ...site, STAFF_EMAILS: 'someone.else@example.org' }, pack)).status, 404, 'but not once its maker is off the settings list');
  assert.match(await (await get(env, '/desk/board/calendar/links')).text(), /Turned off [^<]+ by manager@example\.org/);
  assert.equal((await handle(new Request(`${origin}/feed/board/abcdefghijklmnopqrstuvwxyz012345.ics`), site, pack)).status, 404);

  const viewer = await get(env, '/desk/board/calendar/links', pack, { who: 'service token (read-only)', canAct: false });
  assert.doesNotMatch(await viewer.text(), /Make a link<\/button>/, 'a read-only sign-in sees the list but no form');
});
