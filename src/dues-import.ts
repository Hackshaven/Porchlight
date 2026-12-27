// Reads a spreadsheet of costs that someone brings back to a dues plan: the one they downloaded
// (dues-sheet.ts), or one of their own with a heading for the cost and one for the year. Reading
// changes nothing. The file is compared with the plan as it is now and with the plan as it was when
// the file was downloaded, so only what the person changed counts, and a person ticks what to save
// (pages-dues-sheet.ts). No database and no HTML here. See docs/dues.md#bringing-a-spreadsheet-back.

import { CsvError, csvRows } from './csv.ts';
import { COLUMNS, COSTS, FIELD, KEPT, KEYS, MARK, NOBODY, said, sheetLabel, tidy, valuesOf, type Named, type SheetKey, type SheetValues, type Shown } from './dues-sheet.ts';
import { toCent } from './dues.ts';
import { listWords } from './findings.ts';
import { percentText, plainAmount, readMoney, readPercent, type Line, type MoneyChoices, type MoneyColumns } from './money-records.ts';
import { MAX_COLUMNS, MAX_ROWS, readXlsx, XlsxError, type InCell, type InRows } from './xlsx.ts';

/** A row of the file that names a cost. */
export interface FileRow {
  /** Its number in the file. */
  row: number;
  /** The cost's number on the site, when the file has it. */
  id: number | null;
  /** Only the columns the file has. */
  values: Partial<SheetValues>;
}

/** What a file says. Someone looks it over before anything is saved, so it goes to that page and back as text (readKept). */
export interface CostFile {
  name: string;
  /** The sheet the costs are on. Empty for a file with no sheets. */
  sheet: string;
  /** How the file's costs were when it was downloaded, by the cost's number. Null when it isn't this plan's. */
  kept: Record<string, SheetValues> | null;
  rows: FileRow[];
  /** What to know about the file: rows left out, columns not used, rules that differ. */
  notes: string[];
}

/** The biggest file, in bytes. */
export const SHEET_LIMIT = 3_000_000;
/** The review page sends back what the file says, unpacked, and how each cost was before. That can be more than the file. */
export const REVIEW_LIMIT = 12_000_000;
const MAX_COSTS = 1000;
/** A heading is looked for this far down. */
const HEAD_WITHIN = 40;

const text = (cell: InCell | undefined) => (cell === undefined || typeof cell === 'object' ? '' : String(cell).trim());
/** Names in a sentence, and how many more there are when it's a long list. */
const some = (names: string[]) => listWords(names.length > 6 ? [...names.slice(0, 5), `${names.length - 5} more`] : names);

type Heads = Map<SheetKey | 'id', number>;

/** Which column holds what, when this row is the headings of a list of costs for `year`. */
function headsIn(cells: Map<number, InCell>, year: number): { heads: Heads; unused: string[] } | null {
  const heads: Heads = new Map();
  const unused: string[] = [];
  const has = (words: string, y: number) => new RegExp(`(?<!\\d)${y}(?!\\d)`).test(words);
  // The plain year is a surer sign than "2027 budget", so it's looked for first.
  const plain = [...cells].find(([, c]) => text(c) === String(year));
  if (plain) heads.set('now', plain[0]);
  for (const [column, cell] of [...cells].sort((a, b) => a[0] - b[0])) {
    const words = text(cell).replace(/\s+/g, ' ');
    if (!words || column === plain?.[0]) continue;
    const about = /\b(?:end(?:ed|s)?|actuals?|dues|change|spent|to date|ytd)\b/i.test(words);
    const key = COLUMNS.find((c) => c.also?.test(words))?.key ?? (about ? undefined : has(words, year) ? 'now' : has(words, year - 1) ? 'was' : undefined);
    if (key && key !== 'change' && key !== 'seen' && !heads.has(key)) heads.set(key, column);
    // The downloaded file has these two to look at, so nobody has to hear that they're not used.
    else if (!/^change$/i.test(words) && !new RegExp(`^${year - 1} (?:may end|ended) at$`).test(words)) unused.push(words);
  }
  return heads.has('name') && heads.has('now') ? { heads, unused } : null;
}

/** An amount in cents, with a minus for one below zero: a number, or "$1,250.00", "-$480" or "($480)". Null when it isn't one. */
function centsOf(cell: InCell): number | null {
  if (typeof cell === 'object') return null;
  let dollars = NaN;
  if (typeof cell === 'number') dollars = cell;
  else {
    const m = /^(\(|-)?\s*\$?\s*(-)?\s*(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?\s*\)?$/.exec(cell.trim().replace(/\u2212/g, '-'));
    if (m && (m[3] || m[4])) dollars = Number(`${(m[3] || '0').replace(/,/g, '')}${m[4] || ''}`) * (m[1] || m[2] ? -1 : 1);
  }
  return Math.abs(dollars) < 1e9 ? toCent(dollars * 100) || 0 : null;
}

/** A yearly percent in hundredths: 0.03 in a workbook, "3%" or "3" in words. In a file from here a 1 is 100%. In someone's own it's 1%. */
function riseOf(cell: InCell, fromHere: boolean): number | null {
  if (typeof cell === 'string') return readPercent(cell);
  return typeof cell === 'number' && cell >= 0 ? readPercent((toCent((cell < 1 || (fromHere && cell === 1) ? cell * 100 : cell) * 100) / 100).toFixed(2)) : null;
}

/** Reads the rows under the headings. Null when this sheet has no list of costs for `year`. */
function costsIn(rows: InRows, year: number, fromHere = false): { rows: FileRow[]; notes: string[] } | null {
  const numbers = [...rows.keys()].sort((a, b) => a - b);
  let found: ReturnType<typeof headsIn> = null;
  const head = numbers.slice(0, HEAD_WITHIN).find((n) => (found = headsIn(rows.get(n)!, year)));
  if (head === undefined || !found) return null;
  const { heads, unused } = found as NonNullable<ReturnType<typeof headsIn>>;
  const out: FileRow[] = [];
  const [unread, unsaved, totals, empty]: string[][] = [[], [], [], []];
  for (const n of numbers) {
    if (n <= head) continue;
    const cells = rows.get(n)!;
    const values: Partial<SheetValues> = {};
    const bad: string[] = [];
    for (const [key, column] of heads) {
      if (key === 'id') continue;
      const cell = cells.get(column) ?? '';
      if (typeof cell === 'object') bad.push(cell.problem);
      else if (cell === '') values[key] = '';
      else if (key === 'was' || key === 'now' || key === 'rise') {
        const read = key === 'rise' ? riseOf(cell, fromHere) : centsOf(cell);
        if (read === null) bad.push(`${sheetLabel(key, year)} is "${String(cell).slice(0, 30)}"`);
        else values[key] = String(read);
      } else values[key] = key === 'who' && String(cell).trim().toLowerCase() === NOBODY.toLowerCase() ? '' : tidy(key, String(cell));
    }
    const id = Number(text(cells.get(heads.get('id') ?? -1)));
    const amounts = Boolean(values.now || values.was);
    const called = values.name ? `row ${n}, ${values.name}` : `row ${n}`;
    if (!bad.length && !Object.values(values).some(Boolean)) continue;
    if (bad.includes('unsaved')) unsaved.push(called);
    else if (bad.includes('error')) unread.push(`${called} (a formula there has an error)`);
    else if (bad.length) unread.push(`${called} (${listWords(bad)})`);
    else if (!values.name) unread.push(`${called} (it has no name)`);
    else if (!id && /^(?:sub|grand )?-?totals?\b/i.test(values.name)) totals.push(called);
    else if (!id && !amounts && !values.who) empty.push(called);
    else out.push({ row: n, id: Number.isInteger(id) && id > 0 ? id : null, values });
  }
  return {
    rows: out,
    notes: [
      ...(unread.length ? [`These rows couldn't be read, so they were left out: ${some(unread)}.`] : []),
      ...(unsaved.length ? [`The file has formulas without their answers in ${some(unsaved)}, so ${unsaved.length === 1 ? 'that row was' : 'those rows were'} left out. Open the file in Excel, Google Sheets or LibreOffice, save it, and bring it again.`] : []),
      ...(totals.length ? [`These look like totals, so they were left out: ${some(totals)}.`] : []),
      ...(empty.length ? [`These have no amount, so they were left out: ${some(empty)}.`] : []),
      ...(unused.length ? [`These columns aren't used: ${some(unused)}.`] : []),
    ],
  };
}

/** What the hidden sheet of a downloaded file says: which plan it was, its costs, and the rules it showed. */
function keptIn(rows: InRows): { site: string; plan: number; year: string; costs: Record<string, SheetValues>; shown: Shown[] } | null {
  const cells = (n: number) => rows.get(n) || new Map<number, InCell>();
  const [first, keys] = [cells(1), [...cells(2)].map(([column, c]) => [column, text(c)] as const)];
  if (text(first.get(0)) !== MARK) return null;
  const costs: Record<string, SheetValues> = {};
  const shown: Shown[] = [];
  for (const [n, row] of rows) {
    const mark = text(row.get(0));
    // A cell keeps its spaces and line breaks here, because it's compared letter by letter.
    const whole = (column: number) => (typeof row.get(column) === 'object' ? '' : String(row.get(column) ?? ''));
    if (n > 2 && /^\d+$/.test(mark)) costs[mark] = Object.fromEntries(KEYS.map((k) => [k, whole(keys.find(([, name]) => name === k)?.[0] ?? -1)])) as SheetValues;
    if (n > 2 && mark === 'shown') shown.push([whole(1), Number(whole(2)), Number(whole(3)), whole(4), whole(5), whole(6)]);
  }
  return { site: text(first.get(2)), plan: Number(text(first.get(3))), year: text(first.get(4)), costs, shown };
}

const NOT_A_SHEET = "That file isn't an Excel workbook or a CSV file. In Google Sheets, choose File, Download, Microsoft Excel. In Numbers, choose File, Export To, Excel. In LibreOffice, save it as Excel (.xlsx).";

/** Reads a file someone chose. `problem` says why it can't be used. */
export async function readCostFile(bytes: Uint8Array<ArrayBuffer>, name: string, plan: { id: number; year: number; site: string }): Promise<{ file: CostFile } | { problem: string }> {
  const starts = (...b: number[]) => b.every((x, i) => bytes[i] === x);
  const head = `The file needs a row of headings with "Cost" and "${plan.year}" in it, and a cost on each row below.`;
  const tooMany = `That's more than ${MAX_COSTS.toLocaleString('en-US')} costs, which is more than this takes at once.`;
  const tooFar = `goes past row ${MAX_ROWS.toLocaleString('en-US')} or has more than ${MAX_COLUMNS} columns, which is more than this reads.`;
  if (!bytes.length) return { problem: 'That file is empty.' };
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) return { problem: 'That file is in the old Excel format, or it has a password. Save it as an Excel workbook (.xlsx) with no password, and choose that.' };
  if (!starts(0x50, 0x4b)) {
    let words: string;
    try {
      words = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      // Excel on Windows saves CSV files in this one.
      words = new TextDecoder('windows-1252').decode(bytes);
    }
    if (/\u0000|^%PDF|^\s*</.test(words)) return { problem: NOT_A_SHEET };
    try {
      const rows: InRows = new Map();
      let n = 0;
      for (const row of csvRows(words)) {
        n++;
        const cells = new Map<number, InCell>();
        for (const [column, words] of row.entries()) {
          const cell = words.trim();
          if (!cell) continue;
          if (n > MAX_ROWS || column >= MAX_COLUMNS) return { problem: `That file ${tooFar} Put the costs in a file of their own, and bring that.` };
          cells.set(column, cell);
        }
        if (cells.size) rows.set(n, cells);
      }
      const read = costsIn(rows, plan.year);
      if (!read) return { problem: head };
      return read.rows.length > MAX_COSTS ? { problem: tooMany } : { file: { name, sheet: '', kept: null, ...read } };
    } catch (err) {
      if (err instanceof CsvError) return { problem: err.message };
      throw err;
    }
  }
  try {
    const sheets = await readXlsx(bytes);
    const hidden = sheets.find((s) => s.name === KEPT);
    const kept = hidden && keptIn(await hidden.rows());
    // The sheet called Costs comes first, whatever order they're in now.
    const open = sheets.filter((s) => !s.hidden && s !== hidden).sort((a, b) => Number(b.name === COSTS) - Number(a.name === COSTS)).slice(0, 20);
    for (const s of open) {
      const rows = await s.rows();
      const read = costsIn(rows, plan.year, Boolean(kept));
      if (!read) continue;
      // Costs that weren't read would look like costs someone took out.
      if (rows.cut) return { problem: `The "${s.name}" sheet ${tooFar} Put the costs on a sheet of their own, and bring that.` };
      if (read.rows.length > MAX_COSTS) return { problem: tooMany };
      const ours = kept && kept.site === plan.site && kept.plan === plan.id;
      const notes = kept && !ours ? [`This file came from another plan${kept.year ? `, for ${kept.year}` : ''}, so its costs are matched by name.`, ...read.notes] : read.notes;
      if (ours) {
        const differ = await changedRules(kept.shown, sheets);
        if (differ.length) notes.push(`The file also changes ${some(differ)}. A file brings back costs only, so that isn't saved, and the dues below don't count it.`);
      }
      const file = { name, sheet: s.name, kept: ours ? kept.costs : null, rows: read.rows, notes };
      return new TextEncoder().encode(JSON.stringify(file)).length > REVIEW_LIMIT - 200_000 ? { problem: 'The notes in that file are longer than this can take at once. Shorten them, and bring it again.' } : { file };
    }
    return { problem: kept && kept.year !== String(plan.year) ? `That file is for ${kept.year}, and this plan is for ${plan.year}. Open the ${kept.year} plan and bring it there.` : head };
  } catch (err) {
    if (err instanceof XlsxError) return { problem: err.other ? NOT_A_SHEET : 'That file is damaged or too big to read. Open it in your spreadsheet program, save it as a new Excel workbook (.xlsx), and choose that.' };
    throw err;
  }
}

/** The rules and settings that say something else in the file than when it was downloaded. */
async function changedRules(shown: Shown[], sheets: Array<{ name: string; rows(): Promise<InRows> }>): Promise<string[]> {
  const read = new Map<string, InRows>();
  const out = new Set<string>();
  for (const [name, column, row, rowName, called, value] of shown) {
    if (!read.has(name)) read.set(name, (await sheets.find((s) => s.name === name)?.rows()) ?? new Map());
    const cells = read.get(name)!.get(row);
    // Someone moved the rows, so which rule is which can't be told from here. A name whose answer wasn't saved is taken as it was.
    const first = cells?.get(0);
    if (typeof first !== 'object' && text(first) !== rowName) return [`how the "${name}" sheet is laid out`];
    // An empty cell and a zero say the same, and a program may write a percent with more digits.
    const now = text(cells?.get(column));
    if (now !== value && !(Math.abs(Number(now) - Number(value)) < 1e-9)) out.add(called);
  }
  return [...out];
}

/** A file that went to the review page and came back with it. Null when it isn't one. */
export function readKept(json: string): CostFile | null {
  const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const values = (v: unknown): v is Partial<SheetValues> => record(v) && Object.entries(v).every(([k, x]) => (KEYS as readonly string[]).includes(k) && typeof x === 'string');
  try {
    const f = JSON.parse(json) as unknown;
    if (!record(f) || typeof f.name !== 'string' || typeof f.sheet !== 'string' || !Array.isArray(f.rows) || f.rows.length > MAX_COSTS || !Array.isArray(f.notes)) return null;
    if (!f.notes.every((n) => typeof n === 'string') || (f.kept !== null && !(record(f.kept) && Object.values(f.kept).every(values)))) return null;
    const fine = f.rows.every((r) => record(r) && Number.isInteger(r.row) && (r.id === null || Number.isInteger(r.id)) && values(r.values) && ['was', 'now', 'rise'].every((k) => /^(?:-?\d{1,12})?$/.test((r.values as SheetValues)[k as SheetKey] ?? '')));
    return fine ? (f as unknown as CostFile) : null;
  } catch {
    return null;
  }
}

// Comparing.

export interface CostEdit {
  line: Line;
  /** The whole cost as it would be saved. */
  row: MoneyColumns;
  changes: Array<{ label: string; old: string; now: string }>;
  /** What was changed or added on the site after the file was downloaded, that this would write over. */
  over: string[];
}

export interface NewCost {
  /** The file's row. */
  at: number;
  row: MoneyColumns;
  facts: Array<{ label: string; value: string }>;
  /** A cost by this name was archived here, so this may be the same one again. */
  gone: boolean;
}

export interface Compared {
  edits: CostEdit[];
  adds: NewCost[];
  /** Costs the plan has and the file doesn't. */
  missing: Line[];
  same: number;
  /** Rows that can't be saved as they are. */
  problems: string[];
}

/** What a file would change in a plan's costs. */
export function compareCosts(file: CostFile, year: number, lines: Line[], archived: Line[], named: Named, choices: MoneyChoices): Compared {
  const out: Compared = { edits: [], adds: [], missing: [], same: 0, problems: [] };
  const byId = new Map(lines.map((l) => [l.id, l]));
  const gone = new Map(archived.map((l) => [l.id, l]));
  const low = (s: string) => s.toLowerCase();
  const pairs = new Map<FileRow, Line | null>();
  const again = new Set<FileRow>();
  const taken = new Set<number>();
  const pair = (r: FileRow, l: Line | null) => {
    pairs.set(r, l);
    if (l) taken.add(l.id);
  };
  // The numbers count only in this plan's own file. Another plan's may be the same as some of these by chance.
  for (const id of file.kept ? byId.keys() : []) {
    const same = file.rows.filter((r) => r.id === id);
    if (!same.length) continue;
    // Someone who copies a row to start a new cost copies its number too. The one that kept its name is the old one.
    const was = low(file.kept![id]?.name ?? byId.get(id)!.name);
    pair(same.find((r) => low(r.values.name || '') === was) ?? same[0], byId.get(id)!);
  }
  const unclear = new Set<string>();
  for (const r of file.rows) {
    if (pairs.has(r)) continue;
    const old = file.kept && r.id !== null && gone.get(r.id);
    if (old) {
      out.problems.push(`${old.name} was archived here, so its row was left out. To use it, open the plan and bring it back to the list first.`);
      continue;
    }
    // The name says which cost it is. In a file from here, a row someone added is a new cost, unless the plan got one
    // by that name after the download: that's how a cost looks when the same file is brought back a second time.
    const name = low(r.values.name || '');
    const added = file.kept && (r.id === null || byId.has(r.id));
    const called = (l: Line) => low(l.name) === name && !(added && file.kept![l.id]);
    const alike = lines.filter((l) => !taken.has(l.id) && called(l));
    if (alike.length > 1 || unclear.has(name)) {
      out.problems.push(`The plan has more than one cost called ${r.values.name}, so row ${r.row} was left out. Change that one on the site.`);
      unclear.add(name);
      alike.forEach((l) => taken.add(l.id));
    } else {
      pair(r, alike[0] ?? null);
      if (!alike.length && archived.some(called)) again.add(r);
    }
  }

  for (const r of file.rows) {
    const line = pairs.get(r);
    if (line === undefined) continue;
    const where = `Row ${r.row}, ${r.values.name}`;
    const before = line && file.kept?.[line.id];
    const now = line && valuesOf(line, named);
    const next: SheetValues = now ? { ...now } : { name: '', who: '', was: '', now: '', rise: '', fund: '', heading: '', accounts: '', note: '' };
    const changed: SheetKey[] = [];
    for (const key of KEYS) {
      const v = r.values[key];
      if (v === undefined || v === next[key]) continue;
      // An empty cell in someone's own spreadsheet says nothing. In a file from here, someone emptied it.
      if (before ? v === before[key] : !v) continue;
      next[key] = v;
      changed.push(key);
    }
    if (line && !changed.length) {
      out.same++;
      continue;
    }
    const wrong: string[] = [];
    const idOf = (list: Named['groups'], key: 'who' | 'fund', what: string) => {
      const name = next[key];
      const hit = list.find((x) => low(x.shown) === low(name));
      if (name && !hit) wrong.push(list.length ? `there's no ${what} called "${name}" here. ${list.length === 1 ? `The only one is ${list[0].shown}` : `They are ${listWords(list.map((x) => x.shown))}`}` : `the site has no ${what}s yet, and the file says "${name}"`);
      return hit?.id ?? null;
    };
    const group = idOf(named.groups, 'who', 'group');
    const fund = idOf(named.funds, 'fund', 'reserve fund');
    const [was, sum] = [Number(next.was), Number(next.now)];
    if (was * sum < 0) wrong.push('it comes in one year and goes out the other. Give both amounts a minus if it comes in, or neither if it goes out');
    const flow = sum || was ? ((sum || was) < 0 ? 'income' : 'cost') : line?.flow ?? 'cost';
    const plain = (cents: string) => (cents ? plainAmount(Math.abs(Number(cents))) : '');
    const typed: Record<string, string> = {
      name: next.name, flow, group_id: String(group ?? ''), cents: plain(next.now), was_cents: plain(next.was), rise_bp: next.rise ? percentText(Number(next.rise)) : '',
      fund_id: String(fund ?? ''), heading: next.heading, accounts: next.accounts, note: next.note,
    };
    const { row: read, problems } = readMoney('line', (key) => typed[key], choices);
    if (wrong.length || !read) {
      out.problems.push(`${where}: ${wrong.length ? `${listWords(wrong)}.` : problems.join(' ')} The row was left out.`);
      continue;
    }
    // The dues are worked out from this row before it's saved, and they go by the groups' numbers.
    const row = { ...read, group_id: group, fund_id: fund };
    // A cost whose group or fund is archived shows none in the file. It keeps the one it has unless the file names another.
    if (line && !changed.includes('who')) row.group_id = line.group_id;
    if (line && !changed.includes('fund')) row.fund_id = line.fund_id;
    if (!line || !now) {
      out.adds.push({ at: r.row, row, facts: KEYS.filter((k) => k !== 'name' && (next[k] || k === 'who')).map((k) => ({ label: sheetLabel(k, year), value: said(k, next[k]) })), gone: again.has(r) });
      continue;
    }
    out.edits.push({
      line, row,
      changes: [
        ...changed.map((k) => ({ label: sheetLabel(k, year), old: said(k, now[k]), now: said(k, next[k]) })),
        ...(flow === line.flow ? [] : [{ label: 'What it is', old: line.flow === 'income' ? 'Comes in' : 'A cost', now: flow === 'income' ? 'Comes in' : 'A cost' }]),
      ],
      over: file.kept ? changed.filter((k) => before?.[k] !== now[k]).map((k) => sheetLabel(k, year)) : [],
    });
  }
  // A cost added here after the download can't be in the file.
  out.missing = lines.filter((l) => !taken.has(l.id) && (!file.kept || file.kept[l.id]));
  return out;
}

/** The plan's costs with some of a file's changes in them, to work out the dues. */
export function costsWith(lines: Line[], edits: CostEdit[], adds: NewCost[], drops: Line[]): Line[] {
  const next = new Map(edits.map((x) => [x.line.id, x.row]));
  const off = new Set(drops.map((l) => l.id));
  return [
    ...lines.filter((l) => !off.has(l.id)).map((l) => ({ ...l, ...next.get(l.id) }) as Line),
    ...adds.map((a) => ({ ...a.row, id: -a.at }) as unknown as Line),
  ];
}

