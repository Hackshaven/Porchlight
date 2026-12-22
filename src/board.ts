// The board room's records: projects, the calendar, decisions and feedback. Everything here reads and
// writes the records database; nothing here renders HTML. See docs/board.md.

import type { Database, Statement } from './db.ts';
import type { BoardColumn, Pack } from './types.ts';
import { daysBetween, dueDate } from './clocks.ts';
import { parseCsv, toCsv } from './csv.ts';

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

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function isoDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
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
export function valueOf(item: BoardItem, key: string): string {
  switch (key) {
    case 'id': return item.id;
    case 'title': return item.title;
    case 'status': return item.status || '';
    case 'owner': return item.owner || '';
    case 'due': return item.due_text || '';
    case 'date': return item.on_date || '';
    case 'updated': return item.updated_at.slice(0, 10);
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

function clean(value: unknown, max: number): string {
  return String(value ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, max);
}

function stamp(now: Date): string {
  return now.toISOString().slice(0, 19) + 'Z';
}

async function nextId(db: Database, kind: ItemKind): Promise<string> {
  const prefix = kind === 'project' ? 'P' : 'D';
  const row = await db
    .prepare('INSERT INTO counters (prefix, value) VALUES (?, 1) ON CONFLICT(prefix) DO UPDATE SET value = value + 1 RETURNING value')
    .bind(`board-${prefix}`)
    .first<{ value: number }>();
  return `${prefix}-${row!.value}`;
}

/** The values a form or a spreadsheet row gives, tidied, by column key. Keys not given are left out. */
export function readValues(pack: Pack, kind: ItemKind, source: (key: string) => unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of editableColumns(pack, kind)) {
    const v = source(c.key);
    if (v === undefined || v === null) continue;
    out[c.key] = clean(v, c.key === 'title' ? LIMITS.title : c.long ? LIMITS.long : LIMITS.short);
  }
  return out;
}

/** Problems with values for a new or changed item, in plain words. */
export function checkValues(kind: ItemKind, values: Record<string, string>, creating: boolean): string[] {
  const problems: string[] = [];
  if ((creating || 'title' in values) && !values.title) problems.push(kind === 'project' ? 'Give the project a name.' : 'Say what the date is for.');
  if (kind === 'project' && values.id && !PROJECT_ID.test(values.id)) problems.push('An ID can have up to 20 letters, digits, dots and dashes, such as T-2.');
  if (kind === 'date' && (creating || 'date' in values)) {
    if (!values.date) problems.push('Choose the date.');
    else if (!readDate(values.date)) problems.push(`"${values.date}" isn't a date this can read. Use a form like 2027-03-04 or Mar 4, 2027.`);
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
    out.push(
      db.prepare('UPDATE board_items SET title = ?, status = ?, owner = ?, due_text = ?, on_date = ?, fields = ?, sort = ?, updated_at = ?, updated_by = ? WHERE kind = ? AND id = ?')
        .bind(row.title, row.status, row.owner, row.due_text, row.on_date, row.fields, sort ?? item.sort, at, actor, kind, id),
    );
    for (const c of changes) {
      out.push(db.prepare("INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new, via) VALUES (?, ?, ?, ?, 'changed', ?, ?, ?, ?)").bind(kind, id, at, actor, c.key, c.old || null, c.new || null, via));
    }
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
export async function addItem(db: Database, kind: ItemKind, values: Record<string, string>, actor: string, now = new Date()): Promise<{ id?: string; problems: string[] }> {
  const problems = checkValues(kind, values, true);
  if (kind === 'project' && values.id && (await getItem(db, kind, values.id))) problems.push(`Another project already has the ID ${values.id}.`);
  if (problems.length) return { problems };
  const id = kind === 'project' && values.id ? values.id : await nextId(db, kind);
  await db.batch(saveStatements(db, kind, id, null, values, actor, stamp(now), await nextSort(db, kind), null));
  return { id, problems: [] };
}

/** Saves changes to an item from a form. Returns the problems to show, if any. */
export async function updateItem(db: Database, kind: ItemKind, id: string, values: Record<string, string>, actor: string, now = new Date()): Promise<string[]> {
  const item = await getItem(db, kind, id);
  if (!item) return ['That item no longer exists.'];
  const problems = checkValues(kind, values, false);
  if (problems.length) return problems;
  const statements = saveStatements(db, kind, id, item, values, actor, stamp(now), null, null);
  if (statements.length) await db.batch(statements);
  return [];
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

export interface ChangeRow {
  id: number;
  kind: ItemKind;
  item_id: string;
  at: string;
  actor: string;
  what: 'added' | 'changed' | 'archived' | 'restored';
  field: string | null;
  old: string | null;
  new: string | null;
  via: string | null;
}

export async function changesFor(db: Database, kind: ItemKind, id: string): Promise<ChangeRow[]> {
  return (await db.prepare('SELECT * FROM board_changes WHERE kind = ? AND item_id = ? ORDER BY at DESC, id DESC LIMIT 200').bind(kind, id).all<ChangeRow>()).results;
}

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

/** Reads a spreadsheet saved as CSV, matching its headings to the columns. */
export function readCsv(pack: Pack, kind: ItemKind, text: string): ParsedCsv {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], problems: ['That file has no rows under its headings.'], ignored: [] };
  const cols = editableColumns(pack, kind);
  const skipped = new Set(columnsFor(pack, kind).filter((c) => c.skip || COMPUTED.has(c.key)).flatMap((c) => [normal(c.label), c.key]));
  const keys: Array<string | null> = table[0].map((h) => {
    const n = normal(h);
    return cols.find((c) => normal(c.label) === n || c.key === n)?.key ?? null;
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
  const ids = new Set<string>();
  table.slice(1, IMPORT_MAX_ROWS + 1).forEach((cells, i) => {
    const raw: Record<string, string> = {};
    keys.forEach((k, j) => {
      if (k) raw[k] = cells[j] ?? '';
    });
    const values = readValues(pack, kind, (k) => raw[k]);
    if (!Object.values(values).some(Boolean)) return;
    const line = i + 2;
    const bad = checkValues(kind, values, true);
    if (kind === 'project' && values.id) {
      if (ids.has(values.id)) bad.push(`Another row already has the ID ${values.id}.`);
      ids.add(values.id);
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
}

/** What importing these rows would do, without doing it. */
export async function planImport(db: Database, kind: ItemKind, rows: CsvRow[]): Promise<ImportPlan> {
  const items = [...(await listItems(db, kind)), ...(await listItems(db, kind, true))];
  const byId = new Map(items.map((i) => [i.id, i]));
  const key = (title: string, date: string | null) => `${date || ''}|${normal(title)}`;
  const byKey = new Map(items.map((i) => [kind === 'date' ? key(i.title, i.on_date) : key(i.title, null), i]));
  const plan: ImportPlan = { adds: [], changes: [], unchanged: 0, missing: [], matched: new Map() };
  const seen = new Set<string>();
  for (const row of rows) {
    const v = row.values;
    const found = kind === 'project'
      ? (v.id ? byId.get(v.id) : byKey.get(key(v.title, null)))
      : byKey.get(key(v.title, readDate(v.date)));
    if (!found || seen.has(found.id)) {
      plan.adds.push(row);
      continue;
    }
    seen.add(found.id);
    plan.matched.set(row, found);
    const changes = diff(found, v);
    if (changes.length) plan.changes.push({ item: found, row, changes });
    else plan.unchanged++;
  }
  plan.missing = items.filter((i) => !i.archived && !seen.has(i.id));
  return plan;
}

/** Imports rows: adds new items and saves changes to matched ones, all at once. */
export async function applyImport(db: Database, kind: ItemKind, rows: CsvRow[], actor: string, now = new Date()): Promise<{ added: number; changed: number }> {
  const plan = await planImport(db, kind, rows);
  const at = stamp(now);
  const statements: Statement[] = [];
  let added = 0;
  let changed = 0;
  for (const [i, row] of rows.entries()) {
    const item = plan.matched.get(row) || null;
    let id = item?.id;
    if (!id) {
      id = kind === 'project' && row.values.id ? row.values.id : await nextId(db, kind);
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
  return toCsv([cols.map((c) => c.label), ...items.map((i) => cols.map((c) => valueOf(i, c.key)))]);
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

export async function listDecisions(db: Database, filter: { on?: string; project?: string } = {}): Promise<DecisionRow[]> {
  const where = ['removed_at IS NULL'];
  const binds: string[] = [];
  if (filter.on) {
    where.push('decided_on = ?');
    binds.push(filter.on);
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

// The board room's front page.

export interface Need {
  tone: 'late' | 'soon' | 'info';
  label: string;
  title: string;
  text: string;
  href: string;
  action: string;
  /** Sorts the cards: overdue first, then by date. */
  when: string;
}

export interface RunningClock {
  label: string;
  open: number;
  soonest: string;
}

export interface Meeting {
  item: BoardItem;
  /** Active projects whose due date is the meeting's date. */
  projects: BoardItem[];
  /** Other dated items on the same day. */
  sameDay: BoardItem[];
}

export interface BoardSummary {
  needs: Need[];
  projects: BoardItem[];
  upcoming: BoardItem[];
  meeting: Meeting | null;
  clocks: RunningClock[];
  changes: string[];
}

const showShort = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));

/** The next board meeting on or after `day`, with what comes to it. */
export function meetingOn(pack: Pack, projects: BoardItem[], dates: BoardItem[], day: string, exact = false): Meeting | null {
  const item = dates.find((d) => d.on_date && (exact ? d.on_date === day : d.on_date >= day) && isMeeting(pack, d));
  if (!item) return null;
  return {
    item,
    projects: projects.filter((p) => p.on_date === item.on_date && statusGroup(pack, p.status) !== 'done'),
    sameDay: dates.filter((d) => d.on_date === item.on_date && d !== item && !isMeeting(pack, d)),
  };
}

function firstSentence(text: string, max = 160): string {
  const s = text.split(/(?<=[.!?])\s/)[0] || text;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** Everything the board room's front page shows, worked out from the records. */
export async function boardSummary(db: Database, pack: Pack, day: string): Promise<BoardSummary> {
  const projects = (await listItems(db, 'project')).filter((p) => statusGroup(pack, p.status) !== 'done');
  const dates = await listItems(db, 'date');
  const needs: Need[] = [];
  const meeting = meetingOn(pack, projects, dates, day);
  // Each meeting in the next 45 days gets a card, up to two, so a meeting with projects due at it
  // isn't hidden behind an earlier one.
  const meetings: Meeting[] = [];
  const horizon = dueDate(day, 45, 'calendar');
  for (const d of dates) {
    if (meetings.length === 2 || !d.on_date || d.on_date > horizon) continue;
    if (d.on_date < day || !isMeeting(pack, d) || meetings.some((m) => m.item.on_date === d.on_date)) continue;
    meetings.push(meetingOn(pack, projects, dates, d.on_date, true)!);
  }
  for (const m of meetings) {
    const n = m.projects.length;
    const left = daysBetween(day, m.item.on_date!);
    needs.push({
      tone: left <= 14 ? 'soon' : 'info',
      label: `${left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : `In ${left} days`} · ${showShort(m.item.on_date!)}`,
      title: n ? `${n} project${n === 1 ? ' comes' : 's come'} to the ${m.item.title}` : m.item.title,
      text: n ? m.projects.slice(0, 6).map((p) => p.id).join(', ') + (n > 6 ? ' and more' : '') : 'No projects are marked for this meeting yet.',
      href: `/desk/board/meeting/${m.item.on_date}`,
      action: 'Get ready',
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
  const clocks = await db
    .prepare(`SELECT c.request_id, c.label, c.started_on, c.due_on, r.title FROM clocks c JOIN requests r ON r.id = c.request_id
      WHERE c.stopped_on IS NULL AND r.status <> 'closed' AND c.due_on <= ? ORDER BY c.due_on LIMIT 4`)
    .bind(soon)
    .all<{ request_id: string; label: string; started_on: string; due_on: string; title: string }>();
  for (const c of clocks.results) {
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
    });
  }
  const waiting = await db
    .prepare(`SELECT r.id,
        (SELECT e.actor FROM request_events e WHERE e.request_id = r.id AND e.kind IN ('opened', 'message', 'reply') ORDER BY e.at DESC, e.id DESC LIMIT 1) AS last_actor,
        (SELECT MAX(e.at) FROM request_events e WHERE e.request_id = r.id AND e.kind IN ('opened', 'message')) AS last_in
      FROM requests r WHERE r.status NOT IN ('closed', 'waiting')`)
    .all<{ id: string; last_actor: string | null; last_in: string | null }>();
  const stale = waiting.results.filter((r) => r.last_actor === 'requester' && r.last_in && daysBetween(r.last_in.slice(0, 10), day) >= 2);
  if (stale.length) {
    needs.push({
      tone: 'soon',
      label: 'Waiting for a reply',
      title: `${stale.length} request${stale.length === 1 ? ' has' : 's have'} had no answer for 2 days or more`,
      text: stale.slice(0, 6).map((r) => r.id).join(', '),
      href: '/desk',
      action: 'Open the requests',
      when: day,
    });
  }
  needs.sort((a, b) => (a.tone === 'late' ? 0 : 1) - (b.tone === 'late' ? 0 : 1) || a.when.localeCompare(b.when));

  const running = await db
    .prepare(`SELECT c.label, COUNT(*) AS open, MIN(c.due_on) AS soonest FROM clocks c JOIN requests r ON r.id = c.request_id
      WHERE c.stopped_on IS NULL AND r.status <> 'closed' GROUP BY c.label ORDER BY soonest`)
    .all<RunningClock>();

  return {
    needs,
    projects: [...projects].sort((a, b) => (a.on_date || '9999').localeCompare(b.on_date || '9999') || a.sort - b.sort),
    upcoming: dates.filter((d) => d.on_date && d.on_date >= day).slice(0, 6),
    meeting,
    clocks: running.results,
    changes: await recentChanges(db, pack, dueDate(day, -7, 'calendar')),
  };
}

/** One line for each thing that changed since `since` (YYYY-MM-DD), newest first. */
export async function recentChanges(db: Database, pack: Pack, since: string): Promise<string[]> {
  const lines: Array<{ at: string; text: string }> = [];
  const changes = await db
    .prepare(`SELECT kind, item_id, what, MAX(at) AS at, GROUP_CONCAT(field) AS fields, COUNT(*) AS n, MAX(via) AS via
      FROM board_changes WHERE at >= ? GROUP BY kind, item_id, what ORDER BY at DESC LIMIT 12`)
    .bind(since)
    .all<{ kind: ItemKind; item_id: string; what: ChangeRow['what']; at: string; fields: string | null; n: number; via: string | null }>();
  for (const c of changes.results) {
    const name = c.kind === 'project' ? c.item_id : 'A calendar date';
    const via = c.via === 'import' ? ' from the spreadsheet' : '';
    const fields = [...new Set((c.fields || '').split(',').filter(Boolean))].map((f) => columnLabel(pack, c.kind, f).toLowerCase());
    const text =
      c.what === 'added' ? `${name} was added${via}.`
      : c.what === 'changed' ? `${name}: ${fields.slice(0, 3).join(', ')}${fields.length > 3 ? ' and more' : ''} changed${via}.`
      : `${name} was ${c.what}.`;
    lines.push({ at: c.at, text });
  }
  const decisions = await db.prepare('SELECT decided_on, text, created_at FROM board_decisions WHERE removed_at IS NULL AND created_at >= ? ORDER BY created_at DESC LIMIT 4').bind(since).all<{ decided_on: string; text: string; created_at: string }>();
  for (const d of decisions.results) lines.push({ at: d.created_at, text: `Decision recorded: ${firstSentence(d.text, 100)}` });
  const counts = await db
    .prepare(`SELECT (SELECT COUNT(*) FROM requests WHERE created_at >= ?) AS opened, (SELECT COUNT(*) FROM requests WHERE closed_at >= ?) AS closed, (SELECT COUNT(*) FROM feedback WHERE created_at >= ?) AS notes`)
    .bind(since, since, since)
    .first<{ opened: number; closed: number; notes: number }>();
  const out = lines.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8).map((l) => l.text);
  if (counts?.opened || counts?.closed) out.push(`Requests: ${counts.opened} new, ${counts.closed} closed.`);
  if (counts?.notes) out.push(`${counts.notes} feedback note${counts.notes === 1 ? '' : 's'} came in.`);
  return out;
}
