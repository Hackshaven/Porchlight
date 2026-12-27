import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sampleFinancials } from '../demo/reports.ts';
import { handle, type Env } from '../src/index.ts';
import type { DeskUser } from '../src/access.ts';
import { changesFor, recentChanges } from '../src/board.ts';
import { budgetYear } from '../src/budget.ts';
import { today } from '../src/clocks.ts';
import { parseCsv } from '../src/csv.ts';
import { checksOf, type ToCheck } from '../src/dues-checks.ts';
import { addCost, linesOf, listPlans, planFromBudget, rulesOf, saveCosts, settlePlan, workedFrom } from '../src/dues-records.ts';
import { adds, duesBefore, duesFor, roundingOf, splitCost, unsized, yearsAhead, type GroupRule, type HomesRule, type Rules } from '../src/dues.ts';
import { readFinancials, type FinancialData } from '../src/financials.ts';
import { addMoney, archiveMoney, getMoney, listMoney, readMoney, updateMoney, type Fund, type Line, type MoneyKind, type Plan, type Share, type Work } from '../src/money-records.ts';
import { byHeading, changeWords, whoWords } from '../src/pages-dues.ts';
import { sortPages, splitPages } from '../src/report-text.ts';
import { addReport } from '../src/reports.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const now = today(timeZoneOf(pack));
const page = '/desk/board/money/dues';
const viewer: DeskUser = { who: 'a reader', canAct: false };

const envWithDb = (): Env => ({ DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff });
const get = (env: Env, path: string, as?: DeskUser) => handle(new Request(`${origin}${page}${path}`), env, pack, undefined, as);
const text = async (env: Env, path: string, as?: DeskUser) => {
  const res = await get(env, path, as);
  assert.equal(res.status, 200, path);
  return res.text();
};
const post = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(`${origin}${page}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);
const goes = (res: Response) => [res.status, res.headers.get('location')?.replace(origin, '').replace(page, '')];

const report = (period: string, steps = 2): FinancialData => readFinancials(sortPages(splitPages(sampleFinancials(period, steps)), 'financial').kept).data!;
const row = (kind: MoneyKind, fields: Record<string, string>) => {
  const read = readMoney(kind, (key) => fields[key]);
  assert.deepEqual(read.problems, []);
  return read.row!;
};

const SAVED = { revision: 1, archived: 0, created_at: '', created_by: '', updated_at: '', updated_by: '' };
const FULL: Share = { pays: 10_000 };
const COVERS: Share = { pays: 10_000, covers: true };
const kind = (id: number, name: string, homes: number, more: Partial<HomesRule> = {}): HomesRule => ({ id, name, homes, feet: null, part: null, ...more });
const group = (id: number, shares: Record<string, Share>, more: Partial<GroupRule> = {}): GroupRule => ({ id, name: `Group ${id}`, split: 'each', shares, source: null, ...more });
let ids = 0;
const line = (group_id: number | null, dollars: number | null, more: Partial<Line> = {}): Line => ({
  id: ++ids, ...SAVED, plan_id: 1, name: `Cost ${ids}`, flow: 'cost', group_id, cents: dollars === null ? null : dollars * 100, was_cents: null, heading: null, accounts: null, fund_id: null, rise_bp: null, note: null, ...more,
});
const plan = (more: Partial<Plan> = {}): Plan => ({ id: 1, ...SAVED, year: 2027, name: null, every: 'month', rise_bp: null, before_dues: null, note: null, adopted_on: null, kept: null, ...more });

/** The example in docs/dues.md: six rowhomes and four flats. */
const EXAMPLE: Rules = {
  homes: [kind(1, 'Rowhome', 6, { feet: 2000 }), kind(2, 'Flat', 4, { feet: 1500 })],
  groups: [group(1, { 1: COVERS, 2: { pays: 7500 } }, { name: 'Grounds' }), group(2, { 1: FULL, 2: FULL }, { name: 'Insurance', split: 'feet' })],
};
const COSTS = () => [line(1, 12_000), line(2, 9_000)];

// The arithmetic.

test('the example in the guide comes out as the guide says', () => {
  const [grounds, insurance] = EXAMPLE.groups;
  assert.deepEqual(splitCost(grounds, EXAMPLE.homes, 12_000_00), { each: [1_400_00, 900_00], left: 0 });
  assert.deepEqual(splitCost(insurance, EXAMPLE.homes, 9_000_00), { each: [1_000_00, 750_00], left: 0 });
  const dues = duesFor(EXAMPLE, COSTS(), 'month');
  assert.deepEqual([dues.each, dues.needed, dues.collected, dues.left], [[200_00, 137_50], 21_000_00, 21_000_00, 0]);
  assert.deepEqual(duesFor(EXAMPLE, COSTS(), 'quarter').each, [600_00, 412_50]);
  assert.deepEqual(duesFor(EXAMPLE, COSTS(), 'year').each, [2_400_00, 1_650_00]);
  assert.deepEqual(adds(grounds, EXAMPLE.homes, 1_000_00, 'month'), [9_72, 6_25]);
  const guide = readFileSync(new URL('../docs/dues.md', import.meta.url), 'utf8');
  for (const said of ['$1,400', '$900', '$1,000', '$750', '$200.00', '$137.50', '$9.72', '$6.25']) assert.ok(guide.includes(said), said);
});

test('every dollar of a cost is paid by someone or counted as left, whatever the rules are', () => {
  // The same numbers every run.
  let seed = 7;
  const pick = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
  for (let i = 0; i < 400; i++) {
    const homes = Array.from({ length: 1 + pick(10) }, (_, k) => kind(k + 1, `Kind ${k + 1}`, 1 + pick(60), { feet: 600 + pick(3000), part: 1 + pick(3_000_000) }));
    const shares = Object.fromEntries(homes.filter(() => pick(4)).map((h) => [h.id, { pays: 1 + pick(10_000), ...(pick(2) ? { covers: true as const } : {}) }]));
    const g = group(1, shares, { split: (['each', 'feet', 'share'] as const)[pick(3)] });
    const cents = pick(90_000_00);
    const { each, left } = splitCost(g, homes, cents);
    const paid = each.reduce((s, c, k) => s + c * homes[k].homes, 0);
    assert.ok(Math.abs(paid + left - cents) < 0.01, JSON.stringify({ g, homes, cents }));
    if (Object.values(shares).some((s) => s.covers)) assert.equal(left, 0, 'homes that cover the difference leave nothing');
    const rules = { homes, groups: [g] };
    const dues = duesFor(rules, [line(1, cents / 100)], 'month');
    assert.ok(Math.abs(dues.collected + dues.left - cents) <= roundingOf(rules, 'month') + 0.01);
  }
});

test('homes that pay less leave the rest to the ones that cover it, or to nobody', () => {
  const homes = [kind(1, 'A', 2), kind(2, 'B', 2), kind(3, 'C', 1)];
  // A full share is $200. B pays half, and only A covers the $200 that leaves.
  assert.deepEqual(splitCost(group(1, { 1: COVERS, 2: { pays: 5000 }, 3: FULL }), homes, 1_000_00), { each: [300_00, 100_00, 200_00], left: 0 });
  assert.deepEqual(splitCost(group(1, { 1: FULL, 2: { pays: 5000 }, 3: FULL }), homes, 1_000_00), { each: [200_00, 100_00, 200_00], left: 200_00 });
  assert.deepEqual(splitCost(group(1, { 3: FULL }), homes, 1_000_00), { each: [0, 0, 1_000_00], left: 0 }, 'one kind alone');
  assert.deepEqual(splitCost(group(1, {}), homes, 1_000_00), { each: [0, 0, 0], left: 1_000_00 });
});

test('a share of ownership counts to a millionth of a percent, and a missing size stops the split', () => {
  const homes = [kind(1, 'One-bedroom', 40, { part: 684_900 }), kind(2, 'Two-bedroom', 60, { part: 1_210_067 })];
  const g = group(1, { 1: FULL, 2: FULL }, { split: 'share' });
  const all = 40 * 684_900 + 60 * 1_210_067;
  const { each } = splitCost(g, homes, 100_000_00);
  assert.ok(Math.abs(each[0] - (100_000_00 * 684_900) / all) < 1e-6);
  assert.ok(Math.abs(each[1] / each[0] - 1_210_067 / 684_900) < 1e-9);
  const bySize = { ...g, split: 'feet' as const };
  assert.deepEqual(unsized(bySize, homes).map((h) => h.name), ['One-bedroom', 'Two-bedroom']);
  assert.deepEqual(splitCost(bySize, homes, 1_000_00), { each: [0, 0], left: 1_000_00 });
  assert.deepEqual(unsized({ ...bySize, shares: {} }, homes), [], 'homes that pay nothing need no size');
});

test('money that comes in lowers the dues, and a line in no group has nobody to pay it', () => {
  const lines = [...COSTS(), line(2, 900, { flow: 'income' }), line(null, 500), line(99, 100), line(1, null)];
  const dues = duesFor(EXAMPLE, lines, 'month');
  assert.deepEqual([dues.needed, dues.left], [20_700_00, 600_00]);
  assert.deepEqual(dues.each, [200_00 - Math.round(100_00 / 12), 137_50 - 75_00 / 12]);
  assert.deepEqual(dues.groups.map((g) => [g.group?.name ?? null, g.cents]), [['Grounds', 12_000_00], ['Insurance', 8_100_00], [null, 600_00]]);
});

test('the year before comes from what was written down, or from its own budget', () => {
  const lines = [line(1, 12_000, { was_cents: 6_000_00 }), line(2, 9_000, { was_cents: 9_000_00 })];
  assert.deepEqual(duesBefore(EXAMPLE, lines, 'month', {}), [141_67, 100_00]);
  assert.deepEqual(duesBefore(EXAMPLE, lines, 'month', { 2: 99_00 }), [141_67, 99_00]);
  assert.deepEqual(duesBefore(EXAMPLE, COSTS(), 'month', {}), [null, null]);
});

test('the years ahead raise each line by its own percent', () => {
  const [grounds, insurance] = COSTS();
  const years = yearsAhead(EXAMPLE, [grounds, insurance], 'month', (l) => (l === insurance ? 1000 : 0));
  assert.equal(years.length, 5);
  assert.deepEqual(years[0], [200_00, 137_50]);
  assert.deepEqual(years[2], duesFor(EXAMPLE, [grounds, { ...insurance, cents: 10_890_00 }], 'month').each);
});

test('changes and rules are said in words', () => {
  assert.equal(changeWords(110_00, 100_00, 2026), 'Up $10.00 from $100.00 (10.0%)');
  assert.equal(changeWords(95_00, 100_00, 2026), 'Down $5.00 from $100.00 (5.0%)');
  assert.equal(changeWords(100_00, 100_00, 2026), 'The same as 2026');
  assert.equal(changeWords(100_00, 0, 2026), 'Up $100.00 from $0.00');
  assert.equal(changeWords(100_00, null, 2026), '');
  assert.equal(whoWords(EXAMPLE.groups[0], EXAMPLE), 'All 10 homes, equal shares. Flat pays 75% of a share.');
  assert.equal(whoWords(group(3, { 2: FULL }, { split: 'feet' }), EXAMPLE), 'Flat, 4 homes, by square feet.');
  assert.deepEqual(byHeading([line(1, 10, { heading: 'Grounds' }), line(1, 30, { heading: 'grounds' }), line(1, 25, { name: 'Alarm' }), line(1, 5, { flow: 'income' })]).map((x) => [x.name, x.cents]), [['Grounds', 40_00], ['Alarm', 25_00], ['Other income', -5_00]]);
});

// The checks.

const check = (more: Partial<ToCheck> = {}) => {
  const p = more.plan ?? plan();
  const rules = more.rules ?? EXAMPLE;
  const lines = more.lines ?? COSTS();
  return checksOf({ plan: p, rules, lines, dues: duesFor(rules, lines, p.every), written: {}, report: undefined, budget: null, funds: [], work: [], ...more });
};
const wrong = (more: Partial<ToCheck> = {}) => check(more).filter((c) => !c.ok).map((c) => `${c.title} ${c.text}`).join(' | ');

test('a plan that pays for itself passes, and rounding is named', () => {
  assert.deepEqual(check().map((c) => [c.ok, c.title]), [[true, 'Dues match the costs.'], [true, 'Every cost has someone paying it.']]);
  const rounded = check({ lines: [line(1, 12_000)] })[0];
  assert.deepEqual([rounded.ok, rounded.text], [true, 'Dues bring in $12,000.24 a year. The costs come to $12,000.00. The $0.24 is rounding.']);
  assert.match(check({ lines: [...COSTS(), line(1, 100, { flow: 'income' })] })[0].text, /After what else comes in, the costs come to \$20,900\.00/);
});

test('the checks say what has nobody to pay it', () => {
  assert.match(wrong({ lines: [...COSTS(), line(null, 500, { name: 'Alarm' })] }), /^Dues don't cover \$500\.00\. .* Nobody pays for Alarm yet\. Choose who does\./);
  assert.match(wrong({ lines: [...COSTS(), line(null, 500, { name: 'Alarm' }), line(null, 1, { name: 'Phone' })] }), /2 lines have nobody to pay them\. Choose who pays for Alarm and Phone\./);
  assert.match(wrong({ lines: [...COSTS(), line(1, null, { name: 'Trees' })] }), /Trees has no amount yet\. It counts as \$0/);
  const smaller = { ...EXAMPLE, groups: [group(1, { 1: FULL, 2: { pays: 7500 } }, { name: 'Grounds' }), EXAMPLE.groups[1]] };
  assert.match(wrong({ rules: smaller }), /Dues don't cover \$1,200\.00\..*Nobody pays all of Grounds\./);
  const noSize = { ...EXAMPLE, homes: [EXAMPLE.homes[0], { ...EXAMPLE.homes[1], feet: null }] };
  assert.match(wrong({ rules: noSize }), /Insurance can't be split yet\. It goes by square feet, and nobody has written that down for Flat\./);
  assert.match(wrong({ rules: { homes: EXAMPLE.homes, groups: [group(1, { 1: FULL })] }, lines: [line(1, 100)] }), /Flat would pay nothing\./);
});

test('the rules are held against what homes really paid', () => {
  const lines = [line(1, 12_000, { was_cents: 12_000_00 }), line(2, 9_000, { was_cents: 9_000_00 })];
  assert.ok(check({ lines, written: { 1: 200_00, 2: 137_50 } }).some((c) => c.ok && c.title === 'The rules give the 2026 dues.'));
  assert.ok(check({ lines, written: { 1: 200_01 } }).some((c) => c.ok && c.title === 'The rules give the 2026 dues.'), 'a cent off is rounding');
  assert.match(wrong({ lines, written: { 1: 200_00, 2: 150_00 } }), /The rules don't give the 2026 dues\. .* \$137\.50 for Flat, not \$150\.00\./);
  assert.equal(check({ lines }).length, 2, 'with nothing written down there is nothing to hold them against');
  // $166.67 a month is $500.01 a quarter, and the rules say $500.00.
  const odd = [line(1, 0, { was_cents: 12_000_00 })];
  const flat: Rules = { homes: [kind(1, 'Flat', 6)], groups: [group(1, { 1: FULL })] };
  const quarterly = (paid: number) => check({ plan: plan({ every: 'quarter' }), rules: flat, lines: odd, written: { 1: paid } }).find((c) => /2026 dues/.test(c.title))!.ok;
  assert.deepEqual([quarterly(500_01), quarterly(500_03)], [true, false]);
});

test('a reserve that runs short says what would be enough, and what that adds for each home', () => {
  const rates = { rise_bp: '0', interest_bp: '0', inflation_bp: '0' };
  const funds = [{ id: 1, ...SAVED, ...row('fund', { name: 'Buildings', accounts: '1100', yearly_cents: '1,000', ...rates }) } as unknown as Fund];
  const work = [{ id: 1, fund_id: 1, ...SAVED, ...row('work', { name: 'Roofs', cost_cents: '100,000', cost_year: '2026', next_year: '2030' }) } as unknown as Work];
  const own = (cents: number) => [...COSTS(), line(1, cents, { fund_id: 1 })];
  const data = report('2026-10');
  const short = check({ lines: own(1_200), report: data, funds, work }).find((c) => /Buildings/.test(c.title))!;
  assert.equal(short.title, 'The Buildings reserve runs short in 2030.');
  assert.match(short.text, /^This plan puts in \$1,200 a year\. Putting in about \$[\d,]+ would be enough\. That adds \$[\d.]+ for Rowhome and \$[\d.]+ for Flat a month\.$/);
  const enough = (short.to as { yearly: number }).yearly;
  assert.ok(enough > 1_200_00);
  assert.match(check({ lines: own(enough / 100), report: data, funds, work }).find((c) => /Buildings/.test(c.title))!.title, /lasts through/);
  // Work that can't be counted yet doesn't let a fund pass.
  const paint = { id: 2, fund_id: 1, ...SAVED, ...row('work', { name: 'Paint', next_year: '2031' }) } as unknown as Work;
  assert.match(wrong({ lines: own(enough / 100), report: data, funds, work: [...work, paint] }), /^The Buildings reserve can't be checked in full yet\. .* it lasts through 2056\. Not counted, because the price or the year isn't known: Paint\.$/);
  assert.match(wrong({ lines: own(1_200), report: data, funds, work: [...work, paint] }), /runs short in 2030\. .* a month\. Not counted, .*: Paint\.$/);
  assert.match(wrong({ lines: own(1_200), report: data, funds }), /can't be checked in full yet\. .* No work is listed yet/);
  assert.match(wrong({ lines: own(1_200), report: data, funds: [{ ...funds[0], inflation_bp: null }], work }), /Nobody has written down how fast prices rise, so it counts as 0%\./);
  // A big job right after the last year is named, and a balance nobody knows isn't passed over.
  const siding = { ...work[0], id: 3, name: 'Siding', next_year: 2058 };
  const lasts = check({ lines: own(enough / 100), report: data, funds, work: [...work, siding] }).find((c) => /Buildings/.test(c.title))!;
  assert.deepEqual([lasts.ok, lasts.title], [true, 'The Buildings reserve lasts through 2056.']);
  assert.match(lasts.text, /Not counted, because it comes after 2056: Siding \(2058, \$100,000 at 2026 prices\)\./);
  assert.match(wrong({ lines: own(1_200), report: data, funds: [{ ...funds[0], accounts: null }], work }), /^The Buildings reserve can't be checked yet\. Its balance isn't known\. No account is written down for it\.$/);
  assert.match(wrong({ lines: own(1_200), report: data, funds: [{ ...funds[0], accounts: '1999' }], work }), /The latest report has no account 1999\.$/);
  // A plan can take more out of a fund than it puts in.
  const out = [...COSTS(), line(1, 4_000, { fund_id: 1, flow: 'income' })];
  assert.match(wrong({ lines: out, report: data, funds, work }), /This plan takes out \$4,000 a year\. Putting in about/);
  assert.match(wrong({ report: data, funds, work }), /Nothing here goes into the Buildings reserve\. Its own page counts on \$1,000 a year\./);
  assert.ok(!check({ plan: plan({ year: 2024 }), report: data, funds, work }).some((c) => /Buildings/.test(c.title)), 'a plan for a year gone by');
});

test("what a fund's own page counts on goes in until the plan's year, from the year it says", () => {
  const roofs = [{ id: 1, fund_id: 1, ...SAVED, ...row('work', { name: 'Roofs', cost_cents: '100,000', cost_year: '2026', next_year: '2032' }) } as unknown as Work];
  const enough = (fields: Record<string, string>) => {
    const funds = [{ id: 1, ...SAVED, ...row('fund', { name: 'Buildings', accounts: '1100', ...fields }) } as unknown as Fund];
    const to = check({ plan: plan({ year: 2030 }), lines: [line(1, 100, { fund_id: 1 })], report: report('2026-10'), funds, work: roofs }).find((c) => /Buildings/.test(c.title))!.to as { yearly: number; from: number };
    assert.equal(to.from, 2030);
    return to.yearly;
  };
  // Three payments are left by 2032, so each $3,000 that goes in before the plan's year takes $1,000 off.
  const [never, late, sooner, rising] = [enough({}), enough({ yearly_cents: '6,000', yearly_from: '2029' }), enough({ yearly_cents: '6,000', yearly_from: '2028' }), enough({ yearly_cents: '6,000', yearly_from: '2028', rise_bp: '50' })];
  assert.deepEqual([never - late, never - sooner], [2_000_00, 4_000_00]);
  assert.ok(rising < sooner, 'the saved rise counts before the plan too');
  assert.equal(enough({ yearly_cents: '6,000', yearly_from: '2031' }), never, 'an amount that was to start later never does');
});

test("a line of the manager's report that no cost names is pointed out", () => {
  const budget = budgetYear([report('2026-10')], []);
  const named = budget.spending.flatMap((g) => g.rows);
  const interest = budget.income.flatMap((g) => g.rows).find((r) => /interest/i.test(r.line.name))!;
  const codes = [...named, interest].map((r) => r.line.code!);
  const but = (left: string[]) => check({ budget, lines: [line(1, 12_000, { accounts: codes.filter((c) => !left.includes(c)).join(', ') })] }).filter((c) => /report/.test(c.text));
  assert.deepEqual(but([]).map((c) => c.title), ["Nothing in the manager's report was left out."]);
  const [missing] = but([codes[0]]);
  assert.equal(missing.title, `${named[0].line.name} isn't in this plan.`);
  assert.deepEqual(missing.to, { add: codes[0] });
  assert.equal(but(codes.slice(0, 6)).length, 3, 'a long list comes together in one');
  // Income that the budget counts on lowers the dues, so it's asked about too. The dues themselves aren't.
  const [income] = but([interest.line.code!]);
  assert.equal(income.title, `${interest.line.name} isn't in this plan.`);
  assert.match(income.text, /\$480 budgeted to come in for 2026, which would lower the dues\.$/);
  // Money moved to the reserves is shown as a minus. A cost that goes to a fund answers for it.
  const moved = { ...named[0], line: { ...named[0].line, name: 'Transfer to Reserves', code: '3900' }, spent: -5_000_00, annual: -6_000_00 };
  const accounts = codes.join(', ');
  const said = (lines: Line[]) => check({ budget: { ...budget, transfers: [moved] }, lines }).filter((c) => /report/.test(c.text));
  assert.match(said([line(1, 12_000, { accounts })]).map((c) => `${c.title} ${c.text}`).join(), /^Transfer to Reserves isn't in this plan\. .* \$5,000 moved in 2026 and \$6,000 budgeted\.$/);
  assert.deepEqual(said([line(1, 12_000, { accounts }), line(1, 6_000, { fund_id: 1 })]).map((c) => c.ok), [true]);
  assert.deepEqual(check({ plan: plan({ year: 2030 }), budget }).length, 2, 'a report from years before says nothing about a plan');
});

// Forms.

test('the forms for kinds of homes and groups read what people type', () => {
  const homes = (fields: Record<string, string>) => readMoney('homes', (k) => fields[k]);
  assert.deepEqual(homes({ name: 'Flat', homes: '1,200', feet: '950', part: '0.6849%' }).row, { name: 'Flat', homes: 1200, feet: 950, part: 684_900, note: null });
  assert.equal(homes({ name: 'Flat', homes: '1', part: '.000001' }).row!.part, 1);
  for (const [fields, says] of [
    [{ name: 'Flat' }, /how many/i], [{ homes: '4' }, /Name the kind/], [{ name: 'Flat', homes: '0' }, /whole number/], [{ name: 'Flat', homes: '2.5' }, /whole number/],
    [{ name: 'Flat', homes: '4', part: '101' }, /0\.6849%/], [{ name: 'Flat', homes: '4', part: '0' }, /0\.6849%/],
  ] as const) assert.match(homes(fields as Record<string, string>).problems.join(' '), says);

  const choices = { shares: { 1: 'Rowhome', 2: 'Flat' } };
  const shares = (value: object) => readMoney('group', (k) => ({ name: 'Grounds', split: 'each', shares: JSON.stringify(value) })[k], choices);
  assert.equal(shares({ 1: { pays: '', covers: true }, 2: { pays: '75%' }, 9: { pays: '50' } }).row!.shares, JSON.stringify({ 1: COVERS, 2: { pays: 7500 } }), 'empty is a full share, and a kind that is gone is left out');
  assert.match(shares({}).problems.join(' '), /Tick at least one kind of home/);
  assert.match(shares({ 1: { pays: '100' }, 2: { pays: '75' } }).problems.join(' '), /Tick who covers the difference/);
  for (const pays of ['0', '101', 'half']) assert.match(shares({ 1: { pays, covers: true } }).problems.join(' '), /over 0 and up to 100/);
});

// Starting a year.

test("a plan starts from the manager's budget, without the dues themselves", () => {
  const budget = budgetYear([report('2026-10')], []);
  const fund = { id: 5, ...SAVED, ...row('fund', { name: 'Buildings', yearly_cents: '4,000' }) } as unknown as Fund;
  const start = planFromBudget(budget, 2027, [fund], EXAMPLE);
  assert.ok(start.lines.length > 5);
  assert.ok(!start.lines.some((l) => /assessment/i.test(l.name)), 'dues are the answer, not a line');
  assert.ok(start.lines.every((l) => l.group_id === null && l.cents === l.was_cents));
  assert.deepEqual(start.lines.filter((l) => l.fund_id).map((l) => [l.name, l.cents, l.heading, l.fund_id]), [['Into the Buildings reserve', 4_000_00, 'Reserves', 5]]);
  assert.ok(start.lines.some((l) => l.flow === 'income'), 'interest comes in');
  const alone = planFromBudget(budget, 2029, [], { homes: EXAMPLE.homes, groups: [EXAMPLE.groups[0]] });
  assert.ok(alone.lines.every((l) => l.group_id === 1), 'with one group there is nothing to choose');
  assert.ok(alone.lines.every((l) => l.was_cents === null), 'the year before 2029 is not in a 2026 report');
});

/** The example as a community would type it, with a plan for next year that has its two costs. */
async function example(env: Env): Promise<number> {
  assert.deepEqual(goes(await post(env, '/rules/homes/new', { name: 'Rowhome', homes: '6', feet: '2,000' })), [303, '/rules']);
  await post(env, '/rules/homes/new', { name: 'Flat', homes: '4', feet: '1500' });
  assert.deepEqual(goes(await post(env, '/rules/groups/new', { name: 'Grounds', split: 'each', 'pays-1': 'yes', 'part-1': '100%', 'covers-1': 'yes', 'pays-2': 'yes', 'part-2': '75', source: 'Declaration 5.1' })), [303, '/rules']);
  await post(env, '/rules/groups/new', { name: 'Insurance', split: 'feet', 'pays-1': 'yes', 'pays-2': 'yes' });
  const [status, to] = goes(await post(env, '/new', { year: '2027', from: 'nothing' }));
  assert.deepEqual([status, to], [303, '/1/costs']);
  await post(env, '/1/costs/new', { name: 'Mowing', flow: 'cost', group_id: '1', cents: '12,000', was_cents: '11,000' });
  assert.deepEqual(goes(await post(env, '/1/costs/new', { name: 'Insurance', flow: 'cost', group_id: '2', cents: '9000', was_cents: '9000' })), [303, '/1']);
  return 1;
}

test('a community sets up its own rules and sees what each home would pay', async () => {
  const env = envWithDb();
  const first = await text(env, '');
  assert.match(first, /<h1>Dues<\/h1>[\s\S]*1\. Your kinds of homes[\s\S]*Add a kind of home<\/a>/);
  assert.doesNotMatch(first, />Add a group</, 'one step at a time');
  assert.deepEqual(goes(await get(env, '/rules/groups/new')), [303, '/rules'], 'there is nobody to pick yet');
  assert.deepEqual(goes(await get(env, '/new')), [303, '']);
  await example(env);
  const body = await text(env, '');
  assert.match(body, /<h1[^>]*>2027 dues<\/h1>/);
  assert.match(body, /Rowhome<\/h3><strong class="big">\$200\.00<\/strong><p>6 homes\. Up \$9\.72 from \$190\.28 \(5\.1%\)/);
  assert.match(body, /Flat<\/h3><strong class="big">\$137\.50<\/strong>/);
  assert.match(body, /Dues match the costs\./);
  const rules = await text(env, '/rules');
  assert.match(rules, /10 homes in all/);
  assert.match(rules, /75% of a share/);
  assert.match(await text(env, '/rules/groups/1'), /this group costs \$12,000 for the year\. That comes to \$116\.67 for Rowhome and \$75\.00 for Flat a month\.<\/p><p>Flat pays less than a full share, which leaves \$1,200 a year\. Rowhome covers it\./);
  const owners = await text(env, '/1/owners');
  assert.match(owners, /Draft, not adopted/);
  assert.match(owners, /<strong>Grounds:<\/strong> All 10 homes, equal shares\. Flat pays 75% of a share\. See Declaration 5\.1\.</);
  assert.match(owners, /Dues have to cover<\/th><td class="amount">\$21,000/);
  const csv = await get(env, '/1.csv');
  assert.match(csv.headers.get('content-disposition')!, /dues-2027\.csv/);
  const cells = parseCsv(await csv.text());
  assert.deepEqual(cells.find((r) => r[0] === 'Flat'), ['Flat', '4', '131.25', '137.5']);
  assert.deepEqual(cells.find((r) => r[1] === 'Mowing')!.slice(4), ['11000', '12000', '116.67', '75']);
});

test('what someone types is shown as text and not as part of the page', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  const bad = '<b onclick=x>Big</b> & "co"';
  await addMoney(db, 'homes', row('homes', { name: bad, homes: '1', feet: '1000' }), staff);
  await post(env, '/rules/groups/new', { name: bad, split: 'each', 'pays-3': 'yes', source: bad, note: bad });
  const made = (await listMoney(db, 'group')).find((g) => g.name === bad)!;
  await post(env, '/1/costs/new', { name: bad, flow: 'cost', group_id: String(made.id), cents: '10', heading: bad, note: bad });
  for (const path of ['', '/rules', '/rules/homes/3', `/rules/groups/${made.id}`, '/rules/groups/new', '/1/costs', '/1/costs/3', '/1/owners', '/1/costs/new']) assert.doesNotMatch(await text(env, path), /<b onclick/, path);
});

test('many costs are saved at once, or none of them', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  const fields = (more: Record<string, string> = {}) => ({ 'a-1': '$12,000', 'g-1': '1', 'r-1': '1', 'a-2': '9,000', 'g-2': '2', 'r-2': '1', ...more });
  const form = await text(env, '/1/costs');
  assert.match(form, /name="a-1" [^>]*value="\$12,000"/);
  assert.match(form, /2026 budget: \$11,000/);
  // Only what was changed is saved.
  assert.deepEqual(goes(await post(env, '/1/costs', fields({ 'a-1': '13,000' }))), [303, '/1?saved=1']);
  let [mowing, insurance] = await linesOf(db, 1);
  assert.deepEqual([mowing.cents, mowing.revision, insurance.revision], [13_000_00, 2, 1]);
  assert.deepEqual((await changesFor(db, 'line', '1')).filter((c) => c.what === 'changed').map((c) => [c.field, c.old, c.new]), [['cents', '$12,000', '$13,000']]);
  // Someone who had the old page open can't put the old number back, and nothing else of theirs is saved.
  const late = await post(env, '/1/costs', fields({ 'a-1': '14,000', 'a-2': '9,500' }));
  assert.equal(late.status, 409);
  assert.match(await late.text(), /name="a-1" [^>]*value="14,000"[\s\S]*name="a-2" [^>]*value="9,500"/, 'what they typed is still there');
  [mowing, insurance] = await linesOf(db, 1);
  assert.deepEqual([mowing.cents, insurance.cents], [13_000_00, 9_000_00]);
  // Leaving a box as it was is no change, even on an old page.
  assert.equal((await post(env, '/1/costs', fields({ 'a-1': '$13,000', 'a-2': '', 'g-2': '' }))).status, 303);
  [, insurance] = await linesOf(db, 1);
  assert.deepEqual([insurance.cents, insurance.group_id], [null, null]);
  const odd = await post(env, '/1/costs', { 'a-2': 'lots', 'g-2': '2', 'r-2': '2' });
  assert.equal(odd.status, 422);
  assert.match(await odd.text(), /Write Insurance as an amount/);
  // A cost that someone archived in the meantime isn't dropped without a word.
  const now1 = { 'a-1': '$13,000', 'r-1': '2', 'r-2': '2', 'g-2': '' };
  assert.equal((await post(env, '/1/costs/2', { 'form-action': 'archive' })).status, 303);
  const gone = await post(env, '/1/costs', fields({ ...now1, 'a-1': '15,000', 'a-2': '9,900' }));
  assert.equal(gone.status, 409);
  const page = await gone.text();
  assert.match(page, /Insurance \(you typed 9,900\) was archived while you had this open, so nothing was saved\.[\s\S]*name="a-1" [^>]*value="15,000"/);
  assert.doesNotMatch(page, /name="a-2"/);
  assert.equal((await linesOf(db, 1))[0].cents, 13_000_00);
  assert.equal((await post(env, '/1/costs', fields({ ...now1, 'a-1': '15,000', 'a-2': '' }))).status, 303, 'one that was left alone stops nothing');
  assert.equal((await linesOf(db, 1))[0].cents, 15_000_00);
  await post(env, '/1/costs/2', { 'form-action': 'restore' });
  // The same guard holds when the two saves reach the database together.
  const [line1] = await linesOf(db, 1);
  const change = { line: line1, seen: line1.revision, cents: 1_00, group_id: 1 };
  assert.deepEqual([await saveCosts(db, [change], () => 'Grounds', staff), await saveCosts(db, [{ ...change, cents: 2_00 }], () => 'Grounds', staff)], [true, false]);
  const recent = await recentChanges(db, pack, '2000-01-01');
  assert.ok(recent.some((r) => /2027 dues plan: 2 costs were changed/.test(r)), recent.join('\n'));
});

/** What the vote's form on a plan's page says it was drawn from. */
const seenBy = async (env: Env, id = 1) => /value="adopt"><input type="hidden" name="form-seen" value="([^"]+)"/.exec(await text(env, `/${id}`))![1];

test('the board votes on the dues it saw, so a cost or a rule that changed since stops it', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  const vote = (seen: string) => post(env, '/1', { 'form-action': 'adopt', 'form-seen': seen, adopted_on: now });
  const flat = { name: 'Flat', homes: '4', feet: '1500', 'form-action': 'save' };
  const group = { split: 'each', 'pays-1': 'yes', 'covers-1': 'yes', 'pays-2': 'yes', 'part-2': '75', 'form-action': 'save' };
  const changes: Array<[string, () => Promise<Response>]> = [
    ['a cost', () => post(env, '/1/costs/1', { 'form-action': 'save', 'form-seen': '1', name: 'Mowing', flow: 'cost', group_id: '1', cents: '13,000' })],
    ['a new cost', () => post(env, '/1/costs/new', { name: 'Trees', flow: 'cost', group_id: '1', cents: '600' })],
    ['a cost taken off', () => post(env, '/1/costs/3', { 'form-action': 'archive' })],
    ['how many homes', () => post(env, '/rules/homes/2', { ...flat, 'form-seen': '1', homes: '5' })],
    ['who pays', () => post(env, '/rules/groups/1', { ...group, 'form-seen': '1', name: 'Grounds', 'part-2': '50' })],
    ['a new kind of home', () => post(env, '/rules/homes/new', { name: 'Loft', homes: '1', feet: '900' })],
    ['the plan itself', () => post(env, '/1', { 'form-action': 'save', 'form-seen': '1', every: 'quarter' })],
  ];
  for (const [what, change] of changes) {
    const seen = await seenBy(env);
    assert.equal((await change()).status, 303, what);
    const late = await vote(seen);
    assert.equal(late.status, 409, what);
    const body = await late.text();
    assert.match(body, /so the vote isn(?:'|&#39;)t written down yet[\s\S]*What each home would pay/, 'said above the dues to check');
    assert.ok(body.includes(`name="form-seen" value="${await seenBy(env)}"`), 'the page that comes back can be voted on');
  }
  // The same holds when the change lands between reading the page and writing the vote down.
  const [was, from, rules] = [(await getMoney(db, 'plan', 1))!, await workedFrom(db, 1), await rulesOf(db)];
  await post(env, '/1/costs/2', { 'form-action': 'save', 'form-seen': '1', name: 'Insurance', flow: 'cost', group_id: '2', cents: '9,900' });
  assert.equal(await settlePlan(db, was, { day: now, from }, rules, staff), false);
  assert.equal((await changesFor(db, 'plan', '1')).filter((c) => c.field === 'adopted_on').length, 0);
  // A change to another plan's costs is nothing to this vote.
  const seen = await seenBy(env);
  await post(env, '/new', { year: '2028', from: '1' });
  assert.deepEqual(goes(await vote(seen)), [303, '/1?saved=1']);
});

test('a cost can only change while its plan is a draft, even when the vote comes in between', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  const [mowing] = await linesOf(db, 1);
  const was = (await getMoney(db, 'plan', 1))!;
  const values = row('line', { name: 'Mowing', flow: 'cost', cents: '1' });
  const tries = async () => [await updateMoney(db, 'line', mowing, values, staff), await archiveMoney(db, 'line', 1, true, staff), await addCost(db, 1, values, staff)];
  const told = async () => (await db.prepare("SELECT COUNT(*) AS n FROM board_changes WHERE kind = 'line'").first<{ n: number }>())!.n;
  const before = await told();
  assert.equal(await settlePlan(db, was, { day: now, from: await workedFrom(db, 1) }, await rulesOf(db), staff), true);
  assert.deepEqual(await tries(), [false, false, null]);
  assert.equal(await settlePlan(db, (await getMoney(db, 'plan', 1))!, null, await rulesOf(db), staff), true);
  assert.equal(await archiveMoney(db, 'plan', 1, true, staff), true);
  assert.deepEqual(await tries(), [false, false, null], 'nor in an archived one');
  assert.deepEqual([await linesOf(db, 1), await told()], [[mowing, (await linesOf(db, 1))[1]], before], 'and the history says nothing happened');
  // What someone typed for a new cost comes back with the reason.
  const late = await post(env, '/1/costs/new', { name: 'Trees', flow: 'cost', group_id: '1', cents: '600' });
  assert.equal(late.status, 409);
  assert.match(await late.text(), /This plan is archived\.[\s\S]*value="Trees"/);
  for (const step of ['adopt', 'reopen', 'save', '']) assert.equal((await post(env, '/1', { 'form-action': step, 'form-seen': '4', every: 'year', adopted_on: now })).status, 409, step);
  await archiveMoney(db, 'plan', 1, false, staff);
  assert.equal(await addCost(db, 1, values, staff), 3);
  assert.deepEqual((await changesFor(db, 'line', '3')).map((c) => c.what), ['added']);
});

test('an adopted plan keeps its numbers and its rules until it is a draft again', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  const seen = await seenBy(env);
  const vote = (fields: Record<string, string>) => post(env, '/1', { 'form-action': 'adopt', 'form-seen': seen, adopted_on: now, ...fields });
  assert.equal((await vote({ adopted_on: '2999-01-01' })).status, 422);
  assert.equal((await vote({ adopted_on: '' })).status, 422);
  assert.equal((await vote({ 'form-seen': '9' })).status, 409);
  assert.deepEqual(goes(await vote({})), [303, '/1?saved=1']);
  assert.equal((await vote({ 'form-seen': '2' })).status, 409, 'once');
  // A change to the rules moves drafts, and not what the board voted on.
  const flat = { name: 'Flat', homes: '8', feet: '1500', 'form-action': 'save', 'form-seen': '1' };
  assert.equal((await post(env, '/rules/homes/2', flat)).status, 303);
  assert.equal((await post(env, '/rules/groups/1', { 'form-action': 'save', 'form-seen': '1', name: 'Grounds', split: 'each', 'pays-1': 'yes', 'pays-2': 'yes', source: 'Declaration 5.2' })).status, 303);
  const body = await text(env, '/1');
  assert.match(body, /Adopted<\/span>[\s\S]*Flat<\/h3><strong class="big">\$137\.50<\/strong><p>4 homes/);
  assert.doesNotMatch(body, />Change the costs</);
  assert.match(await text(env, '/1/owners'), /badge done">Adopted [\s\S]*Flat pays 75% of a share\. See Declaration 5\.1\.</, 'the rule and where it came from, as they were that day');
  assert.deepEqual(goes(await get(env, '/1/costs')), [303, '/1']);
  const late = await post(env, '/1/costs', { 'a-1': '1', 'g-1': '1', 'r-1': '1' });
  assert.equal(late.status, 409);
  assert.match(await late.text(), /Please fix this:[\s\S]*The board adopted this plan, so its numbers stay as they are\.[\s\S]*What each home pays/);
  assert.equal((await post(env, '/1/costs/1', { 'form-action': 'save', 'form-seen': '1', name: 'Mowing', flow: 'cost', cents: '1' })).status, 409);
  assert.equal((await post(env, '/1/costs/1', { 'form-action': 'archive' })).status, 409);
  for (const step of ['save', '', 'other']) assert.equal((await post(env, '/1', { 'form-action': step, 'form-seen': '2', every: 'year' })).status, 409, step);
  const [mowing] = await linesOf(db, 1);
  assert.deepEqual([mowing.cents, mowing.revision], [12_000_00, 1]);
  assert.equal(await saveCosts(db, [{ line: mowing, seen: 1, cents: 1, group_id: 1 }], () => null, staff), false, 'not even past the page');
  // Next year starts from what homes pay now.
  assert.deepEqual(goes(await post(env, '/new', { year: '2028', from: '1' })), [303, '/2']);
  const next = (await getMoney(db, 'plan', 2))!;
  assert.deepEqual([next.year, next.adopted_on, next.kept, JSON.parse(next.before_dues!)], [2028, null, null, { 1: 200_00, 2: 137_50 }]);
  assert.deepEqual((await linesOf(db, 2)).map((l) => [l.name, l.cents, l.was_cents]), [['Mowing', 12_000_00, 12_000_00], ['Insurance', 9_000_00, 9_000_00]]);
  assert.match(await text(env, '/2'), /The rules don(?:'|&#39;)t give the 2027 dues/, 'the count changed since');
  // A second look at the same year keeps the year before.
  await post(env, '/new', { year: '2027', from: '1' });
  assert.deepEqual((await linesOf(db, 3)).map((l) => l.was_cents), [11_000_00, 9_000_00]);
  assert.deepEqual((await listPlans(db)).map((p) => p.id), [2, 3, 1]);
  assert.deepEqual(goes(await post(env, '/1', { 'form-action': 'reopen', 'form-seen': '2' })), [303, '/1?saved=1']);
  assert.match(await text(env, '/1'), /<p>8 homes/);
  assert.deepEqual((await changesFor(db, 'plan', '1')).map((c) => [c.what, c.field, c.new !== null]).slice(0, 3), [['changed', 'adopted_on', false], ['changed', 'adopted_on', true], ['added', null, false]]);
});

test('billing more or less often keeps the year before the same', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  await post(env, '/1', { 'form-action': 'adopt', 'form-seen': await seenBy(env), adopted_on: now });
  await post(env, '/new', { year: '2028', from: '1' });
  const before = async () => JSON.parse((await getMoney(db, 'plan', 2))!.before_dues!);
  const save = (fields: Record<string, string>) => post(env, '/2', { 'form-action': 'save', 'before-1': '$200', 'before-2': '$137.50', ...fields });
  assert.deepEqual(goes(await save({ 'form-seen': '1', every: 'quarter' })), [303, '/2?saved=1']);
  assert.deepEqual(await before(), { 1: 600_00, 2: 412_50 });
  const body = await text(env, '/2');
  assert.match(body, /\$600\.00<\/strong><p>6 homes\. The same as 2027[\s\S]*The rules give the 2027 dues\./);
  assert.equal((await save({ 'form-seen': '2', every: 'quarter', 'before-1': '$600', 'before-2': '' })).status, 303);
  assert.deepEqual(await before(), { 1: 600_00 }, 'an empty box is still empty');
  await save({ 'form-seen': '3', every: 'month', 'before-1': '$190', 'before-2': '' });
  assert.deepEqual(await before(), { 1: 190_00 }, 'a new amount is taken as it was typed');
  await save({ 'form-seen': '4', every: 'year', 'before-1': '', 'before-2': '' });
  assert.equal((await getMoney(db, 'plan', 2))!.before_dues, null);
});

test('a plan is set up, tried with other numbers, archived and brought back', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  const setup = { 'form-action': 'save', 'form-seen': '1', name: 'More for trees', every: 'quarter', rise_bp: '10', 'before-1': '550', 'before-2': '$400.50', note: 'First try.' };
  assert.deepEqual(goes(await post(env, '/1', setup)), [303, '/1?saved=1']);
  const saved = (await getMoney(db, 'plan', 1))!;
  assert.deepEqual([saved.year, saved.every, saved.rise_bp, JSON.parse(saved.before_dues!)], [2027, 'quarter', 1000, { 1: 550_00, 2: 400_50 }]);
  const body = await text(env, '');
  assert.match(body, /<h1[^>]*>2027 dues: More for trees<\/h1>/);
  assert.match(body, /\$600\.00<\/strong><p>6 homes\. Up \$50\.00 from \$550\.00/);
  assert.match(body, /<td class="amount">\$660\.00<\/td>/, 'the next year is up 10%');
  const tried = await text(env, '/1?up=0');
  assert.doesNotMatch(tried, /\$660\.00/);
  assert.match(tried, /Back to the saved numbers/);
  assert.match(await text(env, '/1?up=lots'), /as a percent, such as 3/);
  assert.equal((await getMoney(db, 'plan', 1))!.rise_bp, 1000, 'trying saves nothing');
  const late = await post(env, '/1', setup);
  assert.equal(late.status, 409);
  const odd = await post(env, '/1', { ...setup, 'form-seen': '2', 'before-1': 'some' });
  assert.equal(odd.status, 422);
  assert.match(await odd.text(), /Write what one Rowhome pays as an amount/);
  await post(env, '/1', { 'form-action': 'archive' });
  assert.match(await text(env, ''), /<h1>Dues<\/h1>[\s\S]*2027 dues: More for trees/, 'with no plan left, the start shows and lists it');
  assert.deepEqual(goes(await get(env, '/1/costs')), [303, '/1']);
  await post(env, '/1', { 'form-action': 'restore' });
  assert.equal((await listPlans(db)).length, 1);
});

test('the pages take what the manager and the contracts say when they are there', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  await addReport(db, { kind: 'financial', data: report('2026-10') }, null, staff);
  assert.match(await text(env, '/new'), /The 2026 budget[\s\S]*2027 dues/);
  assert.deepEqual(goes(await post(env, '/new', { year: '2027', from: 'report' })), [303, '/2/costs']);
  const lines = await linesOf(db, 2);
  const costs = await text(env, '/2/costs');
  assert.match(costs, /Nobody pays for these yet/);
  assert.match(costs, /2026 may end at \$/);
  // Everyone's costs are given to a group in one go.
  const fields = Object.fromEntries(lines.flatMap((l) => [[`a-${l.id}`, String(l.cents! / 100)], [`g-${l.id}`, '2'], [`r-${l.id}`, '1']]));
  assert.equal((await post(env, '/2/costs', fields)).status, 303);
  assert.match(await text(env, '/2'), /Every cost has someone paying it\.[\s\S]*Nothing in the manager(?:'|&#39;)s report was left out\./);
  // One of the report's lines goes missing, and the page offers to add it with its numbers filled in.
  const [first] = lines;
  await post(env, `/2/costs/${first.id}`, { 'form-action': 'archive' });
  const body = await text(env, '/2');
  assert.ok(body.includes(`/2/costs/new?add=${first.accounts}`), 'a link to add it');
  const form = await text(env, `/2/costs/new?add=${first.accounts}`);
  assert.ok(form.includes(`value="${first.name}"`));
  assert.match(form, new RegExp(`name="accounts"[^>]*value="${first.accounts}"`));
  const interest = lines.find((l) => l.flow === 'income')!;
  const income = await text(env, `/2/costs/new?add=${interest.accounts}`);
  assert.match(income, new RegExp(`value="${interest.name}"[\\s\\S]*<option value="income" selected>[\\s\\S]*name="was_cents"[^>]*value="\\$480"`), 'what comes in is not taken for a cost');
  for (const [fields, says] of [[{ year: '27', from: 'report' }, /Write the year/], [{ year: '2027', from: '77' }, /Choose what it starts from/]] as const) {
    const res = await post(env, '/new', fields);
    assert.equal(res.status, 422);
    assert.match(await res.text(), says);
  }
});

test('a group or kind of home that is archived leaves the drafts, and the checks say so', async () => {
  const env = envWithDb();
  await example(env);
  await post(env, '/rules/groups/2', { 'form-action': 'archive' });
  const body = await text(env, '');
  assert.match(body, /Dues don(?:'|&#39;)t cover \$9,000\.00\.[\s\S]*Nobody pays for Insurance yet\./);
  await post(env, '/rules/groups/2', { 'form-action': 'restore' });
  assert.match(await text(env, ''), /Every cost has someone paying it/);
  await post(env, '/rules/homes/1', { 'form-action': 'archive' });
  assert.match(await text(env, '/rules'), /4 homes in all[\s\S]*Rowhome/);
  assert.match(await text(env, ''), /Nobody pays all of Grounds/, 'the homes that covered the difference are gone');
});

test('a reader sees the dues and cannot change them', async () => {
  const env = envWithDb();
  await example(env);
  for (const path of ['', '/1', '/1/owners', '/1/costs/1', '/rules', '/rules/homes/1', '/rules/groups/1']) {
    assert.doesNotMatch(await text(env, path, viewer), /method="post" action="\/desk\/board\/money|Archive this|>(?:Add a|Change the costs|Start another)/, path);
  }
  assert.equal((await get(env, '/1.csv', viewer)).status, 200);
  assert.deepEqual(goes(await get(env, '/1/costs', viewer)), [303, '/1']);
  for (const path of ['/new', '/1', '/1/costs', '/1/costs/1', '/1/costs/new', '/rules/homes/1', '/rules/homes/new', '/rules/groups/1', '/rules/groups/new']) assert.equal((await post(env, path, { 'form-action': 'archive', name: 'x' }, viewer)).status, 403, path);
  const none = envWithDb();
  assert.doesNotMatch(await text(none, '', viewer), />Add a kind of home</);
});

test('an address that names nothing is not found, and a page with no form takes none', async () => {
  const env = envWithDb();
  await example(env);
  for (const path of ['/9', '/0', '/x', '/1/x', '/1/costs/9', '/1/costs/x', '/9/costs', '/9.csv', '/rules/x', '/rules/homes/9', '/rules/groups/x', '/rules/homes/']) assert.equal((await get(env, path)).status, 404, path);
  for (const path of ['', '/rules', '/1/owners', '/1.csv']) assert.equal((await post(env, path, {})).status, 405, path);
  // A cost belongs to one plan.
  await post(env, '/new', { year: '2028', from: 'nothing' });
  assert.equal((await get(env, '/2/costs/1')).status, 404);
  assert.notEqual((await get({ DB: env.DB, STAFF_EMAILS: staff }, '')).status, 200, 'only for people who are signed in');
});
