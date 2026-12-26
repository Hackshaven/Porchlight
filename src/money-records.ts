// What people write down for the Money pages: reserve funds, the work they pay for, what the
// insurance covers, and what's known about each bank account. The four kinds share one way to read
// a form, save it, keep its history and stop two people from saving over each other. Nothing here
// renders HTML. What nobody has found yet stays empty and shows as unknown. See docs/money.md.

import type { Database } from './db.ts';
import { isDay } from './clocks.ts';
import { readAmount } from './contracts.ts';
import { dayLabel, money } from './findings.ts';
import { stamp } from './signin.ts';
import type { Along } from './board-files.ts';

export type MoneyKind = 'fund' | 'work' | 'cover' | 'account';

interface Saved {
  id: number;
  revision: number;
  archived: number;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

/** A reserve fund and the numbers its projection starts from. */
export interface Fund extends Saved {
  name: string;
  accounts: string | null;
  held_cents: number | null;
  held_note: string | null;
  yearly_cents: number | null;
  yearly_from: number | null;
  rise_bp: number | null;
  interest_bp: number | null;
  inflation_bp: number | null;
  study_on: string | null;
  plan_cents: number | null;
  plan_year: number | null;
  links: string | null;
  note: string | null;
}

/** Something a fund has to repair or replace. */
export interface Work extends Saved {
  fund_id: number;
  name: string;
  cost_cents: number | null;
  cost_year: number | null;
  next_year: number | null;
  every_years: number | null;
  links: string | null;
  note: string | null;
}

export type CoverState = 'yes' | 'no' | 'unknown';
/** One thing the insurance does or doesn't cover. */
export interface Cover extends Saved {
  name: string;
  state: CoverState;
  limit_cents: number | null;
  limit_note: string | null;
  deductible_cents: number | null;
  deductible_bp: number | null;
  deductible_note: string | null;
  /** When someone last held it against the policy. */
  checked_on: string | null;
  links: string | null;
  note: string | null;
}

/** What the balance sheet doesn't say about one of its accounts. */
export interface Account extends Saved {
  code: string;
  bank: string | null;
  rate_bp: number | null;
  matures_on: string | null;
  spread: 'yes' | 'no' | null;
  links: string | null;
  note: string | null;
}

export interface MoneyRows {
  fund: Fund;
  work: Work;
  cover: Cover;
  account: Account;
}

/** `amount` is kept in cents, and `percent` in hundredths of a percent. */
type FieldType = 'line' | 'long' | 'amount' | 'percent' | 'year' | 'count' | 'day' | 'menu';

export interface MoneyField {
  /** The column's name, and the box's. */
  key: string;
  label: string;
  type: FieldType;
  hint?: string;
  /** What to say when it's left empty, for a field that can't be. */
  needed?: string;
  max?: number;
  choices?: Record<string, string>;
  /** The menu's choice for "nobody knows". A menu without one always has an answer. */
  none?: string;
}

const PAPERS: MoneyField[] = [
  { key: 'links', label: 'Documents', type: 'long', hint: 'One per line. Write a name before each address, such as "Reserve study: https://…".' },
  { key: 'note', label: 'Notes', type: 'long', hint: 'Where the numbers come from, and what is still open.' },
];

export const COVER_STATE: Record<CoverState, string> = { yes: 'Covered', no: 'Not covered', unknown: "Nobody has found out yet" };
const SPREAD: Record<'yes' | 'no', string> = { yes: 'Yes, all of it is insured', no: 'No, only up to the limit' };

export const MONEY_FIELDS: Record<MoneyKind, MoneyField[]> = {
  fund: [
    { key: 'name', label: 'Fund', type: 'line', max: 80, needed: 'Name the fund, such as Buildings.' },
    { key: 'accounts', label: 'Its accounts', type: 'line', hint: "The number of each account in the manager's balance sheet, with commas between them. The balance comes from there." },
    { key: 'held_cents', label: "Money there that isn't the fund's", type: 'amount', hint: 'Such as operating money kept in the same account. It is taken off the balance.' },
    { key: 'held_note', label: 'What that money is', type: 'line' },
    { key: 'yearly_cents', label: 'Goes in each year', type: 'amount', hint: 'From the approved budget.' },
    { key: 'yearly_from', label: 'First year of that amount', type: 'year', hint: 'Only when it starts in a later year. Nothing is counted before it.' },
    { key: 'rise_bp', label: 'Rises each year by', type: 'percent' },
    { key: 'interest_bp', label: 'Interest the money earns', type: 'percent' },
    { key: 'inflation_bp', label: 'Prices rise each year by', type: 'percent' },
    { key: 'study_on', label: 'Last reserve study', type: 'day' },
    { key: 'plan_cents', label: 'What the study planned to have', type: 'amount', hint: 'The balance it shows for the start of the year below.' },
    { key: 'plan_year', label: 'At the start of', type: 'year' },
    ...PAPERS,
  ],
  work: [
    { key: 'name', label: 'Work', type: 'line', max: 120, needed: 'Say what the work is, such as Replace the roofs.' },
    { key: 'cost_cents', label: 'Price', type: 'amount' },
    { key: 'cost_year', label: 'Year the price is from', type: 'year', hint: 'The price rises from there to the year of the work.' },
    { key: 'next_year', label: 'Next due', type: 'year', hint: 'After the work is done, change this to the next time.' },
    { key: 'every_years', label: 'Comes around every', type: 'count', hint: 'In years. Leave it empty for work that comes once.' },
    ...PAPERS,
  ],
  cover: [
    { key: 'name', label: 'What it covers', type: 'line', max: 120, needed: 'Say what it covers, such as Buildings or Flood.' },
    { key: 'state', label: 'Covered?', type: 'menu', choices: COVER_STATE },
    { key: 'limit_cents', label: 'Pays up to', type: 'amount' },
    { key: 'limit_note', label: 'About the limit', type: 'line', hint: 'Such as "for each claim".' },
    { key: 'deductible_cents', label: 'Deductible', type: 'amount', hint: 'What the association pays first.' },
    { key: 'deductible_bp', label: 'Or a share of the limit', type: 'percent', hint: 'Wind and hail deductibles are often a percent.' },
    { key: 'deductible_note', label: 'About the deductible', type: 'line' },
    { key: 'checked_on', label: 'Last checked', type: 'day', hint: 'The day someone last held this against the policy.' },
    ...PAPERS,
  ],
  account: [
    { key: 'bank', label: 'Bank', type: 'line', max: 120, hint: 'The insured bank itself. Two brands of one bank share one limit, so write the same name for both.' },
    { key: 'rate_bp', label: 'Interest rate', type: 'percent' },
    { key: 'matures_on', label: 'Comes due', type: 'day', hint: 'For a CD. Leave it empty when the account name has the date.' },
    { key: 'spread', label: 'Is the money spread among banks?', type: 'menu', choices: SPREAD, none: 'Unknown', hint: 'Some banks place large balances with others, so that all of it is insured.' },
    ...PAPERS,
  ],
};

const TABLES: Record<MoneyKind, string> = { fund: 'money_funds', work: 'money_work', cover: 'money_cover', account: 'money_accounts' };

export const moneyLabel = (kind: MoneyKind, key: string): string => MONEY_FIELDS[kind].find((f) => f.key === key)?.label || key;

export const plainAmount = (cents: number) => money(cents).replace(/\.00$/, '');
/** 125 as "1.25%". */
export const percentText = (bp: number) => `${bp / 100}%`;
/** "3", "1.25" or "1.25%" in hundredths of a percent. Null when it isn't one from 0 to 100. */
export function readPercent(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?\s*%?$/.exec(text.trim());
  const bp = m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : NaN;
  return bp <= 10_000 ? bp : null;
}
const FIRST_YEAR = 1950;
const LAST_YEAR = 2150;
const LONGEST = 100;

const limitOf = (f: MoneyField) => f.max ?? (f.type === 'long' ? 4000 : f.type === 'line' ? 400 : 40);

/** What a column holds, as its box in the form shows it. */
function textOf(f: MoneyField, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (f.type === 'amount') return plainAmount(Number(value));
  if (f.type === 'percent') return percentText(Number(value));
  return String(value);
}

export type MoneyValues = Record<string, string>;

export function moneyValues<K extends MoneyKind>(kind: K, row: Partial<MoneyRows[K]> = {}): MoneyValues {
  const held = row as Record<string, unknown>;
  return Object.fromEntries(MONEY_FIELDS[kind].map((f) => [f.key, textOf(f, held[f.key])]));
}

/** A field's text the way people read it, for the history. */
function shown(f: MoneyField, text: string): string | null {
  if (!text) return null;
  return f.type === 'day' ? dayLabel(text) : f.type === 'menu' ? f.choices![text] || text : text;
}

type Column = string | number | null;
export type MoneyColumns = Record<string, Column>;

function readField(f: MoneyField, text: string, problems: string[]): Column {
  if (!text) {
    if (f.needed) problems.push(f.needed);
    if (f.type === 'menu' && f.none === undefined) problems.push(`Choose "${f.label}" from the menu.`);
    return null;
  }
  const bad = (say: string) => {
    problems.push(say);
    return null;
  };
  switch (f.type) {
    case 'amount': return readAmount(text) ?? bad(`Write "${f.label}" as an amount, such as $1,250.`);
    case 'percent': return readPercent(text) ?? bad(`Write "${f.label}" as a percent, such as 3 or 1.25.`);
    case 'year': return /^\d{4}$/.test(text) && Number(text) >= FIRST_YEAR && Number(text) <= LAST_YEAR ? Number(text) : bad(`Write "${f.label}" as a year, such as 2031.`);
    case 'count': {
      const n = /^(\d{1,3})(?: years?)?$/i.exec(text);
      return n && Number(n[1]) >= 1 && Number(n[1]) <= LONGEST ? Number(n[1]) : bad(`Write "${f.label}" as a number of years, such as 5.`);
    }
    case 'day': return isDay(text) ? text : bad(`Choose the day for "${f.label}" again, or leave it empty if it isn't known.`);
    case 'menu': return Object.hasOwn(f.choices!, text) ? text : bad(`Choose "${f.label}" from the menu.`);
    default: return text;
  }
}

/** What two fields say together that can't both be so, or that needs the other. */
function together(kind: MoneyKind, row: MoneyColumns): string[] {
  const has = (key: string) => row[key] !== null;
  if (kind === 'fund') {
    return [
      ...(has('held_cents') && !has('held_note') ? ["Say what the money that isn't the fund's is, so the next person knows why it's taken off."] : []),
      ...(has('plan_cents') !== has('plan_year') ? ['The balance the study planned needs both the amount and the year.'] : []),
    ];
  }
  if (kind === 'work') return has('cost_cents') && !has('cost_year') ? ['Say which year the price is from, so it can be brought up to date.'] : [];
  if (kind === 'cover') return has('deductible_cents') && has('deductible_bp') ? ['The deductible is an amount or a share of the limit. Clear one of the two. Words about it go in the box below them.'] : [];
  return [];
}

/** Reads a form: what was typed, tidied, and the row to save when nothing is wrong with it. */
export function readMoney(kind: MoneyKind, field: (key: string) => unknown): { values: MoneyValues; row: MoneyColumns | null; problems: string[] } {
  const values: MoneyValues = {};
  const row: MoneyColumns = {};
  const problems: string[] = [];
  for (const f of MONEY_FIELDS[kind]) {
    const typed = String(field(f.key) ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
    values[f.key] = (f.type === 'long' ? typed : typed.replace(/\s+/g, ' ')).slice(0, limitOf(f));
    row[f.key] = readField(f, values[f.key], problems);
  }
  if (!problems.length) problems.push(...together(kind, row));
  return { values, row: problems.length ? null : row, problems };
}

export { limitOf as moneyLimit };

// Reading and saving. Table and column names come from the lists above, never from a form.

export async function listMoney<K extends MoneyKind>(db: Database, kind: K, archived = false): Promise<Array<MoneyRows[K]>> {
  return (await db.prepare(`SELECT * FROM ${TABLES[kind]} WHERE archived = ? ORDER BY id`).bind(archived ? 1 : 0).all<MoneyRows[K]>()).results;
}

export async function getMoney<K extends MoneyKind>(db: Database, kind: K, id: number): Promise<MoneyRows[K] | null> {
  return db.prepare(`SELECT * FROM ${TABLES[kind]} WHERE id = ?`).bind(id).first<MoneyRows[K]>();
}

/** Adds a row. `fixed` holds the columns the form doesn't ask for: the fund a piece of work is for, or an account's number. */
export async function addMoney(db: Database, kind: MoneyKind, row: MoneyColumns, actor: string, now = new Date(), fixed: { fund_id?: number; code?: string } = {}, files?: Along): Promise<number> {
  const at = stamp(now);
  const all: MoneyColumns = { ...fixed, ...row, created_at: at, created_by: actor, updated_at: at, updated_by: actor };
  const names = Object.keys(all);
  const [made] = await db.batch<{ id: number }>([
    db.prepare(`INSERT INTO ${TABLES[kind]} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')}) RETURNING id`).bind(...Object.values(all)),
    // IDs only go up, so the newest row is the one just added.
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT ?, MAX(id), ?, ?, 'added' FROM ${TABLES[kind]}`).bind(kind, at, actor),
    ...(files ? [files.keep({ sql: `SELECT CAST(MAX(id) AS TEXT) FROM ${TABLES[kind]}`, values: [] }), files.told] : []),
  ]);
  return made.results[0].id;
}

/** Saves over `was`, and records each changed field. False when someone else saved it since, and then nothing is. */
export async function updateMoney<K extends MoneyKind>(db: Database, kind: K, was: MoneyRows[K], row: MoneyColumns, actor: string, now = new Date(), files?: Along): Promise<boolean> {
  const [old, next] = [moneyValues(kind, was), moneyValues(kind, row as Partial<MoneyRows[K]>)];
  const changed = MONEY_FIELDS[kind].filter((f) => old[f.key] !== next[f.key]);
  if (!changed.length && !files) return true;
  const at = stamp(now);
  const names = Object.keys(row);
  const found = [was.id, was.revision];
  const done = await db.batch<{ id: number }>([
    // The files and the history go first, while the old revision still matches.
    ...(files ? [files.keep({ sql: `SELECT CAST(id AS TEXT) FROM ${TABLES[kind]} WHERE id = ? AND revision = ?`, values: found }), files.told] : []),
    ...changed.map((f) =>
      db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new)
          SELECT ?, id, ?, ?, 'changed', ?, ?, ? FROM ${TABLES[kind]} WHERE id = ? AND revision = ?`)
        .bind(kind, at, actor, f.key, shown(f, old[f.key]), shown(f, next[f.key]), ...found)),
    changed.length
      ? db.prepare(`UPDATE ${TABLES[kind]} SET ${names.map((c) => `${c} = ?`).join(', ')}, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ? AND revision = ? RETURNING id`)
        .bind(...names.map((c) => row[c]), at, actor, ...found)
      : db.prepare(`SELECT id FROM ${TABLES[kind]} WHERE id = ? AND revision = ?`).bind(...found),
  ]);
  return done[done.length - 1].results.length > 0;
}

/** Takes a row off its list, or puts it back. Nothing is deleted. */
export async function archiveMoney(db: Database, kind: MoneyKind, id: number, archived: boolean, actor: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  const [to, from] = archived ? [1, 0] : [0, 1];
  await db.batch([
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT ?, id, ?, ?, ? FROM ${TABLES[kind]} WHERE id = ? AND archived = ?`).bind(kind, at, actor, archived ? 'archived' : 'restored', id, from),
    db.prepare(`UPDATE ${TABLES[kind]} SET archived = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ? AND archived = ?`).bind(to, at, actor, id, from),
  ]);
}
