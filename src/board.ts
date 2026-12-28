// The board room's records: projects, the calendar, decisions and feedback. Everything here reads and
// writes the records database; nothing here renders HTML. See docs/board.md.

import type { Database, Statement } from './db.ts';
import type { BoardColumn, Pack } from './types.ts';
import { dayOf, daysBetween, dueDate, wallTime } from './clocks.ts';
import { CsvError, parseCsv, toCsv } from './csv.ts';
import { contractLabel, contractViews, listContracts, type ContractView } from './contracts.ts';
import { disclosureLabel, disclosureNeeds } from './disclosures.ts';
import { moneyLabel, type MoneyKind } from './money-records.ts';
import { recordsLabel, recordsNeeds } from './records.ts';
import { areaOf, mayOpenDesk, opens, sharedOnly, type Area, type DeskUser } from './roles.ts';
import type { CalendarEvent } from './ics.ts';
import { dayLabel, listWords, monthLabel } from './findings.ts';
import { openMinutes } from './minutes.ts';
import { draftPackets, packetStates, type PacketState } from './packets.ts';
import { REPORT_WORDS, reportsWaiting } from './reports.ts';
import type { ReportKind } from './report-text.ts';
import { timeZoneOf } from './requests.ts';
import type { Along } from './board-files.ts';

export type ItemKind = 'project' | 'date';

export interface BoardItem {
  kind: ItemKind;
  id: string;
  title: string;
  status: string | null;
  owner: string | null;
  due_text: string | null;
  on_date: string | null;
  fields: Record<string, string>;
  archived: number;
  sort: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
}

interface ItemRow extends Omit<BoardItem, 'fields'> {
  fields: string;
}

const DEFAULT_PROJECT_COLUMNS: BoardColumn[] = [
  { key: 'id', label: 'ID' },
  { key: 'title', label: 'Project' },
  { key: 'owner', label: 'Owner' },
  { key: 'status', label: 'Status' },
  { key: 'next', label: 'Next step', long: true },
  { key: 'due', label: 'Due' },
  { key: 'links', label: 'Documents', long: true },
];

const DEFAULT_CALENDAR_COLUMNS: BoardColumn[] = [
  { key: 'date', label: 'Date' },
  { key: 'time', label: 'Time' },
  { key: 'title', label: 'Item' },
  { key: 'category', label: 'Category' },
  { key: 'owner', label: 'Lead' },
  { key: 'note', label: 'Notes', long: true },
  { key: 'source', label: 'Source' },
];

const DEFAULT_WAITING = ['on hold', 'paused', 'waiting', 'tabled', 'deferred'];
const DEFAULT_DONE = ['done', 'closed', 'complete', 'completed', 'finished', 'cancelled', 'canceled'];

/** Keys a person never types: the app works them out. */
const COMPUTED = new Set(['updated', 'day']);

/** Columns of one kind, in the spreadsheet's order. */
export function columnsFor(pack: Pack, kind: ItemKind): BoardColumn[] {
  const own = kind === 'project' ? pack.board?.projects?.columns : pack.board?.calendar?.columns;
  return own?.length ? own : kind === 'project' ? DEFAULT_PROJECT_COLUMNS : DEFAULT_CALENDAR_COLUMNS;
}

/** Columns a person can edit, in order. */
export function editableColumns(pack: Pack, kind: ItemKind): BoardColumn[] {
  return columnsFor(pack, kind).filter((c) => !c.skip && !COMPUTED.has(c.key));
}

export function columnLabel(pack: Pack, kind: ItemKind, key: string): string {
  return columnsFor(pack, kind).find((c) => c.key === key)?.label || key;
}

/** Where a project stands: active, paused or finished. */
export function statusGroup(pack: Pack, status: string | null): 'active' | 'waiting' | 'done' {
  const s = (status || '').trim().toLowerCase();
  const p = pack.board?.projects;
  if ((p?.done?.map((x) => x.toLowerCase()) || DEFAULT_DONE).includes(s)) return 'done';
  if ((p?.waiting?.map((x) => x.toLowerCase()) || DEFAULT_WAITING).includes(s)) return 'waiting';
  return 'active';
}

/** Whether a dated item is a board meeting. */
export function isMeeting(pack: Pack, item: BoardItem): boolean {
  const names = (pack.board?.calendar?.meetings || ['Meeting', 'Meetings']).map((m) => m.toLowerCase());
  return names.includes((item.fields.category || '').trim().toLowerCase());
}

/**
 * A time of day, as minutes after midnight. `end` can pass 24 hours, for something that runs past
 * midnight. A null `end` means none was written: it lasts an hour from the start.
 */
export interface TimeOfDay {
  start: number;
  end: number | null;
}

/** How long something with a start time and no end lasts. */
export const DEFAULT_MINUTES = 60;

const CLOCK = String.raw`(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?`;
const TIME_RANGE = new RegExp(String.raw`(?<![\d:.])${CLOCK}\s*(?:-|–|—|to|until)\s*${CLOCK}(?![a-z\d])`, 'gi');
const TIME_HALF = /(?<![\d:.])(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z\d])/i;
const TIME_24 = /(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/;

function minutesOf(hour: string, minute: string | undefined, half: string | undefined): number | null {
  let h = Number(hour);
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (/^p/i.test(half) ? 12 : 0);
  } else if (h > 23) return null;
  return h * 60 + Number(minute || 0);
}

/**
 * The time of day written in some text: "6 PM", "6:30 pm", "18:00", "noon", or a range such as
 * "6 to 7:30 PM", "6 PM to 8" or "11-1 PM". Null when it has none, or when a range has an end that
 * isn't a time. A time with no end lasts an hour.
 */
export function readTime(text: string): TimeOfDay | null {
  const t = text.replace(/\bnoon\b/gi, '12 PM').replace(/\bmidnight\b/gi, '12 AM');
  for (const [, h1, m1, half1, h2, m2, half2] of t.matchAll(TIME_RANGE)) {
    // A range needs AM or PM on at least one end, or 24-hour times with minutes on both. Anything
    // else, such as the "02-01" in a date, isn't a time: look further along.
    if (!half1 && !half2 && !(m1 && m2)) continue;
    let start = minutesOf(h1, m1, half1 || half2);
    let end = minutesOf(h2, m2, half2 || half1);
    if (start === null || end === null) return null;
    // "11-1 PM" starts in the morning, and "11 AM to 1" ends in the afternoon.
    if (!half1 && half2 && start > end && start >= 720) start -= 720;
    else if (half1 && !half2 && end <= start && end < 720) end += 720;
    return { start, end: end > start ? end : end + 1440 };
  }
  const one = TIME_HALF.exec(t) || TIME_24.exec(t);
  if (!one) return null;
  const start = minutesOf(one[1], one[2], one[3]);
  return start === null ? null : { start, end: null };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function isoDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** "18:30" as people here write it: "6:30 PM", or "6 PM" on the hour. */
export const clockWords = (minutes: number) => {
  const [h, m] = [Math.floor(minutes / 60) % 24, minutes % 60];
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};
/** A time as a time picker holds it: "18:30". */
export const pickerTime = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The words for a start and an end from two time pickers, or what's wrong with them. `old` is what was saved before, kept when it says the same. */
export function pickedTime(start: string, end: string, old = ''): { text: string; problem?: string } {
  if (!start) return end ? { text: '', problem: 'Choose when it starts, too, or clear when it ends.' } : { text: '' };
  const [from, to] = [readTime(start)?.start ?? null, end ? readTime(end)?.start ?? null : null];
  if (from === null || (end && to === null)) return { text: start, problem: 'Choose the time again.' };
  const before = readTime(old);
  if (before && before.start === from && (before.end === null ? to === null : before.end % 1440 === to)) return { text: old };
  if (to !== null && to <= from) return { text: `${clockWords(from)} to ${clockWords(to)}`, problem: 'It ends before it starts. Check the two times.' };
  return { text: to === null ? clockWords(from) : `${clockWords(from)} to ${clockWords(to)}` };
}

/** What a menu sends when someone types a value that isn't on it. */
export const OTHER = '+';

/**
 * The values an item's form sends. A menu's "Something else" is read from the box beside it, in the
 * spelling already in use, and two time pickers become one time. When the two don't make sense, both
 * come back as they were sent (`time` and `time-end`), so the form can show them again.
 */
export function formValues(pack: Pack, kind: ItemKind, field: (key: string) => unknown, lists: Record<string, string[]>, item: BoardItem | null = null): { values: Record<string, string>; problems: string[] } {
  const problems: string[] = [];
  let sent: Record<string, string> = {};
  const values = readValues(pack, kind, (key) => {
    const v = field(key);
    if (v === OTHER) {
      const typed = String(field(`other-${key}`) ?? '').replace(/\s+/g, ' ').trim();
      if (!typed) problems.push(`Type the ${columnLabel(pack, kind, key).toLowerCase()}, or choose one from the menu.`);
      return lists[key]?.find((x) => x.toLowerCase() === typed.toLowerCase()) ?? typed;
    }
    // Only a form with two pickers sends an end.
    const end = kind === 'date' && key === 'time' ? field('time-end') : null;
    if (typeof v !== 'string' || typeof end !== 'string') return v;
    const { text, problem } = pickedTime(v, end, item ? valueOf(item, 'time') : '');
    if (problem) {
      problems.push(problem);
      sent = { time: v, 'time-end': end };
    }
    return text;
  });
  return { values: { ...values, ...sent }, problems };
}

/** The first full date written in some text, such as "Mar 4, 2027 meeting" or "2027-03-04". */
export function readDate(text: string | null | undefined): string | null {
  if (!text) return null;
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i.exec(text);
  if (m) return isoDate(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  m = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec(text);
  if (m) return isoDate(+m[3], +m[1], +m[2]);
  return null;
}

function weekday(date: string | null): string {
  if (!date) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${date}T00:00:00Z`));
}

/** The text an item shows for a column. */
export function valueOf(item: BoardItem, key: string, timeZone = 'UTC'): string {
  switch (key) {
    case 'id': return item.id;
    case 'title': return item.title;
    case 'status': return item.status || '';
    case 'owner': return item.owner || '';
    case 'due': return item.due_text || '';
    case 'date': return item.on_date || '';
    case 'updated': return dayOf(timeZone, item.updated_at);
    case 'day': return weekday(item.on_date);
    default: return item.fields[key] || '';
  }
}

function toItem(row: ItemRow): BoardItem {
  let fields: Record<string, string> = {};
  try {
    fields = JSON.parse(row.fields || '{}');
  } catch {
    fields = {};
  }
  return { ...row, fields };
}

export async function listItems(db: Database, kind: ItemKind, archived = false): Promise<BoardItem[]> {
  const order = kind === 'date' ? 'on_date, sort' : 'sort, id';
  const rows = await db.prepare(`SELECT * FROM board_items WHERE kind = ? AND archived = ? ORDER BY ${order}`).bind(kind, archived ? 1 : 0).all<ItemRow>();
  return rows.results.map(toItem);
}

export async function getItem(db: Database, kind: ItemKind, id: string): Promise<BoardItem | null> {
  const row = await db.prepare('SELECT * FROM board_items WHERE kind = ? AND id = ?').bind(kind, id).first<ItemRow>();
  return row ? toItem(row) : null;
}

export const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/;
const LIMITS = { title: 200, short: 400, long: 4000 };
/** How many characters a column's box holds. */
export const boxLimit = (c: BoardColumn): number => (c.key === 'title' ? LIMITS.title : c.long ? LIMITS.long : LIMITS.short);

function clean(value: unknown, max: number): string {
  return String(value ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, max);
}

function stamp(now: Date): string {
  return now.toISOString().slice(0, 19) + 'Z';
}

/**
 * Makes up `count` new IDs (P-7, D-12) in one or two queries, skipping any already `taken`, so a
 * made-up ID never collides with one a spreadsheet brought in.
 */
async function newIds(db: Database, kind: ItemKind, count: number, taken: Set<string>): Promise<string[]> {
  const prefix = kind === 'project' ? 'P' : 'D';
  const out: string[] = [];
  while (out.length < count) {
    const want = count - out.length;
    const row = await db
      .prepare('INSERT INTO counters (prefix, value) VALUES (?, ?) ON CONFLICT(prefix) DO UPDATE SET value = value + excluded.value RETURNING value')
      .bind(`board-${prefix}`, want)
      .first<{ value: number }>();
    for (let n = row!.value - want + 1; n <= row!.value; n++) {
      const id = `${prefix}-${n}`;
      if (!taken.has(id)) out.push(id);
    }
  }
  return out;
}

async function takenIds(db: Database, kind: ItemKind): Promise<Set<string>> {
  const rows = await db.prepare('SELECT id FROM board_items WHERE kind = ?').bind(kind).all<{ id: string }>();
  return new Set(rows.results.map((r) => r.id));
}

/** The values a form or a spreadsheet row gives, tidied, by column key. Keys not given are left out. */
export function readValues(pack: Pack, kind: ItemKind, source: (key: string) => unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of editableColumns(pack, kind)) {
    const v = source(c.key);
    if (v === undefined || v === null) continue;
    out[c.key] = clean(v, boxLimit(c));
  }
  return out;
}

/** Problems with values for a new or changed item, in plain words. */
export function checkValues(kind: ItemKind, values: Record<string, string>, creating: boolean): string[] {
  const problems: string[] = [];
  if ((creating || 'title' in values) && !values.title) problems.push(kind === 'project' ? 'Give the project a name.' : 'Say what the date is for.');
  if (kind === 'project' && values.id && !PROJECT_ID.test(values.id)) problems.push('An ID can have up to 20 letters, digits, dots and dashes, such as T-2.');
  else if (kind === 'project' && values.id?.toLowerCase() === 'new') problems.push('"new" can\'t be an ID. Choose another.');
  if (kind === 'date' && (creating || 'date' in values)) {
    if (!values.date) problems.push('Choose the date.');
    else if (!readDate(values.date)) problems.push(`"${values.date}" isn't a date this can read. Use a form like 2027-03-04 or Mar 4, 2027.`);
  }
  if (kind === 'date' && values.time && !readTime(values.time)) {
    problems.push(`"${values.time}" isn't a time this can read. Write it like 6 PM, 6:30 PM or 6 to 8 PM, or leave it empty for all day.`);
  }
  return problems;
}

interface Change {
  key: string;
  old: string;
  new: string;
}

/** What would change if `values` were saved over `item`. */
export function diff(item: BoardItem | null, values: Record<string, string>): Change[] {
  const changes: Change[] = [];
  for (const [key, v] of Object.entries(values)) {
    if (key === 'id') continue;
    let next = v;
    if (key === 'date') next = readDate(v) || v;
    const old = item ? valueOf(item, key) : '';
    if (old !== next) changes.push({ key, old, new: next });
  }
  return changes;
}

function rowFrom(item: BoardItem | null, values: Record<string, string>): Omit<ItemRow, 'kind' | 'id' | 'archived' | 'sort' | 'created_at' | 'updated_at' | 'updated_by'> {
  const fields = { ...(item?.fields || {}) };
  const pick = (key: string, fallback: string | null) => (key in values ? values[key] || null : fallback);
  for (const [key, v] of Object.entries(values)) {
    if (['id', 'title', 'status', 'owner', 'due', 'date'].includes(key)) continue;
    if (v) fields[key] = v;
    else delete fields[key];
  }
  const due = pick('due', item?.due_text ?? null);
  const date = 'date' in values ? readDate(values.date) : item?.kind === 'date' ? item.on_date : null;
  return {
    title: pick('title', item?.title ?? '') || '',
    status: pick('status', item?.status ?? null),
    owner: pick('owner', item?.owner ?? null),
    due_text: due,
    // A project's date comes from its due text; a dated item's is its own.
    on_date: 'date' in values || item?.kind === 'date' ? date : readDate(due),
    fields: JSON.stringify(fields),
  };
}

/**
 * Statements that add an item, or save changes over an existing one, and record each changed field.
 * Returns no statements when nothing changed.
 */
function saveStatements(db: Database, kind: ItemKind, id: string, item: BoardItem | null, values: Record<string, string>, actor: string, at: string, sort: number | null, via: string | null): Statement[] {
  const changes = diff(item, values);
  if (item && !changes.length) {
    return sort !== null && sort !== item.sort ? [db.prepare('UPDATE board_items SET sort = ? WHERE kind = ? AND id = ?').bind(sort, kind, id)] : [];
  }
  const row = rowFrom(item, values);
  const out: Statement[] = [];
  if (item) {
    // Only if the row is still as it was read, so a save made in the meantime is never undone
    // without a trace. The history goes first, while the old time still matches.
    for (const c of changes) {
      out.push(
        db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new, via)
            SELECT ?, ?, ?, ?, 'changed', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM board_items WHERE kind = ? AND id = ? AND updated_at = ?)`)
          .bind(kind, id, at, actor, c.key, c.old || null, c.new || null, via, kind, id, item.updated_at),
      );
    }
    out.push(
      db.prepare('UPDATE board_items SET title = ?, status = ?, owner = ?, due_text = ?, on_date = ?, fields = ?, sort = ?, updated_at = ?, updated_by = ? WHERE kind = ? AND id = ? AND updated_at = ?')
        .bind(row.title, row.status, row.owner, row.due_text, row.on_date, row.fields, sort ?? item.sort, at, actor, kind, id, item.updated_at),
    );
  } else {
    out.push(
      db.prepare('INSERT INTO board_items (kind, id, title, status, owner, due_text, on_date, fields, sort, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(kind, id, row.title, row.status, row.owner, row.due_text, row.on_date, row.fields, sort ?? 0, at, at, actor),
      db.prepare("INSERT INTO board_changes (kind, item_id, at, actor, what, via) VALUES (?, ?, ?, ?, 'added', ?)").bind(kind, id, at, actor, via),
    );
  }
  return out;
}

async function nextSort(db: Database, kind: ItemKind): Promise<number> {
  const row = await db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM board_items WHERE kind = ?').bind(kind).first<{ n: number }>();
  return row?.n ?? 1;
}

/** Adds an item from a form. Returns its id, or the problems to show. */
export async function addItem(db: Database, kind: ItemKind, values: Record<string, string>, actor: string, now = new Date(), files?: Along): Promise<{ id?: string; problems: string[] }> {
  const problems = checkValues(kind, values, true);
  if (kind === 'project' && values.id && (await getItem(db, kind, values.id))) problems.push(`Another project already has the ID ${values.id}.`);
  if (problems.length) return { problems };
  const id = kind === 'project' && values.id ? values.id : (await newIds(db, kind, 1, await takenIds(db, kind)))[0];
  await db.batch([
    ...saveStatements(db, kind, id, null, values, actor, stamp(now), await nextSort(db, kind), null),
    ...(files ? [files.keep({ sql: 'SELECT ?', values: [id] }), files.told] : []),
  ]);
  return { id, problems: [] };
}

/** Said when a form was opened before someone else saved the same item. */
export const STALE_EDIT = 'Someone saved a change to this while you had it open, so nothing was saved. The page now shows the latest version, with what you typed in the form. Check it and save again.';

/** Saves changes to an item from a form. Returns the problems to show, if any. */
/**
 * Saves changes to an item from a form. `seen` is the item's last-changed time when the form was
 * opened; if it has changed since, nothing is saved. Returns the problems to show, if any.
 */
export async function updateItem(db: Database, kind: ItemKind, id: string, values: Record<string, string>, actor: string, now = new Date(), seen?: string, files?: Along): Promise<string[]> {
  const item = await getItem(db, kind, id);
  if (!item) return ['That item no longer exists.'];
  if (seen !== undefined && seen !== item.updated_at) return [STALE_EDIT];
  const problems = checkValues(kind, values, false);
  if (problems.length) return problems;
  const at = stamp(now);
  const statements = saveStatements(db, kind, id, item, values, actor, at, null, null);
  if (!statements.length && !files) return [];
  // Files go first, while the old time still matches.
  const same = { sql: 'SELECT id FROM board_items WHERE kind = ? AND id = ? AND updated_at = ?', values: [kind, id, item.updated_at] };
  const done = await db.batch([...(files ? [files.keep(same), files.told] : []), ...statements, ...(statements.length ? [] : [db.prepare(same.sql).bind(...same.values)])]);
  if (!statements.length) return done[done.length - 1].results.length ? [] : [STALE_EDIT];
  const after = await getItem(db, kind, id);
  return after && after.updated_at === at && after.updated_by === actor ? [] : [STALE_EDIT];
}

/** Moves an item out of the lists, or back. Archiving keeps everything. */
export async function setArchived(db: Database, kind: ItemKind, id: string, archived: boolean, actor: string, now = new Date()): Promise<void> {
  const item = await getItem(db, kind, id);
  if (!item || Boolean(item.archived) === archived) return;
  const at = stamp(now);
  await db.batch([
    db.prepare('UPDATE board_items SET archived = ?, updated_at = ?, updated_by = ? WHERE kind = ? AND id = ?').bind(archived ? 1 : 0, at, actor, kind, id),
    db.prepare('INSERT INTO board_changes (kind, item_id, at, actor, what) VALUES (?, ?, ?, ?, ?)').bind(kind, id, at, actor, archived ? 'archived' : 'restored'),
  ]);
}

/** What a change can be to: a project, a calendar date, a vendor contract (contracts.ts), something on the Money pages (money-records.ts), what owners get each year (disclosures.ts) or a request to see records (records.ts). */
export type ChangeKind = ItemKind | 'contract' | MoneyKind | 'disclosure' | 'records';

export interface ChangeRow {
  id: number;
  kind: ChangeKind;
  item_id: string;
  at: string;
  actor: string;
  what: 'added' | 'changed' | 'archived' | 'restored';
  field: string | null;
  old: string | null;
  new: string | null;
  via: string | null;
}

/** The field a change has when a file was added, renamed or taken away (board-files.ts). The dash keeps it apart from a community's own columns. */
export const FILE_CHANGE = 'a-file';

/**
 * An item's changes, newest first: the latest `limit`, or all of them when `limit` is 0. `without` names the
 * fields the reader may not see. They're left out here, before the limit, so the page still knows if there are more.
 */
export async function changesFor(db: Database, kind: ChangeKind, id: string, limit = HISTORY_SHOWN + 1, without: readonly string[] = []): Promise<ChangeRow[]> {
  const sql = `SELECT * FROM board_changes WHERE kind = ? AND item_id = ? AND (field IS NULL OR field NOT IN (SELECT value FROM json_each(?))) ORDER BY at DESC, id DESC${limit ? ' LIMIT ?' : ''}`;
  const q = db.prepare(sql);
  const hidden = JSON.stringify(without);
  return (await (limit ? q.bind(kind, id, hidden, limit) : q.bind(kind, id, hidden)).all<ChangeRow>()).results;
}

/** How many changes an item's page shows before offering the rest. */
export const HISTORY_SHOWN = 100;

// Spreadsheets in and out.

export interface CsvRow {
  /** The row's number in the file, counting the heading row as 1. */
  line: number;
  values: Record<string, string>;
}

export interface ParsedCsv {
  rows: CsvRow[];
  problems: string[];
  /** Headings in the file that match no column. */
  ignored: string[];
}

const normal = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
export const IMPORT_MAX_ROWS = 500;

/** The key a row is matched by when it has no ID: a project's name, or a date and what it's for. */
function matchKey(kind: ItemKind, title: string, date: string | null): string {
  return kind === 'date' ? `${date || ''}|${normal(title)}` : `|${normal(title)}`;
}

/** Reads a spreadsheet saved as CSV, matching its headings to the columns. */
export function readCsv(pack: Pack, kind: ItemKind, text: string): ParsedCsv {
  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (err) {
    if (err instanceof CsvError) return { rows: [], problems: [err.message], ignored: [] };
    throw err;
  }
  if (table.length < 2) return { rows: [], problems: ['That file has no rows under its headings.'], ignored: [] };
  const cols = editableColumns(pack, kind);
  const skipped = new Set(columnsFor(pack, kind).filter((c) => c.skip || COMPUTED.has(c.key)).flatMap((c) => [normal(c.label), c.key]));
  // A heading matches a column's label first, then its key; each column takes only the first heading.
  const used = new Set<string>();
  const keys: Array<string | null> = table[0].map((h) => {
    const n = normal(h);
    const col = cols.find((c) => normal(c.label) === n) ?? cols.find((c) => c.key === n);
    if (!col || used.has(col.key)) return null;
    used.add(col.key);
    return col.key;
  });
  const ignored = table[0].filter((h, i) => keys[i] === null && h.trim() && !skipped.has(normal(h)));
  const problems: string[] = [];
  const need = kind === 'project' ? ['title'] : ['date', 'title'];
  for (const k of need) {
    if (!keys.includes(k)) problems.push(`The file needs a "${columnLabel(pack, kind, k)}" column.`);
  }
  if (problems.length) return { rows: [], problems, ignored };
  if (table.length - 1 > IMPORT_MAX_ROWS) problems.push(`Only the first ${IMPORT_MAX_ROWS} rows were read.`);
  const rows: CsvRow[] = [];
  const firstRow = new Map<string, number>();
  table.slice(1, IMPORT_MAX_ROWS + 1).forEach((cells, i) => {
    const raw: Record<string, string> = {};
    keys.forEach((k, j) => {
      // A row cut short leaves its missing cells alone; only a cell that's there, even empty, counts.
      if (k && j < cells.length) raw[k] = cells[j];
    });
    const values = readValues(pack, kind, (k) => raw[k]);
    if (!Object.values(values).some(Boolean)) return;
    const line = i + 2;
    const bad = checkValues(kind, values, true);
    if (!bad.length) {
      const k = kind === 'project' && values.id ? `id|${values.id}` : matchKey(kind, values.title, readDate(values.date));
      const earlier = firstRow.get(k);
      if (earlier) bad.push(`It's the same ${kind === 'project' ? 'project' : 'date'} as row ${earlier}.`);
      else firstRow.set(k, line);
    }
    if (bad.length) problems.push(`Row ${line} was left out: ${bad.join(' ')}`);
    else rows.push({ line, values });
  });
  return { rows, problems, ignored };
}

export interface ImportPlan {
  adds: CsvRow[];
  changes: Array<{ item: BoardItem; row: CsvRow; changes: Change[] }>;
  unchanged: number;
  /** Items in the board room that the file doesn't have. Nothing happens to them. */
  missing: BoardItem[];
  matched: Map<CsvRow, BoardItem>;
  /** Rows that are left out because they match more than one item, or an item another row matched. */
  problems: string[];
  /** Changes whenever any item of this kind changes, so a preview can tell it's out of date. */
  version: string;
}

/** What importing these rows would do, without doing it. */
export async function planImport(db: Database, kind: ItemKind, rows: CsvRow[]): Promise<ImportPlan> {
  const live = await listItems(db, kind);
  const archived = await listItems(db, kind, true);
  const items = [...live, ...archived];
  const byId = new Map(items.map((i) => [i.id, i]));
  const byKey = new Map<string, BoardItem[]>();
  for (const i of items) {
    const k = matchKey(kind, i.title, i.on_date);
    byKey.set(k, [...(byKey.get(k) || []), i]);
  }
  const version = `${items.length}|${items.reduce((m, i) => (i.updated_at > m ? i.updated_at : m), '')}`;
  const plan: ImportPlan = { adds: [], changes: [], unchanged: 0, missing: [], matched: new Map(), problems: [], version };
  const seen = new Map<string, number>();
  for (const row of rows) {
    const v = row.values;
    let found: BoardItem | undefined;
    if (kind === 'project' && v.id) found = byId.get(v.id);
    else {
      // Prefer an item on the lists over an archived one; two candidates is too close to call.
      const all = byKey.get(matchKey(kind, v.title, readDate(v.date))) || [];
      const onList = all.filter((i) => !i.archived);
      const pick = onList.length ? onList : all;
      if (pick.length > 1) {
        plan.problems.push(`Row ${row.line} was left out: it matches ${pick.length} ${kind === 'project' ? 'projects with that name. Add the ID' : 'dates with that item. Change one'} so it's clear which.`);
        continue;
      }
      found = pick[0];
    }
    if (!found) {
      plan.adds.push(row);
      continue;
    }
    const earlier = seen.get(found.id);
    if (earlier) {
      plan.problems.push(`Row ${row.line} was left out: it matches the same ${kind === 'project' ? 'project' : 'date'} as row ${earlier}.`);
      continue;
    }
    seen.set(found.id, row.line);
    plan.matched.set(row, found);
    const changes = diff(found, v);
    if (changes.length) plan.changes.push({ item: found, row, changes });
    else plan.unchanged++;
  }
  plan.missing = live.filter((i) => !seen.has(i.id));
  return plan;
}

/**
 * Imports rows: adds new items and saves changes to matched ones, all at once. With `version`
 * (from the preview), nothing is saved if anything changed since; `stale` says so.
 */
export async function applyImport(db: Database, kind: ItemKind, rows: CsvRow[], actor: string, now = new Date(), version?: string): Promise<{ added: number; changed: number; stale?: boolean }> {
  const plan = await planImport(db, kind, rows);
  if (version !== undefined && version !== plan.version) return { added: 0, changed: 0, stale: true };
  const at = stamp(now);
  const statements: Statement[] = [];
  const left = new Set(plan.adds.filter((r) => !(kind === 'project' && r.values.id)));
  const taken = new Set([...(await takenIds(db, kind)), ...plan.adds.map((r) => r.values.id).filter(Boolean)]);
  const made = left.size ? await newIds(db, kind, left.size, taken) : [];
  let added = 0;
  let changed = 0;
  for (const [i, row] of rows.entries()) {
    const item = plan.matched.get(row) || null;
    let id = item?.id;
    if (!id) {
      if (!plan.adds.includes(row)) continue;
      id = kind === 'project' && row.values.id ? row.values.id : made.shift()!;
      added++;
    } else if (plan.changes.some((c) => c.row === row)) changed++;
    statements.push(...saveStatements(db, kind, id, item, row.values, actor, at, i + 1, 'import'));
  }
  if (statements.length) await db.batch(statements);
  return { added, changed };
}

/** The items as a spreadsheet, with the columns in the community's order. */
export function itemsCsv(pack: Pack, kind: ItemKind, items: BoardItem[]): string {
  const cols = columnsFor(pack, kind).filter((c) => !c.skip);
  return toCsv([cols.map((c) => c.label), ...items.map((i) => cols.map((c) => valueOf(i, c.key, timeZoneOf(pack))))]);
}

// Decisions.

export interface DecisionRow {
  id: number;
  decided_on: string;
  text: string;
  result: string;
  vote: string | null;
  project_id: string | null;
  source: string | null;
  created_at: string;
  created_by: string;
}

export const RESULTS = ['Passed', 'Failed', 'Tabled', 'By consensus', 'Ratified', 'Withdrawn'];

export function readDecision(form: FormData): { decision?: Omit<DecisionRow, 'id' | 'created_at' | 'created_by'>; problems: string[] } {
  const decided_on = readDate(clean(form.get('decided_on'), 40));
  const text = clean(form.get('text'), LIMITS.long);
  const result = clean(form.get('result'), 60);
  const vote = clean(form.get('vote'), 200) || null;
  const project_id = clean(form.get('project_id'), 20) || null;
  const source = clean(form.get('source'), LIMITS.short) || null;
  const problems: string[] = [];
  if (!decided_on) problems.push('Choose the date of the decision.');
  if (text.length < 3) problems.push('Write what was decided, the way the minutes would.');
  if (!result) problems.push('Say how it came out, such as Passed.');
  if (project_id && !PROJECT_ID.test(project_id)) problems.push('That project ID is not valid.');
  return problems.length ? { problems } : { decision: { decided_on: decided_on!, text, result, vote, project_id, source }, problems };
}

export async function addDecision(db: Database, d: Omit<DecisionRow, 'id' | 'created_at' | 'created_by'>, actor: string, now = new Date()): Promise<number> {
  const row = await db
    .prepare('INSERT INTO board_decisions (decided_on, text, result, vote, project_id, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(d.decided_on, d.text, d.result, d.vote, d.project_id, d.source, stamp(now), actor)
    .first<{ id: number }>();
  return row!.id;
}

export async function listDecisions(db: Database, filter: { on?: string; from?: string; to?: string; project?: string } = {}): Promise<DecisionRow[]> {
  const where = ['removed_at IS NULL'];
  const binds: string[] = [];
  if (filter.on) {
    where.push('decided_on = ?');
    binds.push(filter.on);
  }
  if (filter.from) {
    where.push('decided_on >= ?');
    binds.push(filter.from);
  }
  if (filter.to) {
    where.push('decided_on <= ?');
    binds.push(filter.to);
  }
  if (filter.project) {
    where.push('project_id = ?');
    binds.push(filter.project);
  }
  const sql = `SELECT id, decided_on, text, result, vote, project_id, source, created_at, created_by FROM board_decisions WHERE ${where.join(' AND ')} ORDER BY decided_on DESC, id DESC LIMIT 500`;
  return (await db.prepare(sql).bind(...binds).all<DecisionRow>()).results;
}

/** Takes a decision off the log. The row stays, marked removed, with who did it. */
export async function removeDecision(db: Database, id: number, actor: string, now = new Date()): Promise<void> {
  await db.prepare('UPDATE board_decisions SET removed_at = ?, removed_by = ? WHERE id = ? AND removed_at IS NULL').bind(stamp(now), actor, id).run();
}

// Feedback.

export interface FeedbackRow {
  id: number;
  page: string;
  about: string | null;
  text: string;
  actor: string;
  created_at: string;
  done_at: string | null;
}

export async function addFeedback(db: Database, page: string, about: string | null, text: string, actor: string, now = new Date()): Promise<void> {
  await db.prepare('INSERT INTO feedback (page, about, text, actor, created_at) VALUES (?, ?, ?, ?, ?)').bind(page, about, text, actor, stamp(now)).run();
}

export async function listFeedback(db: Database): Promise<FeedbackRow[]> {
  return (await db.prepare('SELECT id, page, about, text, actor, created_at, done_at FROM feedback ORDER BY done_at IS NOT NULL, created_at DESC LIMIT 500').all<FeedbackRow>()).results;
}

export async function openFeedbackCount(db: Database): Promise<number> {
  return (await db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE done_at IS NULL').first<{ n: number }>())?.n ?? 0;
}

export async function setFeedbackDone(db: Database, id: number, done: boolean, actor: string, now = new Date()): Promise<void> {
  await db.prepare('UPDATE feedback SET done_at = ?, done_by = ? WHERE id = ?').bind(done ? stamp(now) : null, done ? actor : null, id).run();
}

// What the staff desk's front page says about the board's work and the requests.

export interface Need {
  tone: 'late' | 'soon' | 'info';
  label: string;
  title: string;
  text: string;
  href: string;
  action: string;
  /** The day it counts from, for the order of the cards. */
  when: string;
  /** The requests whose deadline it's about, so no other card counts them again. */
  requests?: string[];
}

export interface Meeting {
  item: BoardItem;
  /** Active projects whose due date is the meeting's date. */
  projects: BoardItem[];
  /** Other dated items on the same day, other meetings included. */
  sameDay: BoardItem[];
}

export interface BoardSummary {
  needs: Need[];
  projects: BoardItem[];
  upcoming: BoardItem[];
  meeting: Meeting | null;
  /** Meetings still ahead, and how far each packet is, for someone who opens the meetings without the board room. */
  meetings: BoardItem[];
  packets: PacketState[];
  /** The next report of each kind, for someone who sends them in. */
  reports: Array<{ kind: ReportKind; period: string; due: string }>;
  changes: string[];
}

const showShort = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));

/** The next board meeting on or after `day`, with what comes to it. */
/** One thing on a day of the calendar: a calendar date, or an open project due on a day with no meeting. */
export interface CalendarEntry {
  date: string;
  kind: ItemKind;
  item: BoardItem;
  meeting: boolean;
  /** For a meeting: how many open projects are due at it. */
  projects: number;
}

/**
 * Everything with a day, soonest first and meetings first within a day. A project due on a meeting
 * day is counted on the meeting rather than listed on its own, since the meeting page lists it.
 */
export function calendarEntries(pack: Pack, dates: BoardItem[], projects: BoardItem[]): CalendarEntry[] {
  const open = projects.filter((p) => p.on_date && statusGroup(pack, p.status) !== 'done');
  const meetingDays = new Set(dates.filter((d) => d.on_date && isMeeting(pack, d)).map((d) => d.on_date));
  const out: CalendarEntry[] = [];
  for (const d of dates) {
    if (!d.on_date) continue;
    const meeting = isMeeting(pack, d);
    out.push({ date: d.on_date, kind: 'date', item: d, meeting, projects: meeting ? open.filter((p) => p.on_date === d.on_date).length : 0 });
  }
  for (const p of open) {
    if (!meetingDays.has(p.on_date)) out.push({ date: p.on_date!, kind: 'project', item: p, meeting: false, projects: 0 });
  }
  const rank = (e: CalendarEntry) => (e.meeting ? 0 : e.kind === 'date' ? 1 : 2);
  return out.sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b));
}

/**
 * Columns already in an event's own title or date, so left out of its notes. The category stays in
 * the notes too: most calendar apps don't show an event's categories.
 */
const IN_EVENT = new Set(['id', 'title', 'date', 'day', 'updated']);

/** An item's other filled-in columns, one "Label: value" paragraph each, in the spreadsheet's order. */
function eventNotes(pack: Pack, kind: ItemKind, item: BoardItem, omit: string[] = []): string[] {
  return columnsFor(pack, kind)
    .filter((c) => !c.skip && !IN_EVENT.has(c.key) && !omit.includes(c.key))
    .map((c) => [c.label, valueOf(item, c.key).trim()])
    .filter(([, v]) => v)
    .map(([label, v]) => `${label}: ${v}`);
}

/**
 * When a calendar date happens: the time in its Time column, or else a time written in its title
 * (such as "Board meeting (6 PM)"). Null means all day. `typed` says the time came from the column.
 */
export function dateTime(item: BoardItem): { time: TimeOfDay; typed: boolean } | null {
  const typed = (item.fields.time || '').trim();
  const time = typed ? readTime(typed) : readTime(item.title);
  return time ? { time, typed: !!typed } : null;
}

/** The moments a time of day on `date` starts and ends, or null without one. */
export function eventTimes(date: string, time: TimeOfDay | null, zone: string): { start: Date; end: Date } | null {
  if (!time) return null;
  const start = wallTime(date, time.start, zone);
  const end = time.end === null ? null : wallTime(date, time.end, zone);
  // With no end, or one that summer time turns around, it lasts an hour of real time.
  return { start, end: end && end > start ? end : new Date(start.getTime() + DEFAULT_MINUTES * 60_000) };
}

/** The entries as events for a calendar file, each linking back to its page here. `host` is the name in their ids. */
export function calendarEvents(pack: Pack, entries: CalendarEntry[], origin: string, host = new URL(origin).host): CalendarEvent[] {
  const zone = pack.community.timeZone || 'UTC';
  return entries.map((x) => {
    const i = x.item;
    if (x.kind === 'project') {
      return {
        uid: `board-project-${i.id}@${host}`,
        date: x.date,
        title: `Due: ${i.id} ${i.title}`,
        description: eventNotes(pack, 'project', i).join('\n\n'),
        url: `${origin}/desk/board/projects/${encodeURIComponent(i.id)}`,
        categories: i.fields.category ? [i.fields.category] : undefined,
        changed: i.updated_at,
      };
    }
    const due = x.projects ? [`${x.projects} project${x.projects === 1 ? ' comes' : 's come'} to this meeting.`] : [];
    const when = dateTime(i);
    const times = eventTimes(x.date, when?.time ?? null, zone);
    return {
      uid: `board-date-${i.id}@${host}`,
      date: x.date,
      ...(times ? { ...times, busy: x.meeting } : {}),
      title: i.title,
      description: [...due, ...eventNotes(pack, 'date', i, when?.typed ? ['time'] : [])].join('\n\n'),
      url: `${origin}${x.meeting ? meetingHref(i) : `/desk/board/calendar/${encodeURIComponent(i.id)}`}`,
      categories: i.fields.category ? [i.fields.category] : undefined,
      changed: i.updated_at,
    };
  });
}

/** A meeting's own page. Its date and ID, since a day can hold more than one meeting. */
export const meetingHref = (item: BoardItem) => `/desk/board/meeting/${item.on_date}/${encodeURIComponent(item.id)}`;

/**
 * The meeting on `day` (or the first one from `day` on, unless `exact`), with the projects due at it.
 * With `id`, that meeting and no other.
 */
export function meetingOn(pack: Pack, projects: BoardItem[], dates: BoardItem[], day: string, exact = false, id?: string): Meeting | null {
  const item = dates.find((d) => d.on_date && (exact ? d.on_date === day : d.on_date >= day) && isMeeting(pack, d) && (id === undefined || d.id === id));
  if (!item) return null;
  return {
    item,
    projects: projects.filter((p) => p.on_date === item.on_date && statusGroup(pack, p.status) !== 'done'),
    sameDay: dates.filter((d) => d.on_date === item.on_date && d !== item),
  };
}

function firstSentence(text: string, max = 160): string {
  const s = text.split(/(?<=[.!?])\s/)[0] || text;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** How far a meeting's packet is. */
export function packetWords(meeting: BoardItem, packets: PacketState[]): string {
  const own = packets.filter((p) => p.meeting_id === meeting.id);
  return own.some((p) => p.status === 'checked') ? 'The packet is summed up' : own.length ? 'A draft summary of the packet waits to be checked' : 'No packet yet';
}

/** One card for the contracts to act on, however many there are: their own page has the rest. */
function contractNeed(views: ContractView[]): Need | null {
  const looks = views.filter((v) => v.look).sort((a, b) => a.look!.when.localeCompare(b.look!.when));
  if (!looks.length) return null;
  const [{ contract, look }] = looks;
  const one = looks.length === 1;
  return {
    tone: looks.some((v) => v.look!.tone === 'late') ? 'late' : 'soon',
    label: one ? look!.label : 'Contracts',
    title: one ? `${contract.service} contract` : `${looks.length} contracts need a look`,
    text: one ? `${contract.vendor}. ${look!.text}` : `${looks.slice(0, 4).map((v) => `${v.contract.service}: ${v.look!.label.charAt(0).toLowerCase()}${v.look!.label.slice(1)}`).join('. ')}.${looks.length > 4 ? ` ${looks.length - 4} more.` : ''}`,
    href: one ? `/desk/board/contracts/${contract.id}` : '/desk/board/contracts',
    action: one ? 'Open contract' : 'Open the contracts',
    when: look!.when,
  };
}

/** Days ahead that a CD coming due is worth a card, so the board can choose before the bank does. */
const DUE_AHEAD = 45;

/** A card for each CD someone wrote down a date for. The front page never reads a report's figures, so a date that's only in an account's name shows on the Accounts page. */
async function depositNeeds(db: Database, day: string): Promise<Need[]> {
  const due = await db
    .prepare('SELECT code, bank, matures_on FROM money_accounts WHERE archived = 0 AND matures_on >= ? AND matures_on <= ? ORDER BY matures_on LIMIT 3')
    .bind(day, dueDate(day, DUE_AHEAD, 'calendar'))
    .all<{ code: string; bank: string | null; matures_on: string }>();
  return due.results.map((a) => ({
    tone: daysBetween(day, a.matures_on) <= 14 ? 'soon' as const : 'info' as const,
    label: `Comes due ${dayLabel(a.matures_on)}`,
    title: `Decide what happens to the CD in account ${a.code}`,
    text: `${a.bank ? `It's at ${a.bank}. ` : ''}A bank often renews one by itself when nobody says otherwise.`,
    href: `/desk/board/money/accounts/${encodeURIComponent(a.code)}`,
    action: 'Open account',
    when: a.matures_on,
  }));
}

/** The requests someone may hear about here, as more of a WHERE on requests `r`. Without anyone named, all of them. */
const seenBy = (user?: DeskUser) => (!user ? '' : !opens(user, 'requests') ? ' AND 0' : sharedOnly(user) ? ' AND r.board_only IS NULL' : '');

/**
 * Whether a card is for this person. Someone in the board room hears of everything their role opens,
 * because all of it is the board's. Anyone else hears only of what their role can do something about.
 */
export function isFor(user: DeskUser, need: Need): boolean {
  const path = need.href.replace(/[?#].*$/, '');
  const area = areaOf(path);
  // Whoever holds one of the board's addresses can answer its mail, whatever their role opens.
  const holds = area === 'mail' && Boolean(user.offices?.length);
  return mayOpenDesk(user, path) && (holds || opens(user, 'board') || Boolean(area && opens(user, area, 'change')));
}

const TONES: Need['tone'][] = ['late', 'soon', 'info'];

/** Late first, then what's due soon, then the rest, each by day. */
export const byUrgency = (a: Need, b: Need): number => TONES.indexOf(a.tone) - TONES.indexOf(b.tone) || a.when.localeCompare(b.when);

/** What the desk's front page says about the board's work and the requests, worked out from the records. With `user`, only what their role opens. */
export async function boardSummary(db: Database, pack: Pack, day: string, user?: DeskUser): Promise<BoardSummary> {
  const sees = (area: Area) => !user || opens(user, area);
  // The projects are the board's own: without them here, no card for anyone else can name one.
  const projects = sees('board') ? (await listItems(db, 'project')).filter((p) => statusGroup(pack, p.status) !== 'done') : [];
  const dates = await listItems(db, 'date');
  const packets = sees('board') ? [] : await packetStates(db);
  const needs: Need[] = [];
  const meeting = meetingOn(pack, projects, dates, day);
  // Each meeting in the next 45 days gets a card, up to two, so a meeting with projects due at it
  // isn't hidden behind an earlier one.
  const meetings: Meeting[] = [];
  const horizon = dueDate(day, 45, 'calendar');
  for (const d of dates) {
    if (meetings.length === 2 || !d.on_date || d.on_date > horizon) continue;
    if (d.on_date < day || !isMeeting(pack, d) || meetings.some((m) => m.item.on_date === d.on_date)) continue;
    // Outside the board room, getting ready means the packet. Once there is one, the page's list of meetings says so.
    if (!sees('board') && packets.some((p) => p.meeting_id === d.id)) continue;
    meetings.push(meetingOn(pack, projects, dates, d.on_date, true)!);
  }
  for (const m of meetings) {
    const n = m.projects.length;
    const left = daysBetween(day, m.item.on_date!);
    needs.push({
      tone: left <= 14 ? 'soon' : 'info',
      label: `${left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : `In ${left} days`} · ${showShort(m.item.on_date!)}`,
      title: n ? `${n} project${n === 1 ? ' comes' : 's come'} to the ${m.item.title}` : m.item.title,
      text: !sees('board') ? `${packetWords(m.item, packets)}.` : n ? m.projects.slice(0, 6).map((p) => p.id).join(', ') + (n > 6 ? ' and more' : '') : 'No projects are marked for this meeting yet.',
      href: meetingHref(m.item),
      action: sees('board') ? 'Get ready' : 'Open the meeting',
      when: m.item.on_date!,
    });
  }
  const meetingDays = new Set(meetings.map((m) => m.item.on_date));
  const soon = dueDate(day, 14, 'calendar');
  for (const p of projects) {
    if (!p.on_date || p.on_date > soon || meetingDays.has(p.on_date) || statusGroup(pack, p.status) === 'waiting') continue;
    const late = p.on_date < day;
    needs.push({
      tone: late ? 'late' : 'soon',
      label: late ? `Was due ${showShort(p.on_date)}` : `Due ${showShort(p.on_date)}`,
      title: p.title,
      text: `${p.id}${p.owner ? ` · ${p.owner}` : ''}. ${firstSentence(p.fields.next || p.status || '')}`.trim(),
      href: `/desk/board/projects/${encodeURIComponent(p.id)}`,
      action: 'Open project',
      when: p.on_date,
    });
  }
  const month = dueDate(day, 30, 'calendar');
  for (const d of dates) {
    if (!d.on_date || d.on_date < day || d.on_date > month || isMeeting(pack, d) || meetingDays.has(d.on_date)) continue;
    needs.push({
      tone: daysBetween(day, d.on_date) <= 7 ? 'soon' : 'info',
      label: `Deadline · ${showShort(d.on_date)}`,
      title: d.title,
      text: `${d.owner ? `${d.owner}. ` : ''}${firstSentence(d.fields.note || '')}`.trim(),
      href: `/desk/board/calendar/${encodeURIComponent(d.id)}`,
      action: 'See what it takes',
      when: d.on_date,
    });
  }
  const contracts = contractNeed(contractViews(await listContracts(db), day));
  if (contracts) needs.push(contracts);
  needs.push(...(await disclosureNeeds(db, pack, day)), ...(await recordsNeeds(db, pack, day, Boolean(user && sharedOnly(user)))));
  const clocks = await db
    .prepare(`SELECT c.request_id, c.label, c.started_on, c.due_on, r.title FROM clocks c JOIN requests r ON r.id = c.request_id
      WHERE c.stopped_on IS NULL AND r.status <> 'closed' AND c.due_on <= ?${seenBy(user)} ORDER BY c.due_on`)
    .bind(soon)
    .all<{ request_id: string; label: string; started_on: string; due_on: string; title: string }>();
  const CLOCK_CARDS = 4;
  for (const c of clocks.results.slice(0, CLOCK_CARDS)) {
    const total = daysBetween(c.started_on, c.due_on);
    const done = Math.max(0, daysBetween(c.started_on, day));
    needs.push({
      tone: c.due_on < day ? 'late' : 'soon',
      label: c.due_on < day ? `Was due ${showShort(c.due_on)}` : `Decide by ${showShort(c.due_on)}`,
      title: c.title,
      text: `${c.request_id}. ${c.label}: day ${done} of ${total}.`,
      href: `/desk/r/${c.request_id}`,
      action: 'Open request',
      when: c.due_on,
      requests: [c.request_id],
    });
  }
  const more = clocks.results.slice(CLOCK_CARDS);
  if (more.length) {
    const late = more.filter((c) => c.due_on < day).length;
    needs.push({
      tone: late ? 'late' : 'soon',
      label: `Due by ${showShort(more[more.length - 1].due_on)}`,
      title: `${more.length} more request deadline${more.length === 1 ? '' : 's'} in the next two weeks`,
      text: `${more.map((c) => c.request_id).join(', ')}${late ? `. ${late} already passed.` : '.'}`,
      href: '/desk/requests',
      action: 'Open the requests',
      when: more[0].due_on,
      requests: more.map((c) => c.request_id),
    });
  }
  // A request waits on staff when the requester spoke last: after any reply or status change,
  // including one that marked it as waiting on them.
  const waiting = await db
    .prepare(`SELECT r.id,
        (SELECT e.actor FROM request_events e WHERE e.request_id = r.id AND e.kind IN ('opened', 'message', 'reply', 'status') ORDER BY e.at DESC, e.id DESC LIMIT 1) AS last_actor,
        (SELECT MAX(e.at) FROM request_events e WHERE e.request_id = r.id AND e.kind IN ('opened', 'message')) AS last_in
      FROM requests r WHERE r.status <> 'closed'${seenBy(user)}`)
    .all<{ id: string; last_actor: string | null; last_in: string | null }>();
  const stale = waiting.results.filter((r) => r.last_actor === 'requester' && r.last_in && daysBetween(dayOf(timeZoneOf(pack), r.last_in), day) >= 2);
  if (stale.length) {
    needs.push({
      tone: 'soon',
      label: 'Waiting for a reply',
      title: `${stale.length} request${stale.length === 1 ? ' has' : 's have'} had no answer for 2 days or more`,
      text: stale.slice(0, 6).map((r) => r.id).join(', '),
      href: '/desk/requests',
      action: 'Open the requests',
      when: day,
    });
  }
  let reports: BoardSummary['reports'] = [];
  if (pack.board?.reports) {
    needs.push(...(await depositNeeds(db, day)));
    const r = await reportsWaiting(db, pack, day);
    reports = r.next;
    for (const { kind, late } of r.late) {
      needs.push({
        tone: 'late',
        label: 'Report not here',
        title: `${late.length === 1 ? `The ${REPORT_WORDS[kind]} for ${monthLabel(late[0])}` : `${late.length} ${REPORT_WORDS[kind]}s`} should be in by now`,
        text: sees('board')
          ? late.length === 1 ? 'If it came, add it. If not, ask the manager for it.' : `${listWords(late.map(monthLabel))}. Add the ones that came, and ask for the rest.`
          : late.length === 1 ? 'Add it here so the board can read it.' : `${listWords(late.map(monthLabel))}. Add them here so the board can read them.`,
        href: '/desk/board/reports',
        action: 'Open the reports',
        when: day,
      });
    }
    for (const { kind, period, due } of sees('board') ? [] : r.next) {
      if (due > soon) continue;
      needs.push({
        tone: 'soon',
        label: `Due ${showShort(due)}`,
        title: `Add the ${REPORT_WORDS[kind]} for ${monthLabel(period)}`,
        text: 'The board reads it here, with the months before it.',
        href: '/desk/board/reports/add',
        action: 'Add the report',
        when: due,
      });
    }
    if (r.replied && sees('contracts')) {
      needs.push({
        tone: 'info',
        label: 'Questions for the manager',
        title: `The manager answered ${r.replied} question${r.replied === 1 ? '' : 's'}`,
        text: `Say if ${r.replied === 1 ? 'the answer settles it' : 'each answer settles its question'} or you still need more.`,
        href: '/desk/board/reports/questions#h-replied',
        action: r.replied === 1 ? 'Read the answer' : 'Read the answers',
        when: day,
      });
    }
    // What stands out in a report, and what to ask about it, are the board's.
    if ((r.fresh || r.ready) && sees('contracts')) {
      needs.push({
        tone: 'info',
        label: r.fresh ? 'New report' : 'Questions for the manager',
        title: r.fresh ? `Look over the ${r.fresh.kind === 'financial' ? `${monthLabel(r.fresh.period)} financial report` : `management report of ${dayLabel(r.fresh.as_of)}`}` : `${r.ready} question${r.ready === 1 ? ' is' : 's are'} ready to send`,
        text: r.fresh ? `See what stands out and which questions ${pack.board.reports.reviewer || 'the Treasurer'} wants asked.` : 'Copy the list into an email to the manager, then mark it as sent.',
        href: r.fresh ? '/desk/board/reports' : '/desk/board/reports/questions',
        action: r.fresh ? 'See what stands out' : 'Open the list',
        when: day,
      });
    }
  }
  for (const p of await draftPackets(db)) {
    const m = dates.find((d) => d.id === p.meeting_id);
    if (!m?.on_date || m.on_date < day) continue;
    needs.push({
      tone: daysBetween(day, m.on_date) <= 7 ? 'soon' : 'info',
      label: `Packet for ${showShort(m.on_date)}`,
      title: `Check the packet summary for the ${m.title}`,
      text: `${p.drafted_by === 'ai' ? 'An AI wrote the draft' : 'The draft is written'}. It shows on the meeting's page once someone has checked it.`,
      href: `/desk/board/packets/${p.id}`,
      action: 'Check the draft',
      when: m.on_date,
    });
  }
  const minutes = await openMinutes(db);
  // The board approves minutes at its next meeting, so checked ones wait until that's close.
  const ready = minutes.filter((m) => m.status === 'checked');
  if (ready.length && meeting && daysBetween(day, meeting.item.on_date!) <= 14) {
    const on = dates.find((d) => d.id === ready[0].meeting_id)?.on_date;
    needs.push({
      tone: 'info',
      label: `For ${showShort(meeting.item.on_date!)}`,
      title: ready.length === 1 ? `Approve the ${on ? `${showShort(on)} ` : ''}minutes` : `Approve the minutes of ${ready.length} meetings`,
      text: 'They have been checked and are ready for the board to approve.',
      href: ready.length === 1 ? `/desk/board/minutes/${ready[0].id}` : '/desk/board/minutes',
      action: 'Read the minutes',
      when: meeting.item.on_date!,
    });
  }
  for (const m of minutes.filter((x) => x.status === 'draft').slice(0, 2)) {
    const d = dates.find((x) => x.id === m.meeting_id);
    needs.push({
      tone: 'info',
      label: d?.on_date ? `Meeting of ${showShort(d.on_date)}` : 'Minutes',
      title: `Check the draft minutes${d ? ` of the ${d.title}` : ''}`,
      text: `${m.drafted_by === 'ai' ? 'An AI wrote the draft' : 'The draft is written'}. Someone who was there should check it against the recording.`,
      href: `/desk/board/minutes/${m.id}`,
      action: 'Check the draft',
      when: day,
    });
  }
  needs.sort(byUrgency);

  return {
    needs: user ? needs.filter((n) => isFor(user, n)) : needs,
    projects: [...projects].sort((a, b) => (a.on_date || '9999').localeCompare(b.on_date || '9999') || a.sort - b.sort),
    upcoming: sees('board') ? dates.filter((d) => d.on_date && d.on_date >= day).slice(0, 6) : [],
    meeting: sees('board') || sees('meetings') ? meeting : null,
    meetings: sees('board') || !sees('meetings') ? [] : dates.filter((d) => d.on_date && d.on_date >= day && isMeeting(pack, d)).slice(0, 3),
    packets,
    reports,
    // The list names decisions and filed email, which are the board's.
    changes: sees('board') ? await recentChanges(db, pack, dueDate(day, -7, 'calendar'), user) : [],
  };
}

/** The part of the desk each kind of change is from, so nobody hears of one their role doesn't open. */
const KIND_AREAS: Record<ChangeKind, Area> = { project: 'board', date: 'board', disclosure: 'board', records: 'board', contract: 'contracts', fund: 'money', work: 'money', cover: 'money', account: 'money', homes: 'money', group: 'money', plan: 'money', line: 'money' };

/** One line for each thing that changed since `since` (YYYY-MM-DD), newest first. With `user`, only what their role opens. */
export async function recentChanges(db: Database, pack: Pack, since: string, user?: DeskUser): Promise<string[]> {
  const kinds = user ? ` AND kind IN (${(Object.keys(KIND_AREAS) as ChangeKind[]).filter((k) => opens(user, KIND_AREAS[k])).map((k) => `'${k}'`).join(', ')})` : '';
  const lines: Array<{ at: string; text: string }> = [];
  const changes = await db
    .prepare(`SELECT kind, item_id, what, MAX(at) AS at, GROUP_CONCAT(field) AS fields, COUNT(DISTINCT item_id) AS items, MAX(via) AS via,
        CASE kind
          WHEN 'contract' THEN (SELECT 'The ' || service || ' contract' FROM board_contracts WHERE id = CAST(item_id AS INTEGER))
          WHEN 'fund' THEN (SELECT 'The ' || name || ' reserve fund' FROM money_funds WHERE id = CAST(item_id AS INTEGER))
          WHEN 'work' THEN (SELECT 'Reserve work, ' || name FROM money_work WHERE id = CAST(item_id AS INTEGER))
          WHEN 'cover' THEN (SELECT 'Insurance, ' || name FROM money_cover WHERE id = CAST(item_id AS INTEGER))
          WHEN 'account' THEN (SELECT 'Account ' || code FROM money_accounts WHERE id = CAST(item_id AS INTEGER))
          WHEN 'homes' THEN (SELECT 'Kind of home, ' || name FROM money_homes WHERE id = CAST(item_id AS INTEGER))
          WHEN 'group' THEN (SELECT 'Who pays for ' || name FROM money_groups WHERE id = CAST(item_id AS INTEGER))
          WHEN 'plan' THEN (SELECT 'The ' || year || ' dues plan' FROM money_plans WHERE id = CAST(item_id AS INTEGER))
          WHEN 'line' THEN (SELECT 'The ' || p.year || ' dues plan, ' || l.name FROM money_lines l JOIN money_plans p ON p.id = l.plan_id WHERE l.id = CAST(item_id AS INTEGER))
          WHEN 'disclosure' THEN 'What owners get for ' || substr(item_id, 1, 4)
          WHEN 'records' THEN 'A records request'
          WHEN 'project' THEN item_id END AS name
      FROM board_changes WHERE at >= ?${kinds} GROUP BY kind, CASE kind WHEN 'disclosure' THEN substr(item_id, 1, 4) WHEN 'line' THEN (SELECT plan_id FROM money_lines WHERE id = CAST(item_id AS INTEGER)) ELSE item_id END, what ORDER BY at DESC LIMIT 12`)
    .bind(since)
    .all<{ kind: ChangeKind; item_id: string; what: ChangeRow['what']; at: string; fields: string | null; items: number; via: string | null; name: string | null }>();
  for (const c of changes.results) {
    const name = c.name || 'A calendar date';
    const labelOf = (f: string) => {
      if (f === FILE_CHANGE) return 'files';
      if (c.kind === 'project' || c.kind === 'date') return columnLabel(pack, c.kind, f);
      return c.kind === 'contract' ? contractLabel(f) : c.kind === 'disclosure' ? disclosureLabel(f) : c.kind === 'records' ? recordsLabel(f) : moneyLabel(c.kind, f);
    };
    const via = c.via === 'import' ? ' from the spreadsheet' : '';
    const fields = [...new Set((c.fields || '').split(',').filter(Boolean))].map((f) => labelOf(f).toLowerCase());
    const text =
      // One sitting changes many of a plan's costs.
      c.kind === 'line' && c.items > 1 ? `${name.split(',')[0]}: ${c.items} costs were ${c.what}.`
      : c.what === 'added' ? `${name} was added${via}.`
      // A year's list has many things on it, and one sitting can go through them all.
      : c.kind === 'disclosure' && c.items > 1 ? `${name}: ${c.items} things changed.`
      : c.what === 'changed' ? `${name}: ${fields.slice(0, 3).join(', ')}${fields.length > 3 ? ' and more' : ''} changed${via}.`
      : `${name} was ${c.what}.`;
    lines.push({ at: c.at, text });
  }
  const decisions = await db.prepare('SELECT decided_on, text, created_at FROM board_decisions WHERE removed_at IS NULL AND created_at >= ? ORDER BY created_at DESC LIMIT 4').bind(since).all<{ decided_on: string; text: string; created_at: string }>();
  for (const d of decisions.results) lines.push({ at: d.created_at, text: `Decision recorded: ${firstSentence(d.text, 100)}` });
  const filed = await db.prepare('SELECT title, filed_at FROM board_filed WHERE removed_at IS NULL AND filed_at >= ? ORDER BY filed_at DESC LIMIT 4').bind(since).all<{ title: string; filed_at: string }>();
  for (const f of filed.results) lines.push({ at: f.filed_at, text: `Filed: ${firstSentence(f.title, 100)}` });
  const counts = await db
    .prepare(`SELECT (SELECT COUNT(*) FROM requests r WHERE r.created_at >= ? AND r.spam_at IS NULL${seenBy(user)}) AS opened, (SELECT COUNT(*) FROM requests r WHERE r.closed_at >= ? AND r.spam_at IS NULL${seenBy(user)}) AS closed, (SELECT COUNT(*) FROM feedback WHERE created_at >= ?) AS notes`)
    .bind(since, since, since)
    .first<{ opened: number; closed: number; notes: number }>();
  const out = lines.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8).map((l) => l.text);
  if (counts?.opened || counts?.closed) out.push(`Requests: ${counts.opened} new, ${counts.closed} closed.`);
  if (counts?.notes) out.push(`${counts.notes} feedback note${counts.notes === 1 ? '' : 's'} came in.`);
  return out;
}
