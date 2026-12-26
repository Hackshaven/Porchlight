import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleFinancials } from '../demo/reports.ts';
import { deedsIn } from '../scripts/sales.ts';
import { dueDate, today } from '../src/clocks.ts';
import type { Database } from '../src/db.ts';
import { deskHomeFor } from '../src/desk-home.ts';
import { readFinancials, type FinancialData } from '../src/financials.ts';
import { handle, type Env } from '../src/index.ts';
import { countyPages, feeOn, feeYears, fundCheck, listSales, saleFindings, type Sale } from '../src/property.ts';
import { sortPages, splitPages } from '../src/report-text.ts';
import { addReport, type FinancialReport } from '../src/reports.ts';
import { timeZoneOf } from '../src/requests.ts';
import { EVERYTHING, readAccess, type Access, type DeskUser } from '../src/roles.ts';
import type { Pack, PropertyPack } from '../src/types.ts';
import { propertyProblems, validatePack } from '../src/validate.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const property = pack.property!;
const fee = property.sales!.fee!;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const now = today(timeZoneOf(pack));
const day = (ago: number) => dueDate(now, -ago, 'calendar');
const PAGE = '/desk/board/money/sales';
const LANE = '4 Orchard Lane';

const site = (db = testDatabase()): Env & { DB: ReturnType<typeof testDatabase> } => ({ DB: db, STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff });
const get = (env: Env, path: string, as?: DeskUser, p = pack) => handle(new Request(origin + path), env, p, undefined, as);
const text = async (env: Env, path: string, as?: DeskUser, p = pack) => (await get(env, path, as, p)).text();
const post = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(origin + path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);
const role = (access: Partial<Access>): DeskUser => ({ who: 'x', canAct: true, access: readAccess('test', JSON.stringify(access)) });

const addSale = (db: Database, home: string, on: string, cents: number | null, paper = on) =>
  db.prepare("INSERT INTO property_sales (account, paper, day, deed, price_cents, added_at) VALUES (?, ?, ?, 'WD', ?, '2027-01-01T00:00:00Z')").bind(property.accounts[home], paper, on, cents).run();
const sale = (on: string, cents: number | null, more: Partial<Sale> = {}): Sale => ({ id: 1, home: LANE, account: 'X', day: on, paper: on, deed: 'WD', price_cents: cents, no_fee: 0, note: '', checked_on: null, checked_by: null, revision: 1, ...more });

// Links to the county's record.

test("the board's map links each home to the county's record of it, and nobody else's map does", async () => {
  assert.deepEqual(countyPages(property, LANE), [
    { name: 'Value', href: 'https://assessor.example.org/value?account=X0000104' },
    { name: 'Past sales', href: 'https://assessor.example.org/deeds?account=X0000104' },
  ]);
  assert.deepEqual(countyPages(property, 'toString'), []);
  assert.deepEqual(countyPages(undefined, LANE), []);
  const env = { ...site(), ASSETS: { fetch: async () => new Response('no', { status: 404 }) } } as unknown as Env;
  const manifest = JSON.parse(await text(env, '/desk/map/map.json')) as { county: Record<string, unknown> };
  assert.deepEqual(manifest.county[LANE], countyPages(property, LANE));
  assert.match(await text(env, '/desk/map/list'), /County record: <a href="https:\/\/assessor\.example\.org\/value\?account=X0000104" rel="noreferrer">Value<span class="sr"> of 4 Orchard Lane<\/span><\/a>/);
  for (const path of ['/map', '/map/list', '/map/map.json']) assert.doesNotMatch(await text(env, path), /assessor|X0000104|County record|"county"/, path);
  const without = { ...pack, property: undefined };
  assert.doesNotMatch(await text(env, '/desk/map/list', undefined, without), /county record/i);
});

test('the pack says what is wrong with property.json', () => {
  const homes = Object.keys(property.accounts);
  const problems = (change: (p: PropertyPack) => void) => {
    const p = structuredClone(property);
    change(p);
    return propertyProblems(p, homes).join('\n');
  };
  assert.equal(problems(() => {}), '');
  assert.match(problems((p) => (p.accounts['99 Nowhere Lane'] = 'X9')), /"99 Nowhere Lane" isn't an address on the map/);
  assert.match(problems((p) => (p.accounts[LANE] = "X' OR 1=1")), /needs an account number of letters, digits and dashes/);
  assert.match(problems((p) => (p.accounts[LANE] = p.accounts['6 Orchard Lane'])), /have the same account number/);
  assert.match(problems((p) => (p.pages![0].url = 'https://assessor.example.org/value')), /needs an https url with \{account\} in it once/);
  assert.match(problems((p) => (p.pages![0].url = 'javascript:alert({account})')), /needs an https url/);
  assert.match(problems((p) => (p.sales!.source = 'http://maps.example.org/x/1')), /must be the https address of one ArcGIS layer/);
  assert.match(problems((p) => (p.sales!.fields.deed = 'GRANTEE')), /looks like a column about people/);
  assert.match(problems((p) => (p.sales!.fields.price = 'OwnerName')), /looks like a column about people/);
  for (const column of ['NAME', 'FIRST_NAME', 'Surname', 'TAXPAYER']) assert.match(problems((p) => (p.sales!.fields.paper = column)), /looks like a column about people/, column);
  assert.match(problems((p) => Object.assign(p.accounts, { [LANE]: 104 })), /in quotes/, 'a bare number would never match what the database holds');
  assert.match(problems((p) => Object.assign(p.sales!.fields, { buyer: 'B' })), /"buyer" isn't used/);
  assert.match(problems((p) => (p.sales!.fee!.percent = 0)), /must be a share of the price/);
  assert.match(problems((p) => (p.sales!.from = '2025')), /must be a day/);
  assert.match(propertyProblems([] as unknown as PropertyPack).join(), /must be a group of settings/);
  assert.match(validatePack({ ...pack, board: { ...pack.board!, reports: undefined } }).join('\n'), /property\.sales shows with the money pages/);
});

// Reading the county's table.

test('a row becomes a deed with its day and price, and one listed twice counts once', () => {
  const { fields } = property.sales!;
  const row = (account: string, at: unknown, price: unknown, paper: unknown, type = 'WD') => ({ ACCOUNT_NO: account, SALE_DATE: at, SALE_PRICE: price, DEED_NO: paper, DEED_TYPE: type });
  const deeds = deedsIn([
    row('A ', Date.UTC(2026, 3, 3, 12), 400000, '111 '),
    row('A', Date.UTC(2026, 3, 3, 12), 0, '111'),
    row('B', '2026-05-06', '125000.5', 222),
    row('B', '2024-05-06', 1, '1'),
    row('C', null, 5, '2'),
    row('C', Date.UTC(2026, 0, 2), null, null, 'QC'),
  ], { fields, from: '2025-01-01' });
  assert.deepEqual(deeds, [
    { account: 'C', paper: '2026-01-02', day: '2026-01-02', deed: 'QC', price_cents: null },
    { account: 'A', paper: '111', day: '2026-04-03', deed: 'WD', price_cents: 40_000_000 },
    { account: 'B', paper: '222', day: '2026-05-06', deed: 'WD', price_cents: 12_500_050 },
  ]);
});

const script = fileURLToPath(new URL('../scripts/sales.ts', import.meta.url));
const stand = new URL('./helpers/county.ts', import.meta.url).href;

test("the script brings in the county's deeds, follows its corrections, and asks for nobody's name", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sales-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = (name: string) => join(dir, name);
  writeFileSync(file('property.json'), JSON.stringify(property));
  const db = testDatabase();
  const deed = (home: string, on: string, price: number, no: string) => ({ ACCOUNT_NO: property.accounts[home], SALE_DATE: Date.parse(`${on}T12:00:00Z`), SALE_PRICE: price, DEED_NO: no, DEED_TYPE: 'WD' });
  const run = async (deeds: unknown[], env: Record<string, string> = {}, args = ['--have', file('have.json'), '--out', file('out.sql')]) => {
    writeFileSync(file('deeds.json'), JSON.stringify(deeds));
    writeFileSync(file('asked.txt'), '');
    rmSync(file('out.sql'), { force: true });
    const query = spawnSync(process.execPath, [script, '--have-query'], { encoding: 'utf8' }).stdout;
    writeFileSync(file('have.json'), JSON.stringify([{ results: (await db.prepare(query).all()).results }]));
    const out = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', stand, script, ...args], { env: { ...process.env, PACK_DIR: dir, DEEDS: file('deeds.json'), ASKED: file('asked.txt'), ...env }, encoding: 'utf8' });
    if (existsSync(file('out.sql'))) db.exec(readFileSync(file('out.sql'), 'utf8'));
    return out;
  };
  const rows = async () => (await db.prepare('SELECT paper, day, price_cents, gone_at IS NOT NULL AS gone, checked_on, note, revision FROM property_sales ORDER BY paper').all()).results.map((r) => ({ ...r }));

  const first = [deed(LANE, '2026-04-03', 400000, 'D1'), deed(LANE, '2010-04-03', 200000, 'D0'), deed('1 Orchard Lane', '2026-05-01', 0, 'D2'), deed('18 Maple Court', '2026-06-01', 300000, 'D3'), deed('18 Maple Court', '2009-06-01', 100000, 'D9')];
  const one = await run(first, { BUSY: '1' });
  assert.equal(one.stderr, '');
  assert.equal(one.status, 0);
  assert.match(one.stdout, /Read 5 deeds for 3 of 13 homes\. 3 are from 2025-01-01 or later, 2 of them with a price\.\n10 account number\(s\) aren't in the table at all/);
  assert.match(one.stdout, /3 new, 0 changed, 0 no longer listed/);
  assert.doesNotMatch(one.stdout, /X0000|Orchard|400/, 'the log has counts only');
  const asked = readFileSync(file('asked.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, string>);
  assert.ok(asked.length > 2, 'more rows than the table gives at once, so it asked again for fewer homes');
  for (const a of asked) assert.deepEqual([a.url, a.method, a.outFields], [`${property.sales!.source}/query`, 'POST', 'ACCOUNT_NO,SALE_DATE,SALE_PRICE,DEED_NO,DEED_TYPE']);
  assert.deepEqual((await rows()).map((r) => [r.paper, r.day, r.price_cents]), [['D1', '2026-04-03', 40_000_000], ['D2', '2026-05-01', null], ['D3', '2026-06-01', 30_000_000]]);

  // A month later one price is corrected, one deed is taken back and one is new. Nothing else changes.
  db.exec("UPDATE property_sales SET checked_on = '2026-06-10', checked_by = 'x', note = 'kept'");
  const second = [{ ...first[0], SALE_PRICE: 410000 }, first[2], deed('2 Orchard Lane', '2026-07-01', 350000, 'D4')];
  const two = await run(second);
  assert.match(two.stdout, /1 new, 1 changed, 1 no longer listed/);
  assert.deepEqual(await rows(), [
    { paper: 'D1', day: '2026-04-03', price_cents: 41_000_000, gone: 0, checked_on: null, note: 'kept', revision: 2 },
    { paper: 'D2', day: '2026-05-01', price_cents: null, gone: 0, checked_on: '2026-06-10', note: 'kept', revision: 1 },
    { paper: 'D3', day: '2026-06-01', price_cents: 30_000_000, gone: 1, checked_on: '2026-06-10', note: 'kept', revision: 2 },
    { paper: 'D4', day: '2026-07-01', price_cents: 35_000_000, gone: 0, checked_on: null, note: '', revision: 1 },
  ]);
  assert.match((await run([...second, first[3]])).stdout, /0 new, 1 changed, 0 no longer listed/, 'it came back');
  assert.equal((await listSales(db, pack)).length, 4);

  // When the county can't be read, nothing is written.
  for (const [env, said] of [[{ DOWN: '1' }, /maps\.example\.org couldn't be read: the server hung up/], [{ WRONG: '1' }, /Invalid field/]] as const) {
    const bad = await run(second, env);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, said);
    assert.ok(!existsSync(file('out.sql')));
  }
  const empty = await run([]);
  assert.equal(empty.status, 1, 'an empty table is not a table where every deed was taken back');
  assert.match(empty.stderr, /nothing was changed/);
  assert.equal((await listSales(db, pack)).length, 4);

  const look = await run(second, {}, ['--try']);
  assert.equal(look.status, 0);
  assert.match(look.stdout, /^Read 3 deeds for 3 of 13 homes/);
  assert.equal((await run(second, {}, ['--try', '--have', file('have.json'), '--out', file('out.sql')])).status, 0);
  assert.ok(!existsSync(file('out.sql')), 'a try writes nothing, whatever else it was given');
});

// The fee.

const financial = (period: string, change: (d: FinancialData) => void = () => {}): FinancialReport => {
  const data = readFinancials(sortPages(splitPages(sampleFinancials(period, 0)), 'financial').kept).data!;
  change(data);
  return { id: 1, kind: 'financial', period, as_of: data.asOf, data, source: null, created_at: '', created_by: '' } as unknown as FinancialReport;
};
const line = (d: FinancialData, cents: number) => (d.budget.find((l) => l.code === '4300')!.year[0] = cents);
const garden = (d: FinancialData, cents: number) => (d.balance.find((l) => l.code === '1050')!.cents = cents);

test('a fee is a share of the price, and nothing without one or when none was due', () => {
  assert.equal(feeOn(sale('2027-01-01', 39_500_000), fee), 98_750);
  assert.equal(feeOn(sale('2027-01-01', null), fee), 0);
  assert.equal(feeOn(sale('2027-01-01', 39_500_000, { no_fee: 1 }), fee), 0);
  assert.equal(feeOn(sale('2027-01-01', 33_333_333), fee), 83_333);
});

test("a year's fees are set beside its last report, and a sale just before it can wait", () => {
  const sales = [sale('2027-05-20', 10_000_000), sale('2027-02-01', 40_000_000), sale('2026-11-05', 20_000_000)];
  const reports = [financial('2026-12', (d) => line(d, 0)), financial('2027-04', (d) => line(d, 1)), financial('2027-05', (d) => line(d, 100_000))];
  const years = feeYears(sales, fee, reports, '2025-01-01');
  assert.deepEqual(years.map((y) => [y.year, y.report.period, y.sales.length, y.due, y.booked, y.later]), [['2027', '2027-05', 1, 100_000, 100_000, 25_000], ['2026', '2026-12', 1, 50_000, 0, 0]]);
  assert.deepEqual(feeYears(sales, fee, reports, '2027-01-01').map((y) => y.year), ['2027'], 'a year before the first deed read here has nothing to compare');
});

test("a fee from the last weeks of a year counts in the next one, unless the old year's lines had it", () => {
  const sales = [sale('2027-01-10', 10_000_000), sale('2026-12-20', 40_000_000), sale('2026-11-05', 20_000_000)];
  const years = (december: number, march: number, last = '2026-12') =>
    feeYears(sales.filter((s) => s.day <= `${last}-31` || s.day > '2027'), fee, [financial(last, (d) => line(d, december)), financial('2027-03', (d) => line(d, march))], '2025-01-01').map((y) => [y.year, y.due, y.booked, y.later]);
  // $500 of the older sale is in, and the December sale's $1,000 came after New Year's, or never.
  assert.deepEqual(years(50_000, 125_000), [['2027', 125_000, 125_000, 0], ['2026', 50_000, 50_000, 100_000]]);
  assert.deepEqual(years(50_000, 25_000), [['2027', 125_000, 25_000, 0], ['2026', 50_000, 50_000, 100_000]]);
  // Both were in by December, so the new year owes only its own.
  assert.deepEqual(years(150_000, 25_000), [['2027', 25_000, 25_000, 0], ['2026', 50_000, 150_000, 100_000]]);
  // The year's last report here is from November. The fee may have come in December, which nobody read.
  assert.deepEqual(years(0, 25_000, '2026-11'), [['2027', 25_000, 25_000, 0], ['2026', 0, 0, 50_000]]);
});

test("a year's missing fee stays a question when the next year's reports begin", () => {
  const sales = [sale('2027-01-10', 10_000_000), sale('2026-11-05', 20_000_000)];
  const reports = [financial('2026-12', (d) => (line(d, 0), garden(d, 0))), financial('2027-01', (d) => (line(d, 25_000), garden(d, 100_000)))];
  const found = saleFindings(pack, sales, reports);
  assert.deepEqual(found.map((f) => f.key), ['sale-fees:2026:50000']);
  assert.match(found[0].question!, /sold in November 2026 should have brought \$500\.00, and the December 2026 report shows \$0\.00 for the year/);
  assert.deepEqual(saleFindings(pack, sales, reports.slice(0, 1)).map((f) => f.key), ['sale-fees:2026:50000'], 'the same question as before New Year');
});

test("a fee that isn't in the report or never reached its account is a question that names no home", () => {
  const sales = [sale('2027-02-01', 40_000_000), sale('2027-01-15', 20_000_000)];
  const reports = (booked: number, grew: number) => [financial('2026-12', (d) => garden(d, 100_000)), financial('2027-05', (d) => (line(d, booked), garden(d, 100_000 + grew)))];
  assert.deepEqual(saleFindings(pack, sales, reports(150_000, 150_000)), []);
  assert.deepEqual(saleFindings(pack, [], reports(-50_000, 0)), [], 'a refund in a year with no sales');
  const [short] = saleFindings(pack, sales, reports(50_000, 150_000));
  assert.equal(short.level, 'ask');
  assert.match(short.question!, /the 2 homes sold from January 2027 to February 2027 should have brought \$1,500\.00, and the May 2027 report shows \$500\.00/);
  const [apart, ...rest] = saleFindings(pack, sales, reports(150_000, 40));
  assert.deepEqual(rest, []);
  assert.match(apart.question!, /should have brought \$1,500\.00, but Garden Fund [^ ]+ grew by \$0\.40 from December 31, 2026 to May 31, 2027/);
  assert.doesNotMatch(JSON.stringify([short, apart]), /Orchard|Maple/);
  // A month later, with no new sale, it's the same question.
  const later = saleFindings(pack, sales, [...reports(150_000, 40), financial('2027-06', (d) => (line(d, 150_000), garden(d, 100_080)))]);
  assert.equal(later[0].key, apart.key);
  // When the county corrects a price, the question has another amount in it, so it's a new one.
  const [corrected] = saleFindings(pack, [sales[0], { ...sales[1], price_cents: 30_000_000 }], reports(175_000, 40));
  assert.match(corrected.question!, /\$1,750\.00/);
  assert.notEqual(corrected.key, apart.key);
  assert.equal(fundCheck(sales, { ...fee, fund: undefined }, reports(0, 0), '2025-01-01'), null);
  assert.equal(fundCheck(sales, fee, [financial('2027-05')], '2025-01-01'), null, 'one report has nothing to compare');
  assert.deepEqual(saleFindings({ ...pack, property: { ...property, sales: { ...property.sales!, fee: undefined } } }, sales, reports(0, 0)), []);
});

// The page.

test('a recorded sale waits until somebody looks at it, with what they found out', async () => {
  const env = site();
  assert.match(await text(env, PAGE), /hasn't been read yet/);
  await addSale(env.DB, LANE, day(20), 40_000_000);
  await addSale(env.DB, '6 Orchard Lane', day(30), null);
  await addSale(env.DB, '8 Orchard Lane', day(300), 30_000_000);
  await env.DB.prepare("INSERT INTO property_reads (id, at) VALUES ('sales', ?)").bind(`${day(3)}T18:00:00Z`).run();
  let html = await text(env, PAGE);
  assert.match(html, /<li><h3>4 Orchard Lane<\/h3><p>[^<]*Warranty deed, \$400,000\. Fee: \$1,000\.00\.<\/p>/);
  assert.match(html, /<li><h3>6 Orchard Lane<\/h3><p>[^<]*no price\.<\/p>/);
  assert.doesNotMatch(html, /<h3>8 Orchard Lane/, 'an old one is in the table and nobody is asked about it');
  assert.match(html, />8 Orchard Lane<\/a>/);
  assert.doesNotMatch(html, /hasn't been read|hasn't been\./);
  assert.match(html, /aria-current="page">Sales</);
  const home = async (user: DeskUser) => (await deskHomeFor(env.DB, pack, now, user)).needs.find((n) => n.href === PAGE);
  const card = await home({ who: staff, canAct: true, access: EVERYTHING } as DeskUser);
  assert.deepEqual([card!.title, card!.text], ['2 recorded deeds to look at', '4 Orchard Lane and 6 Orchard Lane may have a new owner.']);
  assert.equal(await home(role({ requests: 'change', reports: 'change' })), undefined);

  const [first] = await listSales(env.DB, pack);
  assert.match(html, /name="form-seen" value="1"/);
  assert.equal((await post(env, `${PAGE}/${first.id}`, { 'form-action': 'check', 'form-seen': '1', 'no-fee': 'yes', note: ' Exempt <b> ' })).status, 303);
  html = await text(env, PAGE);
  assert.doesNotMatch(html, /<h3>4 Orchard Lane/);
  assert.match(html, /4 Orchard Lane<\/a><small>Exempt &lt;b&gt;<\/small>/);
  assert.match(html, /None due/);
  const one = await text(env, `${PAGE}/${first.id}`);
  assert.match(one, new RegExp(`by ${staff}`));
  await post(env, `${PAGE}/${first.id}`, { 'form-action': 'undo', 'form-seen': '2' });
  assert.match(await text(env, PAGE), /<h3>4 Orchard Lane/);

  assert.equal((await post(env, `${PAGE}/${first.id}`, { 'form-action': 'other' })).status, 400);
  assert.equal((await post(env, PAGE, {})).status, 405);
  assert.equal((await get(env, `${PAGE}/999`)).status, 404);
  assert.equal((await get(env, PAGE, undefined, { ...pack, property: undefined })).status, 404);
  assert.doesNotMatch(await text(env, '/desk/board/money', undefined, { ...pack, property: undefined }), /money\/sales/);
});

test("a form that was open while someone else saved, or the county corrected the deed, doesn't write over it", async () => {
  const env = site();
  await addSale(env.DB, LANE, day(20), 40_000_000);
  const check = (seen: string, note: string, more = {}) => post(env, `${PAGE}/1`, { 'form-action': 'check', 'form-seen': seen, note, ...more });
  assert.equal((await check('1', 'New owner', { 'no-fee': 'yes' })).status, 303);
  const late = await check('1', 'Same owner');
  assert.equal(late.status, 409);
  const html = await late.text();
  assert.match(html, /Someone saved a change to this while you had it open/);
  assert.match(html, /<dt>Found out<\/dt><dd>New owner/, 'what was saved');
  assert.match(html, /name="note"[^>]*value="Same owner"/, 'and what was typed');
  assert.match(html, /name="form-seen" value="2"/);
  assert.equal((await post(env, `${PAGE}/1`, { 'form-action': 'undo', 'form-seen': '1' })).status, 409);
  assert.equal((await post(env, `${PAGE}/1`, { 'form-action': 'check', note: 'No revision' })).status, 409);
  const [kept] = await listSales(env.DB, pack);
  assert.deepEqual([kept.note, kept.no_fee, kept.checked_on, kept.revision], ['New owner', 1, now, 2]);
});

test('only a role that opens money sees the sales, and only one that changes it can say it looked', async () => {
  const env = site();
  await addSale(env.DB, LANE, day(20), 40_000_000);
  assert.equal((await get(env, PAGE, role({ requests: 'change', contracts: 'change' }))).status, 403);
  const looker = role({ money: 'look' });
  const html = await text(env, PAGE, looker);
  assert.match(html, /<h3>4 Orchard Lane/);
  assert.doesNotMatch(html, /<form method="post" action="\/desk\/board\/money/);
  assert.doesNotMatch(html, /Did the fees come in/, "the board's check on the books stays with the board");
  assert.equal((await post(env, `${PAGE}/1`, { 'form-action': 'check' }, looker)).status, 403);
});

test('an old reading says so, and a missing fee is on the list of questions', async () => {
  const env = site();
  await env.DB.prepare("INSERT INTO property_reads (id, at) VALUES ('sales', ?)").bind(`${day(60)}T18:00:00Z`).run();
  const month = (ago: number) => day(ago).slice(0, 7);
  for (const [i, period] of [month(200), month(70)].entries()) {
    await addReport(env.DB, { kind: 'financial', data: readFinancials(sortPages(splitPages(sampleFinancials(period, i ? 9 : 0)), 'financial').kept).data! }, null, staff);
  }
  await addSale(env.DB, LANE, day(150), 40_000_000);
  const html = await text(env, PAGE);
  assert.match(html, /it hasn't been/);
  assert.match(html, /Did the fees come in\?/);
  assert.match(html, /Garden Fund 0158 doesn(?:'|&#39;)t show \$1,000\.00 in fees from sales/);
  assert.match(await text(env, '/desk/board/reports/questions'), /Garden fee: the home sold in \w+ \d{4} should have brought \$1,000\.00/);
  const noMoney = role({ reports: 'change', contracts: 'change', board: 'change' });
  const list = await get(env, '/desk/board/reports/questions', noMoney);
  assert.equal(list.status, 200);
  assert.doesNotMatch(await list.text(), /Garden fee/, "a role that can't open the money pages doesn't get their figures here");
  assert.doesNotMatch(await text(env, '/desk/board/reports', noMoney), /Garden Fund 0158 doesn/);
});
