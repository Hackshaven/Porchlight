// A dues plan as a spreadsheet with working formulas, for people who would rather work in a program
// of their own. dues-import.ts reads it when it comes back. The arithmetic is the page's: the tests
// work out every formula and compare. No database and no HTML here. See docs/dues.md#in-a-spreadsheet.

import { EACH_TIME } from './dues-checks.ts';
import { splitCost, TIMES, toCent, unsized, weigh, YEARS_AFTER, yearsAhead, type Dues, type Rules } from './dues.ts';
import { dayLabel, money } from './findings.ts';
import { fieldsOf, moneyLimit, percentText, plainAmount, SPLIT, type Line, type Plan } from './money-records.ts';
import { columnName, writeXlsx, type CellStyle, type CellValue, type OutCell, type OutSheet } from './xlsx.ts';

// What a cost says in a spreadsheet, the same way on the way out and on the way back.

export const KEYS = ['name', 'who', 'was', 'now', 'rise', 'fund', 'heading', 'accounts', 'note'] as const;
export type SheetKey = (typeof KEYS)[number];
/** A cost's cells as plain text: amounts in cents, with a minus for money that comes in, and percents in hundredths. Empty when nobody has said. */
export type SheetValues = Record<SheetKey, string>;

/** The column of a cost each one is. */
export const FIELD: Record<SheetKey, string> = { name: 'name', who: 'group_id', was: 'was_cents', now: 'cents', rise: 'rise_bp', fund: 'fund_id', heading: 'heading', accounts: 'accounts', note: 'note' };
export const NOBODY = 'Nobody yet';
const LONG = new Set<SheetKey>(['note']);
/** Long enough for the name of any group or fund. The site keeps its number, so that field's own limit is about the number. */
const NAME_MAX = 200;

export const sheetLabel = (key: SheetKey, year: number) => (key === 'now' ? String(year) : key === 'was' ? `${year - 1} budget` : fieldsOf('line').find((f) => f.key === FIELD[key])!.label);

/** Names people can tell apart: the second "Grounds" is "Grounds (2)", unless another has that name. A spreadsheet takes capitals and small letters as the same. */
function distinct<T extends { name: string }>(list: T[], taken: string[] = []): Array<T & { shown: string }> {
  const low = (s: string) => s.toLowerCase();
  const names = new Set(list.map((x) => low(x.name)));
  const used = new Set(taken.map(low));
  return list.map((x) => {
    let shown = x.name;
    for (let n = 2; used.has(low(shown)) || (n > 2 && names.has(low(shown))); n++) shown = `${x.name} (${n})`;
    used.add(low(shown));
    return { ...x, shown };
  });
}

/** The groups and funds a cost can name. */
export interface Named {
  groups: Array<{ id: number; shown: string }>;
  funds: Array<{ id: number; shown: string }>;
}
export const namedIn = (rules: Rules, funds: Array<{ id: number; name: string }>): Named => ({ groups: distinct(rules.groups, [NOBODY]), funds: distinct(funds) });

/** A cell's text as the site would keep it. */
export const tidy = (key: SheetKey, text: string) => {
  const t = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  const f = fieldsOf('line').find((x) => x.key === FIELD[key])!;
  return (LONG.has(key) ? t : t.replace(/\s+/g, ' ')).slice(0, key === 'who' || key === 'fund' ? NAME_MAX : moneyLimit(f)).trim();
};

export function valuesOf(l: Line, named: Named): SheetValues {
  const signed = (cents: number | null) => (cents === null ? '' : String(weigh(l, cents) || 0));
  const nameOf = (list: Named['groups'], id: number | null) => list.find((x) => x.id === id)?.shown ?? '';
  return {
    name: tidy('name', l.name), who: nameOf(named.groups, l.group_id), was: signed(l.was_cents), now: signed(l.cents), rise: l.rise_bp === null ? '' : String(l.rise_bp),
    fund: nameOf(named.funds, l.fund_id), heading: tidy('heading', l.heading || ''), accounts: tidy('accounts', l.accounts || ''), note: tidy('note', l.note || ''),
  };
}

/** A cost's cell the way people read it. */
export function said(key: SheetKey, value: string): string {
  if (key === 'who') return value || NOBODY;
  if (!value) return '';
  return key === 'was' || key === 'now' ? plainAmount(Number(value)) : key === 'rise' ? percentText(Number(value)) : value;
}

// Going out.

const DUES = 'Dues';
export const COSTS = 'Costs';
const WHO = 'Who pays what';
const AHEAD = 'Years ahead';
/** Hidden: the plan as it was, to tell what someone changed. */
export const KEPT = 'As downloaded';
export const MARK = 'porchlight-dues';

/** Rows for new costs, which the formulas count already. */
const SPARE = 25;
const HEAD_ROW = 4;

const MONEY = '"$"#,##0.00;-"$"#,##0.00';
const LINE = 'BFBFBF';
const TITLE: CellStyle = { bold: true, size: 16 };
const NOTE: CellStyle = { color: '595959' };
const HEAD: CellStyle = { bold: true, fill: 'E9EDF0', border: 'box', wrap: true };
const BODY: CellStyle = { border: 'box' };
const TOTAL: CellStyle = { bold: true, border: 'box' };
const INPUT = 'FFF6D6';
const input = (s: CellStyle): CellStyle => ({ ...s, border: 'box', fill: INPUT });

type Put = (column: number, row: number, value: CellValue, style?: CellStyle, formula?: string) => void;
const sheet = (name: string, more: Partial<OutSheet>): { out: OutSheet; put: Put } => {
  const cells = new Map<string, OutCell>();
  return { out: { name, cells, ...more }, put: (column, row, value, style, formula) => void cells.set(`${columnName(column)}${row}`, { value, style, formula }) };
};
const range = (column: number, from: number, to: number) => `$${columnName(column)}$${from}:$${columnName(column)}$${to}`;
const on = (name: string, address: string) => (/\s/.test(name) ? `'${name}'!${address}` : `${name}!${address}`);

/** The columns of the Costs sheet. `also` is what people call the same one in spreadsheets of their own. */
export const COLUMNS: Array<{ key: SheetKey | 'id' | 'change' | 'seen'; width: number; also?: RegExp }> = [
  { key: 'name', width: 34, also: /^(?:costs?|name|expenses?|(?:line )?items?|description|account name)$/i },
  { key: 'who', width: 24, also: /^(?:who pays|paid by|group)$/i },
  { key: 'was', width: 14 },
  { key: 'seen', width: 20 },
  { key: 'now', width: 14 },
  { key: 'change', width: 13 },
  { key: 'rise', width: 13, also: /^(?:goes up each year by|yearly (?:increase|rise)|(?:increase|rise) (?:a|per) year)$/i },
  { key: 'fund', width: 22, also: /^reserve fund\b.*$/i },
  { key: 'heading', width: 20, also: /^(?:owner )?heading\b.*$/i },
  { key: 'accounts', width: 18, also: /^(?:its lines in the manager's report|accounts?|gl(?: account| code)?|account (?:numbers?|codes?)|codes?)$/i },
  { key: 'note', width: 44, also: /^(?:notes?|comments?)$/i },
  { key: 'id', width: 13, also: /^number here\b.*$/i },
];
const ID_HEAD = 'Number here (leave it as it is)';

/** What the manager's report says about a cost, to compare with. */
export interface Seen {
  words: string;
  cents: number;
  shared: number;
}

export interface ForSheet {
  plan: Plan;
  title: string;
  /** The community's name. */
  site: string;
  /** Today, as YYYY-MM-DD. */
  day: string;
  rules: Rules;
  lines: Line[];
  dues: Dues;
  before: Array<number | null>;
  /** Dues for the year before that someone wrote down, by Homes.id. */
  written: Record<string, number>;
  /** By line id. */
  seen: Map<number, Seen>;
  funds: Array<{ id: number; name: string }>;
}

/** Rules and settings a file shows but doesn't bring back: where each is, what its row starts with, what to call it, and what it said. */
export type Shown = [sheet: string, column: number, row: number, rowName: string, called: string, value: string];

/** The plan as a workbook. Its formulas come to what the page shows. */
export const duesWorkbook = (p: ForSheet): Uint8Array<ArrayBuffer> => writeXlsx(duesSheets(p), p.day);

export function duesSheets(p: ForSheet): OutSheet[] {
  const { plan, rules, dues } = p;
  const [year, last] = [plan.year, plan.year - 1];
  const named = namedIn(rules, p.funds);
  const homes = distinct(rules.homes);
  const [n, m] = [homes.length, rules.groups.length];
  const times = TIMES[plan.every];
  const shown: Shown[] = [];
  const dollars = (cents: number) => cents / 100;

  // Where the rows are on "Who pays what".
  const kinds = 6;
  const split = kinds + n + 1;
  const pays = split + 4;
  const covers = pays + n + 2;
  const counts = covers + n + 2;
  const [all, less, sharing] = [counts + n + 1, counts + n + 2, counts + n + 3];
  const parts = sharing + 2;
  const whole = parts + n + 1;
  const [wasRow, nowRow] = [whole + 3, whole + 4];
  const own = (row: number) => `'${WHO}'!$B$${row}:$${columnName(Math.max(m, 1))}$${row}`;

  // The costs, in the order the page has them.
  const place = (l: Line) => { const i = rules.groups.findIndex((g) => g.id === l.group_id); return i < 0 ? m : i; };
  const lines = [...p.lines].sort((a, b) => place(a) - place(b) || a.id - b.id);
  const first = HEAD_ROW + 1;
  const end = HEAD_ROW + lines.length + SPARE;
  const words = [...p.seen.values()][0]?.words;
  const columns = COLUMNS.filter((c) => (c.key === 'seen' ? words : c.key === 'fund' ? p.funds.length : true));
  const col = (key: string) => columns.findIndex((c) => c.key === key);
  const costs = (key: SheetKey) => on(COSTS, range(col(key), first, end));
  // A formula someone types may come to part of a cent. The site keeps whole cents, so each cost is rounded before it's added up.
  const inCents = (key: 'was' | 'now') => `ROUND(${costs(key)},2)`;

  const c = sheet(COSTS, { widths: columns.map((x) => x.width), freeze: { rows: HEAD_ROW, columns: 1 }, wide: true });
  c.put(0, 1, `${year} costs`, TITLE);
  c.put(0, 2, 'Change the yellow cells. Put a new cost on an empty yellow row. Money that comes in gets a minus. To drop a cost, make it 0.', NOTE);
  c.put(0, 3, 'All of it', TOTAL);
  const sums = { was: dues.groups.reduce((s, g) => s + g.was, 0), now: dues.needed };
  for (const key of ['was', 'now'] as const) c.put(col(key), 3, dollars(sums[key]), { ...TOTAL, format: MONEY }, `SUMPRODUCT(ROUND(${range(col(key), first, end)},2))`);
  const heads: Record<string, CellValue> = { name: 'Cost', now: year, seen: words ?? '', change: 'Change', id: ID_HEAD };
  columns.forEach(({ key }, i) => c.put(i, HEAD_ROW, heads[key] ?? sheetLabel(key as SheetKey, year), { ...HEAD, ...(['was', 'seen', 'now', 'change', 'rise'].includes(key) ? { align: 'right' } : {}) }));
  for (let row = first; row <= end; row++) {
    const l: Line | undefined = lines[row - first];
    const v = l && valuesOf(l, named);
    const [was, now] = [`${columnName(col('was'))}${row}`, `${columnName(col('now'))}${row}`];
    columns.forEach(({ key }, i) => {
      if (key === 'change') c.put(i, row, l && l.was_cents !== null && l.cents !== null ? dollars(weigh(l, l.cents) - weigh(l, l.was_cents)) : '', { ...BODY, format: MONEY }, `IF(OR(${was}="",${now}=""),"",ROUND(${now},2)-ROUND(${was},2))`);
      else if (key === 'id') c.put(i, row, l ? l.id : null, { ...BODY, color: '7F7F7F' });
      else if (key === 'seen') {
        const s = l && p.seen.get(l.id);
        // A line of the report that two costs name isn't one cost's own, so it's said in words and nothing adds it up.
        c.put(i, row, s ? (s.shared ? `${plainAmount(s.cents)} with ${s.shared} more` : dollars(weigh(l, s.cents))) : null, { ...BODY, format: MONEY, align: 'right' });
      } else if (key === 'was' || key === 'now') c.put(i, row, v && v[key] ? dollars(Number(v[key])) : null, input({ format: MONEY }));
      else if (key === 'rise') c.put(i, row, v && v.rise ? Number(v.rise) / 10_000 : null, input({ format: '0.00%' }));
      else c.put(i, row, v ? v[key] || (key === 'who' ? NOBODY : null) : null, input({ wrap: key === 'note' }));
    });
  }
  const pick = 'Pick one from the list. A new one is added on the site first.';
  const listed = KEYS.length + 2;
  const amounts = (['was', 'now', 'rise'] as const).map((key) => columnName(col(key)));
  c.out.menus = [
    { cells: `${columnName(col('who'))}${first}:${columnName(col('who'))}${end}`, list: on(KEPT, range(listed, 1, m + 1)), title: 'Who pays', text: pick },
    ...(p.funds.length ? [{ cells: `${columnName(col('fund'))}${first}:${columnName(col('fund'))}${end}`, list: on(KEPT, range(listed + 1, 1, p.funds.length)), title: 'Reserve fund', text: pick }] : []),
    // A word or a space in one of these would stop every formula that adds them up.
    { cells: amounts.map((L) => `${L}${first}:${L}${end}`).join(' '), title: 'A number', text: 'Write a number, or press Delete to leave it empty.' },
  ];

  // Who pays what: the rules on top, then the steps from a rule to one home's part of a cost.
  const w = sheet(WHO, { widths: [44, ...Array.from({ length: Math.max(m, 3) }, () => 20)], wide: true });
  const ask = (column: number, row: number, value: CellValue, style: CellStyle, rowName: string, called: string) => {
    w.put(column, row, value, input(style));
    shown.push([WHO, column, row, rowName, called, value === null ? '' : String(value)]);
  };
  w.put(0, 1, WHO, TITLE);
  w.put(0, 2, "These are the site's rules. Change them here to see what would happen. To change them for good, use Who pays what on the site: a file brings back costs only.", NOTE);
  const billed = 'Times a year that dues are billed';
  w.put(0, 3, billed, BODY);
  ask(1, 3, times, { format: '0' }, billed, billed);
  ['Kind of home', 'How many homes', 'Square feet of one', "One home's share of ownership"].forEach((t, i) => w.put(i, kinds - 1, t, { ...HEAD, ...(i ? { align: 'right' } : {}) }));
  homes.forEach((h, k) => {
    w.put(0, kinds + k, h.shown, BODY);
    ask(1, kinds + k, h.homes, { format: '#,##0' }, h.shown, `how many ${h.shown} homes there are`);
    ask(2, kinds + k, h.feet, { format: '#,##0' }, h.shown, `the square feet of ${h.shown}`);
    ask(3, kinds + k, h.part === null ? null : h.part / 100_000_000, { format: '0.000000%' }, h.shown, `the share of ownership of ${h.shown}`);
  });
  const block = (row: number, title: string) => {
    w.put(0, row, title, HEAD);
    named.groups.forEach((g, i) => w.put(i + 1, row, g.shown, { ...HEAD, align: 'right' }, row === split ? undefined : `${columnName(i + 1)}$${split}`));
  };
  block(split, 'Group of costs');
  w.put(0, split + 1, 'How it is split', BODY);
  w.put(0, split + 2, 'Where the rule comes from', BODY);
  block(pays, 'The part of a full share that one home pays');
  block(covers, 'Covers what the others don\'t pay ("yes")');
  block(counts, 'What one home counts for in the split');
  w.put(0, all, 'All the homes that pay', TOTAL);
  w.put(0, less, "Not paid, because some pay less than a full share", BODY);
  w.put(0, sharing, 'The homes that cover it', BODY);
  block(parts, "One home's part of the group's cost");
  w.put(0, whole, 'All the homes together', TOTAL);
  block(whole + 2, 'What the group costs in a year');
  w.put(0, wasRow, `${last} budget`, BODY);
  w.put(0, nowRow, year, { ...BODY, align: 'left' });
  homes.forEach((h, k) => [pays, covers, counts, parts].forEach((row) => w.put(0, row + 1 + k, h.shown, BODY, `$A$${kinds + k}`)));
  const homesIn = range(1, kinds, kinds + n - 1);
  rules.groups.forEach((g, i) => {
    const at = i + 1;
    const L = columnName(at);
    const down = (row: number) => `${L}$${row + 1}:${L}$${row + n}`;
    const size = (h: Rules['homes'][number]) => (g.shares[h.id] ? (g.split === 'each' ? 1 : g.split === 'feet' ? h.feet : h.part && h.part / 100_000_000) || 0 : 0);
    const total = (part: (h: Rules['homes'][number]) => number) => rules.homes.reduce((s, h) => s + h.homes * size(h) * part(h), 0);
    const paying = unsized(g, rules.homes).length ? 0 : total(() => 1);
    const each = splitCost(g, rules.homes, 1).each;
    const { cents, was } = dues.groups.find((x) => x.group?.id === g.id)!;
    const sizes = g.split === 'each' ? '#,##0' : g.split === 'feet' ? '#,##0' : '0.000000%';
    ask(at, split + 1, SPLIT[g.split], { align: 'right' }, 'How it is split', `how ${named.groups[i].shown} is split`);
    w.put(at, split + 2, g.source, { ...BODY, wrap: true, align: 'right' });
    homes.forEach((h, k) => {
      const s = g.shares[h.id];
      ask(at, pays + 1 + k, (s?.pays ?? 0) / 10_000, { format: '0.00%;;"Doesn\'t pay"' }, h.shown, `what ${h.shown} pays for ${named.groups[i].shown}`);
      ask(at, covers + 1 + k, s?.covers ? 'yes' : null, { align: 'right' }, h.shown, `who covers the difference for ${named.groups[i].shown}`);
      w.put(at, counts + 1 + k, size(h), { ...BODY, format: sizes }, `IF(${L}${pays + 1 + k}>0,IF(${L}$${split + 1}="${SPLIT.each}",1,IF(${L}$${split + 1}="${SPLIT.feet}",$C${kinds + k},$D${kinds + k})),0)`);
      w.put(at, parts + 1 + k, each[k], { ...BODY, format: '0.0000%' }, `IF(${L}$${all}=0,0,${L}${counts + 1 + k}*(${L}${pays + 1 + k}/${L}$${all}+IF(AND(${L}${covers + 1 + k}="yes",${L}$${sharing}>0),${L}$${less}/${L}$${sharing},0)))`);
    });
    // A home that pays and has no size stops the split, as it does on the page.
    w.put(at, all, paying, { ...TOTAL, format: sizes }, `IF(SUMPRODUCT(--(${down(pays)}>0),--(${down(counts)}=0))>0,0,SUMPRODUCT(${homesIn},${down(counts)}))`);
    w.put(at, less, paying ? 1 - total((h) => (g.shares[h.id]?.pays ?? 0) / 10_000) / paying : 0, { ...BODY, format: '0.00%' }, `IF(${L}${all}=0,0,1-SUMPRODUCT(${homesIn},${down(counts)},${down(pays)})/${L}${all})`);
    w.put(at, sharing, total((h) => (g.shares[h.id]?.covers ? 1 : 0)), { ...BODY, format: sizes }, `SUMPRODUCT(${homesIn},${down(counts)},--(${down(covers)}="yes"))`);
    w.put(at, whole, each.reduce((s, x, k) => s + x * homes[k].homes, 0), { ...TOTAL, format: '0.00%' }, `SUMPRODUCT(${homesIn},${down(parts)})`);
    ([['was', wasRow, was], ['now', nowRow, cents]] as const).forEach(([key, row, sum]) => w.put(at, row, dollars(sum), { ...BODY, format: MONEY }, `SUMPRODUCT(--(${costs('who')}=${L}$${split}),${inCents(key)})`));
  });
  if (m) {
    const across = (row: number, rows = 1) => `B${row}:${columnName(m)}${row + rows - 1}`;
    w.out.menus = [
      { cells: across(split + 1), list: `"${Object.values(SPLIT).join(',')}"`, title: 'How it is split', text: 'Pick one from the list.' },
      { cells: across(covers + 1, n), list: '"yes"', title: 'Covers what the others don\'t pay', text: 'Write yes, or leave it empty.' },
    ];
  }

  // The dues, on the sheet the workbook opens on.
  const each = EACH_TIME[plan.every];
  const d = sheet(DUES, { widths: [44, 15, 15, 15, 15, 15, ...Array.from({ length: Math.max(n - 2, 0) }, () => 15)], wide: true });
  d.put(0, 1, `${p.site}: ${p.title}`, TITLE);
  d.put(0, 2, `${plan.adopted_on ? `The board adopted this on ${dayLabel(plan.adopted_on)}.` : 'A draft. The board has not adopted it.'} Downloaded ${dayLabel(p.day)}.`, NOTE);
  d.put(0, 3, 'Change the yellow cells on the Costs sheet, and the dues here change with them.', NOTE);
  [`What one home pays ${each}`, 'Homes', last, year, 'Change', 'Change, %'].forEach((t, i) => d.put(i, 5, t, { ...HEAD, ...(i ? { align: 'right' } : {}) }));
  const bills = `'${WHO}'!$B$3`;
  homes.forEach((h, k) => {
    const row = 6 + k;
    const was = p.before[k];
    const due = (r: number) => `ROUND(SUMPRODUCT(${own(parts + 1 + k)},${own(r)})/${bills},2)`;
    d.put(0, row, h.shown, BODY, `'${WHO}'!$A$${kinds + k}`);
    d.put(1, row, h.homes, { ...BODY, format: '#,##0' }, `'${WHO}'!$B$${kinds + k}`);
    if (p.written[h.id] !== undefined) {
      d.put(2, row, dollars(p.written[h.id]), input({ format: MONEY }));
      shown.push([DUES, 2, row, h.shown, `the ${last} dues of ${h.shown}`, String(dollars(p.written[h.id]))]);
    } else d.put(2, row, was === null ? '' : dollars(was), { ...BODY, format: MONEY }, `IF(COUNT(${costs('was')})=0,"",${due(wasRow)})`);
    d.put(3, row, dollars(dues.each[k]), { ...TOTAL, format: MONEY }, due(nowRow));
    d.put(4, row, was === null ? '' : dollars(dues.each[k] - was), { ...BODY, format: MONEY }, `IF(C${row}="","",D${row}-C${row})`);
    d.put(5, row, was ? dues.each[k] / was - 1 : '', { ...BODY, format: '0.0%' }, `IF(C${row}="","",IF(C${row}=0,"",D${row}/C${row}-1))`);
  });
  const goes = 6 + n + 1;
  ['Where the money goes in a year', `${last} budget`, year, 'Change'].forEach((t, i) => d.put(i, goes, t, { ...HEAD, ...(i ? { align: 'right' } : {}) }));
  homes.forEach((h, k) => d.put(4 + k, goes, `One ${h.shown}, ${each}`, { ...HEAD, align: 'right' }));
  const [none, sum] = [goes + m + 1, goes + m + 2];
  const differ = (row: number, was: number, now: number, style: CellStyle) => d.put(3, row, was ? dollars(now - was) : '', { ...style, format: MONEY }, `IF(B${row}=0,"",C${row}-B${row})`);
  rules.groups.forEach((g, i) => {
    const row = goes + 1 + i;
    const L = columnName(i + 1);
    const x = dues.groups.find((y) => y.group?.id === g.id)!;
    d.put(0, row, named.groups[i].shown, BODY, `'${WHO}'!${L}$${split}`);
    d.put(1, row, dollars(x.was), { ...BODY, format: MONEY }, `'${WHO}'!${L}$${wasRow}`);
    d.put(2, row, dollars(x.cents), { ...BODY, format: MONEY }, `'${WHO}'!${L}$${nowRow}`);
    differ(row, x.was, x.cents, BODY);
    homes.forEach((_, k) => d.put(4 + k, row, dollars(x.each[k] / times), { ...BODY, format: MONEY }, `'${WHO}'!${L}$${parts + 1 + k}*'${WHO}'!${L}$${nowRow}/${bills}`));
  });
  const loose = dues.groups.find((x) => !x.group);
  d.put(0, none, NOBODY, BODY);
  d.put(0, sum, 'All of it', TOTAL);
  ([['B', loose?.was ?? 0, sums.was, 'was'], ['C', loose?.cents ?? 0, sums.now, 'now']] as const).forEach(([L, left, total, key], i) => {
    d.put(i + 1, none, dollars(left), { ...BODY, format: MONEY }, m ? `ROUND(${L}${sum}-SUM(${L}${goes + 1}:${L}${goes + m}),2)` : `${L}${sum}`);
    d.put(i + 1, sum, dollars(total), { ...TOTAL, format: MONEY }, `SUMPRODUCT(${inCents(key)})`);
  });
  differ(none, loose?.was ?? 0, loose?.cents ?? 0, BODY);
  differ(sum, sums.was, sums.now, TOTAL);
  homes.forEach((_, k) => {
    d.put(4 + k, none, null, BODY);
    d.put(4 + k, sum, dollars(dues.groups.reduce((s, x) => s + x.each[k], 0) / times), { ...TOTAL, format: MONEY }, m ? `SUM(${columnName(4 + k)}${goes + 1}:${columnName(4 + k)}${goes + m})` : '0');
  });
  const checks = sum + 2;
  const left = toCent(dues.left);
  const [short, fine] = ['Some costs have nobody to pay them. Look at Who pays on the Costs sheet.', 'Dues match the costs, except for rounding to the cent.'];
  d.put(0, checks, 'Does it add up?', HEAD);
  d.put(1, checks, 'For the year', { ...HEAD, align: 'right' });
  ([
    ['What the dues bring in', dues.collected, `SUMPRODUCT(${range(1, 6, 5 + n)},${range(3, 6, 5 + n)})*${bills}`],
    ['What the costs come to', dues.needed, `C${sum}`],
    ['Costs with nobody to pay them', left, m ? `ROUND(C${sum}-SUMPRODUCT(${own(whole)},${own(nowRow)}),2)` : `C${sum}`],
    ['Rounding to the cent', dues.collected - dues.needed + left, `ROUND(B${checks + 1}-B${checks + 2}+B${checks + 3},2)`],
  ] as const).forEach(([title, cents, formula], i) => {
    d.put(0, checks + 1 + i, title, BODY);
    d.put(1, checks + 1 + i, dollars(cents), { ...BODY, format: MONEY }, formula);
  });
  d.put(0, checks + 5, left ? short : fine, { bold: true }, `IF(ABS(B${checks + 3})>0,"${short}","${fine}")`);

  // The years ahead.
  const a = sheet(AHEAD, { widths: [44, ...Array.from({ length: Math.max(m, YEARS_AFTER + 1) }, () => 18)], wide: true });
  const up = 'Costs go up each year by';
  const years = Array.from({ length: YEARS_AFTER + 1 }, (_, y) => y);
  const rate = (l: Line) => l.rise_bp ?? plan.rise_bp ?? 0;
  const later = yearsAhead(rules, p.lines, plan.every, rate);
  const yearly = 7 + n + 1;
  a.put(0, 1, `${year} and the years after it`, TITLE);
  a.put(0, 2, 'A rough look: each cost goes up by its own percent on the Costs sheet, or by this one when it has none.', NOTE);
  a.put(0, 4, up, BODY);
  a.put(1, 4, plan.rise_bp === null ? null : plan.rise_bp / 10_000, input({ format: '0.00%' }));
  shown.push([AHEAD, 1, 4, up, 'how much costs go up each year', plan.rise_bp === null ? '' : String(plan.rise_bp / 10_000)]);
  a.put(0, 6, `What one home pays ${each}`, HEAD);
  years.forEach((y) => a.put(y + 1, 6, year + y, { ...HEAD, align: 'right' }));
  homes.forEach((h, k) => {
    a.put(0, 7 + k, h.shown, BODY, `'${WHO}'!$A$${kinds + k}`);
    years.forEach((y) => a.put(y + 1, 7 + k, dollars(later[y][k]), { ...BODY, format: MONEY }, `ROUND(SUMPRODUCT(${own(parts + 1 + k)},$B$${yearly + 1 + y}:$${columnName(Math.max(m, 1))}$${yearly + 1 + y})/${bills},2)`));
  });
  a.put(0, yearly, 'What each group costs in a year', HEAD);
  named.groups.forEach((g, i) => a.put(i + 1, yearly, g.shown, { ...HEAD, align: 'right' }, `'${WHO}'!${columnName(i + 1)}$${split}`));
  years.forEach((y) => {
    a.put(0, yearly + 1 + y, year + y, { ...BODY, align: 'left' });
    rules.groups.forEach((g, i) => {
      const cost = p.lines.filter((l) => l.group_id === g.id).reduce((s, l) => s + weigh(l, l.cents) * (1 + rate(l) / 10_000) ** y, 0);
      a.put(i + 1, yearly + 1 + y, dollars(cost), { ...BODY, format: MONEY }, `SUMPRODUCT(--(${costs('who')}=${columnName(i + 1)}$${yearly}),${inCents('now')},(1+ROUND(${costs('rise')},4)+(${costs('rise')}="")*$B$4)^($A${yearly + 1 + y}-$A$${yearly + 1}))`);
    });
  });

  const k = sheet(KEPT, { hidden: true });
  const write = (row: number, cells: CellValue[]) => cells.forEach((v, i) => v !== null && v !== '' && k.put(i, row, v));
  write(1, [MARK, 1, p.site, plan.id, year]);
  write(2, ['id', ...KEYS]);
  lines.forEach((l, i) => { const v = valuesOf(l, named); write(3 + i, [l.id, ...KEYS.map((key) => v[key])]); });
  shown.forEach((s, i) => write(3 + lines.length + i, ['shown', ...s]));
  [NOBODY, ...named.groups.map((g) => g.shown)].forEach((t, i) => k.put(listed, i + 1, t));
  named.funds.forEach((f, i) => k.put(listed + 1, i + 1, f.shown));

  return [d.out, c.out, w.out, a.out, k.out];
}
