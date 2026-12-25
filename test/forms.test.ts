import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { answerTable, answersFor, findForm, homeForStaff, readAnswers, openForms, requestFrom, saveAnswers, startForm, totals, waitingFor } from '../src/forms.ts';
import { homesFor, unlinkHome } from '../src/homes.ts';
import { spotOn } from '../src/map-notes.ts';
import { cookie, createSession, SESSION_COOKIE } from '../src/signin.ts';
import type { FormDef, Pack } from '../src/types.ts';
import { formProblems, validatePack } from '../src/validate.ts';
import { testDatabase } from './helpers/d1.ts';
import { withoutSwitch } from './helpers/look.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const change = pack.forms!.find((f) => f.id === 'exterior-change')!;
const rsvp = pack.forms!.find((f) => f.id === 'rsvp')!;
const poll = pack.forms!.find((f) => f.id === 'poll')!;
const repair = pack.forms!.find((f) => f.id === 'repair')!;

function setup(extra: Partial<Env> = {}) {
  const db = testDatabase();
  const env: Env = { DB: db, STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff, EMAIL: { send: async () => ({}) }, EMAIL_FROM: 'signin@example.org', ...extra };
  return { db, env };
}

type Fields = Record<string, string | string[]>;
type Asked = { fields?: Fields; as?: string; from?: string; p?: Pack; host?: string };

async function call(env: Env, path: string, { fields, as, from = origin, p = pack, host = origin }: Asked = {}) {
  const headers: Record<string, string> = { origin: from };
  if (as) headers.cookie = as;
  const body = fields && new URLSearchParams(Object.entries(fields).flatMap(([k, v]) => [v].flat().map((one) => [k, one])));
  const res = await handle(new Request(host + path, body ? { method: 'POST', headers, body } : { headers }), env, p);
  return { status: res.status, to: res.headers.get('location') || '', headers: res.headers, body: await res.text() };
}

/** Someone signed in, linked to these homes. Returns their cookie. */
async function person(env: Env, email: string, homes: Array<[id: string, label: string, role: 'owner' | 'resident']> = []): Promise<{ as: string; id: string }> {
  const db = env.DB!;
  const as = cookie(SESSION_COOKIE, await createSession(db, email), 60).split(';')[0];
  const { id } = (await db.prepare('SELECT id FROM people WHERE email = ?').bind(email).first<{ id: string }>())!;
  for (const [home, label, role] of homes) {
    await db.prepare("INSERT INTO homes (id, label, home_type, created_at) VALUES (?, ?, 'rowhome', '2026-12-01T00:00:00Z') ON CONFLICT DO NOTHING").bind(home, label).run();
    await db.prepare("INSERT INTO memberships (person_id, home_id, role, verified_at) VALUES (?, ?, ?, '2026-12-01T00:00:00Z')").bind(id, home, role).run();
  }
  return { as, id };
}

const start = async (env: Env, def: FormDef, extra: Record<string, string> = {}, now?: Date) => {
  const typed = Object.fromEntries(Object.entries({ title: 'Summer picnic', details: 'Noon on the green.', ...extra }).map(([k, v]) => [k, [v]]));
  const made = await startForm(env.DB!, pack, def, staff, typed, now);
  assert.ok('key' in made, JSON.stringify(made));
  return made.key;
};
const startPoll = (env: Env, now?: Date) => start(env, poll, { title: 'Bench by the pond', 'label-question': 'Where should it go?', 'options-question': 'North side\nSouth side\n\nSouth side' }, now);

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const fence: Fields = {
  name: 'Pat Example', place: '6 Orchard Lane', email: 'pat@example.org',
  'f-change': ['Fence or gate', 'Paint'], 'f-describe': 'A cedar fence\nwith one gate.', 'f-paint-approved': 'Yes', 'f-paint-colors': 'Linen on the trim',
  'f-fence-height': 'Four feet, cedar', 'f-fence-shared': 'No', 'f-wait': 'Yes', 'f-permits': 'Yes',
};

test('a request form asks its own questions and becomes a request with a number, a private link and its answers', async () => {
  const { db, env } = setup();
  const page = await call(env, '/forms/exterior-change');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.match(page.body, /<legend>What do you want to change\?/);
  assert.match(page.body, /has 45 days to decide/);
  assert.match(page.body, /form\.fill:not\(:has\(#f-change-1:checked\)\) \.if-1/, 'the fence questions wait for the fence box');
  assert.match(page.body, /Only for: Fence or gate/, 'and say so on paper');
  assert.doesNotMatch(page.body, /name="f-fence-height"[^>]*required/, 'a browser must not insist on a hidden question');
  assert.match(page.body, /name="f-describe"[^>]*required/);

  const sent = await call(env, '/forms/exterior-change', { fields: fence });
  assert.equal(sent.status, 303);
  assert.match(sent.to, /^\/r\/[A-Za-z0-9_-]{30,}\?new=1$/);
  const track = await call(env, sent.to);
  assert.match(track.body, /Exterior change request: Paint, Fence or gate/);
  assert.match(track.body, /<dt>How tall is it, and what is it made of\?<\/dt><dd class="pre">Four feet, cedar<\/dd>/);
  assert.match(track.body, /<dt>Agreed to<\/dt>/);
  const row = (await db.prepare('SELECT * FROM requests').first<Record<string, string>>())!;
  assert.equal(row.id, 'A-0001');
  assert.equal(row.where_text, '6 Orchard Lane');
  assert.match(row.body, /Describe the change\nA cedar fence\nwith one gate\./, 'the plain words are there for anything that reads requests');
  const desk = await call(env, '/desk/r/A-0001');
  assert.match(desk.body, /Four feet, cedar/);
  assert.match(desk.body, /href="\/desk\/reviews\/A-0001"/, 'its review starts from the desk');
});

test('a request form takes files where its question asks for them, and prints as a paper form', async () => {
  const saved = new Set<string>();
  const { db, env } = setup({ FILES: { put: async (key) => void saved.add(key), get: async () => null, delete: async (key) => void saved.delete(key) } });
  const forms = structuredClone(pack.forms!);
  forms[0].sections.flatMap((s) => s.fields).find((f) => f.type === 'files')!.hint = 'The list is in the [rules](/library).';
  const { body } = await call(env, '/forms/exterior-change', { p: { ...pack, forms } });
  assert.match(body, /<form class="stack fill"[^>]*enctype="multipart\/form-data"/);
  assert.match(body, /The list is in the <a href="\/library">rules<\/a>\./);
  assert.match(body, /<p class="onpaper">Return this form to /);

  const sent = new FormData();
  for (const [k, v] of Object.entries(fence)) for (const one of [v].flat()) sent.append(k, one);
  sent.append('files', new File([Buffer.from(PNG, 'base64')], 'plan.png', { type: 'image/png' }));
  const encoded = new Response(sent);
  const bytes = new Uint8Array(await encoded.arrayBuffer());
  const headers = { origin, 'content-type': encoded.headers.get('content-type')!, 'content-length': String(bytes.length) };
  const res = await handle(new Request(`${origin}/forms/exterior-change`, { method: 'POST', headers, body: bytes }), env, pack);
  assert.equal(res.status, 303);
  assert.equal(saved.size, 1);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM request_files').first<{ n: number }>())!.n, 1);
});

test('problems keep what was typed, and hidden questions are neither required nor kept', async () => {
  const { env } = setup();
  const bad = await call(env, '/forms/exterior-change', { fields: { ...fence, name: '', email: 'nope', 'f-fence-height': '', 'f-describe': '<b>big</b>', 'f-wait': [], 'f-fence-shared': 'Made up' } });
  assert.equal(bad.status, 422);
  for (const words of [/Fill in your name/, /Check the email address/, /made of\? Fill this in/, /neighbor&#39;s lot\? Pick an answer from the list/, /in writing\. Tick the box/, /&lt;b&gt;big&lt;\/b&gt;<\/textarea>/, /value="Fence or gate" checked/]) assert.match(bad.body, words);

  const { answers, problems } = readAnswers(change, { 'f-change': ['Something else'], 'f-describe': ['A bird bath'], 'f-solar-count': ['12'], 'f-wait': ['Yes'], 'f-permits': ['Yes'] });
  assert.deepEqual(problems, []);
  assert.deepEqual(answers.map((a) => a.id), ['change', 'describe', 'wait', 'permits'], 'an answer to a hidden question is dropped');
});

test('answers are checked by type', () => {
  const def = { ...rsvp, sections: [{ fields: [
    { id: 'n', type: 'number', label: 'How many?', max: 5 }, { id: 'd', type: 'date', label: 'Which day?' }, { id: 't', type: 'text', label: 'Name it', max: 5 },
  ] }] } as FormDef;
  const ok = readAnswers(def, { 'f-n': ['03'], 'f-d': ['2027-02-28'], 'f-t': [' a  b '] });
  assert.deepEqual([ok.problems, ok.answers.map((a) => a.value)], [[], ['3', '2027-02-28', 'a b']]);
  for (const typed of [{ 'f-n': ['6'] }, { 'f-n': ['-1'] }, { 'f-n': ['1.5'] }, { 'f-d': ['2027-02-30'] }, { 'f-d': ['soon'] }, { 'f-t': ['too long'] }] as Record<string, string[]>[]) assert.equal(readAnswers(def, typed).problems.length, 1, JSON.stringify(typed));
});

test('a long answer in the title is cut to fit', () => {
  const def = { ...change, subject: 'describe' };
  const made = requestFrom(def, [{ id: 'describe', label: 'Describe', type: 'paragraph', value: 'word '.repeat(60) }], {});
  assert.ok(made.title.length <= 140 && made.title.endsWith('…'));
});

test('the general request page points to the form for its kind, and the paper form points to the real one', async () => {
  const { env } = setup();
  const request = await call(env, '/request');
  assert.doesNotMatch(request.body, /name="kind" value="architectural"/);
  assert.match(request.body, /<a href="\/forms\/exterior-change"><strong>Exterior change request<\/strong><\/a>/);
  assert.match(request.body, /<h2>For anything else<\/h2>/);
  assert.equal((await call(env, '/request?kind=architectural')).to, '/forms/exterior-change');
  const without = { ...pack, forms: undefined } as Pack;
  assert.match((await call(env, '/request?kind=architectural', { p: without })).body, /name="kind" value="architectural" checked/);
  assert.equal((await call(env, '/forms', { p: without })).status, 404);
  assert.doesNotMatch((await call(env, '/', { p: without })).body, /href="\/forms"/);
  assert.match((await call(env, '/')).body, /<a href="\/forms">Forms<\/a>/);
});

test('the paper form in the library points to the form', async () => {
  const { db, env } = setup();
  await db.prepare("INSERT INTO library_documents (id, title, kind, pages, text_from, sort) VALUES ('exterior-change-form', 'Paper form', 'form', 1, 'typed', 1)").run();
  for (const path of ['/library', '/library/exterior-change-form', '/library/exterior-change-form/1']) {
    assert.match((await call(env, path)).body, /href="\/forms\/exterior-change"/, path);
  }
});

test('staff start a form from a template, people answer it, and the desk adds it up', async () => {
  const { db, env } = setup();
  const page = await call(env, '/desk/forms/new?from=rsvp');
  assert.match(page.body, /Start: RSVP/);
  assert.equal((await call(env, '/desk/forms/new', { fields: { from: 'rsvp', title: '', closes_on: '2020-01-01' } })).status, 422);
  const made = await call(env, '/desk/forms/new', { fields: { from: 'rsvp', title: 'Summer Picnic!', details: 'Noon <on> the green' } });
  assert.equal(made.to, '/desk/forms/rsvp/summer-picnic?started=1');
  assert.equal(await start(env, rsvp, { title: 'Summer picnic' }), 'rsvp/summer-picnic-2', 'the same title gets its own address');

  assert.match((await call(env, '/forms')).body, /href="\/forms\/rsvp\/summer-picnic"/);
  const form = await call(env, '/forms/rsvp/summer-picnic');
  assert.match(form.body, /Noon &lt;on&gt; the green/);
  const yes = await call(env, '/forms/rsvp/summer-picnic', { fields: { name: '=Pat', 'f-coming': 'Yes', 'f-adults': '2', 'f-bring': 'Pie, "apple"' } });
  assert.equal(yes.to, '/forms/rsvp/summer-picnic?sent=1');
  assert.match((await call(env, yes.to)).body, /If your plans change/);
  await call(env, '/forms/rsvp/summer-picnic', { fields: { name: 'Lee', 'f-coming': 'No, sorry', 'f-adults': '9' } });

  const desk = await call(env, '/desk/forms/rsvp/summer-picnic');
  assert.match(desk.body, /Answers \(2\)/);
  const live = (await findForm(db, pack, 'rsvp/summer-picnic'))!;
  const rows = await answersFor(db, live.key);
  assert.equal(totals(live.def, rows).find((t) => t.label === 'How many adults?')?.sum, 2, 'a number under "No" was hidden, so it does not count');
  assert.deepEqual(answerTable(live.def, rows)[0], ['Received', 'Name', 'Will you be there?', 'How many adults?', 'How many children?', 'Can you bring something?']);
  const csv = await call(env, '/desk/forms/rsvp/summer-picnic.csv');
  assert.match(csv.headers.get('content-disposition')!, /attachment; filename="rsvp-summer-picnic-\d{4}-\d\d-\d\d\.csv"/);
  assert.match(csv.body, /'=Pat,Yes,2,,"Pie, ""apple"""/, 'a spreadsheet gets no formulas from strangers');

  await call(env, '/desk/forms/rsvp/summer-picnic', { fields: { action: 'remove', answer: String(rows[0].id) } });
  assert.match((await call(env, '/desk/forms/rsvp/summer-picnic')).body, /Answers \(1\)/);
  const log = (await db.prepare('SELECT action FROM audit_log ORDER BY rowid').all<{ action: string }>()).results.map((r) => r.action);
  assert.deepEqual(log, ['form:start', 'form:start', 'form:remove-answer']);
});

test('a form closes by hand or after its last day, and opens again', async () => {
  const { db, env } = setup();
  const key = await start(env, rsvp, { closes_on: '2027-06-10' }, new Date('2027-06-01T18:00:00Z'));
  const openAt = async (at: string) => (await findForm(db, pack, key, new Date(at)))!.open;
  assert.equal(await openAt('2027-06-11T04:00:00Z'), true, 'still June 10 in Denver');
  assert.equal(await openAt('2027-06-11T07:00:00Z'), false);

  const other = await start(env, rsvp, { title: 'Cleanup day' });
  await call(env, `/desk/forms/${other}`, { fields: { action: 'close' } });
  assert.match((await call(env, `/forms/${other}`)).body, /This form is closed/);
  const late = await call(env, `/forms/${other}`, { fields: { name: 'Pat', 'f-coming': 'Yes', 'f-adults': '1' } });
  assert.equal(late.status, 409);
  assert.equal((await answersFor(db, other)).length, 0);
  assert.doesNotMatch((await call(env, '/forms')).body, /Cleanup day/);
  await call(env, `/desk/forms/${other}`, { fields: { action: 'reopen' } });
  await call(env, `/desk/forms/${other}`, { fields: { action: 'change', title: 'Cleanup morning', details: '', closes_on: '' } });
  assert.match((await call(env, `/forms/${other}`)).body, /<h1>Cleanup morning<\/h1>/);
  assert.equal((await call(env, `/desk/forms/${other}`, { fields: { action: 'change', title: '' } })).status, 422);
});

test('an owners form takes one answer per home, from its owners only, and they can change it', async () => {
  const { db, env } = setup();
  const key = await startPoll(env);
  const path = `/forms/${key}`;
  const answer = (choice: string, extra: Fields = {}) => ({ 'f-question': choice, ...extra });
  const one = await person(env, 'one@example.org', [['h1', '2 Orchard Lane', 'owner']]);
  const two = await person(env, 'two@example.org', [['h1', '2 Orchard Lane', 'owner'], ['h2', '8 Orchard Lane', 'owner']]);
  const renter = await person(env, 'renter@example.org', [['h2', '8 Orchard Lane', 'resident']]);

  const out = await call(env, path);
  assert.match(out.body, /This form is for the owners of a home here/);
  assert.doesNotMatch(out.body, /North side|Noon on the green/, 'the question is for owners only');
  assert.equal((await call(env, path, { fields: answer('North side') })).status, 403);
  assert.equal((await call(env, path, { fields: answer('North side', { home: 'h2' }), as: renter.as })).status, 403);
  assert.match((await call(env, '/forms')).body, /Some forms are for owners/);
  assert.doesNotMatch((await call(env, '/forms')).body, /Bench by the pond/);

  assert.match((await call(env, '/me', { as: one.as })).body, /Waiting for your answer[\s\S]*Bench by the pond/);
  assert.match((await call(env, path, { as: one.as })).body, /You're answering for <strong>2 Orchard Lane/);
  await call(env, path, { fields: answer('North side', { home: 'h1', 'f-comment': 'By the willow' }), as: one.as });
  assert.doesNotMatch((await call(env, '/me', { as: one.as })).body, /Waiting for your answer/);
  const again = (await call(env, path, { as: one.as })).body;
  assert.match(again, /value="North side" checked/);
  assert.match(again, /By the willow/);

  // The other owner of the same home sees that it answered, but not what, and may replace it.
  const theirs = (await call(env, path, { as: two.as })).body;
  assert.match(theirs, /Someone in your home answered for 2 Orchard Lane/);
  assert.doesNotMatch(theirs, /By the willow|checked/);
  assert.deepEqual((await waitingFor(db, pack, two.id, await homesFor(db, two.id))).map((f) => f.key), [key], 'their second home has not answered');
  assert.equal((await call(env, path, { fields: answer('South side'), as: two.as })).status, 422, 'with two homes, one must be chosen');
  assert.equal((await call(env, path, { fields: answer('South side', { home: 'h9' }), as: two.as })).status, 422);
  await call(env, path, { fields: answer('South side', { home: 'h1' }), as: two.as });
  const rows = await answersFor(db, key);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].person_email, 'two@example.org');
  assert.deepEqual(totals((await findForm(db, pack, key))!.def, rows)[0].counts, [{ option: 'North side', n: 0 }, { option: 'South side', n: 1 }], 'a repeated option is listed once');
});

test('staff add answers from paper without counting a home twice', async () => {
  const { db, env } = setup();
  const key = await startPoll(env);
  const desk = `/desk/forms/${key}`;
  assert.match((await call(env, `${desk}?view=add`)).body, /Which home is it for\?/);
  const add = (place: string, choice = 'North side') => call(env, desk, { fields: { action: 'add', place, 'f-question': choice } });
  assert.equal((await add('')).status, 422);
  assert.equal((await add('10 Orchard Lane, Example City, CO 80000')).status, 303);
  const twice = await add('10 orchard lane');
  assert.equal(twice.status, 422);
  assert.match(twice.body, /already has an answer/);

  // The home is linked later, and its owner answers online: that replaces the paper one.
  const owner = await person(env, 'owner@example.org', [['h10', '10 Orchard Lane', 'owner']]);
  await call(env, `/forms/${key}`, { fields: { home: 'h10', 'f-question': 'South side' }, as: owner.as });
  const rows = await answersFor(db, key);
  assert.deepEqual(rows.map((r) => [r.place, r.home_id, r.added_by]), [['10 Orchard Lane', 'h10', null]]);
  assert.equal((await homeForStaff(db, key, '10 Orchard Lane')).taken, true);

  // A home with an answer stays when its last link goes.
  await unlinkHome(db, staff, owner.id, 'h10', 'owner');
  assert.ok(await db.prepare("SELECT 1 AS yes FROM homes WHERE id = 'h10'").first());
});

test('a signed-in person has one answer on an open form; others can each send one', async () => {
  const { db, env } = setup();
  const key = await start(env, rsvp);
  const pat = await person(env, 'pat@example.org');
  for (const adults of ['1', '3']) await call(env, `/forms/${key}`, { fields: { name: 'Pat', 'f-coming': 'Yes', 'f-adults': adults }, as: pat.as });
  for (const name of ['Lee', 'Lee']) await call(env, `/forms/${key}`, { fields: { name, 'f-coming': 'Maybe', 'f-adults': '1' } });
  const rows = await answersFor(db, key);
  assert.equal(rows.length, 3);
  assert.match((await call(env, `/forms/${key}`, { as: pat.as })).body, /You answered on [^<]+Sending this form again replaces/);
});

test('what is true when an answer is saved decides, not what was true when the page was read', async () => {
  const { db, env } = setup();
  const key = await startPoll(env);
  const before = (await findForm(db, pack, key))!;
  const save = (sender: Parameters<typeof saveAnswers>[3], form = before) => saveAnswers(db, form, '2026-12-23', sender, [{ id: 'question', label: 'Where?', type: 'choice', value: 'North side' }]);
  const one = await person(env, 'one@example.org', [['h1', '2 Orchard Lane', 'owner']]);
  const home = { id: 'h1', label: '2 Orchard Lane' };

  // Two staff members type in the same address at once, and an owner answers while staff type in theirs.
  assert.equal(await save({ addedBy: staff, about: { place: '4 Orchard Lane' } }), 'saved');
  assert.equal(await save({ addedBy: staff, about: { place: '4 orchard lane' } }), 'taken');
  assert.equal(await save({ personId: one.id, home, about: {} }), 'saved');
  assert.equal(await save({ addedBy: staff, home, about: {} }), 'taken');
  assert.deepEqual((await answersFor(db, key)).map((r) => [r.place, r.added_by]), [['4 Orchard Lane', staff], ['2 Orchard Lane', null]]);
  const added = (await db.prepare("SELECT target FROM audit_log WHERE action = 'form:add-answer'").all()).results;
  assert.equal(added.length, 1, 'an answer that was not kept is not logged');

  // Staff close the form while someone is still sending it.
  await call(env, `/desk/forms/${key}`, { fields: { action: 'close' } });
  assert.equal(await save({ personId: one.id, home, about: {} }), 'closed');
  assert.equal(await save({ addedBy: staff, about: { place: '6 Orchard Lane' } }), 'closed');
  assert.equal((await answersFor(db, key)).length, 2);
  assert.equal((await call(env, `/desk/forms/${key}?view=add`)).status, 303, 'no page to add one either');
  const late = await call(env, `/desk/forms/${key}`, { fields: { action: 'add', place: '6 Orchard Lane', 'f-question': 'North side' } });
  assert.equal(late.status, 422);
  assert.match(late.body, /This form is closed\. Open it again/);
  assert.match(late.body, /name="title"[^>]*value="Bench by the pond"/);

  // A late RSVP on paper is still welcome.
  const event = await start(env, rsvp);
  await call(env, `/desk/forms/${event}`, { fields: { action: 'close' } });
  assert.equal((await call(env, `/desk/forms/${event}`, { fields: { action: 'add', name: 'Lee', 'f-coming': 'No, sorry' } })).status, 303);
});

test('an answer from paper counts for its home as soon as the home is linked', async () => {
  const { env } = setup();
  const key = await startPoll(env);
  await call(env, `/desk/forms/${key}`, { fields: { action: 'add', place: '10 orchard lane', 'f-question': 'North side' } });
  const owner = await person(env, 'owner@example.org', [['h10', '10 Orchard Lane', 'owner']]);
  assert.doesNotMatch((await call(env, '/me', { as: owner.as })).body, /Waiting for your answer/);
  const page = (await call(env, `/forms/${key}`, { as: owner.as })).body;
  assert.match(page, /The board or manager answered for 10 orchard lane/);
  assert.doesNotMatch(page, /checked/);
});

test('an owners form keeps its thank-you words to owners', async () => {
  const { env } = setup();
  const key = await start(env, { ...poll, thanks: 'Meet us at the pond.' }, { 'label-question': 'Where?', 'options-question': 'Here\nThere' });
  assert.doesNotMatch((await call(env, `/forms/${key}?sent=1`)).body, /Meet us at the pond/);
  const one = await person(env, 'one@example.org', [['h1', '2 Orchard Lane', 'owner']]);
  assert.match((await call(env, `/forms/${key}?sent=1`, { as: one.as })).body, /Meet us at the pond/);
});

test('an old form that is still open is never lost behind newer ones, and closed ones can all be found', async () => {
  const { db, env } = setup();
  await start(env, rsvp, { title: 'The oldest' }, new Date('2026-12-01T00:00:00Z'));
  const add = db.prepare("INSERT INTO form_starts (key, template_id, title, form, closed_at, created_at, created_by) VALUES (?, 'rsvp', ?, ?, ?, ?, 'x')");
  await db.batch(Array.from({ length: 260 }, (_, i) => add.bind(`rsvp/n-${i}`, `Newer ${i}`, JSON.stringify(rsvp), i < 200 ? null : '2026-12-20T00:00:00Z', `2026-12-10T00:00:${String(i).padStart(3, '0')}Z`)));
  assert.equal((await openForms(db, pack)).filter((f) => f.started).length, 201);
  assert.match((await call(env, '/forms')).body, /The oldest/);
  const desk = (await call(env, '/desk/forms')).body;
  assert.match(desk, /The oldest/);
  assert.match(desk, /href="\/desk\/forms\?closed=all"/);
  assert.doesNotMatch(desk, />Newer 200</);
  assert.match((await call(env, '/desk/forms?closed=all')).body, />Newer 200</);
});

test('totals and the download cover every answer, and questions the pack no longer asks', async () => {
  const { db, env } = setup();
  const key = await start(env, rsvp);
  const kept = JSON.stringify([{ id: 'coming', label: 'Will you be there?', type: 'choice', value: 'Yes' }, { id: 'adults', label: 'How many adults?', type: 'number', value: '1' }, { id: 'song', label: 'A [song](/library)?', type: 'text', value: 'Any' }]);
  const add = db.prepare("INSERT INTO form_answers (form_key, name, answers, created_at, updated_at) VALUES (?, ?, ?, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z')");
  await db.batch(Array.from({ length: 2100 }, (_, i) => add.bind(key, `Guest ${i}`, kept)));
  const desk = (await call(env, `/desk/forms/${key}`)).body;
  assert.match(desk, /Answers \(2100\)/);
  assert.match(desk, />2100<\/strong>/);
  assert.match(desk, /These are the newest 300/);
  assert.match(desk, /Guest 2099/);
  assert.doesNotMatch(desk, /Guest 1799</);
  const csv = (await call(env, `/desk/forms/${key}.csv`)).body.trim().split(/\r?\n/);
  assert.equal(csv.length, 2101);
  assert.match(csv[0], /,A song\?$/);
});

test('a hidden question never stops the browser from sending the form', async () => {
  const { env } = setup();
  const key = await start(env, rsvp);
  const page = (await call(env, `/forms/${key}`)).body;
  assert.match(page, /name="f-adults" inputmode="numeric" type="text"/);
  assert.doesNotMatch(page, / novalidate/);
  const dated = { ...rsvp, sections: [{ fields: [...rsvp.sections[0].fields, { id: 'arrive', type: 'date', label: 'When will you arrive?', only: { field: 'coming', is: ['Yes'] } }] }] } as FormDef;
  assert.match((await call(env, `/forms/${await start(env, dated, { title: 'Weekend' })}`)).body, / novalidate>/);
});

test('fields with odd names are only data', async () => {
  const { env } = setup();
  const key = await start(env, rsvp);
  const sent = await call(env, `/forms/${key}`, { fields: { constructor: 'x', toString: 'y', __proto__x: 'z', name: 'Pat', 'f-coming': 'No, sorry' } });
  assert.equal(sent.status, 303);
});

test('links that bring words to a request keep them, and a page of only special forms has no empty form', async () => {
  const { env } = setup();
  const kept = await call(env, '/request?kind=architectural&part=gutters&body=My+new+gutters');
  assert.equal(kept.status, 200);
  assert.match(kept.body, /name="kind" value="architectural" checked/);
  assert.match(kept.body, /My new gutters/);
  const kinds = ['maintenance', 'architectural', 'records', 'question', 'concern', 'other'];
  const every = { ...pack, forms: kinds.map((kind) => ({ ...change, id: `ask-${kind}`, kind, replaces: undefined })) } as Pack;
  assert.deepEqual(formProblems(every), []);
  const page = (await call(env, '/request', { p: every })).body;
  assert.match(page, /href="\/forms\/ask-records"/);
  assert.doesNotMatch(page, /action="\/request"/);
});

const leak: Fields = {
  name: 'Pat Example', place: 'Path by the green', email: 'pat@example.org',
  'f-what': 'Broken sprinkler', 'f-part': 'common-landscaping', 'f-home': "None, it's in a shared area", 'f-describe': 'It sprays the path.', 'f-water': 'No', 'f-soon': 'urgent',
};

test('a repair form puts the part and the urgency where the desk looks for them', async () => {
  const { db, env } = setup();
  const page = (await call(env, '/forms/repair')).body;
  assert.match(page, /Call 911 first/);
  assert.match(page, /<label for="place">Address or place <span class="hint">Where the problem is/);
  assert.match(page, /<option value="gutters">Gutters<\/option>/);
  assert.match(page, /<p class="onpaper">Circle one: Roof · /);

  const sent = await call(env, '/forms/repair', { fields: leak });
  assert.equal(sent.status, 303, sent.body);
  const row = (await db.prepare('SELECT * FROM requests').first<Record<string, unknown>>())!;
  assert.deepEqual([row.id, row.title, row.part_id, row.urgency, row.where_text], ['M-0001', 'Repair request: Broken sprinkler', 'common-landscaping', 'urgent', 'Path by the green']);
  assert.match(String(row.body), /Which part is it\?\nCommon lawns and trees/);
  const desk = (await call(env, '/desk/r/M-0001')).body;
  assert.match(desk, /<a href="\/explorer\?part=common-landscaping">/);
  assert.match(desk, /<dt>Urgency<\/dt><dd>Urgent, but not an emergency/);

  // Without a part it still goes through, as routine unless they say otherwise.
  const vague = readAnswers(repair, { 'f-what': ['A noise'], 'f-part': [''], 'f-home': ['House'], 'f-describe': ['It hums.'], 'f-water': ['No'], 'f-soon': ['routine'] }, pack);
  assert.deepEqual(vague.problems, []);
  assert.equal(requestFrom(repair, vague.answers, {}).partId, undefined);
  assert.equal(requestFrom(change, [], {}).urgency, 'routine');
});

test('a repair form keeps the picks after a problem and refuses ones that are not on the list', async () => {
  const { env } = setup();
  const bad = await call(env, '/forms/repair', { fields: { ...leak, place: '', 'f-water': 'Yes, right now' } });
  assert.equal(bad.status, 422);
  for (const words of [/Fill in the address or place/, /what has it reached\? Fill this in/, /<option value="common-landscaping" selected>/, /name="f-soon" value="urgent" checked/]) assert.match(bad.body, words);
  for (const wrong of [{ 'f-part': 'castle' }, { 'f-soon': 'toString' }] as Fields[]) assert.match((await call(env, '/forms/repair', { fields: { ...leak, ...wrong } })).body, /Pick an answer from the list/);
  assert.match((await call(env, '/forms/repair', { fields: { ...leak, 'f-soon': [] } })).body, /need attention\? Pick an answer/);
});

test('a spot marked on the photo goes to the board’s map, and the sender sees it again', async () => {
  const { db, env } = setup();
  const form = await call(env, '/forms/repair');
  assert.match(form.body, /<fieldset class="field spot noprint" hidden><legend>Mark the spot/, 'hidden until its script shows it');
  assert.match(form.body, new RegExp(`<img src="${pack.art!['map/flat.png'].src}" alt="" loading="lazy"`));
  assert.match(form.body, /<script type="module" src="\/map\/viewer\/spot-[0-9a-f]{10}\.js">/);
  for (const { name } of pack.map!.manifest.areas[0].addresses) assert.ok(!form.body.includes(name), 'the form has no house numbers on it');

  const sent = await call(env, '/forms/repair', { fields: { ...leak, 'f-spot': 'commons:97.5,36' } });
  assert.equal(sent.status, 303, sent.body);
  const place = (await db.prepare('SELECT * FROM map_places').first<Record<string, unknown>>())!;
  assert.deepEqual([place.request_id, place.source, place.actor], ['M-0001', 'map', 'requester']);
  const { area, spot } = spotOn(pack.map!, Number(place.lon), Number(place.lat))!;
  assert.deepEqual([area.id, ...spot.map((n) => Math.round(n * 10) / 10)], ['commons', 97.5, 36]);

  const desk = (await call(env, '/desk/r/M-0001')).body;
  assert.match(desk, /Marked by the person who sent this, near \d+ (Orchard Lane|Maple Court)/);
  assert.match(desk, /alt="Photo from above with a pin at the spot"/);
  const mine = await call(env, sent.to);
  assert.match(mine.body, /Marked on the photo of Maple Commons.*alt="Photo from above with a pin at the spot"/s);
  assert.doesNotMatch(mine.body, /[Oo]n the map|near \d+ /);
  assert.match(mine.headers.get('content-security-policy')!, /script-src 'none'/);

  // At the top of the photo there is no room above the spot, so the pin hangs below it.
  assert.doesNotMatch(mine.body, /scaleY/);
  const top = await call(env, '/forms/repair', { fields: { ...leak, 'f-spot': 'commons:97.5,119.8' } });
  assert.match((await call(env, top.to)).body, /top:0\.\d+%;transform:scaleY\(-1\)/);
});

test('a pin comes back after a problem, and one that is not on the photo is refused', async () => {
  const { db, env } = setup();
  const again = await call(env, '/forms/repair', { fields: { ...leak, place: '', 'f-spot': 'commons:97.5,36' } });
  assert.equal(again.status, 422);
  assert.match(again.body, /name="f-spot" value="commons:97\.5,36"[^>]*>\s*<details open>/);
  for (const spot of ['commons:900,36', 'moon:1,1', 'constructor:1,1', 'commons:-1,5', 'commons:1', '0,0']) {
    const { status, body } = await call(env, '/forms/repair', { fields: { ...leak, 'f-spot': spot } });
    assert.equal(status, 422, spot);
    assert.match(body, /Put the pin on the photo again, or take it off/);
  }
  assert.equal((await call(env, '/forms/repair', { fields: { ...leak, 'f-spot': '' } })).status, 303);
  assert.equal(await db.prepare('SELECT * FROM map_places').first(), null);
});

test('the general form can come with a spot too, shown beside what the person wrote', async () => {
  const { db, env } = setup();
  const camper: Fields = { kind: 'concern', title: 'Camper in a guest space', body: 'It has been there\nsince last week.', where: 'Guest spaces', urgency: 'routine', email: 'pat@example.org' };
  const form = (await call(env, '/request')).body;
  assert.match(form, /id="where"[^>]*><\/div>\s*<fieldset class="field spot noprint" hidden><legend>Mark the spot/, 'right under the address');
  assert.match(form, /<script type="module" src="\/map\/viewer\/spot-[0-9a-f]{10}\.js">/);

  const sent = await call(env, '/request', { fields: { ...camper, spot: 'commons:86,69.4' } });
  assert.equal(sent.status, 303, sent.body);
  const place = (await db.prepare('SELECT * FROM map_places').first<Record<string, unknown>>())!;
  assert.deepEqual([place.request_id, place.source, place.actor], ['C-0001', 'map', 'requester']);
  const { spot } = spotOn(pack.map!, Number(place.lon), Number(place.lat))!;
  assert.deepEqual(spot.map((n) => Math.round(n * 10) / 10), [86, 69.4]);
  for (const path of [sent.to, '/desk/r/C-0001']) {
    assert.match((await call(env, path)).body, /It has been there\nsince last week\..*Marked on the photo of Maple Commons.*alt="Photo from above with a pin at the spot"/s, path);
  }
  assert.doesNotMatch((await call(env, '/desk/forms')).body, /href="[^"]*\/request"[^>]*>1/, 'and it is not counted as an answer to one of the forms');

  const again = await call(env, '/request', { fields: { ...camper, title: '', spot: 'commons:86,69.4' } });
  assert.equal(again.status, 422);
  assert.match(again.body, /name="spot" value="commons:86,69\.4"[^>]*>\s*<details open>/, 'a pin comes back after a problem');
  const off = await call(env, '/request', { fields: { ...camper, spot: 'commons:900,36' } });
  assert.equal(off.status, 422);
  assert.match(off.body, /Put the pin on the photo again, or take it off/);

  const plain = await call(env, '/request', { fields: { ...camper, spot: '' } });
  assert.equal(plain.status, 303);
  assert.doesNotMatch((await call(env, plain.to)).body, /Photo from above/);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM map_places').first<{ n: number }>())!.n, 1);
});

test('without photos in the pack, the general form has no spot to mark and runs no script', async () => {
  const { db, env } = setup();
  const p = structuredClone(pack);
  delete p.map!.manifest.flat;
  const { body, headers } = await call(env, '/request', { p });
  assert.doesNotMatch(body, /class="field spot|<script/);
  assert.match(headers.get('content-security-policy')!, /script-src 'none'/);
  const sent = await call(env, '/request', { p, fields: { kind: 'concern', title: 'T', body: 'B', urgency: 'routine', spot: 'commons:86,69.4' } });
  assert.equal(sent.status, 303);
  assert.equal(await db.prepare('SELECT * FROM map_places').first(), null);
});

test('only a form where people can mark a spot may run the site’s script or ask where the phone is', async () => {
  const { env } = setup();
  const policies = async (path: string, e = env) => {
    const { headers } = await call(e, path);
    return [headers.get('content-security-policy')!, headers.get('permissions-policy')!];
  };
  for (const path of ['/forms/repair', '/request']) {
    const [scripts, permissions] = await policies(path);
    assert.match(scripts, /script-src 'self';/);
    assert.match(permissions, /geolocation=\(self\)/);
  }
  const [others, nothing] = await policies('/forms/exterior-change');
  assert.match(others, /script-src 'none'/);
  assert.match(nothing, /geolocation=\(\)/);
  const checked = setup({ TURNSTILE_SITE_KEY: '1x00000000000000000000AA', TURNSTILE_SECRET: 'x' }).env;
  const [suggest] = await policies('/faq/suggest', checked);
  assert.match(suggest, /script-src https:\/\/challenges\.cloudflare\.com;/);
  const [both] = await policies('/forms/repair', checked);
  assert.match(both, /script-src 'self' https:\/\/challenges\.cloudflare\.com; frame-src https:\/\/challenges\.cloudflare\.com/);
});

test('reporting a problem with a part opens the repair form with the part picked', async () => {
  const { env } = setup();
  const link = /href="([^"]+)">Report a problem with this/.exec((await call(env, '/explorer?type=rowhome&part=gutters')).body)![1].replaceAll('&amp;', '&');
  const { to } = await call(env, link);
  assert.equal(to, '/forms/repair?part=gutters');
  assert.match((await call(env, to)).body, /<option value="gutters" selected>/);
  assert.doesNotMatch((await call(env, '/forms/repair?part=castle')).body, / selected>/);
  assert.equal((await call(env, `${link}&title=Loose+gutter`)).status, 200, 'a link that brings words still opens the general form');
});

test('a started form keeps its address when the pack has no public forms left', async () => {
  const { env } = setup();
  const key = await start(env, rsvp);
  const p = { ...pack, forms: pack.forms!.filter((f) => f.who === 'staff') } as Pack;
  assert.equal((await call(env, `/forms/${key}`, { p })).status, 200);
  assert.equal((await call(env, '/forms', { p })).status, 404);
});

test('staff-only forms stay on the desk', async () => {
  const { db, env } = setup();
  assert.equal((await call(env, '/forms/owner-votes')).status, 404);
  assert.equal((await call(env, '/forms/owner-votes', { fields: { 'f-vote': 'x' } })).status, 404);
  assert.doesNotMatch((await call(env, '/forms')).body, /Owner vote results/);
  assert.equal((await call(env, '/desk/forms/owner-votes', { host: 'https://site.example.org', from: 'https://site.example.org' })).status, 403, 'and need the staff sign-in');
  const vote = { action: 'add', 'f-vote': 'The budget', 'f-date': '2026-12-16', 'f-how': 'Show of hands at a meeting', 'f-homes': '19', 'f-quorum': 'Yes', 'f-count': 'For: 16\nAgainst: 3', 'f-result': 'It passed.' };
  assert.equal((await call(env, '/desk/forms/owner-votes', { fields: vote })).to, '/desk/forms/owner-votes?added=1');
  const desk = (await call(env, '/desk/forms/owner-votes')).body;
  assert.match(desk, /For: 16\nAgainst: 3/);
  assert.doesNotMatch(desk, /Share it|Totals/);
  assert.equal((await answersFor(db, 'owner-votes'))[0].added_by, staff);
});

test('a look-only sign-in sees the answers and changes nothing', async () => {
  const { db, env } = setup();
  const key = await start(env, rsvp);
  await call(env, `/forms/${key}`, { fields: { name: 'Pat', 'f-coming': 'Yes', 'f-adults': '1' } });
  const look = async (path: string, init?: RequestInit) => handle(new Request(origin + path, init), env, pack, undefined, { who: 'viewer', canAct: false });
  const page = await (await look(`/desk/forms/${key}`)).text();
  assert.match(page, /Answers \(1\)/);
  assert.doesNotMatch(withoutSwitch(page), /<button|view=add/);
  assert.doesNotMatch(await (await look('/desk/forms')).text(), /forms\/new/);
  assert.equal((await look(`/desk/forms/${key}`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ action: 'close' }) })).status, 403);
  assert.equal((await findForm(db, pack, key))!.open, true);
});

test('forms from other sites, filled-in traps and too many sends are refused', async () => {
  const { db, env } = setup();
  const key = await start(env, rsvp);
  const fields = { name: 'Pat', 'f-coming': 'No, sorry' };
  assert.equal((await call(env, `/forms/${key}`, { fields, from: 'https://elsewhere.example' })).status, 403);
  assert.equal((await call(env, `/forms/${key}`, { fields: { ...fields, website: 'spam' } })).status, 400);
  const busy = await call({ ...env, FORM_LIMIT: { limit: async () => ({ success: false }) } }, `/forms/${key}`, { fields });
  assert.equal(busy.status, 429);
  assert.match(busy.body, /value="Pat"/);
  assert.equal((await answersFor(db, key)).length, 0);
});

test('without sign-in, owners forms say how to answer', async () => {
  const { env } = setup({ EMAIL: undefined });
  const key = await startPoll(env);
  assert.match((await call(env, `/forms/${key}`)).body, /signing in isn't turned on/);
  assert.match((await call({}, '/forms')).body, /aren't turned on/);
});

test('the pack check catches forms that would not work', () => {
  assert.deepEqual(validatePack(pack), []);
  const problems = (edit: (f: FormDef) => void, which = change, community = pack.community) => {
    const f = structuredClone(which);
    edit(f);
    return formProblems({ ...pack, community, forms: [f] }).join('\n');
  };
  assert.match(problems((f) => (f.id = 'new')), /other than "new"/);
  assert.match(problems((f) => (f.kind = 'party')), /needs a kind/);
  assert.match(problems((f) => (f.subject = 'nothing')), /isn't one of its questions/);
  assert.match(problems((f) => (f.sections[1].only!.is = ['Pain'])), /doesn't have/);
  assert.match(problems((f) => (f.sections[1].only!.field = 'describe')), /must name a choice question/);
  assert.match(problems((f) => (f.sections[0].fields[0].only = { field: 'change', is: ['Paint'] })), /must name a choice question earlier/);
  assert.match(problems((f) => (f.sections[0].fields[0].options = ['One'])), /2 to 30 different options/);
  const [asksPart, asksUrgency] = [{ id: 'p', type: 'part', label: 'Which part?' }, { id: 'u', type: 'urgency', label: 'How soon?' }] as FormDef['sections'][0]['fields'];
  assert.match(problems((f) => f.sections[0].fields.push(asksPart), rsvp), /only request forms can use/);
  assert.match(problems((f) => f.sections[0].fields.push(asksUrgency, { ...asksUrgency, id: 'u2' })), /one question of type "urgency"/);
  assert.match(formProblems({ ...pack, maintenance: undefined }).join('\n'), /needs maintenance\.json/);
  assert.match(formProblems({ ...pack, map: undefined }).join('\n'), /needs "flat" in map\/map\.json/);
  assert.match(problems((f) => (f.sections.flatMap((s) => s.fields).find((q) => q.type === 'spot')!.required = true), repair), /can't be required/);
  assert.match(problems((f) => (f.note = 'See [this](javascript:alert)')), /links to "javascript:alert"/);
  assert.match(problems((f) => (f.sections[0].fields[1].id = 'change')), /twice/);
  assert.match(problems((f) => (f.template = true)), /can't be a template/);
  assert.match(problems((f) => (f.kind = 'constructor')), /needs a kind/);
  for (const [name, edit] of Object.entries<(f: FormDef) => void>({
    note: (f) => (f.note = 5 as never), button: (f) => (f.button = {} as never), 'section 1 title': (f) => (f.sections[0].title = [] as never), 'question "describe" hint': (f) => (f.sections[0].fields[1].hint = 1 as never),
  })) assert.match(problems(edit), new RegExp(`${name} must be words`));
  assert.match(problems((f) => (f.replaces = 'exterior-change-form' as never)), /must be a list of document ids/);
  assert.match(problems((f) => f.sections[0].fields.push({ id: 'files', type: 'files', label: 'Photos' }), rsvp), /only request forms/);
  assert.match(problems((f) => (f.about = { place: 'required' }), poll), /already knows the address/);
  assert.match(problems(() => {}, poll, { ...pack.community, signIn: undefined }), /needs signIn/);
  assert.match(formProblems({ ...pack, forms: [change, change] }).join(), /listed twice/);
  assert.deepEqual(formProblems({ ...pack, forms: [] }), ['forms.json needs a "forms" list']);
});
