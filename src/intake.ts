// A private inbox for each person on staff, and the board room's filed records (docs/minutes.md).
// Email someone forwards and transcripts they add land in their own inbox, where nobody else can
// read them. Only what they file, after looking it over, reaches the rest of the staff.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { getItem, isMeeting, type BoardItem, type ItemKind } from './board.ts';
import { dayOf } from './clocks.ts';
import { sameItem } from './management-checks.ts';
import { cleanTexts, HELD_LINE } from './private-text.ts';
import { timeZoneOf } from './requests.ts';
import { stamp } from './signin.ts';
import { readTranscript, turnLines } from './transcript.ts';

export type IntakeKind = 'email' | 'recording' | 'notes';
export const KIND_WORDS: Record<IntakeKind, string> = { email: 'Email', recording: 'Recording transcript', notes: 'Notes' };
export const isKind = (v: string): v is IntakeKind => v in KIND_WORDS;

export interface NewItem {
  kind: IntakeKind;
  title: string;
  sender: string | null;
  sentOn: string | null;
  text: string;
  /** Names of files that came with it and weren't kept. */
  attachments?: string[];
  via: 'email' | 'added';
  /** For email someone forwarded: the address that sent it here. `sender` is then only what the message says. */
  forwarder?: string | null;
  /** For email: whether the domain it was sent here from was confirmed. */
  trusted?: boolean;
}

export interface IntakeItem {
  id: number;
  owner: string;
  kind: IntakeKind;
  title: string;
  sender: string | null;
  forwarder: string | null;
  sent_on: string | null;
  text: string;
  attachments: string[];
  via: 'email' | 'added';
  trusted: number | null;
  cut: number;
  received_at: string;
}

export type IntakeSummary = Omit<IntakeItem, 'owner' | 'forwarder' | 'attachments' | 'trusted' | 'cut'>;

export interface FiledRow {
  id: number;
  kind: IntakeKind;
  title: string;
  sender: string | null;
  sent_on: string | null;
  text: string;
  about_kind: ItemKind;
  about_id: string;
  filed_at: string;
  filed_by: string;
}

/** About a four-hour meeting. */
export const ITEM_MAX = 300_000;
export const TITLE_MAX = 200;
/** The most an inbox holds before it stops taking more, so a flood can't fill the database. */
export const INBOX_MAX = 200;

// ---- The address to forward to

export interface IntakeAddress {
  token: string;
  created_at: string;
  last_used_at: string | null;
}

const TOKEN = /^[a-z2-7]{16}$/;

/** 80 random bits in lowercase letters and digits, since mail systems may change an address's capitals. */
function newToken(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz234567';
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => letters[b % 32]).join('');
}

/** "boardroom@example.org" and a token as the address one person forwards to. */
export function intakeAddress(base: string, token: string): string {
  const at = base.lastIndexOf('@');
  return `${base.slice(0, at)}+${token}${base.slice(at)}`;
}

/** The token in the address a message was sent to, or null. */
export function tokenIn(to: string): string | null {
  const token = /\+([^@+]+)@[^@]+$/.exec(to.trim().toLowerCase())?.[1] || '';
  return TOKEN.test(token) ? token : null;
}

export async function currentAddress(db: Database, owner: string): Promise<IntakeAddress | null> {
  return db.prepare('SELECT token, created_at, last_used_at FROM intake_addresses WHERE owner = ? AND turned_off_at IS NULL ORDER BY id DESC LIMIT 1').bind(owner).first<IntakeAddress>();
}

/** Turns off the person's address, if they have one, and makes a new one when `another`. */
export async function changeAddress(db: Database, owner: string, another: boolean, now = new Date()): Promise<void> {
  const at = stamp(now);
  await db.batch([
    db.prepare('UPDATE intake_addresses SET turned_off_at = ? WHERE owner = ? AND turned_off_at IS NULL').bind(at, owner),
    ...(another ? [db.prepare('INSERT INTO intake_addresses (owner, token, created_at) VALUES (?, ?, ?)').bind(owner, newToken(), at)] : []),
  ]);
}

/** Whose address this is, or null when it was never made or is turned off. */
export async function ownerOf(db: Database, token: string): Promise<string | null> {
  return (await db.prepare('SELECT owner FROM intake_addresses WHERE token = ? AND turned_off_at IS NULL').bind(token).first<{ owner: string }>())?.owner || null;
}

export async function addressUsed(db: Database, token: string, now = new Date()): Promise<void> {
  await db.prepare('UPDATE intake_addresses SET last_used_at = ? WHERE token = ?').bind(stamp(now), token).run();
}

// ---- The inbox. Every query here names the owner.

/** Adds what came together to someone's inbox: all of it, or none when it doesn't all fit. */
export async function addItems(db: Database, owner: string, items: NewItem[], now = new Date()): Promise<boolean> {
  const rows = items.map((item) => {
    const text = item.text.trim();
    return [
      owner, item.kind, item.title.trim().slice(0, TITLE_MAX) || 'No subject', item.sender?.slice(0, 200) || null, item.forwarder?.slice(0, 200) || null, item.sentOn, text.slice(0, ITEM_MAX),
      JSON.stringify((item.attachments || []).slice(0, 30)), item.via, item.trusted === undefined ? null : Number(item.trusted), Number(text.length > ITEM_MAX), stamp(now),
    ];
  });
  // One statement, so the room is counted once for all of them. VALUES, because D1 joins only five SELECTs with UNION.
  const { results } = await db
    .prepare(`INSERT INTO intake_items (owner, kind, title, sender, forwarder, sent_on, text, attachments, via, trusted, cut, received_at)
      SELECT * FROM (VALUES ${rows.map((r) => `(${r.map(() => '?').join(', ')})`).join(', ')}) WHERE (SELECT COUNT(*) FROM intake_items WHERE owner = ?) + ? <= ? RETURNING id`)
    .bind(...rows.flat(), owner, rows.length, INBOX_MAX)
    .all<{ id: number }>();
  return results.length > 0;
}

/** Adds an item to someone's inbox. False when it's full. */
export const addItem = (db: Database, owner: string, item: NewItem, now = new Date()): Promise<boolean> => addItems(db, owner, [item], now);

/** The person's items, newest first, with only the start of each text. */
export async function listItems(db: Database, owner: string): Promise<IntakeSummary[]> {
  return (await db.prepare('SELECT id, kind, title, sender, sent_on, substr(text, 1, 300) AS text, via, received_at FROM intake_items WHERE owner = ? ORDER BY id DESC').bind(owner).all<IntakeSummary>()).results;
}

export async function countItems(db: Database, owner: string): Promise<number> {
  return (await db.prepare('SELECT COUNT(*) AS n FROM intake_items WHERE owner = ?').bind(owner).first<{ n: number }>())?.n || 0;
}

export async function findItem(db: Database, owner: string, id: number): Promise<IntakeItem | null> {
  const row = await db.prepare('SELECT * FROM intake_items WHERE owner = ? AND id = ?').bind(owner, id).first<Omit<IntakeItem, 'attachments'> & { attachments: string }>();
  return row ? { ...row, attachments: JSON.parse(row.attachments) as string[] } : null;
}

export async function deleteItem(db: Database, owner: string, id: number): Promise<void> {
  await db.prepare('DELETE FROM intake_items WHERE owner = ? AND id = ?').bind(owner, id).run();
}

// ---- Filing

export interface Cleaned {
  title: string;
  sender: string;
  text: string;
  /** Names, addresses, emails and phone numbers taken out. */
  removed: number;
  /** Lines left out whole, because they're about one owner's account. */
  held: number;
  /** Two directors' first names together could be one owner's name. */
  unsure: boolean;
}

/** An item the way the app suggests filing it: names and contact details out, a transcript as one line for each turn. */
export function cleanItem(item: Pick<IntakeItem, 'title' | 'sender' | 'text'>, known: string[]): Cleaned {
  const turns = readTranscript(item.text);
  const lines = turns ? turnLines(turns) : item.text.replace(/\r\n?/g, '\n').split('\n');
  const [title, sender, ...rest] = cleanTexts([item.title, item.sender || '', ...lines], { known, spoken: Boolean(turns) });
  return {
    title: title.text,
    // An address left behind by a name that stayed says nothing.
    sender: sender.text.replace(/\s*[<(]\[contact removed\][>)]/g, '').trim(),
    text: rest.map((l) => (l.hold ? HELD_LINE : l.text)).join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    removed: [title, sender, ...rest].reduce((n, l) => n + l.removed, 0),
    held: rest.filter((l) => l.hold).length,
    unsure: rest.some((l) => l.unsure),
  };
}

/** The project a text is about, going by its ID, its vendor or most of the words of its title. */
export function projectIn(text: string, projects: BoardItem[]): BoardItem | null {
  const low = ` ${text.toLowerCase().replace(/[^\p{L}\d-]+/gu, ' ')} `;
  const has = (words: string) => {
    const w = words.toLowerCase().replace(/[^\p{L}\d-]+/gu, ' ').trim();
    return w.length > 2 && low.includes(` ${w} `);
  };
  const byId = projects.filter((p) => /\d/.test(p.id) && has(p.id));
  if (byId.length === 1) return byId[0];
  const byVendor = projects.filter((p) => (p.fields.vendor || '').split(/[;,/]|\band\b/).some((v) => has(v)));
  if (byVendor.length === 1) return byVendor[0];
  const byTitle = (byVendor.length ? byVendor : projects).filter((p) => has(p.title) || sameItem(p.title, text));
  return byTitle.length === 1 ? byTitle[0] : null;
}

/** Where an item probably belongs: a recording with the meeting it's from, anything else with the project it names. */
export function suggestPlace(pack: Pack, item: Pick<IntakeItem, 'kind' | 'title' | 'text' | 'sent_on' | 'received_at'>, projects: BoardItem[], dates: BoardItem[]): { kind: ItemKind; id: string } | null {
  const day = item.sent_on || dayOf(timeZoneOf(pack), item.received_at);
  if (item.kind !== 'email') {
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
    const meeting = dates.filter((d) => isMeeting(pack, d) && d.on_date && d.on_date <= day && d.on_date >= from).pop();
    if (meeting) return { kind: 'date', id: meeting.id };
  }
  const project = projectIn(item.title, projects) || projectIn(item.text.slice(0, 4000), projects);
  return project ? { kind: 'project', id: project.id } : null;
}

/** Reads "project:G-1" or "date:D-4" from a form. Null when there's no such item. */
export async function readPlace(db: Database, value: string): Promise<BoardItem | null> {
  const m = /^(project|date):(.{1,60})$/.exec(value);
  return m ? getItem(db, m[1] as ItemKind, m[2]) : null;
}

const FILED = 'id, kind, title, sender, sent_on, text, about_kind, about_id, filed_at, filed_by';

/** Moves an item from the person's inbox to the board room, as they left it. Null when it's no longer in the inbox. */
export async function fileItem(db: Database, owner: string, id: number, f: Pick<FiledRow, 'kind' | 'title' | 'text'> & { sender: string }, about: BoardItem, now = new Date()): Promise<number | null> {
  const [made] = await db.batch<{ id: number }>([
    db.prepare(`INSERT INTO board_filed (kind, title, sender, sent_on, text, about_kind, about_id, filed_at, filed_by)
        SELECT ?, ?, ?, sent_on, ?, ?, ?, ?, ? FROM intake_items WHERE owner = ? AND id = ? RETURNING id`)
      .bind(f.kind, f.title.slice(0, TITLE_MAX), f.sender.slice(0, 200) || null, f.text.slice(0, ITEM_MAX), about.kind, about.id, stamp(now), owner, owner, id),
    db.prepare('DELETE FROM intake_items WHERE owner = ? AND id = ?').bind(owner, id),
  ]);
  return made.results[0]?.id ?? null;
}

export async function getFiled(db: Database, id: number): Promise<FiledRow | null> {
  return db.prepare(`SELECT ${FILED} FROM board_filed WHERE id = ? AND removed_at IS NULL`).bind(id).first<FiledRow>();
}

/** What's filed under a project or meeting, newest first, without the texts. */
export async function filedFor(db: Database, kind: ItemKind, id: string): Promise<FiledRow[]> {
  return (await db.prepare(`SELECT ${FILED.replace(' text,', " '' AS text,")} FROM board_filed WHERE about_kind = ? AND about_id = ? AND removed_at IS NULL ORDER BY id DESC LIMIT 100`).bind(kind, id).all<FiledRow>()).results;
}

/** Files the words a draft of a meeting's minutes was made from. The same words are kept once. */
export async function fileTranscript(db: Database, meeting: BoardItem, text: string, actor: string, now = new Date()): Promise<number | null> {
  const words = text.trim().slice(0, ITEM_MAX);
  if (!words) return null;
  const same = await db.prepare("SELECT id FROM board_filed WHERE about_kind = 'date' AND about_id = ? AND text = ? AND removed_at IS NULL").bind(meeting.id, words).first<{ id: number }>();
  if (same) return same.id;
  const kind: IntakeKind = readTranscript(words) ? 'recording' : 'notes';
  const row = await db
    .prepare("INSERT INTO board_filed (kind, title, sent_on, text, about_kind, about_id, filed_at, filed_by) VALUES (?, ?, ?, ?, 'date', ?, ?, ?) RETURNING id")
    .bind(kind, `${meeting.title}: ${kind === 'recording' ? 'transcript' : 'notes'}`.slice(0, TITLE_MAX), meeting.on_date, words, meeting.id, stamp(now), actor)
    .first<{ id: number }>();
  return row!.id;
}

/** Changes a filed record's words, such as "Speaker 2" to the name someone gave that voice. */
export async function changeFiled(db: Database, id: number, text: string): Promise<void> {
  await db.prepare('UPDATE board_filed SET text = ? WHERE id = ? AND removed_at IS NULL').bind(text.slice(0, ITEM_MAX), id).run();
}

/** The transcript behind a meeting's minutes: the one they were drafted from, or else the only one filed with the meeting. */
export async function transcriptOf(db: Database, m: { meeting_id: string; filed_id: number | null }): Promise<FiledRow | null> {
  if (m.filed_id) return getFiled(db, m.filed_id);
  const recordings = (await filedFor(db, 'date', m.meeting_id)).filter((f) => f.kind === 'recording');
  return recordings.length === 1 ? getFiled(db, recordings[0].id) : null;
}

export async function moveFiled(db: Database, id: number, about: BoardItem): Promise<void> {
  await db.prepare('UPDATE board_filed SET about_kind = ?, about_id = ? WHERE id = ? AND removed_at IS NULL').bind(about.kind, about.id, id).run();
}

/** Takes a filed item off the board room. Its text goes for good; who took it off, and when, stays. */
export async function removeFiled(db: Database, id: number, actor: string, now = new Date()): Promise<void> {
  await db.prepare("UPDATE board_filed SET text = '', sender = NULL, removed_at = ?, removed_by = ? WHERE id = ? AND removed_at IS NULL").bind(stamp(now), actor, id).run();
}
