import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLE_GROUPS, SAMPLE_HOMES, SAMPLE_LINES, SAMPLE_PLAN } from '../demo/dues.ts';
import type { DeskUser } from '../src/access.ts';
import { changesFor, recentChanges } from '../src/board.ts';
import { today } from '../src/clocks.ts';
import { duesBefore, duesFor, rulesFrom, toCent, yearsAhead, type GroupRule, type HomesRule, type Rules } from '../src/dues.ts';
import { compareCosts, costsWith, readCostFile, readKept, REVIEW_LIMIT, SHEET_LIMIT, type CostFile } from '../src/dues-import.ts';
import { linesOf, rulesOf, saveSheet, sheetFrom, workedFrom, writtenDues } from '../src/dues-records.ts';
import { COSTS, duesSheets, duesWorkbook, KEPT, namedIn, valuesOf, type ForSheet } from '../src/dues-sheet.ts';
import { handle, type Env } from '../src/index.ts';
import { addMoney, archiveMoney, getMoney, type Every, type Group, type Homes, type Line, type Plan, type Share } from '../src/money-records.ts';
import { lineChoices } from '../src/pages-dues.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { columnName, MAX_COLUMNS, MAX_ROWS, placeOf, readXlsx, writeXlsx, XlsxError, XLSX_TYPE, type OutCell, type OutSheet } from '../src/xlsx.ts';
import { openZip } from '../src/zip.ts';
import { testDatabase } from './helpers/d1.ts';
import { calculator } from './helpers/formulas.ts';
import { packed } from './helpers/packed.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const base = '/desk/board/money/dues';
const now = today(timeZoneOf(pack));
const site = pack.community.name;

const SAVED = { revision: 1, archived: 0, created_at: '', created_by: '', updated_at: '', updated_by: '' };
const plan = (more: Partial<Plan> = {}): Plan => ({ id: 1, ...SAVED, year: 2027, name: null, every: 'month', rise_bp: null, before_dues: null, note: null, adopted_on: null, kept: null, ...more });
let ids = 0;
const line = (group_id: number | null, dollars: number | null, more: Partial<Line> = {}): Line => ({
  id: ++ids, ...SAVED, plan_id: 1, name: `Cost ${ids}`, flow: 'cost', group_id, cents: dollars === null ? null : Math.round(dollars * 100), was_cents: null, heading: null, accounts: null, fund_id: null, rise_bp: null, note: null, ...more,
});
const kind = (id: number, name: string, homes: number): HomesRule => ({ id, name, homes, feet: null, part: null });
const group = (id: number, shares: Record<string, Share>, more: Partial<GroupRule> = {}): GroupRule => ({ id, name: `Group ${id}`, split: 'each', shares, source: null, ...more });
const forSheet = (p: Plan, rules: Rules, lines: Line[], more: Partial<ForSheet> = {}): ForSheet => ({
  plan: p, title: `${p.year} dues`, site, day: '2026-12-27', rules, lines, dues: duesFor(rules, lines, p.every), before: duesBefore(rules, lines, p.every, writtenDues(p)), written: writtenDues(p), seen: new Map(), funds: [], ...more,
});

const demo = (more: Partial<ForSheet> = {}) => {
  const rules = rulesFrom(SAMPLE_HOMES.map((h, i) => ({ part: null, ...h, id: i + 1 }) as unknown as Homes), SAMPLE_GROUPS.map((g, i) => ({ source: null, ...g, id: i + 1 }) as unknown as Group));
  const lines = SAMPLE_LINES.map((l, i) => line(null, null, { ...(l as Partial<Line>), id: i + 1 }));
  return forSheet(plan(SAMPLE_PLAN as Partial<Plan>), rules, lines, { funds: [{ id: 1, name: 'Buildings' }, { id: 2, name: 'Grounds' }], ...more });
};

/** Works out every formula, and says which answers differ from the ones saved in the file. */
function wrongAnswers(sheets: OutSheet[]): string[] {
  const value = calculator(new Map(sheets.map((s) => [s.name, s.cells])));
  return sheets.flatMap((s) => [...s.cells].flatMap(([address, c]) => {
    if (c.formula === undefined) return [];
    const got = value(s.name, address) ?? '';
    const fine = typeof got === 'number' && typeof c.value === 'number' ? Math.abs(got - c.value) < 1e-6 * Math.max(1, Math.abs(c.value)) : got === c.value;
    return fine ? [] : [`${s.name}!${address} = ${c.formula}: ${JSON.stringify(got)}, not ${JSON.stringify(c.value)}`];
  }));
}
const cellOf = (sheets: OutSheet[], sheet: string, address: string) => sheets.find((s) => s.name === sheet)!.cells.get(address)!;
/** What one home of each kind pays, worked out by the formulas. */
const duesIn = (sheets: OutSheet[], kinds: number) => {
  const value = calculator(new Map(sheets.map((s) => [s.name, s.cells])));
  return Array.from({ length: kinds }, (_, k) => Math.round(Number(value('Dues', `D${6 + k}`)) * 100));
};

// The spreadsheet that goes out.

test('every formula in the demo\'s spreadsheet comes to the answer saved beside it', () => {
  const p = demo({ seen: new Map([[1, { words: '2026 may end at', cents: 1_050_000, shared: 0 }], [6, { words: '2026 may end at', cents: 90_000, shared: 1 }]]) });
  const sheets = duesSheets(p);
  assert.deepEqual(wrongAnswers(sheets), []);
  assert.ok(sheets.flatMap((s) => [...s.cells.values()]).filter((c) => c.formula !== undefined).length > 150, 'the workbook is made of formulas');
  assert.deepEqual(duesIn(sheets, 3), p.dues.each);
  assert.deepEqual(sheets.map((s) => [s.name, Boolean(s.hidden)]), [['Dues', false], ['Costs', false], ['Who pays what', false], ['Years ahead', false], [KEPT, true]]);
});

test('the formulas agree with the site for any rules a community may have', () => {
  let seed = 11;
  const pick = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
  for (let i = 0; i < 120; i++) {
    const homes: HomesRule[] = Array.from({ length: 1 + pick(7) }, (_, k) => ({ id: k + 1, name: pick(5) ? `Kind ${k}` : 'Same name', homes: 1 + pick(60), feet: pick(12) ? 600 + pick(3000) : null, part: pick(12) ? 1 + pick(3_000_000) : null }));
    const groups: GroupRule[] = Array.from({ length: 1 + pick(6) }, (_, g) => ({
      id: g + 1, name: pick(5) ? `Group ${g}` : 'Shared', split: (['each', 'feet', 'share'] as const)[pick(3)], source: null,
      shares: Object.fromEntries(homes.filter(() => pick(4)).map((h): [number, Share] => [h.id, { pays: pick(3) ? 10_000 : 1 + pick(10_000), ...(pick(2) ? { covers: true } : {}) }])),
    }));
    const lines = Array.from({ length: pick(14) }, () => line(pick(8) ? 1 + pick(groups.length) : null, pick(9) ? pick(9_000_000) / 100 : null, { was_cents: pick(4) ? pick(9_000_000) : null, flow: pick(6) ? 'cost' : 'income', rise_bp: pick(4) ? null : pick(1500) }));
    const p = plan({ every: (['month', 'quarter', 'half', 'year'] as Every[])[pick(4)], rise_bp: pick(3) ? pick(900) : null, before_dues: pick(3) ? null : JSON.stringify({ 1: pick(90_000) }) });
    const rules = { homes, groups };
    const made = forSheet(p, rules, lines);
    const sheets = duesSheets(made);
    assert.deepEqual(wrongAnswers(sheets), [], JSON.stringify({ rules, lines, p }));
    assert.deepEqual(duesIn(sheets, homes.length), made.dues.each);
  }
});

test('typing in the yellow cells moves the dues as the site would', () => {
  const p = demo();
  const sheets = duesSheets(p);
  const same = (lines: Line[], rules = p.rules) => assert.deepEqual(duesIn(sheets, 3), duesFor(rules, lines, 'month').each);
  const type = (sheet: string, address: string, value: string | number | null) => { cellOf(sheets, sheet, address).value = value; };
  // The rows go by group, so row 5 is the first cost. D is the year's column here, because no report is in.
  type(COSTS, 'D5', 12_345.67);
  let lines = p.lines.map((l) => (l.id === 1 ? { ...l, cents: 1_234_567 } : l));
  same(lines);
  type(COSTS, 'B5', 'rowhome OUTSIDES');
  lines = lines.map((l) => (l.id === 1 ? { ...l, group_id: 3 } : l));
  same(lines);
  const spare = 5 + p.lines.length;
  type(COSTS, `A${spare}`, 'Pest control');
  type(COSTS, `B${spare}`, 'Grounds and snow');
  type(COSTS, `D${spare}`, 900);
  type(COSTS, `F${spare}`, 0.1);
  lines = [...lines, line(2, 900, { rise_bp: 1000 })];
  same(lines);
  const value = calculator(new Map(sheets.map((s) => [s.name, s.cells])));
  assert.deepEqual([0, 1, 2].map((k) => Math.round(Number(value('Years ahead', `F${7 + k}`)) * 100)), yearsAhead(p.rules, lines, 'month', (l) => l.rise_bp ?? 300)[4]);
  // Trying other rules works too: three more houses, and houses that pay a full share.
  type('Who pays what', 'B8', 7);
  const pays = [...sheets[2].cells].find(([, c]) => c.value === 0.6)![0];
  type('Who pays what', pays, 1);
  same(lines, { homes: p.rules.homes.map((h) => (h.id === 3 ? { ...h, homes: 7 } : h)), groups: p.rules.groups.map((g) => (g.id === 2 ? { ...g, shares: { ...g.shares, 3: { pays: 10_000 } } } : g)) });
  // A group nobody has heard of is money nobody pays, and the first sheet says so.
  type(COSTS, 'B5', 'Roads');
  const after = calculator(new Map(sheets.map((s) => [s.name, s.cells])));
  const said = [...sheets[0].cells].find(([, c]) => c.formula?.startsWith('IF(ABS('))![0];
  assert.match(String(after('Dues', said)), /^Some costs have nobody to pay them/);
});

test('words that look like a formula stay words', async () => {
  const p = demo();
  p.lines[0] = { ...p.lines[0], name: '=HYPERLINK("https://example.org","Tap")', note: '+1 <b>&amp; "more"\nsecond line \u0007', heading: "'-@x" };
  p.rules.groups[0] = { ...p.rules.groups[0], name: 'A "quoted" & <odd> group' };
  const bytes = duesWorkbook(p);
  const xml = (await openZip(bytes, 1e7)!('xl/worksheets/sheet2.xml'))!;
  assert.doesNotMatch(xml, /HYPERLINK/, 'it is in the list of texts, not in a formula');
  const costs = await (await readXlsx(bytes)).find((s) => s.name === COSTS)!.rows();
  assert.deepEqual([0, 1, 7, 9].map((c) => costs.get(5)!.get(c)), ['=HYPERLINK("https://example.org","Tap")', 'A "quoted" & <odd> group', "'-@x", '+1 <b>&amp; "more"\nsecond line ']);
  assert.deepEqual(wrongAnswers(duesSheets(p)), []);
});

// The reader.

test('a workbook reads back as it was written, packed or not', async () => {
  const cells: OutSheet['cells'] = new Map([['A1', { value: 'Ünï & <co>' }], ['C1', { value: -12.5 }], ['AB3', { value: 7, formula: '3+4' }], ['B4', { value: '', formula: '""' }]]);
  const bytes = writeXlsx([{ name: 'First & "last"', cells }, { name: 'Two', cells: new Map(), hidden: true }], '2027-01-15');
  const sheets = await readXlsx(bytes);
  assert.deepEqual(sheets.map((s) => [s.name, s.hidden]), [['First & "last"', false], ['Two', true]]);
  const plainRows = (rows: Awaited<ReturnType<(typeof sheets)[0]['rows']>>) => [...rows].map(([n, r]) => [n, [...r]]);
  assert.deepEqual(plainRows(await sheets[0].rows()), [[1, [[0, 'Ünï & <co>'], [2, -12.5]]], [3, [[27, 7]]]]);
  assert.deepEqual([columnName(0), columnName(25), columnName(26), columnName(701), columnName(702)], ['A', 'Z', 'AA', 'ZZ', 'AAA']);
  assert.deepEqual(['A1', 'ZZ9', 'AAA10'].map(placeOf), [{ column: 0, row: 1 }, { column: 701, row: 9 }, { column: 702, row: 10 }]);
});

/** A workbook some other program might save, with one sheet. */
const book = (sheet: string, more: Array<{ path: string; text: string }> = []) => packed([
  { path: 'xl/workbook.xml', text: '<?xml version="1.0"?><x:workbook xmlns:x="m" xmlns:r="r"><x:sheets><x:sheet name="Budget" sheetId="1" r:id="rId7"/></x:sheets></x:workbook>' },
  { path: 'xl/_rels/workbook.xml.rels', text: '<Relationships><Relationship Target="/xl/worksheets/any.xml" Id="rId7"/></Relationships>' },
  { path: 'xl/worksheets/any.xml', text: sheet },
  ...more,
]);
const PLAN = { id: 1, year: 2027, site };

test('the reader takes what other programs write', async () => {
  const sheet = `<x:worksheet><x:sheetData><!-- <c r="A1"> --><x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>Cost</x:t></x:is></x:c><x:c t='s' r='B2'><x:v>1</x:v></x:c></x:row>
    <x:row><x:c t="s"><x:v>0</x:v></x:c><x:c><x:f>1&gt;2</x:f><x:v>1200.5</x:v></x:c></x:row><x:row r="4"><x:c r="A4" t="str"><x:f>A3</x:f><x:v>Gravel &#38; s&#xe4;nd</x:v></x:c><x:c r="B4"><x:v>1.2E3</x:v></x:c><x:c r="C4"/></x:row></x:sheetData></x:worksheet>`;
  const texts = '<sst><si><r><t>Snow </t></r><r><rPr><b/></rPr><t xml:space="preserve">removal</t></r><rPh><t>no</t></rPh></si><si><t><![CDATA[2027 budget]]></t></si></sst>';
  const read = await readCostFile(book(sheet, [{ path: 'xl/sharedStrings.xml', text: texts }]), 'mine.xlsx', PLAN);
  assert.ok('file' in read, JSON.stringify(read));
  assert.deepEqual(read.file, { name: 'mine.xlsx', sheet: 'Budget', kept: null, notes: [], rows: [{ row: 3, id: null, values: { name: 'Snow removal', now: '120050' } }, { row: 4, id: null, values: { name: 'Gravel & sänd', now: '120000' } }] });
});

test('a file that can\'t be read says what to do about it', async () => {
  const why = async (bytes: Uint8Array<ArrayBuffer> | string) => {
    const read = await readCostFile(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes, 'x', PLAN);
    assert.ok('problem' in read, JSON.stringify(read));
    return read.problem;
  };
  assert.match(await why(''), /empty/);
  assert.match(await why(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1])), /old Excel format, or it has a password/);
  assert.match(await why('%PDF-1.7'), /isn't an Excel workbook/);
  assert.match(await why('<html>'), /isn't an Excel workbook/);
  assert.match(await why(packed([{ path: 'Index/Document.iwa', text: 'x' }])), /In Numbers, choose File, Export To, Excel/);
  assert.match(await why('Name,2026\nMowing,5\n'), /a row of headings with "Cost" and "2027"/);
  assert.match(await why(`Cost,2027\n${Array.from({ length: 1001 }, (_, i) => `Cost ${i},1`).join('\n')}`), /more than 1,000 costs/);
  assert.match(await why('Cost,2027\n"Mowing,5\n'), /quoted cell/);
  const whole = duesWorkbook(demo());
  assert.match(await why(whole.slice(0, 9000)), /isn't an Excel workbook|damaged/);
  const spoiled = whole.slice();
  spoiled.fill(0x3c, 2000, 2600);
  await why(spoiled);
  for (const sheet of ['<!DOCTYPE a [<!ENTITY b "c">]><worksheet/>', '<worksheet><c r="A1', '<worksheet><!-- ', `<worksheet>${' '.repeat(13_000_000)}</worksheet>`]) {
    assert.match(await why(book(sheet)), /damaged or too big/, sheet.slice(0, 30));
  }
  await assert.rejects(readXlsx(new TextEncoder().encode('PK\x03\x04')), XlsxError);
});

test('amounts are read however someone wrote them', async () => {
  const amounts: Array<[string, string | undefined]> = [
    ['"$1,250.50"', '125050'], ['-480', '-48000'], ['-$480', '-48000'], ['($480)', '-48000'], ['$ (480)', undefined], ['\u2212480', '-48000'], ['.5', '50'], ['1250.505', '125051'], ['0', '0'], ['', ''], ['about 5', undefined], ['"1,25"', undefined], ['1000000000', undefined],
  ];
  const rows = amounts.map(([a], i) => `Cost ${i},Grounds,${a}`).join('\n');
  const read = await readCostFile(new TextEncoder().encode(`My budget\n\nCost,Who pays,2027,2026 Actual,Phone\n${rows}\nTotal,,99,,\nUtilities,,,,\n,,5,,555-0100\n`), 'mine.csv', PLAN);
  assert.ok('file' in read);
  const by = new Map(read.file.rows.map((r) => [r.values.name, r.values.now]));
  assert.deepEqual(amounts.map((_, i) => by.get(`Cost ${i}`)), amounts.map(([, want]) => want));
  const notes = read.file.notes.join('\n');
  assert.match(notes, /couldn't be read, so they were left out: .*Cost 4 \(2027 is "\$ \(480\)"\)/);
  assert.match(notes, /\(it has no name\)/);
  assert.match(notes, /look like totals, so they were left out: row \d+, Total\./);
  assert.match(notes, /have no amount, so they were left out: row \d+, Utilities\./);
  assert.match(notes, /These columns aren't used: 2026 Actual and Phone\./);
});

// Bringing one back.

const envWithDb = (): Env => ({ DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff });
const get = (env: Env, path: string, as?: DeskUser) => handle(new Request(`${origin}${base}${path}`), env, pack, undefined, as);
const post = (env: Env, path: string, fields: Record<string, string>) =>
  handle(new Request(`${origin}${base}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack);
const goes = (res: Response) => [res.status, res.headers.get('location')?.replace(origin, '').replace(base, '')];

/** Ten homes, two groups and three costs: Mowing 1, Insurance 2 and Interest 3. */
async function example(env: Env): Promise<void> {
  await post(env, '/rules/homes/new', { name: 'Rowhome', homes: '6', feet: '2,000' });
  await post(env, '/rules/homes/new', { name: 'Flat', homes: '4', feet: '1500' });
  await post(env, '/rules/groups/new', { name: 'Grounds', split: 'each', 'pays-1': 'yes', 'covers-1': 'yes', 'pays-2': 'yes', 'part-2': '75' });
  await post(env, '/rules/groups/new', { name: 'Insurance', split: 'feet', 'pays-1': 'yes', 'pays-2': 'yes' });
  await post(env, '/new', { year: '2027', from: 'nothing' });
  await post(env, '/1/costs/new', { name: 'Mowing', flow: 'cost', group_id: '1', cents: '12,000', was_cents: '11,000', note: 'Two bids.\nPick one.' });
  await post(env, '/1/costs/new', { name: 'Insurance', flow: 'cost', group_id: '2', cents: '9000', was_cents: '9000', rise_bp: '8' });
  assert.deepEqual(goes(await post(env, '/1/costs/new', { name: 'Interest', flow: 'income', group_id: '1', cents: '240', was_cents: '240' })), [303, '/1']);
}

const PATHS = ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/sharedStrings.xml', ...[1, 2, 3, 4, 5].map((n) => `xl/worksheets/sheet${n}.xml`)];
/** The file as someone's program would save it after they typed in some cells. Rows stay where they were. */
async function typed(bytes: Uint8Array<ArrayBuffer>, cells: Record<string, string | number | null>, sheet = 2): Promise<Uint8Array<ArrayBuffer>> {
  const unpack = openZip(bytes, 1e7)!;
  const files = await Promise.all(PATHS.map(async (path) => ({ path, text: (await unpack(path))! })));
  const page = files.find((f) => f.path.endsWith(`sheet${sheet}.xml`))!;
  for (const [address, v] of Object.entries(cells)) {
    const [row, old] = [placeOf(address).row, new RegExp(`<c r="${address}"([^>]*?)(?: t="\\w+")?(?:/>|>.*?</c>)`)];
    assert.match(page.text, old, `row ${row} has ${address}`);
    page.text = page.text.replace(old, (_, look) => (v === null ? `<c r="${address}"${look}/>` : typeof v === 'number' ? `<c r="${address}"${look}><v>${v}</v></c>` : `<c r="${address}"${look} t="inlineStr"><is><t>${v}</t></is></c>`));
  }
  return packed(files);
}
const download = async (env: Env) => new Uint8Array(await (await get(env, '/1.xlsx')).arrayBuffer());
const bring = (env: Env, bytes: Uint8Array<ArrayBuffer> | string, name = 'dues-2027.xlsx', as?: DeskUser) => {
  const form = new FormData();
  form.append('step', 'read');
  form.append('file', new File([bytes], name));
  return handle(new Request(`${origin}${base}/1/spreadsheet`, { method: 'POST', headers: { origin }, body: form }), env, pack, undefined, as);
};
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** What the review page would send: what it holds, and the boxes that are ticked. */
const held = (html: string) => ({
  kept: unescape(/<textarea name="kept"[^>]*>\n([\s\S]*?)<\/textarea>/.exec(html)![1]), from: unescape(/name="from" value="([^"]*)"/.exec(html)![1]),
  picks: [...html.matchAll(/name="pick" value="([^"]+)" checked/g)].map((m) => m[1]),
});
const send = (env: Env, html: string, step: string, picks = held(html).picks) => {
  const form = new FormData();
  const { kept, from } = held(html);
  for (const [k, v] of [['kept', kept], ['from', from], ['step', step], ...picks.map((p) => ['pick', p])]) form.append(k, v);
  return handle(new Request(`${origin}${base}/1/spreadsheet`, { method: 'POST', headers: { origin }, body: form }), env, pack);
};
const costsOf = async (env: Env) => (await linesOf(env.DB!, 1)).map((l) => [l.name, l.flow, l.group_id, l.cents, l.was_cents, l.rise_bp, l.note]);

test('the plan downloads as a workbook that comes back with nothing to change', async () => {
  const env = envWithDb();
  await example(env);
  const page = await (await get(env, '/1')).text();
  assert.match(page, /href="[^"]*\/1\.xlsx">Download as a spreadsheet<\/a><a href="[^"]*\/1\/spreadsheet">Bring one back/);
  const res = await get(env, '/1.xlsx');
  assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('content-disposition')], [200, XLSX_TYPE, 'attachment; filename="dues-2027.xlsx"']);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const dues = await (await readXlsx(bytes))[0].rows();
  assert.deepEqual([dues.get(6)!.get(3), dues.get(7)!.get(3)], [197.67, 136]);
  for (const back of [bytes, await typed(bytes, {})]) {
    const same = await bring(env, back);
    assert.equal(same.status, 200);
    assert.match(await same.text(), /There is nothing in this file to save\.[\s\S]*3 costs are the same as in the plan/);
  }
});

test('what someone changed is shown first, and only what they tick is saved', async () => {
  const env = envWithDb();
  await example(env);
  // On the Costs sheet: A name, B who pays, C the year before, D the year, F the yearly percent, I notes, J the number.
  // The groups come in order, so Mowing is row 5, Interest 6 and Insurance 7.
  const back = await typed(await download(env), { D5: 13_500.5, I5: 'One bid.', D6: null, B7: 'Grounds', F7: null, A8: 'Pest control', B8: 'grounds', D8: 900, A9: 'Bank interest', C9: -10, D9: -12 });
  const before = await costsOf(env);
  const res = await bring(env, back);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.deepEqual(await costsOf(env), before, 'nothing is saved by looking');
  assert.match(html, /Nothing is saved yet\./);
  assert.match(html, /From <strong>dues-2027\.xlsx<\/strong>, the "Costs" sheet\./);
  assert.match(html, /Changed \(3\)[\s\S]*<strong>Mowing<\/strong><small><b>2027:<\/b> <del>\$12,000<\/del> → \$13,500\.50<\/small><small><b>Notes:<\/b> <del>Two bids\.\nPick one\.<\/del> → One bid\.<\/small>/);
  assert.match(html, /<strong>Insurance<\/strong><small><b>Who pays:<\/b> <del>Insurance<\/del> → Grounds<\/small><small><b>Goes up each year by:<\/b> <del>8%<\/del> → cleared<\/small>/);
  assert.match(html, /<strong>Interest<\/strong><small><b>2027:<\/b> <del>-\$240<\/del> → cleared<\/small>/);
  assert.match(html, /New \(2\)[\s\S]*<strong>Pest control<\/strong><small><b>Who pays:<\/b> Grounds<\/small>/i);
  assert.doesNotMatch(html, /not in the file/);
  assert.deepEqual(held(html).picks, ['edit-1', 'edit-3', 'edit-2', 'add-8', 'add-9']);

  // Without the change to who pays for insurance, the dues are worked out again, and still nothing is saved.
  const picks = ['edit-1', 'edit-3', 'add-8', 'add-9'];
  const again = await (await send(env, html, 'again', picks)).text();
  assert.deepEqual(held(again).picks, picks);
  assert.deepEqual(await costsOf(env), before);
  // Grounds is 13,500.50 + 900 now, and insurance is as it was. Nobody has the bank's interest yet.
  const kinds = [...again.matchAll(/<th scope="row">(Rowhome|Flat)<\/th><td class="amount">([^<]*)<\/td><td class="amount"><strong>([^<]*)</g)].map((m) => m.slice(1, 4));
  const each = duesFor(await rulesOf(env.DB!), [line(1, 14_400.5), line(2, 9000)], 'month').each.map((c) => `$${(c / 100).toFixed(2)}`);
  assert.deepEqual(kinds, [['Rowhome', '$197.67', each[0]], ['Flat', '$136.00', each[1]]]);

  assert.deepEqual(goes(await send(env, again, 'save')), [303, '/1?saved=1']);
  assert.deepEqual(await costsOf(env), [
    ['Mowing', 'cost', 1, 1_350_050, 1_100_000, null, 'One bid.'],
    ['Insurance', 'cost', 2, 900_000, 900_000, 800, null],
    ['Interest', 'income', 1, null, 24_000, null, null],
    ['Pest control', 'cost', 1, 90_000, null, null, null],
    ['Bank interest', 'income', null, 1200, 1000, null, null],
  ]);
  const told = await changesFor(env.DB!, 'line', '1');
  assert.deepEqual(told.map((c) => [c.what, c.field, c.old, c.new, c.via]).slice(0, 2).sort(), [['changed', 'cents', '$12,000', '$13,500.50', 'import'], ['changed', 'note', 'Two bids.\nPick one.', 'One bid.', 'import']]);
  assert.deepEqual((await changesFor(env.DB!, 'line', '4')).map((c) => [c.what, c.actor, c.via]), [['added', staff, 'import']]);
  assert.match(await (await get(env, '/1/costs/1')).text(), /by [^<]*\(from the spreadsheet\)/);
  assert.ok((await recentChanges(env.DB!, pack, '2000-01-01')).some((t) => /The 2027 dues plan: \d+ costs were changed\./.test(t)));
  assert.match(await (await bring(env, await download(env))).text(), /There is nothing in this file to save/);
});

test('a change made here after the download isn\'t written over unless someone ticks it', async () => {
  const env = envWithDb();
  await example(env);
  const file = await download(env);
  await post(env, '/1/costs', { 'a-1': '12,500', 'g-1': '1', 'r-1': '1', 'a-2': '9,900', 'g-2': '2', 'r-2': '1' });
  await post(env, '/1/costs/new', { name: 'Lights', flow: 'cost', group_id: '1', cents: '300' });
  // The person changed Mowing's amount. The insurance here is newer than the file's, and the file says nothing about Lights.
  const html = await (await bring(env, await typed(file, { D5: 13_000 }))).text();
  assert.match(html, /Changed \(1\)/);
  assert.match(html, /<del>\$12,500<\/del> → \$13,000<\/small><small class="over">Newer here than in this file: 2027\./);
  assert.doesNotMatch(html, /Lights|9,900/);
  assert.deepEqual(held(html).picks, []);
  const none = await send(env, html, 'save');
  assert.equal(none.status, 422);
  assert.match(await none.text(), /Tick what to save first\./);
  assert.deepEqual(goes(await send(env, html, 'save', ['edit-1'])), [303, '/1?saved=1']);
  assert.equal((await getMoney(env.DB!, 'line', 1))!.cents, 1_300_000);
});

test('a plan that changes while someone looks stops the save', async () => {
  const env = envWithDb();
  await example(env);
  const file = await typed(await download(env), { D5: 13_000, D7: 9500, A8: 'Pest control', D8: 1 });
  const html = await (await bring(env, file)).text();
  await post(env, '/1/costs', { 'a-1': '12,500', 'g-1': '1', 'r-1': '1' });
  const late = await send(env, html, 'save');
  assert.equal(late.status, 409);
  const shown = await late.text();
  assert.match(shown, /Someone changed this plan or the rules after you looked, so nothing was saved/);
  assert.deepEqual(held(shown).picks, ['edit-2', 'add-8'], 'the one someone else changed has to be ticked again');
  assert.equal((await linesOf(env.DB!, 1)).length, 3);
  // Pressing Save twice adds a cost once.
  assert.deepEqual(goes(await send(env, shown, 'save')), [303, '/1?saved=1']);
  assert.equal((await send(env, shown, 'save')).status, 409);
  assert.equal((await linesOf(env.DB!, 1)).length, 4);

  // The database stops it too, when the change comes between reading and saving.
  const db = env.DB!;
  const seen = async () => sheetFrom(db, 1, await workedFrom(db, 1));
  let from = await seen();
  const [mowing] = await linesOf(db, 1);
  await post(env, '/rules/homes/2', { 'form-action': 'save', 'form-seen': '1', name: 'Flat', homes: '5', feet: '1500' });
  const save = { edits: [], adds: [{ name: 'Late', flow: 'cost', cents: 100 }], drops: [mowing] };
  assert.equal(await saveSheet(db, { id: 1, revision: 1 }, from, save, {}, staff), false);
  // So does an archived cost or a fund, which the dues don't go by but a file's rows do.
  for (const change of [
    async () => assert.equal(await archiveMoney(db, 'line', 3, true, staff) && await archiveMoney(db, 'line', 3, false, staff) && await archiveMoney(db, 'line', 3, true, staff), true),
    () => addMoney(db, 'fund', { name: 'Roofs' }, staff),
    async () => { await db.prepare("UPDATE money_lines SET name = 'Late', revision = revision + 1 WHERE id = 3").run(); },
  ]) {
    from = await seen();
    await change();
    assert.equal(await saveSheet(db, { id: 1, revision: 1 }, from, save, {}, staff), false);
  }
  await archiveMoney(db, 'line', 3, false, staff);
  assert.deepEqual((await linesOf(db, 1)).map((l) => l.name), ['Mowing', 'Insurance', 'Late', 'Pest control']);
  assert.equal(await saveSheet(db, { id: 1, revision: 2 }, await seen(), save, {}, staff), false, 'someone saved the plan itself');
  assert.equal(await saveSheet(db, { id: 1, revision: 1 }, await seen(), save, {}, staff), true);
  assert.deepEqual((await linesOf(db, 1)).map((l) => l.name), ['Insurance', 'Late', 'Pest control', 'Late']);
  await assert.rejects(saveSheet(db, { id: 1, revision: 1 }, await seen(), { ...save, adds: [{ name: null, flow: 'cost' }] }, {}, staff), 'any other trouble is not hidden');
});

test('a change to how often dues are billed stops the save too', async () => {
  const env = envWithDb();
  await example(env);
  const html = await (await bring(env, await typed(await download(env), { D5: 13_000 }))).text();
  assert.match(html, /What each home would pay a month/);
  assert.deepEqual(goes(await post(env, '/1', { 'form-action': 'save', 'form-seen': '1', every: 'quarter' })), [303, '/1?saved=1']);
  const late = await send(env, html, 'save');
  assert.equal(late.status, 409);
  const shown = await late.text();
  assert.match(shown, /so nothing was saved[\s\S]*What each home would pay every three months/);
  assert.equal((await getMoney(env.DB!, 'line', 1))!.cents, 1_200_000);
  assert.deepEqual(goes(await send(env, shown, 'save')), [303, '/1?saved=1']);
});

test('a file with long notes on every cost can be looked over and saved', async () => {
  const env = envWithDb();
  await example(env);
  // Over 2 MB of notes, which is more than the database takes in one value, and more than a file may be.
  const note = 'x'.repeat(3900);
  const many = Array.from({ length: 1000 }, (_, i) => `Cost ${i},${i + 1},${note}`);
  const wide = { name: 'x.csv', sheet: '', kept: null, notes: [], rows: many.map((_, i) => ({ row: i + 2, id: null, values: { name: `Cost ${i}`, now: String((i + 1) * 100), note } })) } satisfies CostFile;
  assert.ok(JSON.stringify(wide).length > SHEET_LIMIT && JSON.stringify(wide).length < REVIEW_LIMIT);
  const page = await (await bring(env, 'Cost,2027\nA,1\n', 'x.csv')).text();
  const form = new FormData();
  for (const [k, v] of [['kept', JSON.stringify(wide)], ['from', held(page).from], ['step', 'save'], ...many.map((_, i) => ['pick', `add-${i + 2}`])]) form.append(k, v);
  const saved = await handle(new Request(`${origin}${base}/1/spreadsheet`, { method: 'POST', headers: { origin }, body: form }), env, pack);
  assert.deepEqual(goes(saved), [303, '/1?saved=1']);
  const lines = await linesOf(env.DB!, 1);
  assert.deepEqual([lines.length, lines.at(-1)!.name, lines.at(-1)!.note?.length], [1003, 'Cost 999', 3900]);
  assert.equal((await changesFor(env.DB!, 'line', String(lines.at(-1)!.id)))[0].via, 'import');
  // The file itself still has its own limit, and says so on the page.
  const big = await bring(env, `Cost,2027\nA,1\n${' '.repeat(SHEET_LIMIT)}`, 'x.csv');
  assert.equal(big.status, 422);
  assert.match(await big.text(), /That file is bigger than 3 MB/);
});

test('rows that were deleted, copied or archived are told apart', async () => {
  const env = envWithDb();
  await example(env);
  const file = await download(env);
  // Someone deleted Interest, and copied Insurance to start a new cost.
  const html = await (await bring(env, await typed(file, { A6: null, B6: null, C6: null, D6: null, J6: null, A8: 'Flood insurance', B8: 'Insurance', D8: 700, J8: 2 }))).text();
  assert.match(html, /In the plan but not in the file \(1\)[\s\S]*These stay as they are\.[\s\S]*<strong>Interest<\/strong>/);
  assert.match(html, /New \(1\)[\s\S]*<strong>Flood insurance<\/strong>/);
  assert.deepEqual(held(html).picks, ['add-8'], 'taking a cost off is never ticked by itself');
  assert.deepEqual(goes(await send(env, html, 'save', ['add-8', 'drop-3'])), [303, '/1?saved=1']);
  assert.deepEqual((await linesOf(env.DB!, 1)).map((l) => l.name), ['Mowing', 'Insurance', 'Flood insurance']);
  assert.equal((await changesFor(env.DB!, 'line', '3'))[0].via, 'import');
  // The old file still has Interest, which is archived now.
  assert.match(await (await bring(env, file)).text(), /Interest was archived here, so its row was left out/);
});

test('the same file can come back again without adding its new costs twice', async () => {
  const env = envWithDb();
  await example(env);
  const file = await download(env);
  // One new cost on an empty row, and one started from a copy of Insurance with its number still on it.
  const more = { A8: 'Flood insurance', B8: 'Insurance', D8: 700, J8: 2, A9: 'Pest control', B9: 'Grounds', D9: 900 };
  const first = await (await bring(env, await typed(file, more))).text();
  assert.deepEqual(held(first).picks, ['add-8', 'add-9']);
  assert.deepEqual(goes(await send(env, first, 'save')), [303, '/1?saved=1']);
  const again = await (await bring(env, await typed(file, more))).text();
  assert.match(again, /5 costs are the same as in the plan\./);
  assert.doesNotMatch(again, /name="pick"/);
  // One that someone went on working on is a change to that cost. It's newer here than the download, so its box starts empty.
  const later = await (await bring(env, await typed(file, { ...more, D9: 1000 }))).text();
  assert.match(later, /Changed \(1\)[\s\S]*<strong>Pest control<\/strong><small><b>2027:<\/b> <del>\$900<\/del> → \$1,000<\/small><small class="over">Newer here than in this file: 2027\./);
  assert.deepEqual(held(later).picks, []);
  assert.deepEqual(goes(await send(env, later, 'save', ['edit-5'])), [303, '/1?saved=1']);
  assert.deepEqual((await costsOf(env)).map((c) => [c[0], c[3]]).slice(3), [['Flood insurance', 70_000], ['Pest control', 100_000]]);
});

test('a new cost that was archived later is offered again only with an empty box', async () => {
  const env = envWithDb();
  await example(env);
  const file = await download(env);
  const more = { A8: 'Pest control', B8: 'Grounds', D8: 900 };
  assert.deepEqual(goes(await send(env, await (await bring(env, await typed(file, more))).text(), 'save')), [303, '/1?saved=1']);
  await post(env, '/1/costs/4', { 'form-action': 'archive' });
  const html = await (await bring(env, await typed(file, { ...more, D5: 13_000 }))).text();
  assert.match(html, /<strong>Pest control<\/strong>(?:<small><b>[^/]*<\/b>[^/]*<\/small>)+<small class="over">A cost by this name was archived here\. Tick it only to add a new one\.<\/small>/);
  assert.deepEqual(held(html).picks, ['edit-1']);
  // A file of someone's own has no numbers at all, so there the name is all there is to go by.
  const own = await (await bring(env, 'Cost,2027\nPest control,950\nLights,300\n', 'x.csv')).text();
  assert.deepEqual(held(own).picks, ['add-3']);
  // It can still be added, and someone who archives a cost while the page is open gets to look again.
  const page = await (await bring(env, await typed(file, { A8: 'Interest from the bank', B8: 'Grounds', D8: -10 }))).text();
  assert.deepEqual(held(page).picks, ['add-8']);
  await post(env, '/1/costs/new', { name: 'Interest from the bank', flow: 'income', group_id: '1', cents: '10' });
  await post(env, '/1/costs/5', { 'form-action': 'archive' });
  const stale = await send(env, page, 'save');
  assert.equal(stale.status, 409);
  assert.deepEqual(held(await stale.text()).picks, []);
  const fresh = await (await bring(env, await typed(file, more))).text();
  assert.deepEqual(goes(await send(env, fresh, 'save', ['add-8'])), [303, '/1?saved=1']);
  assert.deepEqual((await costsOf(env)).map((c) => c[0]), ['Mowing', 'Insurance', 'Interest', 'Pest control']);
});

test('a cost keeps its archived group and fund unless the file names another', async () => {
  const env = envWithDb();
  await example(env);
  const db = env.DB!;
  const fund = await addMoney(db, 'fund', { name: 'Roofs' }, staff);
  await db.prepare('UPDATE money_lines SET fund_id = ? WHERE id = 2').bind(fund).run();
  assert.equal(await archiveMoney(db, 'group', 2, true, staff), true);
  assert.equal(await archiveMoney(db, 'fund', fund, true, staff), true);
  const file = await download(env);
  const kept = async () => { const l = (await getMoney(db, 'line', 2))!; return [l.cents, l.group_id, l.fund_id]; };
  // Its row goes last, under the ones that a group pays.
  assert.deepEqual(goes(await send(env, await (await bring(env, await typed(file, { D7: 9100 }))).text(), 'save')), [303, '/1?saved=1']);
  assert.deepEqual(await kept(), [910_000, 2, fund]);
  assert.deepEqual((await changesFor(db, 'line', '2')).filter((c) => c.via === 'import').map((c) => c.field), ['cents']);
  const other = await (await bring(env, await typed(await download(env), { B7: 'Grounds' }))).text();
  assert.match(other, /<b>Who pays:<\/b> <del>Nobody yet<\/del> → Grounds/);
  assert.deepEqual(goes(await send(env, other, 'save')), [303, '/1?saved=1']);
  assert.deepEqual(await kept(), [910_000, 1, fund]);
});

test('a name that two costs share is left out on every row that has it', async () => {
  const env = envWithDb();
  await example(env);
  for (const cents of ['300', '400']) await post(env, '/1/costs/new', { name: 'Lights', flow: 'cost', group_id: '1', cents });
  const html = await (await bring(env, 'Cost,2027\nLights,310\nLights,410\n', 'x.csv')).text();
  for (const row of [2, 3]) assert.match(html, new RegExp(`The plan has more than one cost called Lights, so row ${row} was left out\\.`));
  assert.doesNotMatch(html, /name="pick" value="(add|edit)/);
});

test('a row that can\'t be saved says why, and the rest still can', async () => {
  const env = envWithDb();
  await example(env);
  const html = await (await bring(env, await typed(await download(env), { B5: 'Roads', C6: 240, D6: -300, D7: 9100, A8: 'Lights', B8: 'Insurance' }))).text();
  assert.match(html, /Row 5, Mowing: there&#39;s no group called &quot;Roads&quot; here\. They are Grounds and Insurance\. The row was left out\./);
  assert.match(html, /Row 6, Interest: it comes in one year and goes out the other\./);
  assert.deepEqual(held(html).picks, ['edit-2', 'add-8']);
});

test('rules changed in a file are pointed out and not saved', async () => {
  const env = envWithDb();
  await example(env);
  const file = await download(env);
  const say = async (bytes: Uint8Array<ArrayBuffer>) => (await (await bring(env, bytes)).text()).match(/The file also changes [^<]*/)?.[0];
  assert.equal(await say(await typed(file, { B7: 5 }, 3)), "The file also changes how many Flat homes there are. A file brings back costs only, so that isn&#39;t saved, and the dues below don&#39;t count it.");
  assert.match((await say(await typed(file, { A6: 'Row house' }, 3)))!, /changes how the &quot;Who pays what&quot; sheet is laid out\./);
  assert.match((await say(await typed(file, { B4: 0.03 }, 4)))!, /changes how much costs go up each year\./);
  assert.equal(await say(await typed(file, { D5: 1 })), undefined);
  assert.equal((await rulesOf(env.DB!)).homes[1].homes, 4);
});

test('a spreadsheet of someone\'s own is matched by name, and its empty cells say nothing', async () => {
  const env = envWithDb();
  await example(env);
  const html = await (await bring(env, 'Expense,Who pays,2026 Budget,2027 Budget,Notes\r\nmowing,,"$11,000.00","$12,400.00",\r\nInsurance,,,,\r\nInterest,,,-250,\r\nPest control,Grounds,,900,\r\nTotal,,,"$13,050",\r\n', 'Our budget.csv')).text();
  assert.match(html, /From <strong>Our budget\.csv<\/strong>\./);
  assert.deepEqual(held(html).picks, ['edit-1', 'edit-3', 'add-5']);
  assert.match(html, /<small><b>Name:<\/b> <del>Mowing<\/del> → mowing<\/small><small><b>2027:/);
  assert.match(html, /In the plan but not in the file \(1\)[\s\S]*<strong>Insurance<\/strong>/);
  assert.deepEqual(goes(await send(env, html, 'save')), [303, '/1?saved=1']);
  assert.deepEqual((await costsOf(env)).map((c) => c.slice(0, 5)), [['mowing', 'cost', 1, 1_240_000, 1_100_000], ['Insurance', 'cost', 2, 900_000, 900_000], ['Interest', 'income', 1, 25_000, 24_000], ['Pest control', 'cost', 1, 90_000, null]]);
});

test('a file from another plan or another year is named', async () => {
  const env = envWithDb();
  await example(env);
  await post(env, '/new', { year: '2027', from: '1' });
  await post(env, '/new', { year: '2028', from: '1' });
  const file = await typed(await download(env), { D5: 13_000 });
  const to = async (id: number) => {
    const form = new FormData();
    form.append('step', 'read');
    form.append('file', new File([file], 'dues-2027.xlsx'));
    return (await handle(new Request(`${origin}${base}/${id}/spreadsheet`, { method: 'POST', headers: { origin }, body: form }), env, pack)).text();
  };
  const second = await to(2);
  assert.match(second, /This file came from another plan, for 2027, so its costs are matched by name\./);
  assert.deepEqual(held(second).picks, ['edit-4']);
  assert.match(await to(3), /That file is for 2027, and this plan is for 2028\. Open the 2027 plan and bring it there\./);
});

test('someone who may only look can download, and an adopted plan takes nothing back', async () => {
  const env = envWithDb();
  await example(env);
  const viewer: DeskUser = { who: 'a reader', canAct: false };
  assert.equal((await get(env, '/1.xlsx', viewer)).status, 200);
  assert.deepEqual(goes(await get(env, '/1/spreadsheet', viewer)), [303, '/1']);
  assert.doesNotMatch(await (await get(env, '/1', viewer)).text(), /spreadsheet">Bring one back/);
  const html = await (await bring(env, await typed(await download(env), { D5: 13_000 }))).text();
  assert.equal((await bring(env, 'Cost,2027\nMowing,1\n', 'x.csv', viewer)).status, 403);
  await post(env, '/1', { 'form-action': 'adopt', 'form-seen': `1/${await workedFrom(env.DB!, 1)}`, adopted_on: now });
  assert.ok((await getMoney(env.DB!, 'plan', 1))!.adopted_on);
  const late = await send(env, html, 'save');
  assert.equal(late.status, 409);
  assert.match(await late.text(), /The board adopted this plan, so its numbers stay as they are/);
  assert.deepEqual(goes(await get(env, '/1/spreadsheet')), [303, '/1']);
  assert.match(String((await readXlsx(await download(env)).then((s) => s[0].rows())).get(2)!.get(0)), /^The board adopted this on /);
  assert.equal((await getMoney(env.DB!, 'line', 1))!.cents, 1_200_000);
});

test('the form for a file answers in words when something is off', async () => {
  const env = envWithDb();
  await example(env);
  const none = await bring(env, '', '');
  assert.equal(none.status, 422);
  assert.match(await none.text(), /Choose the file first\./);
  const big = await handle(new Request(`${origin}${base}/1/spreadsheet`, { method: 'POST', headers: { origin, 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(SHEET_LIMIT + 1) }, body: 'x' }), env, pack);
  assert.equal(big.status, 400);
  assert.match(await big.text(), /bigger than 3 MB/);
  assert.equal((await post(env, '/1/spreadsheet', { step: 'save', kept: '{"rows":1}' })).status, 400);
  assert.equal((await get(env, '/9/spreadsheet')).status, 404);
  assert.equal((await get(env, '/1.csv')).status, 404);
  const page = await (await get(env, '/1/spreadsheet')).text();
  assert.match(page, /<label for="s-file">The file to bring back<\/label><input id="s-file" name="file" type="file" required/);
});

test('what the review page sends back is checked', () => {
  const fine: CostFile = { name: 'a', sheet: '', kept: null, rows: [{ row: 2, id: null, values: { name: 'Mowing', now: '-100' } }], notes: [] };
  assert.deepEqual(readKept(JSON.stringify(fine)), fine);
  const bad: unknown[] = [null, 1, [], { ...fine, name: 1 }, { ...fine, rows: {} }, { ...fine, rows: [{ row: 'x', id: null, values: {} }] }, { ...fine, rows: [{ row: 2, id: '1', values: {} }] }, { ...fine, rows: [{ row: 2, id: 1, values: { now: '1.5' } }] }, { ...fine, rows: [{ row: 2, id: 1, values: { plan_id: '2' } }] }, { ...fine, rows: [{ row: 2, id: 1, values: { name: 7 } }] }, { ...fine, kept: { 1: 'x' } }, { ...fine, notes: [1] }];
  for (const b of bad) assert.equal(readKept(JSON.stringify(b)), null, JSON.stringify(b));
  assert.equal(readKept('{'), null);
});

test('two costs, groups or funds with one name are told apart', () => {
  const rules: Rules = { homes: [], groups: [{ id: 1, name: 'Grounds', split: 'each', shares: {}, source: null }, { id: 2, name: 'grounds', split: 'each', shares: {}, source: null }] };
  const named = namedIn(rules, []);
  assert.deepEqual(named.groups.map((g) => g.shown), ['Grounds', 'grounds (2)']);
  const lines = [line(2, 5, { name: 'Mowing' }), line(1, 5, { name: 'Mowing' })];
  const file = (rows: CostFile['rows'], kept: CostFile['kept'] = null): CostFile => ({ name: '', sheet: '', kept, rows, notes: [] });
  const by = (f: CostFile) => compareCosts(f, 2027, lines, [], named, lineChoices(rules, []));
  assert.match(by(file([{ row: 2, id: null, values: { name: 'Mowing', now: '700' } }])).problems[0], /more than one cost called Mowing/);
  const kept = Object.fromEntries(lines.map((l) => [l.id, valuesOf(l, named)]));
  const one = by(file([{ row: 2, id: lines[0].id, values: { name: 'Mowing', who: 'Grounds', now: '500' } }], kept));
  assert.deepEqual([one.edits.map((x) => [x.line.id, x.changes, x.row.group_id]), one.missing.length], [[[lines[0].id, [{ label: 'Who pays', old: 'grounds (2)', now: 'Grounds' }], 1]], 1]);
});

test('a name that looks like the second of two is not taken twice', () => {
  const groups = ['Grounds', 'GROUNDS', 'Grounds (2)', 'Nobody yet'].map((name, i) => group(i + 1, { 1: { pays: 10_000 } }, { name }));
  const rules: Rules = { homes: [kind(1, 'Flat', 10)], groups };
  assert.deepEqual(namedIn(rules, []).groups.map((g) => g.shown), ['Grounds', 'GROUNDS (3)', 'Grounds (2)', 'Nobody yet (2)']);
  const p = forSheet(plan(), rules, groups.map((g, i) => line(g.id, 100 * (i + 1))));
  assert.deepEqual(wrongAnswers(duesSheets(p)), []);
});

test('the numbers of another plan\'s costs mean nothing here', () => {
  const rules: Rules = { homes: [kind(1, 'Flat', 10)], groups: [group(1, { 1: { pays: 10_000 } })] };
  const lines = [line(1, 5, { name: 'Mowing' }), line(1, 6, { name: 'Snow' })];
  const gone = [line(1, 7, { name: 'Pool' })];
  // From another community, whose Snow has our Mowing's number, and whose Trees has the number of one archived here.
  const rows = [{ row: 5, id: lines[0].id, values: { name: 'Snow', now: '900' } }, { row: 6, id: gone[0].id, values: { name: 'Trees', now: '800' } }];
  const c = compareCosts({ name: '', sheet: '', kept: null, rows, notes: [] }, 2027, lines, gone, namedIn(rules, []), lineChoices(rules, []));
  assert.deepEqual([c.edits.map((x) => [x.line.name, x.row.name, x.row.cents]), c.adds.map((a) => a.row.name), c.missing.map((l) => l.name), c.problems], [[['Snow', 'Snow', 900]], ['Trees'], ['Mowing'], []]);
});

test('long names and a rise of 100% come back as they went out', async () => {
  const [long, fund] = ['Grounds, snow, trees and everything else outside that all the homes share alike', 'The reserve for roofs, siding, gutters, decks, stairs and every other outside part'].map((s) => s.slice(0, 80).trim());
  const rules: Rules = { homes: [kind(1, 'Flat', 10)], groups: [group(1, { 1: { pays: 10_000 } }, { name: long })] };
  const lines = [line(1, 500, { rise_bp: 10_000, fund_id: 1 }), line(1, 600, { rise_bp: 100 })];
  const funds = [{ id: 1, name: fund }];
  const read = await readCostFile(duesWorkbook(forSheet(plan(), rules, lines, { funds })), 'x.xlsx', { id: 1, year: 2027, site });
  assert.ok('file' in read, JSON.stringify(read));
  assert.deepEqual(compareCosts(read.file, 2027, lines, [], namedIn(rules, funds), lineChoices(rules, funds as never)), { edits: [], adds: [], missing: [], same: 2, problems: [] });
  // In a file of someone's own, a plain 1 under a percent is 1%.
  const mine = await readCostFile(new TextEncoder().encode('Cost,2027,Yearly increase\nA,5,1\n'), 'x.csv', { id: 1, year: 2027, site });
  assert.ok('file' in mine);
  assert.equal(mine.file.rows[0].values.rise, '100');
});

test('costs past the last row or column that\'s read stop the file, and other sheets don\'t', async () => {
  const sheet = (name: string, cells: Record<string, string | number>): OutSheet => ({ name, cells: new Map(Object.entries(cells).map(([a, value]) => [a, { value } as OutCell])) });
  const read = (...sheets: OutSheet[]) => readCostFile(writeXlsx(sheets, '2026-12-27'), 'x.xlsx', { id: 1, year: 2027, site });
  const costs = { A1: 'Cost', B1: 2027, A2: 'Mowing', B2: 5 };
  for (const far of [`A${MAX_ROWS + 1}`, `${columnName(MAX_COLUMNS)}2`]) {
    const cut = await read(sheet('Budget', { ...costs, [far]: 'Snow' }));
    assert.match('problem' in cut ? cut.problem : '', /The "Budget" sheet goes past row 5,000 or has more than 200 columns/, far);
  }
  const fine = await read(sheet('Ledger', { A1: 'Day', [`A${MAX_ROWS + 1}`]: 'x' }), sheet('Budget', { ...costs, [`A${MAX_ROWS}`]: 'Snow', [`B${MAX_ROWS}`]: 6 }));
  assert.ok('file' in fine, JSON.stringify(fine));
  assert.deepEqual(fine.file.rows.map((r) => r.values.name), ['Mowing', 'Snow']);
});

test('a CSV file is read a row at a time, and stops when it goes on too long', async () => {
  const read = (text: string) => readCostFile(new TextEncoder().encode(text), 'x.csv', { id: 1, year: 2027, site });
  const start = 'Cost,2027\n\nMowing,5\n';
  // Rows with nothing in them say nothing, however many there are. Spreadsheets save those too.
  const fine = await read(`${start}${',\n'.repeat(300_000)}`);
  assert.ok('file' in fine, JSON.stringify(fine));
  assert.deepEqual(fine.file.rows.map((r) => [r.row, r.values.name]), [[3, 'Mowing']], 'the row is the one the spreadsheet shows');
  for (const more of [`${',\n'.repeat(MAX_ROWS)}Snow,6\n`, `Snow,6${','.repeat(MAX_COLUMNS)}x\n`]) {
    const cut = await read(start + more);
    assert.match('problem' in cut ? cut.problem : '', /^That file goes past row 5,000 or has more than 200 columns/);
  }
});

test('half a cent rounds up, and less than half never does', () => {
  // $5,999.99 a year over 100,000 homes is a hair under half a cent a month.
  assert.deepEqual([599_999 / 100_000 / 12, 0.5, 1.005 * 100, 70_000.5 - 1e-11, -2.5].map(toCent), [0, 1, 101, 70_001, -3]);
  const rules: Rules = { homes: [kind(1, 'Flat', 100_000)], groups: [group(1, { 1: { pays: 10_000 } })] };
  const p = forSheet(plan(), rules, [line(1, 5999.99)]);
  assert.deepEqual([p.dues.each, duesIn(duesSheets(p), 1)], [[0], [0]]);
});

test('part of a cent and part of a percent count the same in the file and on the site', async () => {
  const rules: Rules = { homes: [kind(1, 'Flat', 10)], groups: [group(1, { 1: { pays: 10_000 } })] };
  const lines = [line(1, 12_000, { was_cents: 1_100_000 }), line(1, 600)];
  const p = forSheet(plan({ rise_bp: 300 }), rules, lines);
  const sheets = duesSheets(p);
  // What formulas such as =11650.095*1.03 and =3.335/100 leave in a cell. Ten homes pay $100.005 of the first, which is $100.01.
  for (const [address, v] of [['C5', 11_000.004], ['D5', 12_000.598], ['F5', 0.03335], ['D6', null]] as const) cellOf(sheets, COSTS, address).value = v;
  const read = await readCostFile(writeXlsx(sheets, now), 'x.xlsx', { id: 1, year: 2027, site });
  assert.ok('file' in read, JSON.stringify(read));
  const c = compareCosts(read.file, 2027, lines, [], namedIn(rules, []), lineChoices(rules, []));
  const next = costsWith(lines, c.edits, [], []);
  assert.deepEqual(next.map((l) => [l.was_cents, l.cents, l.rise_bp]), [[1_100_000, 1_200_060, 334], [null, null, null]]);
  const value = calculator(new Map(sheets.map((s) => [s.name, s.cells])));
  assert.deepEqual([duesIn(sheets, 1), duesFor(rules, next, 'month').each], [[10_001], [10_001]]);
  assert.deepEqual([value(COSTS, 'C3'), value(COSTS, 'D3'), value(COSTS, 'E5')].map((v) => Math.round(Number(v) * 1e6) / 1e6), [11_000, 12_000.6, 1000.6]);
  const later = yearsAhead(rules, next, 'month', (l) => l.rise_bp ?? 300);
  assert.deepEqual(['B', 'C', 'D', 'E', 'F'].map((L) => Math.round(Number(value('Years ahead', `${L}7`)) * 100)), later.map((y) => y[0]));
});

test('the cells for amounts and percents take only numbers', () => {
  const costs = duesSheets(demo()).find((s) => s.name === COSTS)!;
  const last = 4 + SAMPLE_LINES.length + 25;
  assert.deepEqual(costs.menus!.filter((m) => !m.list).map((m) => m.cells), [`C5:C${last} D5:D${last} F5:F${last}`]);
});

test('files that LibreOffice and Google Sheets saved come back with only what someone typed', async () => {
  const p = demo();
  // test/fixtures: the demo's plan, opened and saved again in each. In Google Sheets someone changed a cost and added one first.
  const compared = async (name: string) => {
    const read = await readCostFile(new Uint8Array(readFileSync(new URL(`fixtures/${name}.xlsx`, import.meta.url))), 'dues-2027.xlsx', { id: 1, year: 2027, site: 'Maple Commons' });
    assert.ok('file' in read, JSON.stringify(read));
    assert.deepEqual([Boolean(read.file.kept), read.file.notes], [true, []]);
    return compareCosts(read.file, 2027, p.lines, [], namedIn(p.rules, p.funds), lineChoices(p.rules, p.funds));
  };
  const same = { edits: [], adds: [], missing: [], problems: [] };
  assert.deepEqual(await compared('dues-libreoffice'), { ...same, same: p.lines.length });
  const google = await compared('dues-google');
  assert.deepEqual(google.edits.map((x) => [x.line.name, x.changes]), [['Management Fee', [{ label: '2027', old: '$10,800', now: '$12,000' }]]]);
  assert.deepEqual(google.adds.map((a) => [a.row.name, a.row.group_id, a.row.cents]), [['Pest control', 2, 90_000]]);
  assert.deepEqual([google.missing, google.problems, google.same], [[], [], p.lines.length - 1]);
});
