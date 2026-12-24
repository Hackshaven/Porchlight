// What the site tells everyone: announcements on the home page and the dates on the residents'
// calendar (docs/news.md). Staff write both, in words meant for residents. A board meeting gets
// here only when someone puts it here, and the board's own notes about it never do.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { CalendarEvent } from './ics.ts';
import { clockWords, dateTime, DEFAULT_MINUTES, eventTimes, isMeeting, readTime, type BoardItem } from './board.ts';
import { dueDate, isDay } from './clocks.ts';
import { timeZoneOf } from './requests.ts';

export interface Announcement {
  id: number;
  title: string;
  body: string;
  show_from: string;
  show_until: string;
  /** Where it is on the map, as a JSON list of keys, and its kind of pin (src/news-map.ts). */
  spots: string;
  pin: string;
  draft: number;
  rev: number;
  updated_at: string;
  updated_by: string;
}

export interface PublicDate {
  id: number;
  title: string;
  on_date: string;
  time: string;
  place: string;
  note: string;
  /** Where it is on the map, as a JSON list of keys, and its kind of pin (src/news-map.ts). */
  spots: string;
  pin: string;
  board_date: string | null;
  rev: number;
  updated_at: string;
  updated_by: string;
}

export type AnnouncementText = Pick<Announcement, 'title' | 'body' | 'show_from' | 'show_until' | 'spots' | 'pin'>;
export type DateText = Pick<PublicDate, 'title' | 'on_date' | 'time' | 'place' | 'note' | 'spots' | 'pin'>;

export const NEWS_MAX = { title: 120, body: 2000, place: 120, note: 300 } as const;
/** How long an announcement shows when nobody says. */
export const SHOW_DAYS = 30;

const A_FIELDS = 'id, title, body, show_from, show_until, spots, pin, draft, rev, updated_at, updated_by';
const D_FIELDS = 'id, title, on_date, time, place, note, spots, pin, board_date, rev, updated_at, updated_by';

/** Where an announcement stands on `day`. */
export function standing(a: Announcement, day: string): 'draft' | 'later' | 'showing' | 'over' {
  if (a.draft) return 'draft';
  return a.show_from > day ? 'later' : a.show_until < day ? 'over' : 'showing';
}

/** What the home page shows on `day`, newest first. */
export async function showing(db: Database, day: string): Promise<Announcement[]> {
  const rows = await db.prepare(`SELECT ${A_FIELDS} FROM announcements WHERE draft = 0 AND show_from <= ? AND show_until >= ? ORDER BY show_from DESC, id DESC`).bind(day, day).all<Announcement>();
  return rows.results;
}

export async function allAnnouncements(db: Database): Promise<Announcement[]> {
  return (await db.prepare(`SELECT ${A_FIELDS} FROM announcements ORDER BY show_from DESC, id DESC`).all<Announcement>()).results;
}

export const announcement = (db: Database, id: number) => db.prepare(`SELECT ${A_FIELDS} FROM announcements WHERE id = ?`).bind(id).first<Announcement>();

/** The residents' dates from `day` on, soonest first. */
export async function datesFrom(db: Database, day: string): Promise<PublicDate[]> {
  return (await db.prepare(`SELECT ${D_FIELDS} FROM public_dates WHERE on_date >= ? ORDER BY on_date, id`).bind(day).all<PublicDate>()).results.sort(byStart);
}

const startOf = (d: PublicDate) => (d.time ? readTime(d.time)?.start ?? 0 : -1);
const byStart = (a: PublicDate, b: PublicDate) => a.on_date.localeCompare(b.on_date) || startOf(a) - startOf(b) || a.id - b.id;

export const publicDate = (db: Database, id: number) => db.prepare(`SELECT ${D_FIELDS} FROM public_dates WHERE id = ?`).bind(id).first<PublicDate>();

/** What's wrong with an announcement before it's saved. Empty when it can be. */
export function announcementProblems(a: AnnouncementText, day: string, publish: boolean): string[] {
  const out: string[] = [];
  if (a.title.length < 3) out.push('Give it a title.');
  else if (a.title.length > NEWS_MAX.title) out.push(`Keep the title under ${NEWS_MAX.title} characters.`);
  if (a.body.length < 3) out.push('Write what people need to know.');
  else if (a.body.length > NEWS_MAX.body) out.push(`Keep it under ${NEWS_MAX.body.toLocaleString('en-US')} characters. For more, link to a document.`);
  if (!isDay(a.show_from) || !isDay(a.show_until)) out.push('Choose the first and last day it shows.');
  else if (a.show_until < a.show_from) out.push('The last day it shows is before the first. Check the two days.');
  else if (publish && a.show_until < day) out.push("The last day it shows has passed, so nobody would see it. Choose a later day.");
  return out;
}

/** What's wrong with a date for the residents' calendar. Empty when it can be saved. */
export function dateProblems(d: DateText): string[] {
  const out: string[] = [];
  if (d.title.length < 3) out.push('Say what it is.');
  else if (d.title.length > NEWS_MAX.title) out.push(`Keep what it is under ${NEWS_MAX.title} characters.`);
  if (!isDay(d.on_date)) out.push('Choose the day.');
  out.push(...detailProblems(d));
  return out;
}

export function detailProblems(d: Pick<DateText, 'time' | 'place' | 'note'>): string[] {
  const out: string[] = [];
  if (d.time && (d.time.length > 40 || !readTime(d.time))) out.push('Write the time like "6 PM" or "6 to 7:30 PM", or leave it empty for all day.');
  if (d.place.length > NEWS_MAX.place) out.push(`Keep the place under ${NEWS_MAX.place} characters.`);
  if (d.note.length > NEWS_MAX.note) out.push(`Keep the note under ${NEWS_MAX.note} characters.`);
  return out;
}

/** News from code that puts nothing on the map can leave the places out. */
type Placeless<T extends { spots: string; pin: string }> = Omit<T, 'spots' | 'pin'> & Partial<Pick<T, 'spots' | 'pin'>>;

interface By {
  actor: string;
  at: string;
}

/** Adds an announcement and returns its number. */
export async function addAnnouncement(db: Database, a: Placeless<AnnouncementText>, publish: boolean, { actor, at }: By): Promise<number> {
  const row = await db.prepare('INSERT INTO announcements (title, body, show_from, show_until, spots, pin, draft, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(a.title, a.body, a.show_from, a.show_until, a.spots ?? '[]', a.pin ?? '', publish ? 0 : 1, at, actor, at, actor).first<{ id: number }>();
  return row!.id;
}

/** Saves an announcement someone opened at version `seen`. False when it changed since. */
export async function saveAnnouncement(db: Database, id: number, seen: number, a: AnnouncementText, publish: boolean, { actor, at }: By): Promise<boolean> {
  const row = await db.prepare('UPDATE announcements SET title = ?, body = ?, show_from = ?, show_until = ?, spots = ?, pin = ?, draft = ?, rev = rev + 1, updated_at = ?, updated_by = ? WHERE id = ? AND rev = ? RETURNING id')
    .bind(a.title, a.body, a.show_from, a.show_until, a.spots, a.pin, publish ? 0 : 1, at, actor, id, seen).first();
  return Boolean(row);
}

/** Takes an announcement off the home page. It's kept as a draft. */
export async function takeDown(db: Database, id: number, seen: number, { actor, at }: By): Promise<boolean> {
  return Boolean(await db.prepare('UPDATE announcements SET draft = 1, rev = rev + 1, updated_at = ?, updated_by = ? WHERE id = ? AND rev = ? RETURNING id').bind(at, actor, id, seen).first());
}

/** Deletes a draft for good. One that is published has to be taken down first. */
export async function deleteDraft(db: Database, id: number, seen: number): Promise<boolean> {
  return Boolean(await db.prepare('DELETE FROM announcements WHERE id = ? AND rev = ? AND draft = 1 RETURNING id').bind(id, seen).first());
}

// A meeting goes in once for its day, even when two people share it at the same moment.
const INSERT_DATE = `INSERT INTO public_dates (title, on_date, time, place, note, board_date, created_at, created_by, updated_at, updated_by, spots, pin)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?7, ?8, ?9, ?10 WHERE NOT EXISTS (SELECT 1 FROM public_dates WHERE board_date = ?6 AND on_date = ?2)`;

export async function addDates(db: Database, dates: Array<Placeless<DateText> & { board_date?: string }>, { actor, at }: By): Promise<void> {
  if (dates.length) await db.batch(dates.map((d) => db.prepare(INSERT_DATE).bind(d.title, d.on_date, d.time, d.place, d.note, d.board_date ?? null, at, actor, d.spots ?? '[]', d.pin ?? '')));
}

export async function saveDate(db: Database, id: number, seen: number, d: DateText, { actor, at }: By): Promise<boolean> {
  return Boolean(await db.prepare('UPDATE public_dates SET title = ?, on_date = ?, time = ?, place = ?, note = ?, spots = ?, pin = ?, rev = rev + 1, updated_at = ?, updated_by = ? WHERE id = ? AND rev = ? RETURNING id')
    .bind(d.title, d.on_date, d.time, d.place, d.note, d.spots, d.pin, at, actor, id, seen).first());
}

export async function removeDate(db: Database, id: number, seen: number): Promise<boolean> {
  return Boolean(await db.prepare('DELETE FROM public_dates WHERE id = ? AND rev = ? RETURNING id').bind(id, seen).first());
}

/** The board's meetings from `day` on that aren't among `dates`, the ones residents have. */
export function notShared(pack: Pack, board: BoardItem[], dates: PublicDate[], day: string): BoardItem[] {
  const shared = new Set(dates.map((d) => d.board_date));
  return board.filter((b) => b.on_date && b.on_date >= day && !b.archived && isMeeting(pack, b) && !shared.has(b.id));
}

/** A board date's time in words, from its Time column or its title, or '' for all day. */
export function timeWords(b: BoardItem): string {
  const when = dateTime(b);
  if (!when) return '';
  return when.time.end === null ? clockWords(when.time.start) : `${clockWords(when.time.start)} to ${clockWords(when.time.end)}`;
}

/** How the board's calendar and the residents' calendar disagree about one date, in words, or ''. */
export function drift(d: PublicDate, b: BoardItem | null | undefined, showDay: (day: string) => string): string {
  if (!d.board_date) return '';
  if (!b || b.archived) return "It's off the board calendar.";
  if (b.on_date !== d.on_date) return b.on_date ? `The board calendar says ${showDay(b.on_date)}.` : 'It has no day on the board calendar now.';
  // Only what the board's calendar says: residents may get a time, or an end, that it doesn't have.
  const [theirs, ours] = [dateTime(b)?.time, readTime(d.time)];
  if (!theirs) return '';
  const same = ours && theirs.start === ours.start && (theirs.end === null || theirs.end === (ours.end ?? ours.start + DEFAULT_MINUTES));
  return same ? '' : `The board calendar says ${timeWords(b)}.`;
}

/**
 * The dates the desk lists: the ones from `day` on, and one that has passed when the board moved its
 * meeting to a day ahead. Changing that one moves it in calendar apps. A new one would leave both there.
 */
export async function deskDates(db: Database, board: BoardItem[], day: string): Promise<PublicDate[]> {
  const all = await datesFrom(db, fileFrom(day));
  const coming = new Set(board.filter((b) => b.on_date && b.on_date >= day && !b.archived).map((b) => b.id));
  const latest = new Map(all.map((d) => [d.board_date, d.id]));
  return all.filter((d) => d.on_date >= day || (d.board_date && coming.has(d.board_date) && latest.get(d.board_date) === d.id));
}

/** The residents' dates that came from this board date. */
export async function sharedFrom(db: Database, boardId: string): Promise<PublicDate[]> {
  return (await db.prepare(`SELECT ${D_FIELDS} FROM public_dates WHERE board_date = ? ORDER BY on_date`).bind(boardId).all<PublicDate>()).results;
}

/** How far back the calendar file goes, so a calendar app keeps the past year. */
export const fileFrom = (day: string) => dueDate(day, -365, 'calendar');

/** The dates as events for a calendar file, each linking back to the calendar page. `host` is the name in their ids. */
export function dateEvents(pack: Pack, dates: PublicDate[], site: string, host = new URL(site).host): CalendarEvent[] {
  return dates.map((d) => {
    const times = d.time ? eventTimes(d.on_date, readTime(d.time), timeZoneOf(pack)) : null;
    return {
      uid: `date-${d.id}@${host}`,
      date: d.on_date,
      ...(times ? { ...times, busy: true } : {}),
      title: d.title,
      location: d.place || undefined,
      description: d.note || undefined,
      url: `${site}/calendar`,
      changed: d.updated_at,
    };
  });
}
