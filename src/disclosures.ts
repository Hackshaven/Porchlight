// What the association has to give every owner each year: which things, by when, and where each one
// stands. The list comes from the law pack with the community's own changes on top, and what the board
// has written down is in the records database. Nothing here renders HTML, and nothing here gives
// anything to owners: a person does that, then writes it down. See docs/records.md.

import type { Database } from './db.ts';
import type { BoardItem, Need } from './board.ts';
import type { DisclosureItem, DisclosureWay, Pack } from './types.ts';
import { daysBetween, dueDate, isDay } from './clocks.ts';
import { toCsv } from './csv.ts';
import { dayLabel } from './findings.ts';
import type { MinutesRow } from './minutes.ts';
import { stamp } from './signin.ts';
import { documentsText, type Along, type BoardFile } from './board-files.ts';

// The rules.

export interface DisclosureList {
  /** The first day of the fiscal year, as "MM-DD". */
  yearStarts: string;
  /** Calendar days after the end of a fiscal year. */
  days: number;
  citation: string;
  link: string | null;
  about: string;
  /** Where the community's own documents say it. */
  source: string;
  items: DisclosureItem[];
  ways: DisclosureWay[];
}

/** The law pack's list with the community's changes on it. Null when the community has no list to keep. */
export function disclosureList(pack: Pick<Pack, 'board' | 'law'>): DisclosureList | null {
  const [own, law] = [pack.board?.records, pack.law?.disclosures];
  if (!own) return null;
  const changes = new Map((own.items || []).map((i) => [i.id, i]));
  const listed = (law?.items || []).filter((i) => !own.leaveOut?.includes(i.id)).map((i): DisclosureItem => {
    const change = changes.get(i.id);
    // A rule of the community's own isn't on the law's page.
    return { ...i, link: change?.citation ? undefined : i.link || law?.link, ...change };
  });
  for (const i of own.items || []) if (!law?.items.some((x) => x.id === i.id)) listed.push(i as DisclosureItem);
  // An added one goes at the end of its heading.
  const groups = [...new Set(listed.map((i) => i.group))];
  const items = groups.flatMap((g) => listed.filter((i) => i.group === g));
  const days = own.days ?? law?.days;
  if (!items.length || !days) return null;
  return {
    yearStarts: own.yearStarts || '01-01', days, citation: law?.citation || '', link: law?.link || null, about: law?.about || '',
    source: own.sources?.disclosures || '', items, ways: own.ways || law?.ways || [],
  };
}

// Years. A disclosure year is named by the calendar year that its fiscal year starts in.

export const yearStart = (list: DisclosureList, year: number) => `${year}-${list.yearStarts}`;
/** The last day to give it all to owners: so many days after the year before it ends. */
export const dueOn = (list: DisclosureList, year: number) => dueDate(yearStart(list, year), list.days - 1, 'calendar');
/** "2027", or "2027-28" when the fiscal year runs into the next one. */
export const yearLabel = (list: DisclosureList, year: number) => (list.yearStarts === '01-01' ? String(year) : `${year}-${String((year + 1) % 100).padStart(2, '0')}`);
/** Days before a fiscal year starts that getting ready for it begins. */
const AHEAD = 100;

/** The year to work on: the latest one that has started, or is about to, once the deadline of the one before it has passed. */
export function workingYear(list: DisclosureList, day: string): number {
  const by = dueDate(day, AHEAD, 'calendar');
  const named = Number(by.slice(0, 4));
  const year = yearStart(list, named) <= by ? named : named - 1;
  return dueOn(list, year - 1) < day ? year : year - 1;
}

export const itemLabel = (list: DisclosureList, item: DisclosureItem, year: number) =>
  item.label.replaceAll('{this}', yearLabel(list, year)).replaceAll('{last}', yearLabel(list, year - 1));

// What the board has written down.

export type ItemState = 'ready' | 'missing' | 'none';
/** In the words the pages use. `none` needs a note that says why. */
export const ITEM_STATES: Record<ItemState, string> = { ready: 'Ready', missing: 'Still needed', none: 'Nothing to give' };

export interface ItemRow {
  id: number;
  year: number;
  item: string;
  state: ItemState;
  links: string | null;
  note: string | null;
  revision: number;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

export interface YearRow {
  year: number;
  shared_on: string | null;
  way: string | null;
  place: string | null;
  told_on: string | null;
  note: string | null;
  revision: number;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

export interface ItemView {
  item: DisclosureItem;
  label: string;
  /** What's written down for this year. Null when nobody has looked at it yet. */
  row: ItemRow | null;
  /** What was written down for the year before. */
  before: ItemRow | null;
}

export interface YearView {
  year: number;
  label: string;
  due: string;
  items: ItemView[];
  shared: YearRow | null;
}

const LABELS = { state: 'Where it stands', links: 'Documents', note: 'Notes', shared_on: 'Given to owners on', way: 'How', place: 'Where it is', told_on: 'Owners were told on' } as const;
type Field = keyof typeof LABELS;
export const disclosureLabel = (field: string): string => LABELS[field as Field] || field;

export async function yearView(db: Database, list: DisclosureList, year: number): Promise<YearView> {
  const rows = (await db.prepare('SELECT * FROM disclosure_items WHERE year IN (?, ?)').bind(year, year - 1).all<ItemRow>()).results;
  const find = (y: number, id: string) => rows.find((r) => r.year === y && r.item === id) || null;
  const items = list.items.map((item) => ({ item, label: itemLabel(list, item, year), row: find(year, item.id), before: find(year - 1, item.id) }));
  return { year, label: yearLabel(list, year), due: dueOn(list, year), items, shared: await sharedIn(db, year) };
}

export async function sharedIn(db: Database, year: number): Promise<YearRow | null> {
  return db.prepare('SELECT * FROM disclosure_years WHERE year = ?').bind(year).first<YearRow>();
}

/** Years that have something written down, the latest first. */
export async function yearsKept(db: Database): Promise<number[]> {
  return (await db.prepare('SELECT year FROM disclosure_items UNION SELECT year FROM disclosure_years ORDER BY year DESC').all<{ year: number }>()).results.map((r) => r.year);
}

/** How the year stands: how many are done, still needed, and not looked at yet. */
export function countItems(items: ItemView[]): { done: number; missing: number; unseen: number } {
  const n = (test: (v: ItemView) => boolean) => items.filter(test).length;
  return { done: n((v) => v.row?.state === 'ready' || v.row?.state === 'none'), missing: n((v) => v.row?.state === 'missing'), unseen: n((v) => !v.row) };
}

/** Whether one press can say that it's still current: it rarely changes, and there's something to go by. */
export const canCarry = (v: ItemView) => !v.row && Boolean(v.item.standing) && (v.before ? v.before.state !== 'missing' : Boolean(v.item.library?.length));

// Forms.

export type ItemValues = Record<'state' | 'links' | 'note', string>;
export type ShareValues = Record<'shared_on' | 'way' | 'place' | 'told_on' | 'note', string>;
export const LONG_LIMIT = 4000;
export const PLACE_LIMIT = 300;

const typed = (value: unknown, limit: number) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, limit);

export const itemValues = (row: ItemRow | null): ItemValues => ({ state: row?.state || '', links: row?.links || '', note: row?.note || '' });

export function readItem(field: (key: string) => unknown): { values: ItemValues; problems: string[] } {
  const values = { state: typed(field('state'), 20), links: typed(field('links'), LONG_LIMIT), note: typed(field('note'), LONG_LIMIT) };
  const problems: string[] = [];
  if (!Object.hasOwn(ITEM_STATES, values.state)) problems.push('Say where it stands.');
  if (values.state === 'none' && !values.note) problems.push('Say in the notes why there is nothing to give, so owners who ask get the same answer.');
  return { values, problems };
}

export const shareValues = (row: YearRow | null): ShareValues => ({ shared_on: row?.shared_on || '', way: row?.way || '', place: row?.place || '', told_on: row?.told_on || '', note: row?.note || '' });

export function readShare(list: DisclosureList, day: string, field: (key: string) => unknown): { values: ShareValues; problems: string[] } {
  const values = { shared_on: typed(field('shared_on'), 10), way: typed(field('way'), 64), place: typed(field('place'), PLACE_LIMIT).replace(/\s+/g, ' '), told_on: typed(field('told_on'), 10), note: typed(field('note'), LONG_LIMIT) };
  const problems: string[] = [];
  for (const [key, what] of [['shared_on', 'they were given to owners'], ['told_on', 'owners were told where to look']] as const) {
    if (values[key] && !isDay(values[key])) problems.push(`Choose the day ${what} again, or leave it empty.`);
    else if (values[key] > day) problems.push(`The day ${what} hasn't come yet. Write it down once it's done.`);
  }
  const way = list.ways.find((w) => w.id === values.way);
  if (values.way && !way) problems.push('Choose how from the list.');
  if (values.shared_on && !values.way && list.ways.length) problems.push('Say how they were given to owners.');
  if (!way?.tell) values.told_on = '';
  return { values, problems };
}

// Saving. `was` is the row the form was opened on, or null when there was none. Each returns false when
// someone else saved it since, and then nothing is saved.

/** The kind these changes have in the history. An item's is under "2027/budget", and the year's own under "2027". */
export const DISCLOSURE = 'disclosure';

async function save(db: Database, table: 'disclosure_items' | 'disclosure_years', keys: Record<string, string | number>, was: { revision: number } | null, columns: Record<string, string>, changes: Array<[Field, string, string]>, actor: string, now: Date, files?: Along): Promise<boolean> {
  if (!changes.length && !files) return true;
  const at = stamp(now);
  const id = Object.values(keys).join('/');
  const where = Object.keys(keys).map((k) => `${k} = ?`).join(' AND ');
  const same = was ? `EXISTS (SELECT 1 FROM ${table} WHERE ${where} AND revision = ?)` : `NOT EXISTS (SELECT 1 FROM ${table} WHERE ${where})`;
  const found = was ? [...Object.values(keys), was.revision] : Object.values(keys);
  const [names, values] = [Object.keys(columns), Object.values(columns).map((v) => v || null)];
  const done = await db.batch<{ year: number }>([
    // The files and the history go first, while the old revision still matches.
    ...(files ? [files.keep({ sql: `SELECT ? WHERE ${same}`, values: [id, ...found] }), files.told] : []),
    ...changes.map(([field, old, next]) =>
      db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new) SELECT '${DISCLOSURE}', ?, ?, ?, 'changed', ?, ?, ? WHERE ${same}`)
        .bind(id, at, actor, field, old || null, next || null, ...found)),
    !changes.length
      ? db.prepare(`SELECT 1 AS year WHERE ${same}`).bind(...found)
      : was
        ? db.prepare(`UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(', ')}, revision = revision + 1, updated_at = ?, updated_by = ? WHERE ${where} AND revision = ? RETURNING year`).bind(...values, at, actor, ...found)
        : db.prepare(`INSERT INTO ${table} (${[...Object.keys(keys), ...names].join(', ')}, created_at, created_by, updated_at, updated_by) VALUES (${[...found, ...names].map(() => '?').join(', ')}, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING year`).bind(...found, ...values, at, actor, at, actor),
  ]);
  return done[done.length - 1].results.length > 0;
}

function changed<K extends Field>(old: Record<K, string>, next: Record<K, string>, shown: (key: K, value: string) => string): Array<[Field, string, string]> {
  return (Object.keys(next) as K[]).filter((k) => old[k] !== next[k]).map((k) => [k, shown(k, old[k]), shown(k, next[k])]);
}

export async function saveItem(db: Database, year: number, item: string, was: ItemRow | null, values: ItemValues, actor: string, now = new Date(), files?: Along): Promise<boolean> {
  const changes = changed(itemValues(was), values, (key, v) => (key === 'state' ? ITEM_STATES[v as ItemState] || v : v));
  return save(db, 'disclosure_items', { year, item }, was, values, changes, actor, now, files);
}

export async function saveShare(db: Database, list: DisclosureList, year: number, was: YearRow | null, values: ShareValues, actor: string, now = new Date()): Promise<boolean> {
  const changes = changed(shareValues(was), values, (key, v) => (v && key.endsWith('_on') ? dayLabel(v) : key === 'way' ? wayLabel(list, v) : v));
  return save(db, 'disclosure_years', { year }, was, values, changes, actor, now);
}

export const wayLabel = (list: DisclosureList, id: string | null) => list.ways.find((w) => w.id === id)?.label || id || '';

/** Says that something that rarely changes is still current: last year's answer again, or the document that's on the site. */
export function carried(v: ItemView): ItemValues {
  return v.before ? itemValues(v.before) : { state: 'ready', links: '', note: '' };
}

// What helps with an item.

export interface MeetingMinutes {
  title: string;
  on: string;
  /** The minutes that are furthest along. Null when there are none here. */
  minutes: Pick<MinutesRow, 'id' | 'status'> | null;
}

const FURTHEST = ['draft', 'checked', 'approved'];

/** The meetings of the year before, up to today, with where each one's minutes stand. */
export async function lastYearsMinutes(db: Database, list: DisclosureList, year: number, day: string, meetings: BoardItem[]): Promise<MeetingMinutes[]> {
  const [from, to] = [yearStart(list, year - 1), yearStart(list, year)];
  // Found by the meeting's day, because listMinutes stops at the newest 200.
  const minutes = (await db
    .prepare(`SELECT m.id, m.meeting_id, m.status FROM board_minutes m JOIN board_items i ON i.kind = 'date' AND i.id = m.meeting_id
      WHERE m.removed_at IS NULL AND i.on_date >= ? AND i.on_date < ? ORDER BY m.id DESC`)
    .bind(from, to)
    .all<Pick<MinutesRow, 'id' | 'meeting_id' | 'status'>>()).results;
  return meetings
    .filter((m) => m.on_date && m.on_date >= from && m.on_date < to && m.on_date <= day)
    .sort((a, b) => a.on_date!.localeCompare(b.on_date!))
    .map((m) => ({ title: m.title, on: m.on_date!, minutes: minutes.filter((x) => x.meeting_id === m.id).sort((a, b) => FURTHEST.indexOf(b.status) - FURTHEST.indexOf(a.status))[0] || null }));
}

/** The first words of a notice to owners, for a person to finish and send. */
export function noticeText(pack: Pack, v: YearView): string {
  const manager = pack.community.contacts?.manager;
  const place = v.shared?.place || '[web address, or where to find them]';
  const ask = manager ? `${manager.name}${manager.email ? `, ${manager.email}` : ''}${manager.phone ? `${manager.email ? ' or' : ','} ${manager.phone}` : ''}` : '[name, email or phone]';
  const ready = v.items.filter((x) => x.row?.state === 'ready').map((x) => `- ${x.label}`);
  return `Subject: ${pack.community.shortName}: your yearly disclosures for ${v.label}

Dear neighbors,

Each year ${pack.community.name} shares the records below with every owner. They are free to read at ${place}.

${ready.length ? ready.join('\n') : '[what is ready]'}

For a copy, or with a question, write or call ${ask}.

The Board of Directors`;
}

export function disclosuresCsv(v: YearView, files: Map<string, BoardFile[]>): string {
  return toCsv([
    ['Heading', 'What', 'Where it stands', 'Documents', 'Notes', 'Rule', 'Last changed'],
    ...v.items.map(({ item, label, row }) => [item.group, label, row ? ITEM_STATES[row.state] : 'Not looked at', documentsText(row?.links, files.get(`${v.year}/${item.id}`)), row?.note || '', item.citation || '', row?.updated_at.slice(0, 10) || '']),
  ]);
}

// The front page.

/** Days before the deadline that the front page starts to say so. */
const CARD_AHEAD = 60;
const CARDS = 3;

/**
 * A card for each year that's due soon or late, until someone writes down that owners have it and, for a
 * way like a web page, were told where to look. A late one stays when work on the next year begins.
 * Years before the first one the board kept here have none.
 */
export async function disclosureNeeds(db: Database, pack: Pack, day: string): Promise<Need[]> {
  const list = disclosureList(pack);
  if (!list) return [];
  const shared = (await db.prepare('SELECT * FROM disclosure_years WHERE shared_on IS NOT NULL').all<YearRow>()).results;
  const finished = new Set(shared.filter((r) => r.told_on || !list.ways.find((w) => w.id === r.way)?.tell).map((r) => r.year));
  const last = workingYear(list, day);
  const years: number[] = [];
  for (let y = Math.min(last, ...(await yearsKept(db))); y <= last; y++) if (!finished.has(y) && daysBetween(day, dueOn(list, y)) <= CARD_AHEAD) years.push(y);
  const views = await Promise.all(years.slice(-CARDS).map((y) => yearView(db, list, y)));
  return views.map((v): Need => {
    const left = daysBetween(day, v.due);
    const { done, missing, unseen } = countItems(v.items);
    const rest = [missing ? `${missing} still needed` : '', unseen ? `${unseen} not looked at yet` : ''].filter(Boolean).join(', ');
    const card = { tone: left < 0 ? 'late' : left <= 21 ? 'soon' : 'info', label: left < 0 ? `Was due ${dayLabel(v.due)}` : `Due ${dayLabel(v.due)}`, when: v.due } as const;
    const href = `/desk/board/records/${v.year}`;
    return v.shared?.shared_on
      ? { ...card, title: `Tell owners where the ${v.label} disclosures are`, text: `They were put there on ${dayLabel(v.shared.shared_on)}. The day owners were told where to look isn't written down yet.`, href: `${href}#given`, action: 'Write down the day' }
      : { ...card, title: `Give owners the ${v.label} disclosures`, text: `${done} of ${v.items.length} ready${rest ? `, ${rest}` : ''}. ${left < 0 ? 'If owners have them, write down the day.' : ''}`.trim(), href, action: 'See the list' };
  });
}
