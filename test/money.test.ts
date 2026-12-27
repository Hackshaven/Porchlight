import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleFinancials } from '../demo/reports.ts';
import { handle, type Env } from '../src/index.ts';
import type { DeskUser } from '../src/access.ts';
import { boardSummary, changesFor, recentChanges } from '../src/board.ts';
import { budgetYear } from '../src/budget.ts';
import { runwayChart } from '../src/charts.ts';
import { dueDate, today } from '../src/clocks.ts';
import { addContract, listContracts } from '../src/contracts.ts';
import { parseCsv, toCsv } from '../src/csv.ts';
import { readFinancials, type BudgetLine, type FinancialData } from '../src/financials.ts';
import { addMonths, dollars } from '../src/findings.ts';
import { addMoney, getMoney, listMoney, readMoney, readPercent, updateMoney, type Fund, type MoneyKind, type Work } from '../src/money-records.ts';
import { accountViews, bankSums } from '../src/pages-money.ts';
import { sortPages, splitPages } from '../src/report-text.ts';
import { addReport } from '../src/reports.ts';
import { timeZoneOf } from '../src/requests.ts';
import { amountNeeded, assumptionsOf, firstShort, fundBalance, leftOutOf, looseReserves, project, type Assumptions } from '../src/reserves.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const now = today(timeZoneOf(pack));
const day = (ahead: number) => dueDate(now, ahead, 'calendar');
const page = '/desk/board/money';
const viewer: DeskUser = { who: 'a reader', canAct: false };

const envWithDb = (): Env => ({ DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff });
const get = (env: Env, path: string, as?: DeskUser, p: Pack = pack) => handle(new Request(`${origin}${path}`), env, p, undefined, as);
const text = async (env: Env, path: string, as?: DeskUser) => (await get(env, path, as)).text();
const post = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

const report = (period: string, steps = 2): FinancialData => {
  const { data, problems } = readFinancials(sortPages(splitPages(sampleFinancials(period, steps)), 'financial').kept);
  assert.deepEqual(problems, []);
  return data!;
};
const addFinancials = (env: Env, period: string) => addReport(env.DB!, { kind: 'financial', data: report(period) }, null, staff);
/** The form's row for some fields, with everything else unknown. */
const row = (kind: MoneyKind, fields: Record<string, string>) => {
  const read = readMoney(kind, (key) => fields[key]);
  assert.deepEqual(read.problems, []);
  return read.row!;
};
const SAVED = { revision: 1, archived: 0, created_at: '', created_by: '', updated_at: '', updated_by: '' };
let ids = 0;
const fund = (fields: Record<string, string> = {}) => ({ id: ++ids, ...SAVED, ...row('fund', { name: 'Buildings', ...fields }) }) as unknown as Fund;
const work = (fields: Record<string, string> = {}) => ({ id: ++ids, fund_id: 1, ...SAVED, ...row('work', { name: 'Paint', ...fields }) }) as unknown as Work;
const FLAT: Assumptions = { yearly: 0, from: null, rise: 0, interest: 0, inflation: 0 };

// How long a fund lasts.

test('a fund is worked out year by year, and the rest of this year counts by the month', () => {
  const rows = project(100_000_00, '2026-09-30', { ...FLAT, yearly: 12_000_00, rise: 1000, interest: 200 }, [work({ cost_cents: '1000', cost_year: '2026', next_year: '2027' })], 3);
  assert.deepEqual(rows.map((r) => [r.year, r.months]), [[2026, 3], [2027, 12], [2028, 12], [2029, 12]]);
  assert.deepEqual([rows[0].added, rows[0].interest, rows[0].closing], [3_000_00, 500_00, 103_500_00], 'three months of each');
  assert.deepEqual([rows[1].added, rows[1].interest, rows[1].spent], [12_000_00, 2_070_00, 1_000_00]);
  assert.deepEqual([rows[2].added, rows[3].added], [13_200_00, 14_520_00], 'it rises from the first whole year');
  for (const [i, r] of rows.entries()) {
    assert.equal(r.closing, r.opening + r.added + r.interest - r.spent);
    if (i) assert.equal(r.opening, rows[i - 1].closing);
  }
  assert.deepEqual(project(1, '2026-12-31', FLAT, [], 2).map((r) => r.year), [2027, 2028], 'a report for December leaves nothing of its year');
});

test('work costs more the later it comes, comes around again, and still has to be paid for when it is late', () => {
  const inflation = { ...FLAT, inflation: 1000 };
  const yearsOf = (w: Work) => project(0, '2026-12-31', inflation, [w], 12).filter((r) => r.spent).map((r) => [r.year, r.spent]);
  assert.deepEqual(yearsOf(work({ cost_cents: '100', cost_year: '2025', next_year: '2027', every_years: '5' })), [[2027, 121_00], [2032, 194_87], [2037, 313_84]]);
  assert.deepEqual(yearsOf(work({ cost_cents: '100', cost_year: '2028', next_year: '2028' })), [[2028, 100_00]], 'once');
  assert.deepEqual(yearsOf(work({ cost_cents: '100', cost_year: '2030', next_year: '2028' })), [[2028, 100_00]], 'a price from later is not brought back');

  const [rest, first] = project(0, '2026-06-30', FLAT, [work({ cost_cents: '100', cost_year: '2026', next_year: '2024', every_years: '20' }), work({ name: 'Pump', cost_cents: '50', cost_year: '2026', next_year: '2026' })], 2);
  assert.deepEqual([rest.spent, first.spent], [50_00, 100_00], 'what is due this year is paid this year, and what is late in the next one');
  assert.equal(first.work[0].late, true);
  assert.equal(rest.work[0].late, false);
});

test('an amount that starts later goes in from then, and not before', () => {
  const rows = project(0, '2026-06-30', { ...FLAT, yearly: 1_000_00, from: 2028, rise: 1000 }, [], 4);
  assert.deepEqual(rows.map((r) => [r.year, r.added]), [[2026, 0], [2027, 0], [2028, 1_000_00], [2029, 1_100_00], [2030, 1_210_00]]);
  assert.equal(project(0, '2026-06-30', { ...FLAT, yearly: 1_200_00, from: 2026 }, [], 1)[0].added, 600_00);
});

test('the amount that would be enough is the smallest one, and none is when the money is already gone', () => {
  const list = [work({ cost_cents: '10,000', cost_year: '2026', next_year: '2030' })];
  const a = { ...FLAT, rise: 300, interest: 150, inflation: 300 };
  const enough = amountNeeded(1_000_00, '2026-09-30', a, list)!;
  assert.equal(enough % 100_00, 0);
  const lasts = (yearly: number) => !firstShort(project(1_000_00, '2026-09-30', { ...a, yearly }, list));
  assert.ok(lasts(enough));
  assert.ok(!lasts(enough - 100_00));
  assert.equal(amountNeeded(50_000_00, '2026-09-30', a, list), 0, 'it has all it needs');
  // Nothing goes in before 2030, and the work is due in 2028.
  assert.equal(amountNeeded(0, '2026-09-30', { ...a, from: 2030 }, [work({ cost_cents: '100', cost_year: '2026', next_year: '2028' })]), null);
});

test("a fund's balance comes from its accounts in the report, less what is not its own", () => {
  const data = report('2027-03');
  const of = (fields: Record<string, string>) => fundBalance(fund(fields), data);
  assert.deepEqual([of({ accounts: '1100' }).held, of({ accounts: '1100' }).own], [6_950_000, 6_950_000]);
  const both = of({ accounts: '1100, 1110', held_cents: '3,200', held_note: 'Owed to operating' });
  assert.deepEqual([both.held, both.own, both.missing], [10_950_000, 10_630_000, []]);
  assert.deepEqual([of({ accounts: '1100, 1199' }).own, of({ accounts: '1100, 1199' }).missing], [6_950_000, ['1199']]);
  assert.equal(of({ accounts: '1199' }).own, null, 'no account means no balance, not a balance of nothing');
  assert.equal(of({}).own, null);
  assert.equal(fundBalance(fund({ accounts: '1100' }), undefined).own, null);
  assert.deepEqual(looseReserves([fund({ accounts: '1100' })], data).map((l) => l.code), ['1110']);
  assert.deepEqual(looseReserves([fund({ accounts: '1100' }), fund({ accounts: '1110' })], data), []);
});

test('what a projection could not count is said', () => {
  const data = report('2027-03');
  const bare = fund({ accounts: '1100, 1199' });
  const said = leftOutOf(bare, [work({ name: 'Repave', next_year: '2030' }), work({ name: 'Paint', cost_cents: '100', cost_year: '2026', next_year: '2030' })], fundBalance(bare, data)).join(' ');
  assert.match(said, /What goes in each year isn't known, so nothing is counted going in\./);
  assert.match(said, /Nobody has written down what the money earns and how fast prices rise, so they count as 0%/);
  assert.match(leftOutOf(fund({ yearly_cents: '100' }), [], fundBalance(bare, data)).join(' '), /how much more goes in each year, what the money earns and how fast prices rise/);
  assert.match(said, /isn't known: Repave\./);
  assert.match(said, /has no account 1199, so it isn't in the balance/);
  const full = fund({ accounts: '1100', yearly_cents: '0', rise_bp: '0', interest_bp: '0', inflation_bp: '0' });
  assert.deepEqual(leftOutOf(full, [], fundBalance(full, data)), ['No work is listed yet, so nothing is counted going out.'], 'a 0 someone wrote down is an answer');
  assert.deepEqual(assumptionsOf(bare), FLAT);
  assert.doesNotMatch(leftOutOf(fund({ yearly_cents: '0' }), [], fundBalance(bare, data)).join(' '), /how much more goes in/, 'nothing rises from nothing');
  const tried = leftOutOf(bare, [], fundBalance(bare, data), null, { ...FLAT, yearly: 10_000_00, interest: 300 }).join(' ');
  assert.match(tried, /Nobody has written down how much more goes in each year and how fast prices rise, so/, 'a number being tried out is counted');
  assert.doesNotMatch(tried, /nothing is counted going in|what the money earns/);
  const far = work({ name: 'Rebuild the bridge', cost_cents: '1,000', cost_year: '2025', next_year: '2070' });
  assert.match(leftOutOf(full, [far], fundBalance(full, data), 2069).join(' '), /^Not counted, because it comes after 2069: Rebuild the bridge \(2070, \$1,000 at 2025 prices\)\./);
  assert.deepEqual(leftOutOf(full, [far], fundBalance(full, data), 2070), []);
});

test('the chart marks the year a fund runs short, and shows it below zero', () => {
  const at = (...values: number[]) => values.map((value, i) => ({ label: String(2026 + i), name: String(2026 + i), value }));
  const short = runwayChart(at(500_00, 200_00, -100_00, 300_00), 'The fund.');
  assert.match(short, />Short in 2028</);
  assert.match(short, /class="line below"/);
  assert.match(short, /It first goes below zero in 2028\./);
  const fine = runwayChart(at(500_00, 200_00), 'The fund.');
  assert.doesNotMatch(fine, /below|Short/);
  assert.doesNotMatch(runwayChart(at(0, 0), 'The fund.') + short + fine, /NaN|Infinity/);
});

// Budget against actual.

const line = (l: Partial<BudgetLine> & { spent?: number; byNow?: number }): BudgetLine => ({ code: '6000', name: 'Landscaping', group: 'Grounds', part: 'expense', month: [0, 0, 0], year: [l.spent ?? 0, l.byNow ?? 0, 0], annual: 0, ...l });
const month = (period: string, ...budget: BudgetLine[]): FinancialData => ({ period, asOf: `${period}-28`, balance: [], balanceTotals: [], budget, budgetTotals: [] });
const endsAt = (...year: FinancialData[]) => budgetYear(year, []).spending[0].rows[0];

test('where a line may end is what was spent and what the budget still has, and a yearly bill is not counted twice', () => {
  assert.equal(endsAt(month('2026-06', line({ spent: 700_00, byNow: 600_00, annual: 1_200_00 }))).ends, 1_300_00);
  assert.equal(endsAt(month('2026-06', line({ spent: 100_00, byNow: 0, annual: 0 }))).ends, 100_00, 'spending with no budget stays as it is');

  // The budget spreads the yearly bill over twelve months, and it came whole in February.
  const bill = (spent: number, byNow: number, now: number) => line({ code: '5500', name: 'Insurance', month: [now, 100_00, 0], spent, byNow, annual: 1_200_00 });
  const once = endsAt(month('2026-01', bill(0, 100_00, 0)), month('2026-02', bill(1_150_00, 200_00, 1_150_00)));
  assert.deepEqual([once.once, once.ends], [true, 1_150_00]);
  const steady = endsAt(month('2026-01', bill(600_00, 100_00, 600_00)), month('2026-02', bill(1_200_00, 200_00, 600_00)));
  assert.equal(steady.once, false, 'two big months may be followed by more');
  const storm = endsAt(month('2026-01', bill(0, 100_00, 0)), month('2026-02', bill(3_000_00, 200_00, 3_000_00)));
  assert.deepEqual([storm.once, storm.ends], [false, 4_000_00], 'far past the budget is a surprise, not the yearly bill');

  const done = budgetYear([month('2026-12', line({ spent: 900_00, byNow: 1_100_00, annual: 1_200_00 }))], []);
  assert.deepEqual([done.over, done.spending[0].rows[0].ends], [true, 900_00], 'December is a result, not an estimate');
});

test('money moved into reserves is kept apart from income', () => {
  const b = budgetYear([month('2026-06',
    line({ code: '4000', name: 'Assessments', group: 'Income', part: 'income', spent: 9_000_00, byNow: 9_000_00, annual: 18_000_00 }),
    line({ code: '8000', name: 'Transfer to Reserves', group: 'Income', part: 'income', spent: -3_000_00, byNow: -3_000_00, annual: -6_000_00 }),
    line({ code: '4050', name: 'Home Transfer Fee', group: 'Income', part: 'income', spent: 300_00 }),
    line({ code: '8100', name: 'Reserve Savings', group: 'Transfers', part: 'income', spent: -100_00 }),
    line({ spent: 1_00 }))], []);
  assert.deepEqual(b.income.map((g) => g.sum.spent), [9_300_00], 'a fee for the transfer of a home is income');
  assert.deepEqual(b.transfers.map((r) => [r.line.name, r.ends]), [['Transfer to Reserves', -6_000_00], ['Reserve Savings', -100_00]], 'the rest of what moves out is still to come');
});

test('a line shows the contracts that name it and run that year', async () => {
  const db = testDatabase();
  const NONE = { starts_on: null, ends_on: null, at_end: null, notice_days: null, notice: null, cost_cents: null, cost_per: null, price_year: null as number | null, cost_note: null, budget_line: null, paper: 'none' as const, links: null, note: null };
  const add = (vendor: string, more: object) => addContract(db, { service: 'Landscaping', vendor, ...NONE, ...more }, staff);
  await add('Last Year', { budget_line: '6000', ends_on: '2025-12-31' });
  await add('Green Row', { budget_line: '6000, 6100', starts_on: '2026-01-01', ends_on: '2026-10-31', cost_cents: 100_00, cost_per: 'month' });
  await add('Green Row', { budget_line: 'landscaping', starts_on: '2026-11-01', ends_on: '2027-10-31', cost_cents: 110_00, cost_per: 'month' });
  await add('Elsewhere', { budget_line: '7000' });
  const [r] = budgetYear([month('2026-06', line({ spent: 1_00 }))], await listContracts(db)).spending[0].rows;
  assert.deepEqual(r.contracts.map((c) => [c.contract.vendor, c.yearly, c.shared]), [['Green Row', 1_320_00, []]], "a vendor's newest one, by the line's number or its name");

  // Prices with only their year.
  const priced = (vendor: string, price_year: number, cost_cents: number) => add(vendor, { service: 'Pruning', budget_line: '6000', price_year, cost_cents, cost_per: 'term' });
  await priced('Old Limb', 2023, 90_00);
  await priced('Tall Oak', 2025, 100_00);
  await priced('tall oak', 2027, 120_00);
  const pruning = async (year: string) => budgetYear([month(`${year}-06`, line({ spent: 1_00 }))], await listContracts(db)).spending[0].rows[0].contracts
    .filter((c) => c.contract.service === 'Pruning').map((c) => [c.contract.vendor, c.contract.price_year]);
  assert.deepEqual([await pruning('2024'), await pruning('2026'), await pruning('2027')], [[['Old Limb', 2023]], [['Tall Oak', 2025]], [['tall oak', 2027]]], 'a price holds until a newer one takes over');

  // The one that took over ended, or is paid from another line.
  await add('Slow Drip', { service: 'Irrigation', budget_line: '6000', price_year: 2023 });
  await add('Quick Drip', { service: 'irrigation', budget_line: '6000', starts_on: '2024-01-01', ends_on: '2024-12-31' });
  await add('Old Bloom', { service: 'Flowers', budget_line: '6000', price_year: 2024 });
  await add('New Bloom', { service: 'Flowers', budget_line: '7000', price_year: 2025 });
  const vendors = async (year: string) => budgetYear([month(`${year}-06`, line({ spent: 1_00 }))], await listContracts(db)).spending[0].rows[0].contracts.map((c) => c.contract.vendor).filter((v) => /Drip|Bloom/.test(v)).sort();
  assert.deepEqual([await vendors('2023'), await vendors('2024'), await vendors('2026')], [['Slow Drip'], ['Old Bloom', 'Quick Drip'], []], 'an old price does not come back');
});

test('the budget page and its spreadsheet agree with the report', async () => {
  const env = envWithDb();
  assert.match(await text(env, page), /Add a financial report/);
  assert.equal((await get(env, `${page}/budget.csv`)).status, 404);
  assert.doesNotMatch(await text(env, page, viewer), /reports\/add/);

  await addFinancials(env, '2026-03');
  await addFinancials(env, '2027-03');
  const latest = await text(env, page);
  assert.match(latest, /<h1>2027 budget<\/h1>/);
  assert.match(latest, /March 2027 financial report<\/a>, as of March 31, 2027/);
  assert.match(latest, /An estimate/);
  assert.match(latest, new RegExp(`href="${page}\\?year=2026"`));
  assert.doesNotMatch(latest, /<script(?! type="application)/, 'the page runs no script');
  assert.match(await text(env, `${page}?year=2026`), /<h1>2026 budget<\/h1>/);
  assert.match(await text(env, `${page}?year=1999`), /<h1>2027 budget<\/h1>/, 'a year with no report shows the latest');

  const csv = await get(env, `${page}/budget.csv?year=2026`);
  assert.match(csv.headers.get('content-disposition') || '', /budget-2026-03\.csv/);
  const [head, ...rows] = parseCsv(await csv.text());
  const snow = rows.find((r) => r[head.indexOf('Account')] === '6200')!;
  assert.deepEqual(snow, ['Spending', 'Grounds', '6200', 'Snow Removal', '1940', '975', '3900', '4865', '']);
  assert.equal(rows.length, 13);
});

test('a spreadsheet keeps a number below zero as a number, and still guards what someone typed', () => {
  assert.equal(toCsv([[-12.5, 0, '-2', '=1']]).trim(), "-12.5,0,'-2,'=1");
});

// The forms.

test('percents and amounts read the ways people write them', () => {
  assert.deepEqual([-40, 0, -51, -1_250_00].map(dollars), ['$0', '$0', '-$1', '-$1,250'], 'a few cents under is not minus nothing');
  assert.deepEqual(['3', '3%', '1.25', '1.5 %', '0', '100'].map(readPercent), [300, 300, 125, 150, 0, 10_000]);
  for (const bad of ['', 'three', '-1', '101', '1.234', '3%%', '1,5']) assert.equal(readPercent(bad), null, bad);
});

test('a form says what is wrong with it, and an empty box is unknown', () => {
  const problems = (kind: MoneyKind, fields: Record<string, string>) => readMoney(kind, (key) => fields[key]).problems.join(' ');
  assert.equal(problems('fund', { name: 'Buildings' }), '');
  assert.deepEqual([...new Set(Object.entries(row('fund', { name: 'Buildings' })).filter(([k]) => k !== 'name').map(([, v]) => v))], [null]);
  assert.match(problems('fund', {}), /Name the fund/);
  assert.match(problems('fund', { name: 'B', yearly_cents: 'lots', rise_bp: 'some', plan_year: '27', study_on: '2026-02-30' }), /"Goes in each year" as an amount.*"Rises each year by" as a percent.*the day for "Last reserve study".*"At the start of" as a year/);
  assert.match(problems('fund', { name: 'B', held_cents: '100' }), /Say what the money that isn't the fund's is/);
  assert.match(problems('fund', { name: 'B', plan_cents: '100' }), /both the amount and the year/);
  assert.match(problems('work', { name: 'Paint', cost_cents: '100' }), /which year the price is from/);
  assert.match(problems('work', { name: 'Paint', every_years: '0' }), /as a number of years/);
  assert.equal(row('work', { name: 'Paint', every_years: '5 years' }).every_years, 5);
  assert.match(problems('cover', { name: 'Flood' }), /Choose "Covered\?" from the menu/);
  assert.match(problems('cover', { name: 'Flood', state: 'toString' }), /Choose "Covered\?" from the menu/);
  assert.match(problems('cover', { name: 'Hail', state: 'yes', deductible_cents: '100', deductible_bp: '2' }), /Clear one of the two/);
  assert.equal(problems('account', {}), '', 'nothing about an account has to be known');
});

test('staff add a fund, change it, archive it and bring it back, with a history of each change', async () => {
  const env = envWithDb();
  const db = env.DB!;
  const reserves = `${page}/reserves`;
  assert.match(await text(env, reserves), /Add each reserve fund/);
  const wrong = await post(env, `${reserves}/new`, { name: '<b>Buildings</b>', yearly_cents: 'lots' });
  assert.equal(wrong.status, 422);
  assert.match(await wrong.text(), /value="&lt;b&gt;Buildings&lt;\/b&gt;"/, 'what was typed stays, escaped');

  const fields = { name: 'Buildings', accounts: '1100', yearly_cents: '24,000', rise_bp: '3', links: 'Reserve study: https://example.org/study' };
  const made = await post(env, `${reserves}/new`, fields);
  assert.deepEqual([made.status, made.headers.get('location')], [303, `${reserves}/1?saved=1`]);
  const before = await text(env, `${reserves}/1?saved=1`);
  assert.match(before, /Saved\./);
  assert.match(before, /balance isn(?:'|&#39;)t known/, 'there is no report yet');
  assert.match(before, /<a href="https:\/\/example\.org\/study"/);

  const save = { 'form-action': 'save', 'form-seen': '1', ...fields };
  assert.equal((await post(env, `${reserves}/1`, { ...save, rise_bp: '2.5%', yearly_cents: '$24,000' })).status, 303);
  assert.deepEqual((await changesFor(db, 'fund', '1')).filter((c) => c.what === 'changed').map((c) => [c.field, c.old, c.new]), [['rise_bp', '3%', '2.5%']], 'the same amount written another way is no change');

  const stale = await post(env, `${reserves}/1`, { ...save, name: 'Someone Else', yearly_cents: 'lots' });
  assert.equal(stale.status, 409, 'the form was opened before the last save');
  assert.match(await stale.text(), /Someone saved a change to this.*Goes in each year.*value="Someone Else"/s);
  assert.equal((await getMoney(db, 'fund', 1))!.name, 'Buildings');

  await post(env, `${reserves}/1`, { 'form-action': 'archive' });
  assert.equal((await listMoney(db, 'fund')).length, 0);
  assert.match(await text(env, reserves), /Archived \(1\)/);
  await post(env, `${reserves}/1`, { 'form-action': 'restore' });
  await post(env, `${reserves}/1`, { 'form-action': 'restore' });
  assert.deepEqual((await changesFor(db, 'fund', '1')).map((c) => c.what).sort(), ['added', 'archived', 'changed', 'restored'], 'bringing it back twice is said once');
  const lines = await recentChanges(db, pack, '2000-01-01T00:00:00Z');
  assert.ok(lines.includes('The Buildings reserve fund was added.'), lines.join(' '));
});

test('two people saving the same record at once cannot both win', async () => {
  const db = testDatabase();
  const id = await addMoney(db, 'cover', row('cover', { name: 'Flood', state: 'unknown' }), staff);
  const was = (await getMoney(db, 'cover', id))!;
  assert.equal(await updateMoney(db, 'cover', was, row('cover', { name: 'Flood', state: 'no' }), staff), true);
  assert.equal(await updateMoney(db, 'cover', was, row('cover', { name: 'Flood', state: 'yes' }), staff), false);
  assert.equal((await getMoney(db, 'cover', id))!.state, 'no');
  assert.deepEqual((await changesFor(db, 'cover', String(id))).filter((c) => c.what === 'changed').map((c) => [c.old, c.new]), [['Nobody has found out yet', 'Not covered']], 'the save that lost leaves no history');
});

// The pages.

test("a fund's page says when it runs short, and other numbers can be tried without saving them", async () => {
  const env = envWithDb();
  const db = env.DB!;
  await addFinancials(env, '2026-03');
  await addMoney(db, 'fund', row('fund', { name: 'Buildings', accounts: '1100', yearly_cents: '1000', rise_bp: '0', interest_bp: '0', inflation_bp: '0', plan_cents: '100,000', plan_year: '2027' }), staff);
  await addMoney(db, 'work', row('work', { name: 'Replace the roofs', cost_cents: '100,000', cost_year: '2026', next_year: '2030' }), staff, new Date(), { fund_id: 1 });
  await addMoney(db, 'work', row('work', { name: 'Repave', next_year: '2031' }), staff, new Date(), { fund_id: 1 });
  const here = `${page}/reserves/1`;

  // $69,500 in the account, $750 more this year and $1,000 in each of four years, against $100,000.
  const saved = await text(env, here);
  assert.match(saved, /Runs short in 2030, by \$25,750/);
  assert.match(saved, /<strong>\$69,500<\/strong>/);
  assert.match(saved, /The last study planned for \$100,000 at the start of 2027\. These numbers come to \$70,250, \$29,750 less\./);
  assert.match(saved, /Not counted, because the price or the year isn(?:'|&#39;)t known: Repave\./);
  assert.doesNotMatch(saved, /Back to the saved numbers/);
  assert.match(await text(env, `${page}/reserves`), /Runs short in 2030, by \$25,750.*Not in any fund here:<\/strong> Reserve CD 0177/s);

  const tried = await text(env, `${here}?yearly=10,000&rise=2`);
  assert.match(tried, /Lasts through 2056/);
  assert.match(tried, /With the numbers being tried out/);
  assert.match(tried, /Back to the saved numbers/);
  assert.equal((await getMoney(db, 'fund', 1))!.yearly_cents, 1_000_00);
  assert.match(await text(env, `${here}?yearly=1234.56`), /name="yearly"[^>]* value="\$1,234\.56"/, 'pressing the button again changes nothing');
  // With a first year, what goes in now keeps going in until then: $69,500, then $750, $1,000 twice and $10,000 twice.
  const later = await text(env, `${here}?yearly=10000&from=2029`);
  assert.match(later, /Runs short in 2030, by \$7,750/);
  assert.match(later, /From 2029, and \$1,000 until then/);
  assert.match(later, /About \$13,900 a year from 2029 on would pay for all of the work/);
  assert.match(later, /name="from"[^>]* value="2029"[\s\S]*\.csv\?yearly=10000[^"]*from=2029"/, 'the form and the spreadsheet keep the year');
  const sheet = parseCsv(await text(env, `${here}.csv?yearly=10000&from=2029`));
  assert.deepEqual(sheet.slice(1, 4).map((r) => r[1]), ['10000', '2029', '1000']);
  assert.match(await text(env, `${here}?from=soon`), /Runs short in 2030, by \$25,750[\s\S]*Write (?:"|&quot;)soon(?:"|&quot;) as a year/);
  // A plan can take money out, so the amount may have a minus: $69,500 and $750, less $4,000 four times.
  const less = await text(env, `${here}?yearly=-4000&from=2027`);
  assert.match(less, /Runs short in 2030, by \$45,750/);
  assert.match(less, /name="yearly"[^>]* value="-\$4,000"/);
  assert.match(await text(env, `${here}?yearly=-%244,000&from=2027`), /Runs short in 2030, by \$45,750/, 'as the form sends it back');
  const unread = await text(env, `${here}?yearly=%3Cb%3E&rise=%3Cb%3E`);
  assert.match(unread, /as an amount, such as \$30,000.*Write (?:"|&quot;)&lt;b&gt;(?:"|&quot;) as a percent/s);
  assert.match(unread, /Runs short in 2030, by \$25,750/, 'the saved numbers stand');

  const csv = parseCsv(await text(env, `${here}.csv?yearly=10000`));
  assert.ok(csv.some((r) => r.join().includes('10000')), 'the spreadsheet is of the numbers on the page');
  assert.ok(csv.some((r) => r[0].includes('2030')));
});

test('work belongs to its fund, and is added and changed on pages of its own', async () => {
  const env = envWithDb();
  for (const name of ['Buildings', 'Grounds']) await addMoney(env.DB!, 'fund', row('fund', { name }), staff);
  const here = `${page}/reserves/1`;
  const made = await post(env, `${here}/work/new`, { name: 'Paint', cost_cents: '100', cost_year: '2026' });
  assert.equal(made.headers.get('location'), `${here}/work/1?saved=1`);
  assert.equal((await listMoney(env.DB!, 'work'))[0].fund_id, 1);
  assert.equal((await get(env, `${page}/reserves/2/work/1`)).status, 404, 'not from another fund');
  assert.equal((await post(env, `${here}/work/1`, { 'form-action': 'save', 'form-seen': '1', name: 'Paint', next_year: '2031' })).status, 303);
  assert.deepEqual((await changesFor(env.DB!, 'work', '1')).filter((c) => c.what === 'changed').map((c) => c.field).sort(), ['cost_cents', 'cost_year', 'next_year']);
});

test('the insurance page keeps what is covered, what is not and what nobody knows apart', async () => {
  const env = envWithDb();
  const db = env.DB!;
  const here = `${page}/insurance`;
  assert.equal((await get(env, here)).status, 200);
  const add = (fields: Record<string, string>) => addMoney(db, 'cover', row('cover', fields), staff);
  await add({ name: 'Wind and hail', state: 'yes', limit_cents: '1,000,000', deductible_bp: '5' });
  await add({ name: 'Theft', state: 'yes' });
  await add({ name: 'Flood', state: 'no' });
  await add({ name: 'Volunteers', state: 'unknown' });
  const html = await text(env, here);
  assert.match(html, /5% of the limit<small>\$50,000 if all of it were lost<\/small>/);
  assert.match(html, /Theft<\/a><\/th><td[^>]*><span class="unknown-value">Unknown/);
  assert.match(html, /What isn(?:'|&#39;)t covered<\/h2>(?:(?!<\/section>).)*Flood/s);
  assert.match(html, /What nobody has found out<\/h2>(?:(?!<\/section>).)*Volunteers/s);
  const made = await post(env, `${here}/new`, { name: 'Cyber', state: 'unknown' });
  assert.equal(made.headers.get('location'), `${here}/5?saved=1`);
  assert.equal((await post(env, `${here}/5`, { 'form-action': 'archive' })).status, 303);
  assert.equal((await listMoney(db, 'cover')).length, 4);
});

test("a policy shows its own year's budget once, and what was written down before it is to be checked", async () => {
  const env = envWithDb();
  const db = env.DB!;
  await addFinancials(env, '2026-03');
  const blank = { at_end: null, notice_days: null, notice: null, cost_cents: null, cost_per: null, cost_note: null, price_year: null, paper: 'none' as const, links: null, note: null };
  const policy = (service: string, vendor: string, starts_on: string, ends_on: string) => addContract(db, { ...blank, service, vendor, starts_on, ends_on, budget_line: '5500, Property and Liability' }, staff);
  await policy('Insurance', 'Prairie Mutual', '2026-01-01', '2099-12-31');
  await policy('Flood insurance', 'High Water Mutual', '2025-01-01', '2025-12-31');
  await addContract(db, { ...blank, service: 'Cyber insurance', vendor: 'Meadow Mutual', starts_on: null, ends_on: null, price_year: 2099, budget_line: '5500' }, staff);
  for (const [name, state, at] of [['Theft', 'yes', '2025-06-01'], ['Cyber', 'no', '2025-06-01'], ['Dents', 'no', '2026-02-01'], ['Volunteers', 'unknown', '2025-06-01']]) {
    await addMoney(db, 'cover', row('cover', { name, state }), staff, new Date(`${at}T18:00:00Z`));
  }
  const html = await text(env, `${page}/insurance`);
  const card = (vendor: string) => html.match(new RegExp(`${vendor}</a>.*?</li>`, 's'))![0];
  assert.match(card('Prairie Mutual'), /The budget has \$22,200 for it in 2026, and \$5,550 was spent through March/, 'a line named by its number and its name counts once');
  assert.doesNotMatch(card('High Water Mutual'), /The budget has/, 'it ended before the year began');
  assert.match(card('Meadow Mutual'), /<p>For 2099<\/p>/);
  assert.doesNotMatch(card('Meadow Mutual'), /The budget has/, "next year's policy");
  const check = /From before the policy that began [^<]*2026\. Check it\./;
  for (const name of ['Theft', 'Cyber']) assert.match(html.match(new RegExp(`>${name}</a>.*?</(?:th|li)>`, 's'))![0], check, name);
  for (const name of ['Dents', 'Volunteers']) assert.doesNotMatch(html.match(new RegExp(`>${name}</a>.*?</li>`, 's'))![0], check, name);

  // Someone looked it up in the new policy, and it's still right.
  const theft = `${page}/insurance/1`;
  assert.match(await text(env, theft), /This is from before the policy.*It still holds<\/button>/s);
  assert.doesNotMatch(await text(env, theft, viewer), /It still holds<\/button>/);
  assert.equal((await post(env, theft, { 'form-action': 'checked', 'form-seen': '9' })).status, 409);
  assert.equal((await post(env, theft, { 'form-action': 'checked', 'form-seen': '1' })).status, 303);
  assert.doesNotMatch(await text(env, theft), /This is from before the policy/);
  assert.doesNotMatch((await text(env, `${page}/insurance`)).match(/>Theft<\/a>.*?<\/th>/s)![0], check);
  const kept = (await getMoney(db, 'cover', 1))!;
  assert.deepEqual([kept.name, kept.state, kept.checked_on], ['Theft', 'yes', now], 'nothing else changed');
  assert.deepEqual((await changesFor(db, 'cover', '1')).filter((c) => c.what === 'changed').map((c) => c.field), ['checked_on']);
  assert.doesNotMatch(await text(env, `${page}/insurance/4`), /This is from before the policy/, 'nobody knows, so there is nothing to check');
  await addMoney(db, 'cover', row('cover', { name: 'Sheds', state: 'yes', checked_on: '2025-06-01' }), staff);
  assert.match(await text(env, `${page}/insurance/5`), /This is from before the policy/, 'typed in today, from an old look at the policy');
});

test('accounts at one bank share its insurance limit, and a bank nobody wrote down stays unknown', () => {
  const views = (known: Array<Record<string, string>>, last = 5_00) => accountViews(
    [['1', 200_000_00], ['2', 100_000_00], ['3', last]].map(([code, cents]) => ({ code: String(code), name: `Account ${code}`, group: 'Cash - Operating', side: 'assets' as const, cents: Number(cents) })),
    known.map(({ code, ...fields }) => ({ id: 1, ...SAVED, code, ...row('account', fields) }) as never),
  );
  const [first, unknownBank] = bankSums(views([{ code: '1', bank: 'First Meadow', spread: 'no' }, { code: '2', bank: 'first meadow' }]));
  assert.deepEqual([first.cents, first.here, first.asked], [300_000_00, 300_000_00, ['Account 2']]);
  assert.deepEqual([unknownBank.bank, unknownBank.cents], [null, 5_00]);
  const [spread] = bankSums(views([{ code: '1', bank: 'First Meadow', spread: 'yes' }, { code: '2', bank: 'First Meadow', spread: 'no' }]));
  assert.deepEqual([spread.cents, spread.here], [300_000_00, 100_000_00], 'what the bank spreads is insured elsewhere');
  const [overdrawn] = bankSums(views([{ code: '1', bank: 'First Meadow' }, { code: '2', bank: 'First Meadow' }, { code: '3', bank: 'First Meadow' }], -90_000_00));
  assert.deepEqual([overdrawn.here, overdrawn.asked], [300_000_00, ['Account 1', 'Account 2']], 'an overdraft leaves no more of the rest insured');
});

test('what is known about an account is written down once, on the page of an account the report has', async () => {
  const env = envWithDb();
  const db = env.DB!;
  assert.equal((await get(env, `${page}/accounts`)).status, 200);
  await addFinancials(env, addMonths(now, -1));
  const list = await text(env, `${page}/accounts`);
  assert.match(list, /Bank not written down/);
  assert.match(list, /Operating Checking 0142/);
  const here = `${page}/accounts/1100`;
  assert.match(await text(env, here), /Write down what we know/);
  const save = { 'form-action': 'save', 'form-seen': '0', bank: 'First Meadow', rate_bp: '1.5' };
  assert.equal((await post(env, here, { ...save, rate_bp: 'high' })).status, 422);
  assert.equal((await post(env, here, save)).status, 303);
  const again = await post(env, here, { ...save, bank: 'Second Bank' });
  assert.equal(again.status, 409, 'someone wrote it down since this form was opened');
  assert.deepEqual((await listMoney(db, 'account')).map((a) => [a.code, a.bank, a.rate_bp]), [['1100', 'First Meadow', 150]]);
  assert.equal((await post(env, here, { ...save, 'form-seen': '1', matures_on: day(30) })).status, 303);
  await assert.rejects(addMoney(db, 'account', row('account', { bank: 'Twice' }), staff, new Date(), { code: '1100' }));
  assert.equal((await changesFor(db, 'account', '1')).filter((c) => c.what === 'added').length, 1, 'the one that failed leaves no history');
  for (const path of ['/9999', '/%E0%A4%A']) assert.equal((await get(env, `${page}/accounts${path}`)).status, 404, path);
});

test('the front page has a card for a CD coming due, from the day someone wrote down', async () => {
  const env = envWithDb();
  const db = env.DB!;
  const cards = async () => (await boardSummary(db, pack, now)).needs.filter((n) => n.href.startsWith(page)).map((n) => [n.tone, n.title, n.href]);
  const add = (code: string, ahead: number) => addMoney(db, 'account', row('account', { matures_on: day(ahead) }), staff, new Date(), { code });
  await add('1', 46);
  await add('2', -1);
  assert.deepEqual(await cards(), []);
  await add('3', 45);
  await add('4', 5);
  assert.deepEqual(await cards(), [
    ['soon', 'Decide what happens to the CD in account 4', `${page}/accounts/4`],
    ['info', 'Decide what happens to the CD in account 3', `${page}/accounts/3`],
  ]);
});

test('a reader sees the money pages and cannot change them', async () => {
  const env = envWithDb();
  const db = env.DB!;
  await addFinancials(env, '2026-03');
  await addMoney(db, 'fund', row('fund', { name: 'Buildings', accounts: '1100' }), staff);
  await addMoney(db, 'work', row('work', { name: 'Paint' }), staff, new Date(), { fund_id: 1 });
  await addMoney(db, 'cover', row('cover', { name: 'Flood', state: 'no' }), staff);
  for (const path of ['', '/reserves', '/reserves/1', '/reserves/1/work/1', '/insurance', '/insurance/1', '/accounts', '/accounts/1100']) {
    const res = await get(env, page + path, viewer);
    assert.equal(res.status, 200, path);
    assert.doesNotMatch(await res.text(), /method="post" action="\/desk\/board\/money|Archive this|>Add (?:a fund|work|coverage)</, path);
  }
  for (const path of ['/reserves/new', '/reserves/1', '/insurance/1', '/accounts/1100']) assert.equal((await post(env, page + path, { 'form-action': 'archive', name: 'x' }, viewer)).status, 403, path);
  assert.equal((await listMoney(db, 'fund')).length, 1);
});

test('the pages are on when reports are, and an address that names nothing is not found', async () => {
  const env = envWithDb();
  const off = { ...pack, board: { ...pack.board!, reports: undefined } } as Pack;
  for (const path of ['', '/reserves', '/insurance', '/accounts']) assert.equal((await get(env, page + path, undefined, off)).status, 404, path);
  assert.doesNotMatch(await (await get(env, '/desk', undefined, off)).text(), /board\/money/);
  assert.match(await text(env, '/desk'), /href="\/desk\/board\/money"/);
  for (const path of ['/nothing', '/reserves/9', '/reserves/0', '/reserves/abc', '/reserves/9.csv', '/reserves/9/work/new', '/insurance/9', '/insurance/x']) assert.equal((await get(env, page + path)).status, 404, path);
  for (const path of ['', '/reserves', '/insurance', '/accounts']) assert.equal((await post(env, page + path, {})).status, 405, path);
  assert.notEqual((await get({ DB: env.DB, STAFF_EMAILS: staff }, page)).status, 200, 'only for people who are signed in');
});
