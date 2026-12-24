import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { addItem, boardSummary, changesFor, recentChanges } from '../src/board.ts';
import { dueDate, today } from '../src/clocks.ts';
import { parseCsv } from '../src/csv.ts';
import { dayLabel } from '../src/findings.ts';
import { DISCLOSURE, disclosureList, dueOn, itemLabel, itemValues, noticeText, saveItem, saveShare, shareValues, workingYear, yearLabel, yearView } from '../src/disclosures.ts';
import { addRecords, businessDays, getRecords, readRecords, recordsViews, recordsYear, updateRecords, yearWords } from '../src/records.ts';
import { addMinutes, getMinutes, saveMinutes } from '../src/minutes.ts';
import { applyStaffAction, createRequest, timeZoneOf, type Kind } from '../src/requests.ts';
import { validatePack } from '../src/validate.ts';
import type { DeskUser } from '../src/access.ts';
import type { BoardRecordsPack, Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const now = today(timeZoneOf(pack));
const day = (ahead: number) => dueDate(now, ahead, 'calendar');
const RECORDS = '/desk/board/records';
const REQUESTS = `${RECORDS}/requests`;
const list = disclosureList(pack)!;
const year = workingYear(list, now);
const viewer: DeskUser = { who: 'a viewer', canAct: false };

/** The demo's pack with other records settings. */
const withRecords = (records: BoardRecordsPack | undefined): Pack => ({ ...pack, board: { ...pack.board, records } });

function envWithDb(): Env {
  return { DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff };
}
const get = (env: Env, path: string, as?: DeskUser, p: Pack = pack) => handle(new Request(`${origin}${path}`), env, p, undefined, as);
const text = async (env: Env, path: string, as?: DeskUser) => (await get(env, path, as)).text();
const post = (env: Env, path: string, fields: Record<string, string> | Array<[string, string]>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

test('a law pack and the community\'s own settings make one list', () => {
  const law = pack.law!.disclosures!;
  const all = disclosureList(withRecords({}))!;
  assert.deepEqual(all.items.map((i) => i.id), law.items.map((i) => i.id), 'an empty group takes the law pack\'s list as it is');
  assert.equal(all.days, 90);
  assert.ok(all.items.every((i) => i.citation && i.link), 'everything in the law pack says which rule asks for it');
  assert.equal(all.items.filter((i) => i.group === 'Written policies').length, 9);

  assert.ok(!list.items.some((i) => i.id === 'reserve-study'), 'the demo leaves one out');
  const rules = list.items.find((i) => i.id === 'rules')!;
  assert.deepEqual([rules.label, rules.library], ['The rules and regulations', ['rules']], 'a change keeps the rest of the item');
  const added = list.items.find((i) => i.id === 'declaration')!;
  assert.equal(added.link, undefined, "the community's own rule isn't on the law's page");
  assert.equal(list.items[list.items.indexOf(added) + 1].id, 'policy-collection', 'it goes at the end of its heading');

  assert.equal(disclosureList(withRecords(undefined)), null, 'the pages are off');
  const own = disclosureList({ board: { records: { days: 60, items: [{ id: 'budget', group: 'Money', label: 'The budget for {this}' }] } } })!;
  assert.deepEqual([own.days, own.items.length, own.citation], [60, 1, ''], 'a community without a law pack can keep a list of its own');
  assert.equal(disclosureList({ board: { records: {} } }), null);
});

test('the deadline counts from the end of the fiscal year', () => {
  const july = disclosureList(withRecords({ yearStarts: '07-01' }))!;
  assert.equal(dueOn(list, 2027), '2027-03-31');
  assert.equal(dueOn(list, 2028), '2028-03-30', 'a leap year has one day more before it');
  assert.equal(dueOn(july, 2027), '2027-09-28');
  assert.deepEqual([yearLabel(list, 2027), yearLabel(july, 2027), yearLabel(july, 2099)], ['2027', '2027-28', '2099-00']);
  const minutes = july.items.find((i) => i.id === 'minutes')!;
  assert.equal(itemLabel(july, minutes, 2027), 'Minutes of the 2026-27 board and owner meetings');
  assert.equal(workingYear(list, '2026-12-24'), 2027, 'getting ready starts before the year does');
  assert.equal(workingYear(list, '2026-08-01'), 2026);
  assert.equal(workingYear(july, '2027-03-01'), 2026);
  assert.equal(workingYear(july, '2027-04-01'), 2027);
  const slow = disclosureList(withRecords({ days: 366 }))!;
  assert.deepEqual([workingYear(slow, '2027-12-24'), workingYear(slow, '2028-01-02')], [2027, 2028], 'not before the deadline of the one before it');
});

test('settings with mistakes are named when the pack is built', () => {
  const problems = (records: unknown) => validatePack(withRecords(records as BoardRecordsPack)).join('\n');
  assert.equal(problems({}), '');
  assert.equal(problems(pack.board!.records), '');
  assert.match(problems([]), /board\.records must be a group/);
  assert.match(problems({ yearStarts: '7/1' }), /yearStarts must be a month and day/);
  assert.match(problems({ yearStarts: '02-29' }), /yearStarts/);
  assert.match(problems({ days: 0 }), /days must be a number of days/);
  assert.match(problems({ leaveOut: ['minuets'] }), /"minuets" isn't in the law pack's list/);
  assert.match(problems({ items: [{ id: 'charter' }] }), /"charter" needs a label/, 'a new item needs its words');
  assert.equal(problems({ items: [{ id: 'budget', about: 'With the fees.' }] }), '', 'a change to one from the law pack does not');
  assert.match(problems({ items: [{ id: 'budget', label: 'The budget for {next}' }] }), /has \{next\} in its label/);
  assert.match(problems({ items: [{ id: 'budget', from: 'inbox' }] }), /from must be budget, insurance, minutes/);
  assert.match(problems({ items: [{ id: 'a', group: 'A', label: 'A' }, { id: 'a', group: 'A', label: 'A' }] }), /listed twice/);
  assert.match(problems({ sources: { minutes: 'Bylaws' } }), /sources can have/);
  assert.match(problems({ ways: [{ id: 'Web page', label: 'On a web page' }] }), /way "Web page" needs an id/);
  assert.match(problems({ ways: [{ label: 'By mail' }] }), /way "undefined" needs an id/);
  assert.match(problems({ ways: [{ id: 'mail', label: 'By mail', tell: 'false' }] }), /way "mail" tell must be true or false/);

  const law = (requests: unknown) => validatePack({ ...pack, law: { ...pack.law!, requests: { ...pack.law!.requests!, ...(requests as object) } } }).join('\n');
  assert.equal(law({}), '');
  assert.match(law({ may: [{ label: 'Bids' }] }), /reason "undefined" needs an id/);
  assert.match(law({ may: [{ id: 'bids', label: 'Bids', citation: 3 }] }), /reason "bids" needs an id/);
  assert.match(law({ may: [null] }), /reason "undefined" needs an id/);
  assert.match(law({ must: { id: 'bids', label: 'Bids' } }), /must must be a list of reasons/);
  assert.match(law({ may: [{ id: 'personal', label: 'Bids' }] }), /reason "personal" is listed twice/);
  assert.match(law({ rules: 'In writing.' }), /rules must be a list/);
  assert.match(law({ certified: { text: 'They can claim money.' } }), /certified needs days/);
  assert.match(law({ link: 'http://example.org/law' }), /must start with https/);
  for (const items of [[null], { id: 'budget' }]) assert.match(validatePack({ ...pack, law: { ...pack.law!, disclosures: { ...pack.law!.disclosures!, items: items as never } } }).join('\n'), /law disclosures: ("undefined" needs an id|items must be a list)/, "a mistake in the law pack doesn't stop the check");
});

test('staff say where each thing stands, and the page counts it', async () => {
  const env = envWithDb();
  const first = await text(env, RECORDS);
  assert.match(first, new RegExp(`<h1>${year} disclosures</h1>`));
  assert.match(first, new RegExp(`0 of ${list.items.length}<`));
  assert.match(first, /Nothing on it is shown to owners/);
  assert.match(first, /href="https:\/\/colorado\.public\.law\/statutes\/crs_38-33\.3-209\.4"/);

  const here = `${RECORDS}/${year}/budget`;
  assert.equal((await post(env, here, { 'form-seen': '0', state: '' })).status, 422);
  const none = await post(env, here, { 'form-seen': '0', state: 'none', links: 'KEPT' });
  assert.equal(none.status, 422);
  assert.match(await none.text(), /Say in the notes why there is nothing to give[\s\S]*KEPT/, 'what was typed is still there');

  const saved = await post(env, here, { 'form-seen': '0', state: 'missing', note: 'Waiting for the manager.' });
  assert.equal(saved.headers.get('location'), `${RECORDS}/${year}?saved=budget#i-budget`);
  const page = await text(env, `${RECORDS}/${year}?saved=budget`);
  assert.match(page, /id="h-needed">Still needed<[\s\S]*Waiting for the manager\./);
  assert.match(page, /id="i-budget">[\s\S]*?role="status"/);

  const stale = await post(env, here, { 'form-seen': '0', state: 'ready' });
  assert.equal(stale.status, 409, 'someone saved it since the form was opened');
  const fixed = await post(env, here, { 'form-seen': '1', state: 'ready', links: `${year} budget: https://example.org/budget`, then: 'next' });
  assert.equal(fixed.headers.get('location'), `${RECORDS}/${year}/assessments`, 'on to the next one that nobody has looked at');
  assert.match(await text(env, RECORDS), new RegExp(`1 of ${list.items.length}<`));
  assert.match(await text(env, here), new RegExp(`>${year} budget</a>|Still needed</del> → Ready`));

  const changes = await changesFor(env.DB!, DISCLOSURE, `${year}/budget`);
  assert.deepEqual(changes.map((c) => c.field).sort(), ['links', 'note', 'note', 'state', 'state']);
  assert.match((await recentChanges(env.DB!, pack, day(-2)))[0], new RegExp(`^What owners get for ${year}: .*where it stands.* changed\\.$`));
  await post(env, `${RECORDS}/${year}/bylaws`, { 'form-seen': '0', state: 'ready' });
  assert.ok((await recentChanges(env.DB!, pack, day(-2))).includes(`What owners get for ${year}: 2 things changed.`), 'a sitting that goes through many is one line');

  const csv = parseCsv(await text(env, `${RECORDS}/${year}.csv`));
  assert.equal(csv.length, list.items.length + 1);
  assert.deepEqual(csv.find((r) => r[1] === `The operating budget for ${year}`)!.slice(2, 4), ['Ready', `${year} budget: https://example.org/budget`]);
  for (const path of [`${RECORDS}/${year}/no-such-thing`, `${RECORDS}/${year}/reserve-study`, `${RECORDS}/99`, `${RECORDS}/nothing`]) assert.equal((await get(env, path)).status, 404, path);
});

test('two people saving the same thing at once cannot write over each other', async () => {
  const db = testDatabase();
  const values = { state: 'ready', links: '', note: '' };
  assert.equal(await saveItem(db, year, 'budget', null, values, staff), true);
  assert.equal(await saveItem(db, year, 'budget', null, { ...values, note: 'Second' }, staff), false, 'both opened it with nothing written down');
  const was = (await yearView(db, list, year)).items.find((v) => v.item.id === 'budget')!.row!;
  assert.equal(await saveItem(db, year, 'budget', was, { ...values, note: 'Third' }, staff), true);
  assert.equal(await saveItem(db, year, 'budget', was, { ...values, note: 'Fourth' }, staff), false);
  assert.deepEqual((await changesFor(db, DISCLOSURE, `${year}/budget`)).map((c) => c.new), ['Third', 'Ready'], 'a save that failed leaves no history');
});

test('what rarely changes can be carried over with one press', async () => {
  const env = envWithDb();
  const db = env.DB!;
  const put = (y: number, id: string, state: string, note = '') => saveItem(db, y, id, null, { state, links: `${id}: https://example.org/${id}`, note }, staff);
  await put(year - 1, 'bylaws', 'ready', 'Signed copy.');
  await put(year - 1, 'policy-investing', 'missing');
  await put(year - 1, 'budget', 'ready');
  const page = await text(env, RECORDS);
  const row = (id: string) => page.match(new RegExp(`id="i-${id}">[\\s\\S]*?</li>`))![0];
  assert.match(row('bylaws'), /Same as last year/);
  assert.doesNotMatch(row('policy-investing'), /<form/, 'last year it was missing');
  assert.doesNotMatch(row('budget'), /<form/, 'a budget is new each year');
  assert.match(row('rules'), /This is current/, 'the site has the document');
  assert.doesNotMatch(row('articles'), /<form/, 'nothing to go by');

  await post(env, `${RECORDS}/${year}/bylaws`, { 'form-action': 'same' });
  await post(env, `${RECORDS}/${year}/rules`, { 'form-action': 'same' });
  await post(env, `${RECORDS}/${year}/articles`, { 'form-action': 'same' });
  const at = async (id: string) => itemValues((await yearView(db, list, year)).items.find((v) => v.item.id === id)!.row);
  assert.deepEqual(await at('bylaws'), { state: 'ready', links: 'bylaws: https://example.org/bylaws', note: 'Signed copy.' });
  assert.equal((await at('rules')).state, 'ready');
  assert.equal((await at('articles')).state, '');
  await post(env, `${RECORDS}/${year}/bylaws`, { 'form-seen': '1', state: 'missing', note: 'Being amended.' });
  await post(env, `${RECORDS}/${year}/bylaws`, { 'form-action': 'same' });
  assert.equal((await at('bylaws')).note, 'Being amended.', 'a press on an old page changes nothing');
});

test('the minutes item lists last year\'s meetings and how far each one\'s minutes are', async () => {
  const env = envWithDb();
  const db = env.DB!;
  const y = Number(now.slice(0, 4));
  const meeting = async (name: string, on: string) => (await addItem(db, 'date', { title: `Meeting ${name}`, date: on, category: 'Meeting' }, staff)).id!;
  const first = await meeting('M-1', `${y - 1}-02-03`);
  await meeting('M-2', `${y - 1}-06-02`);
  await meeting('M-3', `${y - 2}-12-01`);
  await addItem(db, 'date', { title: 'Mail the budget', date: `${y - 1}-05-01`, category: 'Deadline' }, staff);
  const details = { time: '', place: '', present: '', absent: '', ended: '', next: '' };
  const id = await addMinutes(db, { meetingId: first, details, text: 'Said.', by: 'person' }, staff);
  await saveMinutes(db, id, { details, text: 'Said.' }, true, (await getMinutes(db, id))!.revision, staff);
  await addMinutes(db, { meetingId: first, details, text: 'A later draft.', by: 'person' }, staff);
  const page = await text(env, `${RECORDS}/${y}/minutes`);
  assert.match(page, /Meeting M-1[\s\S]*?Checked, not approved yet[\s\S]*Meeting M-2[\s\S]*?None here/);
  assert.match(page, /approved minutes for 0 of 2/);
  assert.doesNotMatch(page, /Meeting M-3|Mail the budget<\/td>/);

  const later = await meeting('M-4', `${y}-01-02`);
  for (let i = 0; i < 201; i++) await addMinutes(db, { meetingId: later, details, text: 'Said.', by: 'person' }, staff);
  assert.match(await text(env, `${RECORDS}/${y}/minutes`), /Meeting M-1[\s\S]*?Checked, not approved yet/, 'however many newer minutes there are');
});

test("a form to correct can't go over what someone else saved in the same moment", async () => {
  const forms: Array<[path: string, table: string, bad: Record<string, string>, good: Record<string, string>]> = [
    [`${RECORDS}/${year}/budget`, 'disclosure_items', { state: '' }, { state: 'ready' }],
    [`${RECORDS}/${year}`, 'disclosure_years', { shared_on: day(-1), way: '' }, { shared_on: day(-1), way: 'mail' }],
    [`${REQUESTS}/1`, 'records_requests', { ...REQUEST, what: '' }, REQUEST],
  ];
  for (const [path, table, bad, good] of forms) {
    const env = envWithDb();
    const db = env.DB!;
    if (table === 'records_requests') await post(env, `${REQUESTS}/new`, REQUEST);
    else assert.equal((await post(env, path, { 'form-seen': '0', ...good })).status, 303);
    // The other person's save lands after this form was checked, just before the page is read again to show what's wrong.
    let theirs = false;
    const save = () => {
      theirs = true;
      return db.prepare(`UPDATE ${table} SET revision = revision + 1, note = 'Theirs'`).bind().run();
    };
    let reads = 0;
    const prepare = (sql: string) => {
      if (sql.startsWith(`SELECT * FROM ${table} WHERE`) && ++reads === 2) void save();
      return db.prepare(sql);
    };
    const DB = { prepare, batch: (s: never[]) => db.batch(s) } as unknown as Env['DB'];
    const back = await post({ ...env, DB }, path, { 'form-seen': '1', ...bad });
    assert.equal(back.status, 422, table);
    const seen = [...(await back.text()).matchAll(/name="form-seen" value="(\d+)"/g)].map((m) => m[1]);
    assert.deepEqual(seen, ['1'], table);
    if (!theirs) await save();
    assert.equal((await post(env, path, { 'form-seen': seen[0], ...good })).status, 409, table);
    assert.equal((await db.prepare(`SELECT note FROM ${table}`).bind().first<{ note: string }>())!.note, 'Theirs', table);
  }
});

test('how they were given to owners is written down, with a notice to copy', async () => {
  const env = envWithDb();
  await post(env, `${RECORDS}/${year}/budget`, { 'form-seen': '0', state: 'ready' });
  const here = `${RECORDS}/${year}`;
  const early = await post(env, here, { 'form-seen': '0', shared_on: day(3), way: 'web' });
  assert.equal(early.status, 422);
  assert.match(await early.text(), /hasn&#39;t come yet|hasn't come yet/);
  assert.equal((await post(env, here, { 'form-seen': '0', shared_on: day(-1) })).status, 422, 'it says how');

  const saved = await post(env, here, { 'form-seen': '0', shared_on: day(-1), way: 'web', place: 'https://example.org/disclosures' });
  assert.equal(saved.headers.get('location'), `${here}?saved=given#given`);
  const page = await text(env, here);
  assert.match(page, new RegExp(`Given to owners</span><strong>${dayLabel(day(-1))}`));
  assert.match(page, /told its address by first-class mail or email[^<]*The day that went out isn&#39;t written down yet|told its address by first-class mail or email[^<]*isn't written down yet/);
  assert.match(page, /https:\/\/example\.org\/disclosures\.\n\n- The operating budget/, 'the notice lists what is ready, and where');
  assert.doesNotMatch(page.match(/<textarea id="notice"[\s\S]*?<\/textarea>/)![0], /financial statements/);
  assert.equal((await post(env, here, { 'form-seen': '0', shared_on: day(-1), way: 'mail' })).status, 409);

  const v = await yearView(env.DB!, list, year);
  assert.equal(await saveShare(env.DB!, list, year, v.shared, { ...shareValues(v.shared), way: 'office', place: 'the clubhouse' }, staff), true);
  assert.match(noticeText(pack, await yearView(env.DB!, list, year)), /free to read at the clubhouse\./);
  assert.deepEqual((await changesFor(env.DB!, DISCLOSURE, String(year))).filter((c) => c.field === 'way').map((c) => c.new), ["At the association's main place of business", 'On a web page']);
});

test('the front page says when the disclosures are due and not given yet', async () => {
  const db = testDatabase();
  const card = async (on: string) => (await boardSummary(db, pack, on)).needs.find((n) => /disclosures/.test(n.title));
  assert.equal(await card('2027-01-15'), undefined, 'too early');
  const soon = (await card('2027-02-15'))!;
  assert.deepEqual([soon.tone, soon.label, soon.href], ['info', 'Due March 31, 2027', `${RECORDS}/2027`]);
  assert.match(soon.text, new RegExp(`0 of ${list.items.length} ready, ${list.items.length} not looked at yet`));
  assert.equal((await card('2027-03-20'))!.tone, 'soon');
  assert.equal((await card('2027-04-01'))!.tone, 'late');
  await saveShare(db, list, 2027, null, { shared_on: '2027-03-30', way: 'mail', place: '', told_on: '', note: '' }, staff);
  assert.equal(await card('2027-04-01'), undefined);
  assert.equal((await boardSummary(db, withRecords(undefined), '2028-03-20')).needs.some((n) => /disclosures/.test(n.title)), false, 'the pages are off');
});

test('a late year stays on the front page after work on the next one begins', async () => {
  const db = testDatabase();
  const cards = async (on: string) => (await boardSummary(db, pack, on)).needs.filter((n) => /disclosures/.test(n.title)).map((n) => [n.href.slice(-4), n.tone]);
  assert.deepEqual(await cards('2027-10-01'), [], "years before anything was written down here aren't chased");
  await saveItem(db, 2027, 'budget', null, { state: 'ready', links: '', note: '' }, staff);
  assert.equal(workingYear(list, '2027-10-01'), 2028);
  assert.deepEqual(await cards('2027-10-01'), [['2027', 'late']]);
  assert.deepEqual(await cards('2028-02-15'), [['2027', 'late'], ['2028', 'info']]);
  assert.deepEqual(await cards('2028-10-01'), [['2027', 'late'], ['2028', 'late']], 'a year that nobody opened is late too');
  await saveShare(db, list, 2027, null, { shared_on: '2027-04-10', way: 'mail', place: '', told_on: '', note: '' }, staff);
  assert.deepEqual(await cards('2028-10-01'), [['2028', 'late']]);

  const web = { shared_on: '2028-03-01', way: 'web', place: 'https://example.org/disclosures', told_on: '', note: '' };
  await saveShare(db, list, 2028, null, web, staff);
  const tell = (await boardSummary(db, pack, '2028-03-02')).needs.find((n) => /disclosures/.test(n.title))!;
  assert.deepEqual([tell.title, tell.href, tell.tone], ['Tell owners where the 2028 disclosures are', `${RECORDS}/2028#given`, 'info'], 'a web page counts once owners know its address');
  await saveShare(db, list, 2028, (await yearView(db, list, 2028)).shared, { ...web, told_on: '2028-03-05' }, staff);
  assert.deepEqual(await cards('2028-10-01'), []);
});

const REQUEST = { asked_on: day(-20), who: 'Pat Example', what: 'The insurance policies', came: 'email', outcome: 'given', answered_on: day(-15), gave: 'Copies by email.' };

test('a records request is written down, changed, and taken off the log', async () => {
  const env = envWithDb();
  const made = await post(env, `${REQUESTS}/new`, REQUEST);
  assert.equal(made.headers.get('location'), `${REQUESTS}/1?saved=1`);
  const row = (await getRecords(env.DB!, 1))!;
  assert.equal(row.due_on, dueDate(day(-20), 10, 'business'), 'the deadline is worked out from the law pack');
  assert.equal(row.held, null);

  const edit = { ...REQUEST, 'form-seen': '1', outcome: 'partly', held_note: 'One page about another home.', fee: '$4.50' };
  const held = await post(env, `${REQUESTS}/1`, [...Object.entries(edit), ['held', 'homes'], ['held', 'personal'], ['held', 'made-up']]);
  assert.equal(held.headers.get('location'), `${REQUESTS}/1?saved=1`);
  const now2 = (await getRecords(env.DB!, 1))!;
  assert.deepEqual([now2.held, now2.fee_cents, now2.revision], ['personal,homes', 450, 2]);
  const page = await text(env, `${REQUESTS}/1`);
  assert.match(page, /Records about a home that isn(&#39;|')t the requester(&#39;|')s <small>\(3\)\(f\)/);
  assert.equal((await post(env, `${REQUESTS}/1`, edit)).status, 409);
  assert.equal(await updateRecords(env.DB!, pack, row, { ...row, note: 'x' }, staff), false);

  await post(env, `${REQUESTS}/1`, { 'form-action': 'archive' });
  const without = await text(env, `${REQUESTS}?year=${REQUEST.asked_on.slice(0, 4)}`);
  assert.match(without, /Taken off the log \(1\)/);
  assert.match(without, /Not counted: 1 that was taken off the log/, 'the numbers say what they leave out');
  assert.equal((await recordsViews(env.DB!, pack, now)).length, 0);
  await post(env, `${REQUESTS}/1`, { 'form-action': 'restore' });
  assert.deepEqual((await changesFor(env.DB!, 'records', '1')).map((c) => c.what).filter((w) => w !== 'changed'), ['restored', 'archived', 'added']);
});

test('a request sorted as something else stays off the log', async () => {
  const env = envWithDb();
  const db = env.DB!;
  const { id } = (await createRequest(db, pack, { kind: 'records', title: 'Insurance policies', body: 'May I see them?', urgency: 'routine' }))!;
  const sortAs = (kind: Kind) => applyStaffAction(db, pack, id, staff, { action: 'sort', kind, urgency: 'routine', partId: '' });
  const row = readRecords(pack, now, (k) => REQUEST[k as keyof typeof REQUEST], () => []).row!;
  assert.equal(await sortAs('question'), null);
  assert.equal(await addRecords(db, row, id, staff), null, 'sorted while someone was writing the answer down');
  assert.equal((await recordsViews(db, pack, now)).length, 0);

  await sortAs('records');
  const line = (await addRecords(db, row, id, staff))!;
  assert.match((await sortAs('question'))!, /on the records log/);
  await post(env, `${REQUESTS}/${line}`, { 'form-action': 'archive' });
  assert.equal(await sortAs('question'), null, 'it was on the log by mistake');
  const back = await post(env, `${REQUESTS}/${line}`, { 'form-action': 'restore' });
  assert.equal(back.status, 409);
  assert.match(await back.text(), /sorted as something else now/);
  assert.equal((await getRecords(db, line))!.archived, 1);
  await sortAs('records');
  assert.equal((await post(env, `${REQUESTS}/${line}`, { 'form-action': 'restore' })).status, 303);
  assert.equal((await getRecords(db, line))!.archived, 0);
});

test('a request form with something wrong says what, and keeps what was typed', () => {
  const read = (fields: Record<string, string>, held: string[] = []) => readRecords(pack, now, (k) => ({ ...REQUEST, ...fields })[k as keyof typeof REQUEST], () => held).problems.join('\n');
  assert.equal(read({}), '');
  assert.match(read({ asked_on: '' }), /Choose the day the request came/);
  assert.match(read({ asked_on: day(1) }), /hasn't come yet/);
  assert.match(read({ what: '' }), /Say what they asked for/);
  assert.match(read({ outcome: 'open' }), /also says that it isn't answered yet/);
  assert.match(read({ answered_on: '' }), /Choose the day it was answered/);
  assert.match(read({ answered_on: day(-21) }), /answered before it came/);
  assert.match(read({ outcome: 'withheld' }), /Say why some was held back/);
  assert.equal(read({ outcome: 'withheld' }, ['bids']), '');
  assert.match(read({}, ['bids']), /Reasons for holding records back are ticked/);
  assert.match(read({ fee: 'a little' }), /Write what they paid as an amount/);
});

test('a request sent on the site shows by itself, and takes its answer here', async () => {
  const env = envWithDb();
  const sent = await handle(new Request(`${origin}/request`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ kind: 'records', title: 'The 2026 budget', body: 'A copy, please.', name: 'Pat Example', email: 'pat@example.org', urgency: 'routine' }) }), env, pack);
  assert.equal(sent.status, 303);
  const open = await text(env, REQUESTS);
  assert.match(open, /href="\/desk\/r\/D-0001">The 2026 budget</);
  assert.match(open, new RegExp(`Answer due ${dayLabel(dueDate(now, 10, 'business'))}`));
  assert.equal((await boardSummary(env.DB!, pack, now)).needs.filter((n) => /asked to see records/.test(n.title)).length, 0, 'its clock already has a card');

  const form = await text(env, `${REQUESTS}/new?from=D-0001`);
  assert.match(form, new RegExp(`It came in on this site on ${dayLabel(now)} as`));
  assert.doesNotMatch(form, /name="(asked_on|came)"/, 'the desk knows these');
  assert.match(form, /value="Pat Example"/);
  assert.equal((await get(env, `${REQUESTS}/new?from=D-0009`)).status, 404);
  const answer = { asked_on: now, what: 'The 2026 budget', came: 'site', outcome: 'given', answered_on: now, fee: '4.50' };
  assert.equal((await post(env, `${REQUESTS}/new?from=D-0001`, answer)).headers.get('location'), `${REQUESTS}/1?saved=1`);
  assert.equal((await post(env, `${REQUESTS}/new?from=D-0001`, answer)).headers.get('location'), `${REQUESTS}/1`, 'once is enough');
  const second = await post(env, `${REQUESTS}/new?from=D-0001`, { ...answer, gave: 'TYPED BY SOMEONE ELSE' });
  assert.equal(second.status, 409);
  assert.match(await second.text(), /action="\/desk\/board\/records\/requests\/1"[\s\S]*TYPED BY SOMEONE ELSE/, 'it comes back, to save over the first one');
  assert.match(await text(env, `${REQUESTS}/1`), /is still open on the desk/);
  const views = await recordsViews(env.DB!, pack, now);
  assert.deepEqual(views.map((v) => [v.request?.id, v.outcome, v.late]), [['D-0001', 'given', false]]);
  const row = (await getRecords(env.DB!, 1))!;
  assert.equal(await addRecords(env.DB!, row, 'D-0001', staff), null);
  assert.equal((await changesFor(env.DB!, 'records', '1')).length, 1, 'a second try leaves no history');

  assert.doesNotMatch(await text(env, `${REQUESTS}/1`), /name="(asked_on|came)"/);
  assert.equal((await post(env, `${REQUESTS}/1`, { ...answer, 'form-seen': '1', asked_on: day(-30), came: 'letter', outcome: 'open', answered_on: '' })).status, 303);
  const kept = (await getRecords(env.DB!, 1))!;
  assert.deepEqual([kept.asked_on, kept.came, kept.due_on, kept.outcome], [now, 'site', views[0].due, 'open'], 'its deadline counts from the day the desk has');
  const cards = async () => (await boardSummary(env.DB!, pack, now)).needs.filter((n) => /asked to see records/.test(n.title)).length;
  assert.equal(await cards(), 0, 'its clock is still running');
  await env.DB!.prepare("UPDATE requests SET status = 'closed' WHERE id = 'D-0001'").run();
  assert.equal(await cards(), 1, 'closed on the desk, and still not answered here');
});

test('the year in numbers counts everything and names nobody', async () => {
  const db = testDatabase();
  const add = async (asked_on: string, more: Record<string, string>, held: string[] = []) => {
    const fields: Record<string, string> = { asked_on, who: 'Pat Example', what: 'SECRETWORDS', outcome: 'open', ...more };
    const { row, problems } = readRecords(pack, '2026-12-24', (k) => fields[k], () => held);
    assert.deepEqual(problems, []);
    await addRecords(db, row!, null, staff);
  };
  await add('2026-01-05', { outcome: 'given', answered_on: '2026-01-19' });
  await add('2026-02-02', { outcome: 'given', answered_on: '2026-02-17' });
  await add('2026-03-02', { outcome: 'partly', answered_on: '2026-03-03', fee: '4.50' }, ['personal']);
  await add('2026-04-01', { outcome: 'withdrawn', answered_on: '2026-06-01' });
  await add('2026-12-22', {});
  await add('2025-05-01', { outcome: 'nothing', answered_on: '2025-05-02' });
  const views = await recordsViews(db, pack, '2026-12-24');
  assert.equal(yearWords(pack, recordsYear(pack, views, '2026')),
    "In 2026 the association got 5 requests to see its records. It answered 2 within 10 business days and 1 later than that. 1 isn't answered yet. 1 was withdrawn. Part of 1 was held back: personal details, such as phone numbers and accounts. Owners paid $4.50 for copies.");
  assert.match(yearWords(pack, recordsYear(pack, views, '2025')), /got 1 request to see its records\. It answered 1 within 10 business days\. 1 was for something the association doesn't have\. Nobody paid for copies\./);
  assert.equal(yearWords(pack, recordsYear(pack, views, '2024')), "Nobody asked to see the association's records in 2024.");
  assert.deepEqual([businessDays('2026-12-24', '2026-12-28'), businessDays('2026-12-25', '2026-12-27'), businessDays('2026-12-25', dueDate('2026-12-25', 10, 'business'))], [2, 0, 10]);
});

test('a request that came by certified mail says when it starts to cost money', async () => {
  const env = envWithDb();
  await post(env, `${REQUESTS}/new`, { asked_on: day(-5), what: 'The insurance policies', came: 'certified', outcome: 'open' });
  assert.match(await text(env, `${REQUESTS}/1`), new RegExp(`who paid any fee for it can claim money from ${dayLabel(day(25))}`));
  const need = (await boardSummary(env.DB!, pack, now)).needs.find((n) => /asked to see records/.test(n.title))!;
  assert.deepEqual([need.tone, need.href, need.label], ['soon', `${REQUESTS}/1`, `Answer by ${dayLabel(dueDate(day(-5), 10, 'business'))}`]);
  assert.match(need.text, /certified mail, so once any fee is paid they can claim money/);
  assert.equal((await boardSummary(env.DB!, pack, day(30))).needs.find((n) => /asked to see records/.test(n.title))!.tone, 'late');
});

test('the records spreadsheet has the logged ones and the ones from the site', async () => {
  const env = envWithDb();
  await post(env, `${REQUESTS}/new`, { ...REQUEST, answered_on: day(-1) });
  await handle(new Request(`${origin}/request`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ kind: 'records', title: '=1+1', body: 'A copy, please.', name: 'Pat Example', email: 'pat@example.org', urgency: 'routine' }) }), env, pack);
  const file = await text(env, `${REQUESTS}.csv`);
  assert.match(file, /,'=1\+1,/, 'nothing in it runs as a formula');
  const [heads, ...rows] = parseCsv(file);
  const cell = (r: string[], h: string) => r[heads.indexOf(h)];
  assert.deepEqual(rows.map((r) => [cell(r, 'Request'), cell(r, 'What they asked for'), cell(r, 'The answer'), cell(r, 'In time')]), [['D-0001', '=1+1', 'Not answered yet', ''], ['', 'The insurance policies', 'They got everything they asked for', 'Late']]);

  await post(env, `${REQUESTS}/1`, { ...REQUEST, 'form-seen': '1', outcome: 'withdrawn', answered_on: day(-1) });
  const [, ...after] = parseCsv(await text(env, `${REQUESTS}.csv`));
  assert.equal(cell(after[1], 'In time'), '', 'one that was withdrawn has no answer to be in time');
  const page = await text(env, `${REQUESTS}/1`);
  assert.match(page, new RegExp(`Withdrawn</dt><dd>${dayLabel(day(-1))}`));
  assert.doesNotMatch(page, /<dt>Answered/);
});

test('a viewer reads the pages without a form, and a pack without records has none of them', async () => {
  const env = envWithDb();
  await post(env, `${REQUESTS}/new`, { ...REQUEST, note: 'Asked twice.' });
  await post(env, `${RECORDS}/${year}/budget`, { 'form-seen': '0', state: 'ready', note: 'Adopted in October.' });
  for (const path of [RECORDS, `${RECORDS}/${year}/budget`, REQUESTS, `${REQUESTS}/1`]) {
    const page = await text(env, path, viewer);
    assert.doesNotMatch(page.match(/class="board-main">[\s\S]*<\/main>/)![0], /<form/, path);
  }
  assert.match(await text(env, `${RECORDS}/${year}/budget`, viewer), /Adopted in October/);
  assert.equal((await post(env, `${RECORDS}/${year}/budget`, { 'form-seen': '1', state: 'missing' }, viewer)).status, 403);

  const off = withRecords(undefined);
  for (const path of [RECORDS, REQUESTS, `${REQUESTS}.csv`, `${RECORDS}/${year}`]) assert.equal((await get(env, path, undefined, off)).status, 404, path);
  assert.doesNotMatch(await (await get(env, '/desk/board', undefined, off)).text(), /href="\/desk\/board\/records"/);
  assert.match(await text(env, '/desk/board'), /href="\/desk\/board\/records"/);
});
