// What people write down for the Money pages: reserve funds, the work they pay for, what the
// insurance covers, what's known about each bank account, and the dues planner's homes, groups,
// years and costs. The kinds share one way to read a form, save it, keep its history and stop two
// people from saving over each other. Nothing here renders HTML. What nobody has found yet stays
// empty and shows as unknown. See docs/money.md and docs/dues.md.

import type { Database } from './db.ts';
import { isDay } from './clocks.ts';
import { readAmount } from './contracts.ts';
import { dayLabel, money } from './findings.ts';
import { stamp } from './signin.ts';
import type { Along } from './board-files.ts';

export type DuesKind = 'homes' | 'group' | 'plan' | 'line';
export type MoneyKind = 'fund' | 'work' | 'cover' | 'account' | DuesKind;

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

/** Homes that all pay the same dues, such as flats. */
export interface Homes extends Saved {
  name: string;
  homes: number;
  feet: number | null;
  part: number | null;
  note: string | null;
}

/** How a group's costs are split among the homes that pay: the same for each, by square feet, or by share of ownership. */
export type Split = 'each' | 'feet' | 'share';
/** What one kind of home pays of a group: a percent of a share, and whether it covers what the others don't pay. */
export interface Share {
  pays: number;
  covers?: true;
}

/** Costs that the same homes pay for in the same way. */
export interface Group extends Saved {
  name: string;
  split: Split;
  /** JSON: a Share by Homes.id. */
  shares: string;
  source: string | null;
  note: string | null;
}

export type Every = 'month' | 'quarter' | 'half' | 'year';
/** One year's budget and dues. */
export interface Plan extends Saved {
  year: number;
  name: string | null;
  every: Every;
  rise_bp: number | null;
  /** JSON: cents by Homes.id. */
  before_dues: string | null;
  note: string | null;
  adopted_on: string | null;
  kept: string | null;
}

/** A cost in a plan, or money that comes in and lowers the dues. */
export interface Line extends Saved {
  plan_id: number;
  name: string;
  flow: 'cost' | 'income';
  group_id: number | null;
  cents: number | null;
  was_cents: number | null;
  heading: string | null;
  accounts: string | null;
  fund_id: number | null;
  rise_bp: number | null;
  note: string | null;
}

export interface MoneyRows {
  fund: Fund;
  work: Work;
  cover: Cover;
  account: Account;
  homes: Homes;
  group: Group;
  plan: Plan;
  line: Line;
}

/** `amount` is kept in cents, `percent` in hundredths of a percent and `part` in millionths of a percent. `shares` and `dues` are JSON by kind of home. */
type FieldType = 'line' | 'long' | 'amount' | 'percent' | 'year' | 'count' | 'day' | 'menu' | 'number' | 'part' | 'shares' | 'dues';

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
  /** What each choice does. A menu that has this shows its choices one under the other. */
  about?: Record<string, string>;
  /** The menu's choice for "nobody knows". A menu without one always has an answer. */
  none?: string;
}

/** `readsNotes` in pages-money.ts is what keeps this. */
const NOT_THEIRS = "Someone who can only look at money, such as the manager, doesn't see this.";

const PAPERS: MoneyField[] = [
  { key: 'links', label: 'Documents', type: 'long', hint: 'One per line. Write a name before each address, such as "Reserve study: https://…".' },
  { key: 'note', label: 'Notes', type: 'long', hint: `Where the numbers come from, and what is still open. ${NOT_THEIRS}` },
];

const NOTE: MoneyField = PAPERS[1];

export const COVER_STATE: Record<CoverState, string> = { yes: 'Covered', no: 'Not covered', unknown: "Nobody has found out yet" };
const SPREAD: Record<'yes' | 'no', string> = { yes: 'Yes, all of it is insured', no: 'No, only up to the limit' };
export const SPLIT: Record<Split, string> = { each: 'Equally', feet: 'By square feet', share: 'By share of ownership' };
const SPLIT_ABOUT: Record<Split, string> = {
  each: 'Each home pays the same.',
  feet: 'A home twice the size pays twice as much.',
  share: 'By the share of ownership the declaration gives each home.',
};
export const EVERY: Record<Every, string> = { month: 'Every month', quarter: 'Every three months', half: 'Every six months', year: 'Once a year' };
const FLOW: Record<Line['flow'], string> = { cost: 'A cost', income: 'Money that comes in, which lowers the dues' };

export const MONEY_FIELDS: Record<MoneyKind, MoneyField[]> = {
  fund: [
    { key: 'name', label: 'Fund', type: 'line', max: 80, needed: 'Name the fund, such as Buildings.' },
    { key: 'accounts', label: 'Its accounts', type: 'line', hint: "The number of each account in the manager's balance sheet, with commas between them. The balance comes from there." },
    { key: 'held_cents', label: "Money there that isn't the fund's", type: 'amount', hint: 'Such as operating money kept in the same account. It is taken off the balance.' },
    { key: 'held_note', label: 'What that money is', type: 'line', hint: NOT_THEIRS },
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
  homes: [
    { key: 'name', label: 'Kind of home', type: 'line', max: 60, needed: 'Name the kind of home, such as Flat.', hint: 'Homes that all pay the same dues, such as Flat or End rowhome.' },
    { key: 'homes', label: 'How many there are', type: 'number', needed: 'Say how many of these homes there are.' },
    { key: 'feet', label: 'Square feet of one', type: 'number', hint: 'Only when some costs go by size.' },
    { key: 'part', label: "One home's share of ownership", type: 'part', hint: 'Only when the declaration splits costs this way. Write it as it is there, such as 0.6849%.' },
    NOTE,
  ],
  group: [
    { key: 'name', label: 'Group', type: 'line', max: 80, needed: 'Name the group, such as Grounds or Rowhomes only.' },
    { key: 'split', label: 'How is the cost split?', type: 'menu', choices: SPLIT, about: SPLIT_ABOUT },
    { key: 'shares', label: 'Which homes pay?', type: 'shares', needed: 'Tick at least one kind of home that pays.' },
    { key: 'source', label: 'Where the rule comes from', type: 'line', hint: 'Such as "Declaration 6.3".' },
    NOTE,
  ],
  plan: [
    { key: 'name', label: 'What sets this one apart', type: 'line', max: 60, hint: 'Only when there is more than one for the year, such as "More for reserves".' },
    { key: 'every', label: 'How often dues are billed', type: 'menu', choices: EVERY },
    { key: 'rise_bp', label: 'Costs go up each year by', type: 'percent', hint: 'For the years after this one. A cost can have its own.' },
    { key: 'before_dues', label: 'What one home pays the year before', type: 'dues', hint: "Each time dues are billed. Leave a box empty to work it out from that year's costs. If you change how often, the amounts you leave alone change with it." },
    NOTE,
  ],
  line: [
    { key: 'name', label: 'Name', type: 'line', max: 120, needed: 'Name the cost, such as Snow removal.' },
    { key: 'flow', label: 'What it is', type: 'menu', choices: FLOW },
    { key: 'group_id', label: 'Who pays', type: 'menu', choices: {}, none: 'Nobody yet' },
    { key: 'cents', label: 'For the year', type: 'amount' },
    { key: 'was_cents', label: 'The year before', type: 'amount', hint: "From that year's budget." },
    { key: 'rise_bp', label: 'Goes up each year by', type: 'percent', hint: 'Only when it isn\'t like the rest, as insurance often isn\'t.' },
    { key: 'fund_id', label: 'Reserve fund it goes to', type: 'menu', choices: {}, none: 'None' },
    { key: 'heading', label: 'Heading on the page for owners', type: 'line', max: 80, hint: 'Costs with the same heading are added up there. Without one, it has a row of its own.' },
    { key: 'accounts', label: "Its lines in the manager's report", type: 'line', hint: 'The number or name of each, with commas between them.' },
    NOTE,
  ],
};

const TABLES: Record<MoneyKind, string> = {
  fund: 'money_funds', work: 'money_work', cover: 'money_cover', account: 'money_accounts',
  homes: 'money_homes', group: 'money_groups', plan: 'money_plans', line: 'money_lines',
};

/** Choices only the database knows, by field: the groups a cost can be in, or the names of the homes whose shares a group holds. */
export type MoneyChoices = Record<string, Record<string, string>>;
export const fieldsOf = (kind: MoneyKind, choices: MoneyChoices = {}): MoneyField[] =>
  MONEY_FIELDS[kind].map((f) => (Object.hasOwn(choices, f.key) ? { ...f, choices: choices[f.key] } : f));

/** What only a button sets, so no form has a box for it. */
const SET_BY_BUTTON: Record<string, string> = { adopted_on: 'Adopted' };
export const moneyLabel = (kind: MoneyKind, key: string): string => MONEY_FIELDS[kind].find((f) => f.key === key)?.label || SET_BY_BUTTON[key] || key;

export const plainAmount = (cents: number) => money(cents).replace(/\.00$/, '');
/** 125 as "1.25%". */
export const percentText = (bp: number) => `${bp / 100}%`;
/** "3", "1.25" or "1.25%" in hundredths of a percent. Null when it isn't one from 0 to 100. */
export function readPercent(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?\s*%?$/.exec(text.trim());
  const bp = m ? Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0')) : NaN;
  return bp <= 10_000 ? bp : null;
}
/** 684900 as "0.6849%". */
export const partText = (part: number) => `${part / 1_000_000}%`;
/** "0.6849%" or "1.5" in millionths of a percent. Null when it isn't one over 0 and up to 100. */
function readPart(text: string): number | null {
  const m = /^(\d{0,3})(?:\.(\d{1,6}))?\s*%?$/.exec(text.trim());
  const part = m ? Number(m[1] || 0) * 1_000_000 + Number((m[2] || '').padEnd(6, '0')) : NaN;
  return part > 0 && part <= 100_000_000 ? part : null;
}
const FIRST_YEAR = 1950;
const LAST_YEAR = 2150;
const LONGEST = 100;
const MOST = 100_000;
export const isYear = (text: string) => /^\d{4}$/.test(text) && Number(text) >= FIRST_YEAR && Number(text) <= LAST_YEAR;

const BY_HOME = new Set<FieldType>(['shares', 'dues']);
const limitOf = (f: MoneyField) => f.max ?? (BY_HOME.has(f.type) ? 20_000 : f.type === 'long' ? 4000 : f.type === 'line' ? 400 : 40);

/** What a column holds, as its box in the form shows it. */
function textOf(f: MoneyField, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (f.type === 'amount') return plainAmount(Number(value));
  if (f.type === 'percent') return percentText(Number(value));
  if (f.type === 'number') return Number(value).toLocaleString('en-US');
  if (f.type === 'part') return partText(Number(value));
  return String(value);
}

export type MoneyValues = Record<string, string>;

export function moneyValues<K extends MoneyKind>(kind: K, row: Partial<MoneyRows[K]> = {}): MoneyValues {
  const held = row as Record<string, unknown>;
  return Object.fromEntries(MONEY_FIELDS[kind].map((f) => [f.key, textOf(f, held[f.key])]));
}

/** What's held by kind of home. In a form that came back, a number nobody could read is still the text that was typed. */
export function byHome<T>(text: string | null | undefined): Record<string, T> {
  return text ? (JSON.parse(text) as Record<string, T>) : {};
}

/** A field's text the way people read it, for the history. */
function shown(f: MoneyField, text: string): string | null {
  if (!text) return null;
  const nameOf = (id: string) => f.choices?.[id] || 'Homes no longer listed';
  switch (f.type) {
    case 'day': return dayLabel(text);
    case 'menu': return f.choices![text] || text;
    case 'shares': return Object.entries(byHome<Share>(text)).map(([id, s]) => `${nameOf(id)}: ${percentText(s.pays)}${s.covers ? ' and the difference' : ''}`).join(', ');
    case 'dues': return Object.entries(byHome<number>(text)).map(([id, cents]) => `${nameOf(id)}: ${money(cents)}`).join(', ');
    default: return text;
  }
}

type Column = string | number | null;
export type MoneyColumns = Record<string, Column>;

/** Who pays for a group. An empty percent is a full share. */
function readShares(f: MoneyField, text: string, problems: string[]): Column {
  const shares: Record<string, Share> = {};
  for (const [id, typed] of Object.entries(byHome<{ pays: string; covers?: boolean }>(text))) {
    const name = f.choices?.[id];
    if (!name) continue;
    const pays = readPercent(typed.pays || '100');
    if (!pays) problems.push(`Write what ${name} pays as a percent of a share, over 0 and up to 100. If it pays nothing, untick it.`);
    else shares[id] = { pays, ...(typed.covers ? { covers: true } : {}) };
  }
  const all = Object.values(shares);
  if (!all.length && !problems.length) problems.push(f.needed!);
  if (all.some((s) => s.pays < 10_000) && !all.some((s) => s.covers)) problems.push('Some homes pay less than a full share. Tick who covers the difference, or it has nobody to pay it.');
  return JSON.stringify(shares);
}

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
    case 'year': return isYear(text) ? Number(text) : bad(`Write "${f.label}" as a year, such as 2031.`);
    case 'number': {
      const n = /^(?:\d{1,6}|\d{1,3},\d{3})$/.test(text) ? Number(text.replace(',', '')) : 0;
      return n >= 1 && n <= MOST ? n : bad(`Write "${f.label}" as a whole number, such as 12.`);
    }
    case 'part': return readPart(text) ?? bad(`Write "${f.label}" as a percent, such as 0.6849%.`);
    case 'shares': return readShares(f, text, problems);
    case 'dues': {
      const typed = Object.entries(byHome<string | number>(text)).filter(([id]) => Object.hasOwn(f.choices || {}, id));
      const read = typed.map(([id, t]) => [id, readAmount(String(t)) ?? bad(`Write what one ${f.choices![id]} pays as an amount, such as $310.50.`)]);
      return read.length ? JSON.stringify(Object.fromEntries(read)) : null;
    }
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
export function readMoney(kind: MoneyKind, field: (key: string) => unknown, choices?: MoneyChoices): { values: MoneyValues; row: MoneyColumns | null; problems: string[] } {
  const values: MoneyValues = {};
  const row: MoneyColumns = {};
  const problems: string[] = [];
  for (const f of fieldsOf(kind, choices)) {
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

/** Adds a row. `fixed` holds the columns the form doesn't ask for: the fund a piece of work is for, or an account's number. A cost is added with addCost (dues-records.ts). */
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

/** A cost can change only while its plan is a draft that isn't archived, so this goes with every write to one. */
const canWrite = (kind: MoneyKind) => (kind === 'line' ? ' AND EXISTS (SELECT 1 FROM money_plans p WHERE p.id = plan_id AND p.adopted_on IS NULL AND p.archived = 0)' : '');

/** Each field that `row` changes, as the history says it. */
export function changedFields<K extends MoneyKind>(kind: K, was: MoneyRows[K], row: MoneyColumns, choices?: MoneyChoices): Array<{ field: string; old: string | null; new: string | null }> {
  const [old, next] = [moneyValues(kind, was), moneyValues(kind, row as Partial<MoneyRows[K]>)];
  return fieldsOf(kind, choices).filter((f) => old[f.key] !== next[f.key]).map((f) => ({ field: f.key, old: shown(f, old[f.key]), new: shown(f, next[f.key]) }));
}

/** Saves over `was`, and records each changed field. False when someone else saved it since, or its plan was adopted or archived, and then nothing is. */
export async function updateMoney<K extends MoneyKind>(db: Database, kind: K, was: MoneyRows[K], row: MoneyColumns, actor: string, now = new Date(), files?: Along, choices?: MoneyChoices): Promise<boolean> {
  const changed = changedFields(kind, was, row, choices);
  if (!changed.length && !files) return true;
  const at = stamp(now);
  const names = Object.keys(row);
  const found = [was.id, was.revision];
  const same = `WHERE id = ? AND revision = ?${canWrite(kind)}`;
  const done = await db.batch<{ id: number }>([
    // The files and the history go first, while the old revision still matches.
    ...(files ? [files.keep({ sql: `SELECT CAST(id AS TEXT) FROM ${TABLES[kind]} ${same}`, values: found }), files.told] : []),
    ...changed.map((f) =>
      db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new)
          SELECT ?, id, ?, ?, 'changed', ?, ?, ? FROM ${TABLES[kind]} ${same}`)
        .bind(kind, at, actor, f.field, f.old, f.new, ...found)),
    changed.length
      ? db.prepare(`UPDATE ${TABLES[kind]} SET ${names.map((c) => `${c} = ?`).join(', ')}, revision = revision + 1, updated_at = ?, updated_by = ? ${same} RETURNING id`)
        .bind(...names.map((c) => row[c]), at, actor, ...found)
      : db.prepare(`SELECT id FROM ${TABLES[kind]} ${same}`).bind(...found),
  ]);
  return done[done.length - 1].results.length > 0;
}

/** Takes a row off its list, or puts it back. Nothing is deleted. False when it was there already, or its plan was adopted or archived. */
export async function archiveMoney(db: Database, kind: MoneyKind, id: number, archived: boolean, actor: string, now = new Date()): Promise<boolean> {
  const at = stamp(now);
  const [to, from] = archived ? [1, 0] : [0, 1];
  const where = `WHERE id = ? AND archived = ?${canWrite(kind)}`;
  const [, done] = await db.batch<{ id: number }>([
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT ?, id, ?, ?, ? FROM ${TABLES[kind]} ${where}`).bind(kind, at, actor, archived ? 'archived' : 'restored', id, from),
    db.prepare(`UPDATE ${TABLES[kind]} SET archived = ?, revision = revision + 1, updated_at = ?, updated_by = ? ${where} RETURNING id`).bind(to, at, actor, id, from),
  ]);
  return done.results.length > 0;
}
