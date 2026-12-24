import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { boardSummary, changesFor, recentChanges } from '../src/board.ts';
import { dueDate, today } from '../src/clocks.ts';
import { parseCsv } from '../src/csv.ts';
import { dayLabel } from '../src/findings.ts';
import { addContract, contractGaps, contractGroups, contractViews, costWords, getContract, listContracts, readAmount, readContract, updateContract, yearlyCents, type VendorContract } from '../src/contracts.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { DeskUser } from '../src/access.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const day = (ahead: number) => dueDate(today(timeZoneOf(pack)), ahead, 'calendar');
const page = '/desk/board/contracts';

function envWithDb(): Env {
  return { DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff };
}
const get = (env: Env, path: string, as?: DeskUser, p: Pack = pack) => handle(new Request(`${origin}${path}`), env, p, undefined, as);
const text = async (env: Env, path: string) => (await get(env, path)).text();
const post = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

const NOTHING = { starts_on: null, ends_on: null, at_end: null, notice_days: null, notice: null, cost_cents: null, cost_per: null, cost_note: null, budget_line: null, paper: 'none' as const, links: null, note: null };
let ids = 0;
/** A contract that nobody knows anything about, but for what the test says. */
const contract = (c: Partial<VendorContract>): VendorContract => ({
  id: ++ids, service: 'Landscaping', vendor: 'Green Row Grounds', ...NOTHING, revision: 1, archived: 0, created_at: '', created_by: '', updated_at: '', updated_by: '', ...c,
});
const viewOf = (on: string, ...contracts: VendorContract[]) => contractViews(contracts, on)[0];

test('the notice deadline is worked out from the end date, and only when there is something to stop', () => {
  const year = { starts_on: '2026-01-01', ends_on: '2026-12-31' };
  assert.equal(viewOf('2026-06-01', contract({ ...year, at_end: 'renews', notice_days: 30 })).noticeBy, '2026-12-01');
  assert.equal(viewOf('2026-06-01', contract({ ...year, at_end: null, notice_days: 30 })).noticeBy, '2026-12-01', 'when nobody knows if it renews, the day still counts');
  assert.equal(viewOf('2026-06-01', contract({ ...year, at_end: 'ends', notice_days: 30 })).noticeBy, null, 'it ends without a notice');
  assert.equal(viewOf('2026-06-01', contract({ ...year, at_end: 'renews' })).noticeBy, null, 'unknown notice is not a guess');
  assert.equal(viewOf('2026-06-01', contract({ at_end: 'renews', notice_days: 30 })).noticeBy, null, 'unknown end is not a guess');
});

test('a contract asks for a look when a deadline is near, when nothing follows it, or when the next one is not signed', () => {
  const year = { starts_on: '2026-01-01', ends_on: '2026-12-31', notice_days: 30, paper: 'signed' as const };
  const renews = contract({ ...year, at_end: 'renews' });
  assert.equal(viewOf('2026-09-01', renews).look, null, 'too early');
  assert.equal(viewOf('2026-10-15', renews).look?.label, 'Give notice by December 1, 2026');
  assert.equal(viewOf('2026-12-02', renews).look, null, 'the notice day has passed, so it renews');
  assert.match(viewOf('2026-10-15', contract({ ...year, at_end: null })).look!.text, /Whether it renews by itself isn't known/);

  const ends = contract({ ...year, at_end: 'ends' });
  assert.match(viewOf('2026-11-01', ends).look!.text, /nothing is lined up/);
  const next = contract({ starts_on: '2027-01-01', ends_on: '2027-12-31', at_end: 'renews', notice_days: 30, paper: 'unsigned' });
  assert.match(viewOf('2026-11-01', ends, next).look!.text, /no signed copy/);
  assert.equal(viewOf('2026-11-01', ends, { ...next, paper: 'signed' }).look, null, 'the next one is signed');
  assert.equal(viewOf('2026-10-15', renews, { ...next, paper: 'signed' }).look, null, 'the same vendor goes on, so there is nothing to stop');
  assert.equal(viewOf('2026-10-15', renews, { ...next, vendor: 'Meadow Crew', paper: 'signed' }).look?.label, 'Give notice by December 1, 2026', 'someone else takes over, so the old one has to be stopped');
  const early = viewOf('2026-08-15', contract({ ...year, at_end: 'renews', notice_days: 120 }), next).look!;
  assert.equal(early.label, 'Give notice by September 2, 2026', 'a proposal from the same vendor settles nothing, so the deadline still shows');
  assert.match(early.text, /renews by itself after December 31, 2026\. The next one, with Green Row Grounds, has no signed copy/);
  assert.match(viewOf('2026-11-15', contract({ ...year, notice_days: null, at_end: 'renews' })).look!.text, /how much notice it takes to stop that isn't known/);

  assert.match(viewOf('2026-11-15', contract({ ...year, notice_days: null, at_end: 'renews' }), { ...next, vendor: 'Meadow Crew', paper: 'signed' }).look!.text, /how much notice it takes to stop that isn't known/, 'someone else taking over does not stop it');

  const winter = contract({ starts_on: '2026-11-01', ends_on: '2027-03-31', at_end: 'renews', notice_days: 180, paper: 'signed' });
  assert.equal(viewOf('2026-09-15', winter).look?.label, 'Give notice by October 2, 2026', 'the deadline is before it even starts');
  assert.equal(viewOf('2026-07-01', winter).look, null);
  assert.equal(viewOf('2026-10-15', contract({ starts_on: '2026-11-01', ends_on: '2026-12-15', at_end: 'ends' })).look, null, 'one that has not started has no end to warn of');

  assert.equal(viewOf('2027-01-01', ends).look?.tone, 'late');
  assert.equal(viewOf('2027-01-01', ends, next).look, null, 'something newer took over');
  assert.equal(viewOf('2027-01-01', contract({})).look, null, 'nothing is known, so there is nothing to act on');
});

test('contracts for the same thing follow each other, and overlapping ones do not', () => {
  const winter = contract({ service: 'Snow', starts_on: '2025-10-31', ends_on: '2026-05-30' });
  const nextWinter = contract({ service: ' snow ', starts_on: '2026-10-31', ends_on: '2027-05-30' });
  assert.equal(viewOf('2026-04-01', winter, nextWinter).next?.id, nextWinter.id, 'a gap between them is fine');
  const beside = contract({ service: 'Snow', vendor: 'Second Plow', starts_on: '2025-12-01', ends_on: '2026-05-30' });
  assert.equal(viewOf('2026-04-01', winter, beside).next, null, 'both run at once');
  // A short job that is over by the time the main one ends doesn't follow it, so the main one still asks for a look.
  const main = contract({ service: 'Trees', ends_on: '2026-12-31', at_end: 'ends' });
  const short = contract({ service: 'Trees', starts_on: '2026-12-01', ends_on: '2026-12-15', at_end: 'ends' });
  assert.equal(viewOf('2026-12-10', main, short).next, null);
  assert.equal(viewOf('2027-01-05', main, short).look?.label, 'Ended December 31, 2026');
  // A newer one with no end known takes over from an older one with no end known.
  const old = contract({ service: 'Pond', starts_on: '2024-01-01' });
  const newer = contract({ service: 'Pond', starts_on: '2026-01-01' });
  assert.deepEqual(contractViews([old, newer], '2026-06-01').map((v) => v.phase), ['ended', 'current']);
  assert.deepEqual(contractViews([old, { ...newer, vendor: 'Meadow Crew' }], '2026-06-01').map((v) => v.phase), ['current', 'current'], 'another vendor may work beside it');
  const groups = contractGroups(contractViews([nextWinter, old, winter, newer], '2026-06-01'), '2026-06-01');
  assert.deepEqual(groups.map((g) => g.views.map((v) => v.contract.id)), [[winter.id, nextWinter.id], [old.id, newer.id]]);
});

test('prices read the ways people write them, and only set ones count toward a year', () => {
  assert.equal(readAmount('$1,079'), 107900);
  assert.equal(readAmount('1,100.75'), 110075);
  assert.equal(readAmount('1079.5'), 107950);
  for (const bad of ['about 100', '1,07', '-5', '10.123', '']) assert.equal(readAmount(bad), null, bad);
  const year = { starts_on: '2027-01-01', ends_on: '2027-12-31' };
  assert.equal(yearlyCents(contract({ cost_cents: 110075, cost_per: 'month' })), 1320900);
  assert.equal(yearlyCents(contract({ ...year, cost_cents: 390000, cost_per: 'term' })), 390000);
  assert.equal(yearlyCents(contract({ starts_on: '2027-01-01', ends_on: '2029-12-31', cost_cents: 390000, cost_per: 'term' })), null, 'three years at one price');
  assert.equal(yearlyCents(contract({ cost_per: 'varies' })), null);
  assert.equal(costWords(contract({ cost_cents: 110075, cost_per: 'month' })), '$1,100.75 a month');
  assert.equal(costWords(contract({ cost_per: 'varies' })), 'Varies');
  assert.equal(costWords(contract({})), '');
});

test('the form says what is wrong, and takes empty boxes as unknown', () => {
  const read = (fields: Record<string, string>) => readContract((key) => fields[key]);
  const bare = read({ service: 'Gutters', vendor: 'Dry Eaves' });
  assert.deepEqual(bare.problems, []);
  assert.deepEqual(bare.row, { service: 'Gutters', vendor: 'Dry Eaves', ...NOTHING });
  const problems = (fields: Record<string, string>) => read({ service: 'Gutters', vendor: 'Dry Eaves', ...fields }).problems.join(' ');
  assert.match(read({}).problems.join(' '), /what the contract covers.*Name the vendor/);
  assert.match(problems({ starts_on: '2027-02-30' }), /Choose the day it starts again/);
  assert.match(problems({ starts_on: '2027-02-01', ends_on: '2027-01-01' }), /ends before it starts/);
  assert.match(problems({ at_end: 'open', ends_on: '2027-01-01' }), /Clear one of the two/);
  assert.match(problems({ at_end: 'maybe' }), /from the menu/);
  assert.match(problems({ at_end: 'toString' }), /from the menu/);
  assert.match(problems({ notice_days: 'a month' }), /number of days/);
  assert.match(problems({ cost: '$100' }), /what the price is for/);
  assert.match(problems({ cost: 'lots', cost_per: 'year' }), /as an amount/);
  assert.match(problems({ cost: '100', cost_per: 'varies' }), /says that it varies/);
  assert.match(problems({ cost_per: 'month' }), /Write the price/);
  assert.equal(problems({ cost_per: 'varies' }), '');
  assert.equal(read({ service: 'Gutters', vendor: 'Dry Eaves', notice_days: '30 days' }).row?.notice_days, 30);
});

test('what is missing is listed for contracts that are running or coming, not for ones that ended', () => {
  const gaps = contractGaps(contractViews([
    contract({ service: 'Trees', at_end: 'open', cost_per: 'varies', notice_days: 10, paper: 'unsigned' }),
    contract({ service: 'Pond', cost_cents: 9500, cost_per: 'month' }),
    contract({ service: 'Snow', starts_on: '2025-10-31', ends_on: '2026-04-30' }),
  ], '2026-06-01'));
  assert.deepEqual(gaps.map((g) => [g.what, g.names.map((n) => n.split(' ')[0]).join()]), [['A signed copy', 'Trees,Pond'], ['When it ends', 'Pond'], ['How much notice it takes', 'Pond']]);
});

test('staff add a contract, change it and archive it, with a history of each change', async () => {
  const env = envWithDb();
  assert.match(await text(env, page), /Add each vendor contract/);
  const wrong = await post(env, `${page}/new`, { service: 'Landscaping', vendor: '<b>Green Row</b>', cost: 'lots', cost_per: 'month' });
  assert.equal(wrong.status, 422);
  assert.match(await wrong.text(), /value="&lt;b&gt;Green Row&lt;\/b&gt;"/, 'what was typed stays, escaped');

  const fields = { service: 'Landscaping', vendor: 'Green Row Grounds', starts_on: day(-300), ends_on: day(65), at_end: 'renews', notice_days: '30', cost: '$1,400', cost_per: 'month', paper: 'signed', links: 'Signed contract: https://example.org/contract' };
  const made = await post(env, `${page}/new`, fields);
  assert.equal(made.status, 303);
  assert.equal(made.headers.get('location'), `${page}/1?saved=1`);
  const one = await text(env, `${page}/1?saved=1`);
  assert.match(one, /Saved\./);
  assert.ok(one.includes(`Give notice by ${dayLabel(day(35))}`), 'the deadline is worked out');
  assert.match(one, /\$1,400 a month<small>\$16,800 a year<\/small>/);
  assert.match(one, /<a href="https:\/\/example\.org\/contract"/);

  const save = { 'form-action': 'save', 'form-seen': '1', ...fields };
  assert.equal((await post(env, `${page}/1`, { ...save, cost: '1450', paper: 'unsigned' })).status, 303);
  const changes = await changesFor(env.DB!, 'contract', '1');
  assert.deepEqual(changes.filter((c) => c.what === 'changed').map((c) => [c.field, c.old, c.new]).sort(), [['cost', '$1,400', '$1,450'], ['paper', 'A signed copy', 'Only an unsigned copy or a proposal']]);

  const stale = await post(env, `${page}/1`, { ...save, vendor: 'Someone Else' });
  assert.equal(stale.status, 409, 'the form was opened before the last save');
  assert.match(await stale.text(), /value="Someone Else"/);
  assert.equal((await getContract(env.DB!, 1))!.vendor, 'Green Row Grounds');

  // The same goes for a form that also has a mistake in it: the page it brings back would save over the other person's change.
  const both = await post(env, `${page}/1`, { ...save, cost: 'lots' });
  assert.equal(both.status, 409);
  assert.match(await both.text(), /Someone saved a change to this.*Write the price as an amount/s);

  assert.equal((await post(env, `${page}/1`, { 'form-action': 'archive' })).status, 303);
  assert.equal((await listContracts(env.DB!)).length, 0);
  assert.match(await text(env, `${page}?show=archived`), /Green Row Grounds/);
  assert.match(await text(env, `${page}/1`), /This contract is archived/);
  await post(env, `${page}/1`, { 'form-action': 'restore' });
  assert.equal((await listContracts(env.DB!)).length, 1);
  assert.deepEqual((await changesFor(env.DB!, 'contract', '1')).map((c) => c.what).sort(), ['added', 'archived', 'changed', 'changed', 'restored']);
});

test('two people saving the same contract at once cannot both win', async () => {
  const db = testDatabase();
  const id = await addContract(db, { service: 'Pond', vendor: 'Stillwater', ...NOTHING }, staff);
  const was = (await getContract(db, id))!;
  const row = { service: 'Pond', vendor: 'Stillwater', ...NOTHING };
  assert.equal(await updateContract(db, was, { ...row, note: 'First.' }, staff), true);
  assert.equal(await updateContract(db, was, { ...row, note: 'Second.' }, staff), false);
  assert.equal((await getContract(db, id))!.note, 'First.');
  assert.equal((await changesFor(db, 'contract', String(id))).filter((c) => c.what === 'changed').length, 1, 'the save that lost leaves no history');
});

test('the next contract starts from the one before it, without its price or its paperwork', async () => {
  const env = envWithDb();
  await addContract(env.DB!, { service: 'Snow', vendor: 'Plow Partners', ...NOTHING, starts_on: '2026-10-31', ends_on: '2027-05-30', at_end: 'renews', notice_days: 30, cost_cents: 390000, cost_per: 'term', paper: 'signed', note: 'Old note.' }, staff);
  const form = await text(env, `${page}/new?after=1`);
  assert.match(form, /name="starts_on" type="date" value="2027-05-31"/);
  assert.match(form, /name="ends_on" type="date" value=""/);
  assert.match(form, /name="notice_days"[^>]* value="30"/);
  assert.doesNotMatch(form, /3,900|Old note/);
  assert.match(form, /<option value="none" selected>/);
});

test('the page shows unknown for what no document says, and the spreadsheet leaves it empty', async () => {
  const env = envWithDb();
  await addContract(env.DB!, { service: 'Gutters', vendor: 'Dry Eaves', ...NOTHING }, staff);
  await addContract(env.DB!, { service: 'Landscaping', vendor: 'Green Row Grounds', ...NOTHING, starts_on: day(-100), ends_on: day(265), at_end: 'renews', notice_days: 30, cost_cents: 140000, cost_per: 'month', note: '=1+1' }, staff);
  const list = await text(env, page);
  assert.equal(list.match(/class="unknown-value">Unknown</g)?.length, 3, 'its end, its notice and its price');
  assert.match(list, /End not known/);
  assert.match(list, /about \$16,800 a year\. 1 more varies or has no yearly price here\./);
  assert.doesNotMatch(list, /<script(?! type="application)/, 'the page runs no script');
  // One that ended before the timeline starts still has its row, and stays out of the total.
  await addContract(env.DB!, { service: 'Management', vendor: 'Juniper', ...NOTHING, ends_on: day(-200), at_end: 'ends', cost_cents: 90000, cost_per: 'month' }, staff);
  const withOld = await text(env, page);
  assert.match(withOld, /<strong>Management<\/strong>.*?← Ended /);
  assert.match(withOld, /about \$16,800 a year\. 1 more varies or has no yearly price here\. 1 that ended with nothing newer isn(?:'|&#39;)t counted\./);
  // One that ends by itself needs no notice for that, known or not.
  assert.match(await text(env, `${page}/3`), /None needed at the end<small>How much it takes to end it early isn(?:'|&#39;)t known<\/small>/);
  await post(env, `${page}/3`, { 'form-action': 'archive' });

  const csv = await get(env, `${page}.csv`);
  assert.match(csv.headers.get('content-disposition') || '', /contracts-\d{4}-\d{2}-\d{2}\.csv/);
  const raw = await csv.text();
  assert.match(raw, /'=1\+1/, 'a cell that would run as a formula is guarded');
  const [head, landscaping, gutters] = parseCsv(raw);
  assert.equal(landscaping[head.indexOf('Ends')], day(265));
  assert.equal(landscaping[head.indexOf('Give notice by')], day(235));
  assert.deepEqual(gutters.filter(Boolean), ['Gutters', 'Dry Eaves', 'Nothing on file']);
});

test('the front page has one card for the contracts, and says what changed', async () => {
  const env = envWithDb();
  const db = env.DB!;
  const needs = async () => (await boardSummary(db, pack, day(0))).needs.filter((n) => n.href.startsWith(page));
  assert.deepEqual(await needs(), []);
  await addContract(db, { service: 'Management', vendor: 'Juniper', ...NOTHING, ends_on: day(-20), at_end: 'ends' }, staff);
  assert.deepEqual((await needs()).map((n) => [n.tone, n.title, n.href]), [['late', 'Management contract', `${page}/1`]]);
  await addContract(db, { service: 'Insurance', vendor: 'Prairie Mutual', ...NOTHING, ends_on: day(30), at_end: 'ends' }, staff);
  assert.deepEqual((await needs()).map((n) => [n.tone, n.title, n.href]), [['late', '2 contracts need a look', page]]);
  const lines = await recentChanges(db, pack, '2000-01-01T00:00:00Z');
  assert.ok(lines.includes('The Management contract was added.'), lines.join(' '));
});

test('a reader sees the contracts and cannot change them', async () => {
  const env = envWithDb();
  await addContract(env.DB!, { service: 'Pond', vendor: 'Stillwater', ...NOTHING }, staff);
  const viewer: DeskUser = { who: 'a reader', canAct: false };
  const list = await get(env, page, viewer);
  assert.equal(list.status, 200);
  assert.doesNotMatch(await list.text(), /Add a contract/);
  const one = await (await get(env, `${page}/1`, viewer)).text();
  assert.doesNotMatch(one, /Change this contract|Archive this contract/);
  assert.equal((await post(env, `${page}/1`, { 'form-action': 'archive' }, viewer)).status, 403);
  assert.equal((await listContracts(env.DB!)).length, 1);
});

test('contracts need a board room, and an address that names none is not found', async () => {
  const env = envWithDb();
  for (const path of ['/0', '/2', '/abc', '/1e0', '/99999999999']) assert.equal((await get(env, page + path)).status, 404, path);
  assert.equal((await get(env, page, undefined, { ...pack, board: undefined } as Pack)).status, 404);
  assert.equal((await post(env, page, {})).status, 405);
});
