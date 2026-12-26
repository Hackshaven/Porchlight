// Emails about requests. Staff hear about each new request and each new message from the
// requester. The person who sent a request gets a receipt with their private link, and a
// short email when staff reply, change the status or start a decision clock.
//
// Emails say as little as they can. A staff email names the request and links to the desk,
// but leaves out the request's text and the requester's contact details. A receipt never
// repeats what the sender typed, so the form can't be used to mail strangers someone
// else's words. The email log keeps no addresses and no message text.

import type { Pack } from './types.ts';
import type { Database } from './db.ts';
import { escapeHtml as e, messageHtml, messageText } from './markdown.ts';
import { staffList } from './access.ts';
import { showDate } from './clocks.ts';
import { KINDS, STATUSES, URGENCIES, type RequestRow, type Status } from './requests.ts';
import type { Mailer } from './signin.ts';

export const DEFAULT_NOTICE_HOURLY = 30;
const MAX_STAFF = 10;

export type NoticeKind = 'staff-new' | 'staff-message' | 'receipt' | 'update';

/** The settings that turn request emails on. Missing pieces leave them off. */
export interface NoticeEnv {
  EMAIL?: Mailer;
  EMAIL_FROM?: string;
  NOTICE_FROM?: string;
  NOTICES?: string;
  NOTICE_EMAILS?: string;
  STAFF_EMAILS?: string;
  REQUEST_STAFF_EMAILS?: string;
  NOTICE_HOURLY_LIMIT?: string;
}

export interface Notices {
  mailer: Mailer;
  from: string;
  site: string;
  origin: string;
  /** Who gets staff emails. Empty means staff emails are off. */
  staff: string[];
  /** Who gets them for a request only the board sees: people who open the whole desk. */
  board: string[];
  /** People with an account in the app who asked for these and may read this request. */
  accounts?: (req: RequestRow) => Promise<string[]>;
  /** Whether the person who sent a request gets a receipt and updates. */
  requester: boolean;
  hourly: number;
}

const EMAIL_PATTERN = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

function emailList(raw: string | undefined): string[] {
  const seen = new Set<string>();
  for (const part of (raw || '').split(',')) {
    const email = part.trim().toLowerCase();
    if (EMAIL_PATTERN.test(email)) seen.add(email);
  }
  return [...seen].slice(0, MAX_STAFF);
}

/** Reads NOTICES ("staff", "requester" or both, comma-separated). Returns null when emails are off. */
export function noticesFrom(env: NoticeEnv, pack: Pack, origin: string, accounts?: Notices['accounts']): Notices | null {
  const from = env.NOTICE_FROM || env.EMAIL_FROM;
  if (!env.EMAIL || !from) return null;
  const wanted = new Set((env.NOTICES || '').split(',').map((s) => s.trim().toLowerCase()));
  const staff = wanted.has('staff') ? emailList(env.NOTICE_EMAILS || `${env.STAFF_EMAILS || ''},${env.REQUEST_STAFF_EMAILS || ''}`) : [];
  // NOTICE_EMAILS may reach the manager, so a request kept to the board goes to the board's own list instead.
  const board = wanted.has('staff') ? emailList(staffList({ staffEmails: env.STAFF_EMAILS, requestStaffEmails: env.REQUEST_STAFF_EMAILS }).join(',')) : [];
  const requester = wanted.has('requester');
  const more = wanted.has('staff') ? accounts : undefined;
  if (!staff.length && !board.length && !more && !requester) return null;
  const hourly = Number(env.NOTICE_HOURLY_LIMIT);
  return {
    mailer: env.EMAIL,
    from,
    site: pack.community.shortName,
    origin,
    staff,
    board,
    accounts: more,
    requester,
    hourly: Number.isInteger(hourly) && hourly > 0 ? hourly : DEFAULT_NOTICE_HOURLY,
  };
}

/** A short reason from an Email Service error, such as E_RECIPIENT_PLAN_RESTRICTED. */
export function errorCode(err: unknown): string {
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
  if (/^[A-Za-z0-9_.-]{1,60}$/.test(code)) return code;
  const named = /\bE_[A-Z_]{3,60}\b/.exec(err instanceof Error ? err.message : '');
  return named ? named[0] : err instanceof Error ? err.name : 'unknown';
}

function stamp(now: Date): string {
  return now.toISOString().slice(0, 19) + 'Z';
}

/** One line, no control characters, for a subject. */
function oneLine(text: string, max: number): string {
  const flat = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1).trimEnd() + '…' : flat;
}

type Block = string | { link: string; label: string } | { quote: string };

/** Builds the plain-text and HTML versions of one email from the same blocks. */
export function compose({ site, origin }: Pick<Notices, 'site' | 'origin'>, subject: string, blocks: Block[]): { subject: string; text: string; html: string } {
  const text = blocks
    .map((b) => (typeof b === 'string' ? b : 'link' in b ? `${b.label}:\n${b.link}` : messageText(b.quote, origin).split('\n').map((l) => `> ${l}`).join('\n')))
    .join('\n\n');
  const parts = blocks.map((b) =>
    typeof b === 'string'
      ? `<p>${e(b).replace(/\n/g, '<br>')}</p>`
      : 'link' in b
        ? `<p><a href="${e(b.link)}">${e(b.label)}</a></p>`
        : `<blockquote style="margin:0 0 16px;padding:8px 16px;border-left:4px solid #8a9a8f">${messageHtml(b.quote, origin)}</blockquote>`,
  );
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#22221f">
${parts.join('\n')}
<p style="color:#555;font-size:14px">${e(site)}</p>
</body></html>`;
  return { subject, text: `${text}\n\n${site}`, html };
}

// Staff emails and emails to senders each get their own hourly share, so senders'
// emails (which fail on the Workers Free plan) can never use up the staff's.
const STAFF_KINDS: NoticeKind[] = ['staff-new', 'staff-message'];
const SENDER_KINDS: NoticeKind[] = ['receipt', 'update'];

/** Emails tried in the last hour for the same audience, sent or failed, leaving out ones the limit skipped. */
async function sentLastHour(db: Database, now: Date, kind: NoticeKind): Promise<number> {
  const since = stamp(new Date(now.getTime() - 3600_000));
  const [a, b] = STAFF_KINDS.includes(kind) ? STAFF_KINDS : SENDER_KINDS;
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM email_log WHERE at > ? AND kind IN (?, ?) AND (error IS NULL OR error <> 'hourly-limit')`)
    .bind(since, a, b)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Sends one email to each address and logs each try. True when every one went out. Never throws: an email must not break the request. */
async function deliver(db: Database, n: Notices, requestId: string, kind: NoticeKind, to: string[], mail: { subject: string; text: string; html: string }): Promise<boolean> {
  let all = true;
  for (const address of to) {
    const now = new Date();
    let ok = 0;
    let error: string | null = null;
    try {
      if ((await sentLastHour(db, now, kind)) >= n.hourly) error = 'hourly-limit';
      else {
        await n.mailer.send({ from: { email: n.from, name: n.site }, to: address, ...mail });
        ok = 1;
      }
    } catch (err) {
      error = errorCode(err);
    }
    if (!ok) all = false;
    try {
      await db.prepare('INSERT INTO email_log (at, request_id, kind, ok, error) VALUES (?, ?, ?, ?, ?)').bind(stamp(now), requestId, kind, ok, error).run();
    } catch {
      // The log is for staff; a failed write mustn't undo the email.
    }
    // Never the address or the text.
    console.log(JSON.stringify({ event: 'notice', kind, ok: Boolean(ok), ...(error ? { error } : {}) }));
  }
  return all;
}

/**
 * Where the sender hears from us. A signed-in sender's account address comes first:
 * signing in proved they get mail there, while an address typed on the form could
 * hold a typo. Otherwise the typed address, if there is one.
 */
export async function requesterAddress(db: Database, req: RequestRow): Promise<string | null> {
  if (req.opened_by) {
    const person = await db.prepare('SELECT email FROM people WHERE id = ?').bind(req.opened_by).first<{ email: string }>();
    if (person?.email) return person.email;
  }
  return req.contact_email && EMAIL_PATTERN.test(req.contact_email) ? req.contact_email : null;
}

const staffFooter = (n: Notices) => `You get these emails because you're on the ${n.site} staff list.`;
/** Who hears about this request: the lists in the settings, then people with an account here. */
async function staffFor(n: Notices, req: RequestRow): Promise<string[]> {
  return [...new Set([...(req.board_only ? n.board : n.staff), ...((await n.accounts?.(req)) || [])])].slice(0, MAX_STAFF);
}
const boardOnlyLine = 'Only the board sees this request. This email went only to people who can open it.';
const noReplies = "Replies to this email aren't read.";

/** A new request: staff hear about it, and the sender gets their private link. */
export async function noticeNewRequest(db: Database, n: Notices, req: RequestRow, token: string): Promise<void> {
  const staff = await staffFor(n, req);
  if (staff.length) {
    const urgent = req.urgency === 'urgent';
    const mail = compose(n, oneLine(`${urgent ? 'Urgent' : 'New'} request ${req.id}: ${req.title}`, 120), [
      `A new request came in on ${n.site}.`,
      [
        `${req.id}: ${oneLine(req.title, 140)}`,
        `Kind: ${KINDS[req.kind].label}`,
        `Urgency: ${URGENCIES[req.urgency]}`,
        req.where_text ? `Where: ${oneLine(req.where_text, 200)}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      ...(req.board_only ? [boardOnlyLine] : []),
      { link: `${n.origin}/desk/r/${req.id}`, label: 'Open it on the staff desk' },
      staffFooter(n),
    ]);
    await deliver(db, n, req.id, 'staff-new', staff, mail);
  }
  if (n.requester) {
    const to = await requesterAddress(db, req);
    if (!to) return;
    const mail = compose(n, `We got your request ${req.id}`, [
      `Thanks. ${n.site} got your request ${req.id}. ${req.board_only ? "Only the board can see it. The manager can't." : 'The board and the manager can see it now.'}`,
      { link: `${n.origin}/r/${token}`, label: 'Follow your request here' },
      'That link is private: anyone who has it can read the request. ' +
        (req.opened_by ? 'The request is also on your home page when you sign in.' : 'Keep this email, since the link is your way back to the request.'),
      `We'll email you when someone replies or the status changes. ${noReplies} To add something, open the link and write a message.`,
      "If you didn't send this request, you can ignore this email.",
    ]);
    await deliver(db, n, req.id, 'receipt', [to], mail);
  }
}

/** The sender added a message on their tracking page. */
export async function noticeRequesterMessage(db: Database, n: Notices, req: RequestRow): Promise<void> {
  const staff = await staffFor(n, req);
  if (!staff.length) return;
  const mail = compose(n, oneLine(`New message on ${req.id}: ${req.title}`, 120), [
    `The person who sent request ${req.id} added a message.`,
    ...(req.board_only ? [boardOnlyLine] : []),
    { link: `${n.origin}/desk/r/${req.id}`, label: 'Read it on the staff desk' },
    staffFooter(n),
  ]);
  await deliver(db, n, req.id, 'staff-message', staff, mail);
}

export type Change = { kind: 'reply'; text: string } | { kind: 'decision'; text: string } | { kind: 'status'; status: Status } | { kind: 'clock' };

/** Staff replied, sent a decision, changed the status or started the decision clock: tell the sender. Says whether the email went out, or null when there was none to send. */
export async function noticeUpdate(db: Database, n: Notices, requestId: string, change: Change): Promise<boolean | null> {
  if (!n.requester) return null;
  const req = await db.prepare('SELECT * FROM requests WHERE id = ?').bind(requestId).first<RequestRow>();
  if (!req) return null;
  const to = await requesterAddress(db, req);
  if (!to) return null;
  const blocks: Block[] = [];
  if (change.kind === 'reply') {
    blocks.push(`${n.site} replied to your request ${req.id}:`, { quote: change.text });
  } else if (change.kind === 'decision') {
    blocks.push(`There is a decision on your request ${req.id}:`, { quote: change.text });
  } else if (change.kind === 'status') {
    blocks.push(`Your request ${req.id} is now: ${STATUSES[change.status]}.`);
  } else {
    const clock = await db
      .prepare(`SELECT due_on FROM clocks WHERE request_id = ? AND rule_id = 'architectural-decision' AND stopped_on IS NULL ORDER BY id DESC LIMIT 1`)
      .bind(req.id)
      .first<{ due_on: string }>();
    if (!clock) return null;
    blocks.push(`Your application ${req.id} is complete. The decision is due by ${showDate(clock.due_on)}.`);
  }
  blocks.push(
    req.opened_by
      ? { link: `${n.origin}/me/r/${req.id}`, label: 'See the whole request (sign in first)' }
      : 'To see the whole request or answer, open the private link from your first email about it.',
    noReplies,
  );
  const subject = change.kind === 'decision' ? `The decision on your request ${req.id}` : change.kind === 'status' && change.status === 'closed' ? `Your request ${req.id} is closed` : `Update on your request ${req.id}`;
  return deliver(db, n, req.id, 'update', [to], compose(n, subject, blocks));
}

export interface EmailLogRow {
  at: string;
  kind: NoticeKind;
  ok: number;
  error: string | null;
}

export function emailsFor(db: Database, requestId: string): Promise<EmailLogRow[]> {
  return db
    .prepare('SELECT at, kind, ok, error FROM email_log WHERE request_id = ? ORDER BY id')
    .bind(requestId)
    .all<EmailLogRow>()
    .then((r) => r.results);
}
