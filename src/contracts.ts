// The board's vendor contracts: what each is for, when it ends, how much notice it takes and what it
// costs. Everything here reads and writes the records database, or works dates out from it; nothing
// here renders HTML. What nobody has found in a document stays empty and shows as unknown. See
// docs/board.md#contracts.

import type { Database } from './db.ts';
import { daysBetween, dueDate, isDay } from './clocks.ts';
import { toCsv } from './csv.ts';
import { dayLabel, money } from './findings.ts';
import { stamp } from './signin.ts';
import { documentsText, type Along, type BoardFile } from './board-files.ts';

/** What happens on the end date. */
export type AtEnd = 'renews' | 'ends' | 'open';
/** What one price pays for. */
export type CostPer = 'month' | 'quarter' | 'year' | 'term' | 'varies';
/** The best copy of the contract the board has. */
export type Paper = 'signed' | 'unsigned' | 'none';

export interface VendorContract {
  id: number;
  service: string;
  vendor: string;
  starts_on: string | null;
  ends_on: string | null;
  at_end: AtEnd | null;
  notice_days: number | null;
  notice: string | null;
  cost_cents: number | null;
  cost_per: CostPer | null;
  /** The year the price is for, when the dates aren't known. */
  price_year: number | null;
  cost_note: string | null;
  budget_line: string | null;
  paper: Paper;
  links: string | null;
  note: string | null;
  revision: number;
  archived: number;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

/** What a person fills in, in the order the form asks. Contracts have the same columns in every community. */
export const CONTRACT_FIELDS = [
  ['service', 'What it covers'],
  ['vendor', 'Vendor'],
  ['starts_on', 'Starts'],
  ['ends_on', 'Ends'],
  ['at_end', 'What happens at the end'],
  ['notice_days', 'Days of notice'],
  ['notice', 'How to give notice'],
  ['cost', 'Price'],
  ['cost_per', 'What the price is for'],
  ['price_year', 'Year of the price'],
  ['cost_note', 'About the price'],
  ['budget_line', 'Budget lines'],
  ['paper', 'The copy we have'],
  ['links', 'Documents'],
  ['note', 'Notes'],
] as const;
export type ContractKey = (typeof CONTRACT_FIELDS)[number][0];
export type ContractValues = Record<ContractKey, string>;

export const contractLabel = (key: string): string => CONTRACT_FIELDS.find(([k]) => k === key)?.[1] || key;

/** The menus' choices, in the words the pages use. */
export const AT_END: Record<AtEnd, string> = {
  renews: 'It renews by itself unless someone gives notice',
  ends: 'It ends unless both sides agree to a new one',
  open: 'It has no end date, and runs until someone ends it',
};
export const COST_PER: Record<CostPer, string> = { month: 'A month', quarter: 'Three months', year: 'A year', term: 'The whole contract', varies: 'It varies, such as hourly work' };
export const PAPER: Record<Paper, string> = { signed: 'A signed copy', unsigned: 'Only an unsigned copy or a proposal', none: 'Nothing on file' };

const LONG = new Set<ContractKey>(['links', 'note']);
const LIMITS: Partial<Record<ContractKey, number>> = { service: 80, vendor: 120 };
export const limitOf = (key: ContractKey) => LIMITS[key] ?? (LONG.has(key) ? 4000 : 400);

const plainAmount = (cents: number) => money(cents).replace(/\.00$/, '');

/** A contract as its form holds it: text for every field, empty where it isn't known. */
export function valuesOf(c: VendorContract): ContractValues {
  return {
    service: c.service,
    vendor: c.vendor,
    starts_on: c.starts_on || '',
    ends_on: c.ends_on || '',
    at_end: c.at_end || '',
    notice_days: c.notice_days === null ? '' : String(c.notice_days),
    notice: c.notice || '',
    cost: c.cost_cents === null ? '' : plainAmount(c.cost_cents),
    cost_per: c.cost_per || '',
    price_year: c.price_year ? String(c.price_year) : '',
    cost_note: c.cost_note || '',
    budget_line: c.budget_line || '',
    paper: c.paper,
    links: c.links || '',
    note: c.note || '',
  };
}

/** A field's value the way people read it, for the history and the spreadsheet. */
export function shownValue(key: ContractKey, value: string): string {
  if (!value) return '';
  if (key === 'starts_on' || key === 'ends_on') return dayLabel(value);
  if (key === 'at_end') return AT_END[value as AtEnd] || value;
  if (key === 'cost_per') return COST_PER[value as CostPer] || value;
  if (key === 'paper') return PAPER[value as Paper] || value;
  return value;
}

/** "$1,079", "1079.5" or "1,079.50" in cents. Null when it isn't an amount. */
export function readAmount(text: string): number | null {
  const m = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim());
  return m ? Number(m[1].replace(/,/g, '')) * 100 + Number((m[2] || '').padEnd(2, '0')) : null;
}

type Columns = Omit<VendorContract, 'id' | 'revision' | 'archived' | 'created_at' | 'created_by' | 'updated_at' | 'updated_by'>;

/** Reads a contract's form: what was typed, tidied, and the row to save when nothing is wrong with it. */
export function readContract(field: (key: string) => unknown): { values: ContractValues; row: Columns | null; problems: string[] } {
  const values = Object.fromEntries(CONTRACT_FIELDS.map(([key]) => {
    const text = String(field(key) ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
    return [key, (LONG.has(key) ? text : text.replace(/\s+/g, ' ')).slice(0, limitOf(key))];
  })) as ContractValues;
  const problems: string[] = [];
  if (!values.service) problems.push('Say what the contract covers, such as Landscaping.');
  if (!values.vendor) problems.push('Name the vendor.');
  for (const key of ['starts_on', 'ends_on'] as const) {
    if (values[key] && !isDay(values[key])) problems.push(`Choose the day it ${key === 'starts_on' ? 'starts' : 'ends'} again, or leave it empty if it isn't known.`);
  }
  if (isDay(values.starts_on) && isDay(values.ends_on) && values.ends_on < values.starts_on) problems.push('It ends before it starts. Check the two dates.');
  const oneOf = <T extends string>(key: ContractKey, choices: Record<T, string>): T | null => {
    if (!values[key]) return null;
    if (Object.hasOwn(choices, values[key])) return values[key] as T;
    problems.push(`Choose "${contractLabel(key)}" from the menu.`);
    return null;
  };
  const at_end = oneOf<AtEnd>('at_end', AT_END);
  const cost_per = oneOf<CostPer>('cost_per', COST_PER);
  const paper = oneOf<Paper>('paper', PAPER) || 'none';
  values.paper = paper;
  if (at_end === 'open' && values.ends_on) problems.push('It has an end date, and also says that it has none. Clear one of the two.');
  const days = /^(\d{1,3})(?: days?)?$/i.exec(values.notice_days);
  if (values.notice_days && !days) problems.push('Write the notice as a number of days, such as 30, or leave it empty if it isn\'t known.');
  const cents = values.cost ? readAmount(values.cost) : null;
  if (values.cost && cents === null) problems.push('Write the price as an amount, such as $1,250 or 1250.50. Words about it go in "About the price".');
  if (cents !== null && !cost_per) problems.push('Say what the price is for, such as a month or a year.');
  if (cents !== null && cost_per === 'varies') problems.push('The price has an amount, and also says that it varies. Clear the amount, or say what it pays for.');
  if (values.cost_per && cost_per !== 'varies' && !values.cost) problems.push('Write the price, or clear what it is for if it isn\'t known.');
  const year = /^(?:19|20)\d\d$/.test(values.price_year) ? Number(values.price_year) : null;
  if (values.price_year && !year) problems.push('Write the year of the price in four digits, such as 2027, or leave it empty.');
  if (problems.length) return { values, row: null, problems };
  const text = (key: ContractKey) => values[key] || null;
  return {
    values,
    problems,
    row: {
      service: values.service, vendor: values.vendor, starts_on: text('starts_on'), ends_on: text('ends_on'), at_end,
      notice_days: days ? Number(days[1]) : null, notice: text('notice'), cost_cents: cents, cost_per, price_year: year, cost_note: text('cost_note'),
      budget_line: text('budget_line'), paper, links: text('links'), note: text('note'),
    },
  };
}

// Reading and saving.

export async function listContracts(db: Database, archived = false): Promise<VendorContract[]> {
  return (await db.prepare('SELECT * FROM board_contracts WHERE archived = ? ORDER BY service, starts_on, id').bind(archived ? 1 : 0).all<VendorContract>()).results;
}

export async function getContract(db: Database, id: number): Promise<VendorContract | null> {
  return db.prepare('SELECT * FROM board_contracts WHERE id = ?').bind(id).first<VendorContract>();
}

const COLUMNS = ['service', 'vendor', 'starts_on', 'ends_on', 'at_end', 'notice_days', 'notice', 'cost_cents', 'cost_per', 'price_year', 'cost_note', 'budget_line', 'paper', 'links', 'note'] as const;

export async function addContract(db: Database, row: Columns, actor: string, now = new Date(), files?: Along): Promise<number> {
  const at = stamp(now);
  const [made] = await db.batch<{ id: number }>([
    db.prepare(`INSERT INTO board_contracts (${COLUMNS.join(', ')}, created_at, created_by, updated_at, updated_by) VALUES (${COLUMNS.map(() => '?').join(', ')}, ?, ?, ?, ?) RETURNING id`)
      .bind(...COLUMNS.map((c) => row[c] ?? null), at, actor, at, actor),
    // IDs only go up, so the newest row is the one just added.
    db.prepare("INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT 'contract', MAX(id), ?, ?, 'added' FROM board_contracts").bind(at, actor),
    ...(files ? [files.keep({ sql: 'SELECT CAST(MAX(id) AS TEXT) FROM board_contracts', values: [] }), files.told] : []),
  ]);
  return made.results[0].id;
}

/** Saves a contract over `was`, and records each changed field. False when someone else saved it since, and then nothing is. */
export async function updateContract(db: Database, was: VendorContract, row: Columns, actor: string, now = new Date(), files?: Along): Promise<boolean> {
  const [old, next] = [valuesOf(was), valuesOf({ ...was, ...row })];
  const changed = CONTRACT_FIELDS.map(([key]) => key).filter((key) => old[key] !== next[key]);
  if (!changed.length && !files) return true;
  const at = stamp(now);
  const found = [was.id, was.revision];
  const done = await db.batch<{ id: number }>([
    // The files and the history go first, while the old revision still matches.
    ...(files ? [files.keep({ sql: 'SELECT CAST(id AS TEXT) FROM board_contracts WHERE id = ? AND revision = ?', values: found }), files.told] : []),
    ...changed.map((key) =>
      db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new)
          SELECT 'contract', id, ?, ?, 'changed', ?, ?, ? FROM board_contracts WHERE id = ? AND revision = ?`)
        .bind(at, actor, key, shownValue(key, old[key]) || null, shownValue(key, next[key]) || null, ...found)),
    changed.length
      ? db.prepare(`UPDATE board_contracts SET ${COLUMNS.map((c) => `${c} = ?`).join(', ')}, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ? AND revision = ? RETURNING id`)
        .bind(...COLUMNS.map((c) => row[c]), at, actor, ...found)
      : db.prepare('SELECT id FROM board_contracts WHERE id = ? AND revision = ?').bind(...found),
  ]);
  return done[done.length - 1].results.length > 0;
}

/** Moves a contract off the list, or back. Nothing is deleted. */
export async function archiveContract(db: Database, id: number, archived: boolean, actor: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  const [to, from] = archived ? [1, 0] : [0, 1];
  await db.batch([
    db.prepare("INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT 'contract', id, ?, ?, ? FROM board_contracts WHERE id = ? AND archived = ?").bind(at, actor, archived ? 'archived' : 'restored', id, from),
    db.prepare('UPDATE board_contracts SET archived = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ? AND archived = ?').bind(to, at, actor, id, from),
  ]);
}

// Where each contract stands on a day.

/** Days ahead that a notice deadline, or an end with nothing after it, is worth a look. */
const NOTICE_AHEAD = 60;
const END_AHEAD = 90;
/** A contract for the same thing that starts this long before another ends, or later, comes after it. */
const OVERLAP = 45;

export interface Look {
  tone: 'late' | 'soon';
  label: string;
  text: string;
  /** The day it's about. */
  when: string;
}

export interface ContractView {
  contract: VendorContract;
  phase: 'upcoming' | 'current' | 'ended';
  /** The one that comes after it, for the same thing. */
  next: VendorContract | null;
  /** The last day to give notice so that it ends on its end date. Null when it isn't known, or there's nothing to stop. */
  noticeBy: string | null;
  /** What to do about it, when something is. */
  look: Look | null;
}

/** Whether two names are the same one, typed a little differently. */
export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The day a contract counts from: its start, or the first day of the year its price is for. */
export const startOf = (c: VendorContract): string | null => c.starts_on || (c.price_year ? `${c.price_year}-01-01` : null);
const orderOf = (c: VendorContract) => startOf(c) || c.ends_on || '';

function comesAfter(c: VendorContract, all: VendorContract[]): VendorContract | null {
  const start = startOf(c);
  const later = all.filter((o) => {
    if (o.id === c.id || !same(o.service, c.service)) return false;
    const from = startOf(o);
    // With no end known, only the same vendor's newer one replaces it. Two vendors may both be at work.
    // A price for one year is different: any later one for the same thing replaces it.
    if (!c.ends_on) return Boolean(from && start && from > start && (same(o.vendor, c.vendor) || !c.starts_on));
    // One that is over by the time this one ends is a short job beside it, not what follows.
    if (o.ends_on && o.ends_on <= c.ends_on) return false;
    if (from) return from >= dueDate(c.ends_on, -OVERLAP, 'calendar') && from > (start || '');
    return Boolean(o.ends_on);
  });
  return later.sort((a, b) => orderOf(a).localeCompare(orderOf(b)))[0] || null;
}

/** Whether a contract runs at some point in a year, as far as anyone knows. With no end known, it runs until the next one starts. */
export function runsIn({ contract: c, next }: ContractView, year: string): boolean {
  const [start, then] = [startOf(c), next && startOf(next)];
  if (start && start > `${year}-12-31`) return false;
  return c.ends_on ? c.ends_on >= `${year}-01-01` : !then || then > `${year}-01-01`;
}

function lookAt(v: Omit<ContractView, 'look'>, day: string): Look | null {
  const { contract: c, next, noticeBy } = v;
  if (v.phase === 'ended') {
    if (next || !c.ends_on) return null;
    return {
      tone: 'late',
      label: `Ended ${dayLabel(c.ends_on)}`,
      text: c.at_end === 'renews' ? 'It renews by itself, so it may still be running. Find out until when, then change its dates here.' : 'No newer one is here. Add the new contract, or archive this one if the work is over.',
      when: c.ends_on,
    };
  }
  if (!c.ends_on) return null;
  const ends = dayLabel(c.ends_on);
  const goesOn = Boolean(next && same(next.vendor, c.vendor));
  const unsigned = next && next.paper !== 'signed' ? `The next one, with ${next.vendor}, has no signed copy on file yet.` : '';
  // With the same vendor's next contract signed, there's nothing to stop. A proposal settles nothing.
  // A long notice can be due before the contract even starts.
  if (noticeBy && noticeBy >= day && daysBetween(day, noticeBy) <= NOTICE_AHEAD && !(goesOn && !unsigned)) {
    const stop = c.at_end === 'renews' ? `Without ${c.notice_days} days' notice, it renews by itself after ${ends}.` : `That is ${c.notice_days} days before it ends on ${ends}. Whether it renews by itself isn't known.`;
    return {
      tone: 'soon',
      label: `Give notice by ${dayLabel(noticeBy)}`,
      text: unsigned ? `${stop} ${unsigned}` : stop,
      when: noticeBy,
    };
  }
  if (v.phase === 'upcoming' || daysBetween(day, c.ends_on) > END_AHEAD) return null;
  let text = '';
  // Someone else taking over doesn't stop this one from renewing.
  if (c.at_end === 'renews' && !noticeBy && !goesOn) text = `It renews by itself, and how much notice it takes to stop that isn't known.${unsigned ? ` ${unsigned}` : ''}`;
  else if (next) text = unsigned;
  else if (c.at_end !== 'renews') text = c.at_end === 'ends' ? 'It ends unless both sides agree to a new one, and nothing is lined up after it.' : "Nothing is lined up after it, and what happens then isn't known.";
  return text ? { tone: 'soon', label: `Ends ${ends}`, text, when: c.ends_on } : null;
}

export function contractViews(contracts: VendorContract[], day: string): ContractView[] {
  return contracts.map((c) => {
    const next = comesAfter(c, contracts);
    const [start, then] = [startOf(c), next && startOf(next)];
    const over = c.ends_on ? c.ends_on < day : Boolean(then && then <= day);
    const stops = c.ends_on && c.notice_days !== null && c.at_end !== 'ends';
    const view = {
      contract: c,
      phase: over ? 'ended' as const : start && start > day ? 'upcoming' as const : 'current' as const,
      next,
      noticeBy: stops ? dueDate(c.ends_on!, -c.notice_days!, 'calendar') : null,
    };
    return { ...view, look: lookAt(view, day) };
  });
}

/** Contracts for one thing, the earliest first. */
export interface ContractGroup {
  service: string;
  views: ContractView[];
}

function byService(views: ContractView[]): ContractGroup[] {
  const groups = new Map<string, ContractView[]>();
  for (const v of views) {
    const key = v.contract.service.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) || []), v]);
  }
  return [...groups.values()].map((list) => ({ service: list[0].contract.service, views: [...list].sort((a, b) => orderOf(a.contract).localeCompare(orderOf(b.contract))) }));
}

/** The contracts by what they're for, the one with the soonest date to act on first and those with no date last. */
export function contractGroups(views: ContractView[], day: string): ContractGroup[] {
  const soonest = (list: ContractView[]) =>
    list.map((v) => {
      if (v.look) return v.look.when;
      if (v.phase === 'ended') return '9999';
      return v.noticeBy && v.noticeBy >= day ? v.noticeBy : v.contract.ends_on || (v.contract.at_end === 'open' ? '9998' : '9999');
    }).sort()[0];
  return byService(views).sort((a, b) => soonest(a.views).localeCompare(soonest(b.views)) || a.service.localeCompare(b.service));
}

/** When a contract starts, in words: "from January 1, 2027", or "for 2027" when only its year is known. */
export const startWords = (c: VendorContract): string => (c.starts_on ? `from ${dayLabel(c.starts_on)}` : c.price_year ? `for ${c.price_year}` : '');

/** A contract's name where several are listed. One that hasn't started says when it will. */
export const contractName = (v: ContractView) => `${v.contract.service} with ${v.contract.vendor}${v.phase === 'upcoming' ? `, ${startWords(v.contract)}` : ''}`;

/** What nobody has found yet about the contracts that are running or coming, to ask for. */
export function contractGaps(views: ContractView[]): Array<{ what: string; names: string[] }> {
  const live = views.filter((v) => v.phase !== 'ended');
  const which = (test: (c: VendorContract) => boolean) => live.filter((v) => test(v.contract)).map(contractName);
  return [
    { what: 'A signed copy', names: which((c) => c.paper !== 'signed') },
    { what: 'When it ends', names: which((c) => !c.ends_on && c.at_end !== 'open') },
    { what: 'How much notice it takes', names: which((c) => c.notice_days === null) },
    { what: 'What it costs', names: which((c) => c.cost_cents === null && c.cost_per !== 'varies') },
  ].filter((g) => g.names.length);
}

/** About what a contract costs in a year, in cents. One price for a whole job that has only a year is that year's. Null when it varies, isn't known, or covers more than a year at one price. */
export function yearlyCents(c: VendorContract): number | null {
  if (c.cost_cents === null) return null;
  switch (c.cost_per) {
    case 'month': return c.cost_cents * 12;
    case 'quarter': return c.cost_cents * 4;
    case 'year': return c.cost_cents;
    case 'term':
      if (c.starts_on && c.ends_on) return daysBetween(c.starts_on, c.ends_on) <= 366 ? c.cost_cents : null;
      return c.price_year ? c.cost_cents : null;
    default: return null;
  }
}

/** The price in a few words, such as "$1,400 a month". Empty when nobody knows it. */
export function costWords(c: VendorContract): string {
  if (c.cost_per === 'varies') return 'Varies';
  if (c.cost_cents === null) return '';
  return `${plainAmount(c.cost_cents)} ${{ month: 'a month', quarter: 'every 3 months', year: 'a year', term: 'in all' }[c.cost_per!]}`;
}

// What each thing has cost over the years.

export interface PricePoint {
  view: ContractView;
  /** When the price held, such as "Aug 2025 to Jul 2026", "2027" or "Until Jun 2017". Empty when no document says. */
  when: string;
  /** For a year, in cents, to compare one contract with another. Null when it varies or nobody knows it. */
  yearly: number | null;
  /** Against the last contract before it with a price for a year. */
  change: { cents: number; percent: number; from: PricePoint } | null;
}

export interface PriceHistory {
  service: string;
  points: PricePoint[];
  /** From the first price to the last, when they are two years apart or more. */
  overall: { first: PricePoint; last: PricePoint; percent: number; perYear: number } | null;
}

const monthYear = (day: string) => dayLabel(day).replace(/^(\w{3})\w* \d+,/, '$1');

function whenWords(c: VendorContract): string {
  const { starts_on: from, ends_on: to, price_year: year } = c;
  if (from && to) return from.endsWith('-01-01') && to === `${from.slice(0, 4)}-12-31` ? from.slice(0, 4) : `${monthYear(from)} to ${monthYear(to)}`;
  if (from) return `From ${monthYear(from)}`;
  if (to) return `Until ${monthYear(to)}`;
  return year ? String(year) : '';
}

/** The prices of each thing in order, oldest first, and how each differs from the one before. */
export function priceHistory(views: ContractView[]): PriceHistory[] {
  return byService(views).map(({ service, views: list }) => {
    let before: PricePoint | null = null;
    // Nobody knows when one with no date held, so it goes last and nothing is measured against it.
    const dated = (v: ContractView) => orderOf(v.contract) !== '';
    const points = [...list.filter(dated), ...list.filter((v) => !dated(v))].map((view): PricePoint => {
      const yearly = yearlyCents(view.contract);
      const change = before?.yearly && yearly !== null && dated(view) ? { cents: yearly - before.yearly, percent: percentUp(before.yearly, yearly), from: before } : null;
      const point = { view, when: whenWords(view.contract), yearly, change };
      if (yearly !== null) before = point;
      return point;
    });
    const priced = points.filter((p) => p.yearly !== null && dated(p.view));
    const [first, last] = [priced[0], priced[priced.length - 1]];
    const years = first ? daysBetween(orderOf(first.view.contract), orderOf(last.view.contract)) / 365.25 : 0;
    // Two prices a year apart say all there is in the change between them, and no percentage starts from nothing.
    const overall = years >= 1.9 && first.yearly ? { first, last, percent: percentUp(first.yearly!, last.yearly!), perYear: ((last.yearly! / first.yearly!) ** (1 / years) - 1) * 100 } : null;
    return { service, points, overall };
  }).sort((a, b) => a.service.localeCompare(b.service));
}

const percentUp = (from: number, to: number) => ((to - from) / from) * 100;

/** The contracts as a spreadsheet, with the notice deadline worked out. */
export function contractsCsv(views: ContractView[], files: Map<string, BoardFile[]>): string {
  const rows = views.map((v) => {
    const values = valuesOf(v.contract);
    // Dates stay as 2027-03-04, which spreadsheets read as dates.
    return [...CONTRACT_FIELDS.map(([key]) => (key.endsWith('_on') ? values[key] : key === 'links' ? documentsText(values.links, files.get(String(v.contract.id))) : shownValue(key, values[key]))), v.noticeBy || ''];
  });
  return toCsv([[...CONTRACT_FIELDS.map(([, label]) => label), 'Give notice by'], ...rows]);
}
