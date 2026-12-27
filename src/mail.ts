// The board's shared addresses, such as secretary@, and the archive of what goes through them
// (docs/mail.md): who holds each one, who may open a conversation, and what's written down about it.
// src/mail-in.ts takes mail in and src/mail-out.ts sends it. Nothing here or there deletes a message.

import type { Database, Statement } from './db.ts';
import type { BoardItem, ItemKind } from './board.ts';
import type { MailFile } from './mime.ts';
import { opens, type DeskUser } from './roles.ts';
import { stamp } from './signin.ts';
import type { BoardMail, MailOffice, Pack } from './types.ts';

export const addressOf = (mail: BoardMail, office: string): string => `${office}@${mail.domain}`;
export const officeOf = (mail: BoardMail, id: string): MailOffice => mail.offices.find((o) => o.id === id) ?? { id, name: id };

const LETTERS = 'abcdefghijklmnopqrstuvwxyz234567';
/** 100 random bits in small letters and digits, since mail systems may change an address's capitals. */
export const newMailToken = (): string => [...crypto.getRandomValues(new Uint8Array(20))].map((b) => LETTERS[b % 32]).join('');
const TOKEN = '[a-z2-7]{20}';

/** Where a copy's Reply button writes to: "secretary+r-...@example.org". */
export const replyAddress = (mail: BoardMail, office: string, token: string): string => `${office}+r-${token}@${mail.domain}`;
/** What goes in the References header of everything in one conversation. */
export const threadRef = (mail: BoardMail, key: string): string => `<c-${key}@${mail.domain}>`;
/** The conversation a line of a References header names, or null when it names something else. */
export function threadKeyIn(mail: BoardMail, ref: string): string | null {
  const m = new RegExp(`^<?c-(${TOKEN})@([^>]+)>?$`).exec(ref.trim().toLowerCase());
  return m && m[2] === mail.domain ? m[1] : null;
}

export interface MailTo {
  office: string;
  /** Set for an answer to a copy: what came after "+r-", which may be nothing we made. */
  answer: string | null;
}

/** Which of the board's addresses a message was sent to, or null when it's none of them. */
export function officeIn(pack: Pack, to: string): MailTo | null {
  const mail = pack.community.mail;
  const m = /^([^@+]+)(?:\+([^@]*))?@([^@]+)$/.exec(to.trim().toLowerCase());
  if (!mail || !m || m[3] !== mail.domain || !mail.offices.some((o) => o.id === m[1])) return null;
  return { office: m[1], answer: m[2]?.startsWith('r-') ? m[2].slice(2) : null };
}

// ---- Who holds an address

export interface MailHolder {
  id: number;
  office: string;
  email: string;
  name: string;
  started_at: string;
  started_by: string;
  ended_at: string | null;
  ended_by: string | null;
}

export const HOLDER_NAME_MAX = 60;

/** Everyone who holds an address now, or for one office, everyone who ever did, with the present ones first. */
export async function holdersOf(db: Database, office?: string): Promise<MailHolder[]> {
  const rows = office === undefined
    ? db.prepare('SELECT * FROM mail_holders WHERE ended_at IS NULL ORDER BY id')
    : db.prepare('SELECT * FROM mail_holders WHERE office = ? ORDER BY ended_at IS NOT NULL, ended_at DESC, id').bind(office);
  return (await rows.all<MailHolder>()).results;
}

/** The addresses someone holds now. */
export async function officesOf(db: Database, email: string): Promise<string[]> {
  return (await db.prepare('SELECT office FROM mail_holders WHERE email = ? AND ended_at IS NULL ORDER BY id').bind(email).all<{ office: string }>()).results.map((r) => r.office);
}

const LOG = 'INSERT INTO audit_log (at, actor, action, target)';

/** Gives someone an address. False when they have it already. */
export async function giveOffice(db: Database, office: string, email: string, name: string, actor: string, now = new Date()): Promise<boolean> {
  const at = stamp(now);
  const free = 'WHERE NOT EXISTS (SELECT 1 FROM mail_holders WHERE office = ? AND email = ? AND ended_at IS NULL)';
  const [, added] = await db.batch<{ id: number }>([
    db.prepare(`${LOG} SELECT ?, ?, 'access:mail-give', ? ${free}`).bind(at, actor, `${email}: ${office}@`, office, email),
    db.prepare(`INSERT INTO mail_holders (office, email, name, started_at, started_by) SELECT ?, ?, ?, ?, ? ${free} RETURNING id`).bind(office, email, name, at, actor, office, email),
  ]);
  return added.results.length > 0;
}

/** Takes an address back from someone. Its mail stops going to them, and their answers to older copies stop working. */
export async function takeOffice(db: Database, office: string, id: number, actor: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  await db.batch([
    db.prepare(`${LOG} SELECT ?, ?, 'access:mail-take', email || ': ' || office || '@' FROM mail_holders WHERE id = ? AND office = ? AND ended_at IS NULL`).bind(at, actor, id, office),
    db.prepare('UPDATE mail_holders SET ended_at = ?, ended_by = ? WHERE id = ? AND office = ? AND ended_at IS NULL').bind(at, actor, id, office),
  ]);
}

/** The statements that take every address back from the emails `who` picks out, for when their access ends. */
export function takeOffices(db: Database, who: string, values: unknown[], actor: string, at: string): Statement[] {
  return [
    db.prepare(`${LOG} SELECT ?, ?, 'access:mail-take', email || ': ' || office || '@' FROM mail_holders WHERE ended_at IS NULL AND email IN (${who})`).bind(at, actor, ...values),
    db.prepare(`UPDATE mail_holders SET ended_at = ?, ended_by = ? WHERE ended_at IS NULL AND email IN (${who})`).bind(at, actor, ...values),
  ];
}

// ---- Conversations

export type KeptTo = 'board' | 'admins';

export interface MailThread {
  id: number;
  key: string;
  office: string;
  subject: string;
  who: string;
  started_at: string;
  last_at: string;
  waits: number;
  kept_to: KeptTo | null;
  spam_at: string | null;
  about_kind: ItemKind | null;
  about_id: string | null;
}

export interface MailMessage {
  id: number;
  thread_id: number;
  direction: 'in' | 'out';
  mime_id: string | null;
  sent_on: string | null;
  sender: string;
  sender_email: string;
  reply_to: string | null;
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  /** Its formatting, as `formatOf` keeps it: null without any, and '' when there was some that isn't here. */
  html: string | null;
  cut: number;
  trusted: number | null;
  stored: string | null;
  bytes: number;
  files: MailFile[];
  at: string;
  read_at: string | null;
  answers: number | null;
  sent_by: string | null;
  tried_at: string | null;
  sent_at: string | null;
  error: string | null;
  once_key: string | null;
}

export interface MailCopy {
  message_id: number;
  email: string;
  token: string | null;
  at: string;
  ok: number;
  error: string | null;
}

type RawMessage = Omit<MailMessage, 'to' | 'cc' | 'files'> & { to_list: string; cc_list: string; files: string };
const asMessage = ({ to_list, cc_list, files, ...m }: RawMessage): MailMessage => ({ ...m, to: JSON.parse(to_list) as string[], cc: JSON.parse(cc_list) as string[], files: JSON.parse(files) as MailFile[] });

/** Whoever gives out roles can open every conversation, and only they open the ones kept to administrators. */
export const isMailAdmin = (user: DeskUser): boolean => opens(user, 'accounts', 'change');
export const holdsOffice = (user: DeskUser, office: string): boolean => Boolean(user.offices?.includes(office));

type Kept = Pick<MailThread, 'office' | 'kept_to'>;
/** Whether someone may open a conversation: the board's readers, and whoever holds the address, unless it's kept to fewer. */
export function mayRead(user: DeskUser, t: Kept): boolean {
  if (t.kept_to === 'admins') return isMailAdmin(user);
  return opens(user, 'mail') || (t.kept_to === null && holdsOffice(user, t.office));
}
/** Whether they may also mark it done, file it, and so on. */
export const mayManage = (user: DeskUser, t: Kept): boolean => user.canAct && mayRead(user, t) && (opens(user, 'mail', 'change') || holdsOffice(user, t.office));

/** The same rule as `mayRead`, for a list. */
function readable(user: DeskUser): { sql: string; values: unknown[] } {
  const offices = user.offices ?? [];
  const held = offices.length ? `t.kept_to IS NULL AND t.office IN (${offices.map(() => '?').join(', ')})` : '0';
  if (!opens(user, 'mail')) return { sql: `(${held})`, values: offices };
  return { sql: isMailAdmin(user) ? '1' : "(t.kept_to IS NULL OR t.kept_to = 'board')", values: [] };
}

export const MAIL_SHOWS = ['waiting', 'all', 'spam'] as const;
export type MailShow = (typeof MAIL_SHOWS)[number];
export const MAIL_PAGE = 40;

export interface ThreadRow extends MailThread {
  /** The words of its last message, or the start of them. */
  text: string;
  messages: number;
  /** Something the board wrote that didn't go out. */
  failed: number;
  direction: 'in' | 'out';
  sent_by: string | null;
}

export interface ThreadQuery {
  show: MailShow;
  office?: string;
  q?: string;
  page?: number;
}

/** The conversations someone may open, newest first, and whether there are more after these. */
export async function listThreads(db: Database, user: DeskUser, { show, office, q, page = 1 }: ThreadQuery): Promise<{ rows: ThreadRow[]; more: boolean }> {
  const may = readable(user);
  const where = [may.sql, show === 'spam' ? 't.spam_at IS NOT NULL' : 't.spam_at IS NULL'];
  const values = [...may.values];
  if (show === 'waiting') where.push('t.waits = 1');
  if (office) {
    where.push('t.office = ?');
    values.push(office);
  }
  if (q) {
    // D1 takes no LIKE pattern over 50 bytes, so this looks for the words as they are.
    const has = (column: string) => `instr(lower(${column}), ?) > 0`;
    where.push(`(${has('t.subject')} OR ${has('t.who')} OR EXISTS (SELECT 1 FROM mail_messages m WHERE m.thread_id = t.id AND (${['m.text', 'm.subject', 'm.sender', 'm.sender_email', 'm.to_list', 'm.cc_list', 'm.files'].map(has).join(' OR ')})))`);
    values.push(...Array<string>(9).fill(q.toLowerCase()));
  }
  const last = (column: string) => `(SELECT ${column} FROM mail_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1)`;
  const { results } = await db
    .prepare(
      `SELECT t.*, ${last('substr(m.text, 1, 400)')} AS text, ${last('m.direction')} AS direction, ${last('m.sent_by')} AS sent_by, (SELECT COUNT(*) FROM mail_messages m WHERE m.thread_id = t.id) AS messages,
        EXISTS (SELECT 1 FROM mail_messages m WHERE m.thread_id = t.id AND m.error IS NOT NULL) AS failed
       FROM mail_threads t WHERE ${where.join(' AND ')} ORDER BY t.last_at DESC, t.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...values, MAIL_PAGE + 1, (page - 1) * MAIL_PAGE)
    .all<ThreadRow>();
  return { rows: results.slice(0, MAIL_PAGE), more: results.length > MAIL_PAGE };
}

/** How many emails wait for an answer at the addresses someone holds. */
export async function mailWaiting(db: Database, user: DeskUser): Promise<number> {
  const offices = user.offices ?? [];
  if (!offices.length) return 0;
  const may = readable(user);
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM mail_threads t WHERE t.waits = 1 AND t.spam_at IS NULL AND t.office IN (${offices.map(() => '?').join(', ')}) AND ${may.sql}`)
    .bind(...offices, ...may.values)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** The conversations filed with a project or meeting that this person may open. */
export async function threadsAbout(db: Database, user: DeskUser, kind: ItemKind, id: string): Promise<MailThread[]> {
  const may = readable(user);
  return (await db.prepare(`SELECT t.* FROM mail_threads t WHERE t.about_kind = ? AND t.about_id = ? AND t.spam_at IS NULL AND ${may.sql} ORDER BY t.last_at DESC LIMIT 50`).bind(kind, id, ...may.values).all<MailThread>()).results;
}

export const getThread = (db: Database, id: number): Promise<MailThread | null> => db.prepare('SELECT * FROM mail_threads WHERE id = ?').bind(id).first<MailThread>();

export async function getMessage(db: Database, id: number): Promise<MailMessage | null> {
  const row = await db.prepare('SELECT * FROM mail_messages WHERE id = ?').bind(id).first<RawMessage>();
  return row && asMessage(row);
}

export async function messagesIn(db: Database, thread: number): Promise<MailMessage[]> {
  return (await db.prepare('SELECT * FROM mail_messages WHERE thread_id = ? ORDER BY id').bind(thread).all<RawMessage>()).results.map(asMessage);
}

export async function copiesIn(db: Database, thread: number): Promise<MailCopy[]> {
  return (await db.prepare('SELECT c.message_id, c.email, c.token, c.at, c.ok, c.error FROM mail_copies c JOIN mail_messages m ON m.id = c.message_id WHERE m.thread_id = ? ORDER BY c.id').bind(thread).all<MailCopy>()).results;
}

/** Who gets an answer to a message: whoever sent it, or for one the board sent, whoever it went to. */
export function answerTo(mail: BoardMail, office: string, m: MailMessage): string[] {
  const own = addressOf(mail, office);
  return (m.direction === 'in' ? [m.reply_to || m.sender_email] : [...m.to, ...m.cc]).filter((a) => a.includes('@') && a !== own);
}

/** The other people a message was sent to, without the board's own address. */
export function othersOn(mail: BoardMail, office: string, m: MailMessage): string[] {
  const not = new Set([addressOf(mail, office), m.sender_email, ...answerTo(mail, office, m)]);
  return [...new Set([...m.to, ...m.cc])].filter((a) => !not.has(a));
}

// ---- What people do with a conversation

export interface MailEvent {
  at: string;
  actor: string;
  action: string;
  target: string;
}

/** What's written down about a conversation, newest first: who opened it, and what they did. */
export async function threadEvents(db: Database, id: number): Promise<MailEvent[]> {
  const mark = `mail ${id}`;
  return (await db.prepare("SELECT at, actor, action, target FROM audit_log WHERE action LIKE 'mail:%' AND (target = ? OR substr(target, 1, ?) = ?) ORDER BY id DESC LIMIT 100").bind(mark, mark.length + 1, `${mark}:`).all<MailEvent>()).results;
}

/** Writes down that someone opened a conversation at an address they don't hold, once a day for each person. */
export async function noteOpened(db: Database, t: MailThread, user: DeskUser, now = new Date()): Promise<void> {
  if (holdsOffice(user, t.office)) return;
  await db
    .prepare(`${LOG} SELECT ?, ?, 'mail:open', ? WHERE NOT EXISTS (SELECT 1 FROM audit_log WHERE action = 'mail:open' AND target = ? AND actor = ? AND at > ?)`)
    .bind(stamp(now), user.who, `mail ${t.id}`, `mail ${t.id}`, user.who, stamp(new Date(now.getTime() - 86_400_000)))
    .run();
}

/** One change to a conversation, with a line about who made it. Nothing is written when it was that way already. */
async function change(db: Database, id: number, set: string, values: unknown[], differs: string, action: string, detail: string, actor: string, now: Date): Promise<void> {
  const same = values.slice(0, (differs.match(/\?/g) || []).length);
  await db.batch([
    db.prepare(`${LOG} SELECT ?, ?, ?, ? FROM mail_threads WHERE id = ? AND ${differs}`).bind(stamp(now), actor, action, `mail ${id}${detail ? `: ${detail}` : ''}`, id, ...same),
    db.prepare(`UPDATE mail_threads SET ${set} WHERE id = ? AND ${differs}`).bind(...values, id, ...same),
  ]);
}

export const setWaits = (db: Database, id: number, waits: boolean, actor: string, now = new Date()): Promise<void> =>
  change(db, id, 'waits = ?', [Number(waits)], 'waits <> ?', waits ? 'mail:back' : 'mail:done', '', actor, now);

/** Marks a conversation as spam or takes the mark off. It's hidden from the lists, and never deleted. */
export const setSpam = (db: Database, id: number, spam: boolean, actor: string, now = new Date()): Promise<void> =>
  spam ? change(db, id, 'spam_at = ?', [stamp(now)], 'spam_at IS NULL AND ? IS NOT NULL', 'mail:spam', '', actor, now) : change(db, id, 'spam_at = NULL', [], 'spam_at IS NOT NULL', 'mail:not-spam', '', actor, now);

export const keepTo = (db: Database, id: number, to: KeptTo | null, actor: string, now = new Date()): Promise<void> =>
  change(db, id, 'kept_to = ?', [to], 'kept_to IS NOT ?', 'mail:keep', to ?? 'everyone', actor, now);

export const fileThread = (db: Database, id: number, about: Pick<BoardItem, 'kind' | 'id'> | null, actor: string, now = new Date()): Promise<void> =>
  change(db, id, 'about_kind = ?, about_id = ?', [about?.kind ?? null, about?.id ?? null], '(about_kind IS NOT ? OR about_id IS NOT ?)', 'mail:file', about?.id ?? 'nothing', actor, now);
