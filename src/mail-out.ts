// Sending the board's mail (docs/mail.md). Two kinds of email leave from here: a copy of each message
// for the people who hold its address, and what one of them writes to someone outside. Both come from
// the shared address. A person's own address is never on what goes outside.

import type { Database } from './db.ts';
import type { FileStore } from './files.ts';
import type { Pack, BoardMail } from './types.ts';
import { dayOf, showDate } from './clocks.ts';
import {
  addressOf, getMessage, getThread, holdersOf, mayRead, newMailToken, officeOf, replyAddress, threadRef, type MailMessage, type MailThread,
} from './mail.ts';
import { emailHtml } from './mail-format.ts';
import { FOOT, oneLine, personName, quoted, wordsHtml } from './mail-words.ts';
import { escapeHtml as e } from './markdown.ts';
import { packedFile, type MailFile } from './mime.ts';
import { compose, errorCode } from './notices.ts';
import { timeZoneOf } from './requests.ts';
import { opens, type DeskUser } from './roles.ts';
import { stamp, type Mailer, type OutgoingEmail, type OutgoingFile } from './signin.ts';

/** What taking in and sending the board's mail needs from the site. */
export interface MailSite {
  pack: Pack;
  mail: BoardMail;
  db: Database;
  files?: FileStore;
  mailer?: Mailer;
  /** Where the site's own notes come from. */
  noticeFrom?: string;
  /** The site's address, for links. Without it there are none. */
  origin?: string;
  /** Everyone who can open the staff desk now. */
  everyone: () => Promise<DeskUser[]>;
  log: (data: Record<string, unknown>) => void;
}

/** The most the files on a copy may add up to, as they travel. Cloudflare takes 25 MiB with the words. */
export const COPY_FILES_MAX = 15_000_000;
/** The same for what goes outside, which can't be sent without a file its writer put there. */
const OUT_FILES_MAX = 24_000_000;
const ATTACHED_MAX = 30;
/** An original's own layout is passed on up to this size. Past it, the copy has the words alone. */
const HTML_MAX = 1_000_000;
/** The most emails one address sends out in a day. */
export const OUT_A_DAY = 200;
export const TO_MAX = 20;
/** How long the site may take over one email before someone may send it again, in minutes. */
export const TRYING = 5;
/** After this many tries at a copy, the sender's mail system isn't asked to send the email again. */
const ASK_TRIES = 4;
/** The most tries at one copy. The ones after `ASK_TRIES` come later, when the site is at the mail anyway. */
const COPY_TRIES = 8;
const COPY_DAYS = 3;

/** Whether trying again can't help, because the address or the site's settings have to change first. */
const lasting = (error: string): boolean => /^(?:E_(?:RECIPIENT|SENDER|VALIDATION|CONTENT|FIELD|HEADER|TOO_MANY)_|TypeError$)/.test(error);

export const threadHref = (id: number): string => `/desk/mail/${id}`;

const bytesOf = async (body: ReadableStream): Promise<Uint8Array> => new Uint8Array(await new Response(body).arrayBuffer());

/** How much a file adds to an email: base64 stays as it is, and anything else grows by a third. */
const travels = (f: MailFile): number => (f.encoding === 'base64' ? f.length : Math.ceil((f.length * 4) / 3));

/** Takes files out of a stored message for sending on. Null when one of them isn't there. */
async function filesFor(site: MailSite, stored: string | null, files: MailFile[], raw?: Uint8Array): Promise<OutgoingFile[] | null> {
  const out: OutgoingFile[] = [];
  for (const f of files) {
    let bytes = raw?.subarray(f.at, f.at + f.length);
    if (!bytes) {
      const object = stored && f.at >= 0 ? await site.files?.get(stored, { range: { offset: f.at, length: f.length } }) : null;
      if (!object) return null;
      bytes = await bytesOf(object.body);
    }
    const inline = f.inline && f.cid;
    out.push({ content: packedFile(bytes, f.encoding), filename: f.name, type: f.type, disposition: inline ? 'inline' : 'attachment', ...(inline ? { contentId: f.cid } : {}) });
  }
  return out;
}

/** The files a copy can carry, and the names of the ones it can't. */
function fits(files: MailFile[]): { sent: MailFile[]; left: string[] } {
  const sent: MailFile[] = [];
  const left: string[] = [];
  let size = 0;
  for (const f of files) {
    if (f.at >= 0 && sent.length < ATTACHED_MAX && size + travels(f) <= COPY_FILES_MAX) {
      sent.push(f);
      size += travels(f);
    } else left.push(f.name);
  }
  return { sent, left };
}

/** What someone at the board wrote, with the formatting the site kept. */
const bodyHtml = (m: MailMessage): string => (m.html ? emailHtml(m.html) : wordsHtml(m.text));
const page = (inner: string) => `<!doctype html><html lang="en"><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#22221f">\n${inner}\n</body></html>`;
const small = (inner: string) => `<div style="margin:24px 0 0;padding:8px 0 0;border-top:1px solid #999;font:13px/1.5 Arial,Helvetica,sans-serif;color:#555">${inner}</div>`;

/** Puts something at the end of an email's HTML, or at its start, inside the page when it is one. */
function within(html: string, top: string, end: string): string {
  const open = top ? /<body\b[^>]*>/i.exec(html) : null;
  const from = open ? open.index + open[0].length : 0;
  const started = top ? html.slice(0, from) + top + html.slice(from) : html;
  const at = started.toLowerCase().lastIndexOf('</body>');
  return at < 0 ? started + end : started.slice(0, at) + end + started.slice(at);
}

export interface Original {
  html?: string;
  raw?: Uint8Array;
}

/** The copy of a message that a holder gets. Its Reply button writes to the site, which sends the answer on. */
function copyOf(site: MailSite, t: MailThread, m: MailMessage, html: string | undefined, left: string[]): Pick<OutgoingEmail, 'from' | 'subject' | 'text' | 'html' | 'headers'> {
  const own = addressOf(site.mail, t.office);
  const named = m.sender && m.sender !== m.sender_email ? `${m.sender} (${m.sender_email})` : m.sender_email;
  const from = m.direction === 'in' ? `from ${named}` : `sent by ${m.sender}`;
  const others = [...new Set([...m.to, ...m.cc])].filter((a) => a !== own);
  // Their Reply button can't show where an answer really goes, so this says so when it isn't the sender.
  const elsewhere = m.direction === 'in' && m.reply_to ? [`answers go to ${m.reply_to}`] : [];
  const foot = [`${FOOT} ${own}`, from, ...elsewhere, ...(others.length ? [`${m.direction === 'in' ? 'also to' : 'to'} ${others.join(', ')}`] : [])].join(' · ');
  const more = [
    ...(m.cut ? ['The rest of this email is on the site.'] : []),
    ...(left.length ? [`Not attached here, and kept on the site: ${left.join(', ')}.`] : []),
  ];
  const link = site.origin ? `${site.origin}${threadHref(t.id)}` : '';
  const careful = m.direction === 'in' && m.trusted === 0 ? `Careful: this may not really be from ${m.sender_email}. Check another way before you pay, send or open anything.` : '';
  const text = [...(careful ? [careful, ''] : []), m.text, '', '--', foot, ...more, ...(link ? [`Whole conversation: ${link}`] : [])].join('\n');
  const end = small([e(foot), ...more.map(e), ...(link ? [`<a href="${e(link)}">Whole conversation</a>`] : [])].join('<br>'));
  const top = careful ? `<div style="margin:0 0 16px;padding:8px 12px;border:2px solid #9a3412;font:15px/1.5 Arial,Helvetica,sans-serif;color:#7c2d12;background:#fff7ed">${e(careful)}</div>` : '';
  return {
    from: { email: own, name: `${personName(m.sender, m.sender_email)} via ${officeOf(site.mail, t.office).name}` },
    subject: oneLine(m.subject, 250) || 'No subject',
    text,
    html: html && html.length <= HTML_MAX ? within(html, top, end) : page(`${top}${m.direction === 'out' ? bodyHtml(m) : wordsHtml(m.text)}${end}`),
    // The conversation's own mark keeps the copies together in a mail app and brings answers back to it.
    // The second line keeps an out-of-office message from answering every copy.
    headers: { References: threadRef(site.mail, t.key), 'Auto-Submitted': 'auto-generated' },
  };
}

/** The same email at the board's other addresses, by its key. Someone who holds two of the addresses it went to needs it once. */
const elsewhere = (mail: BoardMail, office: string, m: MailMessage): string =>
  JSON.stringify(m.direction === 'in' && m.once_key ? mail.offices.filter((o) => o.id !== office).map((o) => m.once_key!.replace(`mail:in:${office}:`, `mail:in:${o.id}:`)) : []);
/** A copy of that same email to the same person. A note about it doesn't count, because it has none of the words. */
const SAME = 'SELECT 1 FROM mail_copies c JOIN mail_messages o ON o.id = c.message_id WHERE o.once_key IN (SELECT value FROM json_each(?)) AND c.token IS NOT NULL';

/**
 * Sends a message to everyone who holds its address, and to each only once. When nobody does, or nobody
 * who does may open it, the people who read the board's mail get a note with a link and none of its words.
 * One copy that fails doesn't stop the others. False when one is missing that's worth another try soon.
 */
export async function sendCopies(site: MailSite, t: MailThread, m: MailMessage, original: Original = {}): Promise<boolean> {
  if (t.spam_at || !site.mailer) return true;
  const staff = await site.everyone();
  const held = (await holdersOf(site.db)).filter((h) => h.office === t.office);
  const holders = held.map((h) => h.email).filter((email) => staff.some((u) => u.who === email && mayRead({ ...u, offices: [t.office] }, t)));
  const note = !holders.length && m.direction === 'in';
  const to = note ? staff.filter((u) => opens(u, 'mail') && mayRead(u, t)).map((u) => u.who).slice(0, 10) : holders.filter((email) => email !== m.sent_by);
  const at = stamp(new Date());
  // Everyone's line at once, with the mark that says so: without the mark, `retryCopies` starts over.
  await site.db.batch([
    ...to.map((email) =>
      site.db
        // Someone whose note never went out, and who has the address by now, gets a copy they can answer.
        .prepare('INSERT INTO mail_copies (message_id, email, token, at) VALUES (?, ?, ?, ?) ON CONFLICT (message_id, email) DO UPDATE SET token = excluded.token WHERE ok = 0 AND token IS NULL')
        .bind(m.id, email, note ? null : newMailToken(), at),
    ),
    site.db.prepare('UPDATE mail_messages SET copied = 1 WHERE id = ?').bind(m.id),
  ]);
  const same = note ? '[]' : elsewhere(site.mail, t.office, m);
  const { sent, left } = fits(m.files);
  let files: OutgoingFile[] | null = null;
  let copy = note ? null : copyOf(site, t, m, original.html, left);
  let done = true;
  for (const email of to) {
    const start = Date.now();
    const free = stamp(new Date(start - TRYING * 60_000));
    // Taken before it's sent, so the same email arriving twice at once, or at two addresses, can't send two.
    const row = await site.db
      .prepare(
        `UPDATE mail_copies SET tried_at = ?, tries = tries + 1, error = NULL
         WHERE message_id = ? AND email = ? AND ok = 0 AND tries < ? AND (tried_at IS NULL OR error IS NOT NULL OR tried_at < ?)
           AND NOT EXISTS (${SAME} AND c.email = mail_copies.email AND c.ok = 0 AND c.error IS NULL AND c.tried_at >= ?)
         RETURNING token, tries`,
      )
      .bind(stamp(new Date(start)), m.id, email, COPY_TRIES, free, same, free)
      .first<{ token: string | null; tries: number }>();
    if (!row) {
      const c = await site.db.prepare('SELECT ok, error, tries FROM mail_copies WHERE message_id = ? AND email = ?').bind(m.id, email).first<{ ok: number; error: string | null; tries: number }>();
      // Someone else is sending it now, or stopped while they were.
      if (c && !c.ok && !c.error && c.tries < COPY_TRIES) done = false;
      continue;
    }
    let ok = 1;
    let error: string | null = null;
    let { tries } = row;
    try {
      if (!copy) await site.mailer.send({ from: { email: site.noticeFrom || addressOf(site.mail, t.office), name: site.pack.community.shortName }, to: email, ...noteAbout(site, t, held.length > 0) });
      else if (await site.db.prepare(`${SAME} AND c.email = ? AND c.ok = 1`).bind(same, email).first()) error = 'other-address';
      else {
        if (!files && sent.length) {
          files = await filesFor(site, m.stored, sent, original.raw);
          if (!files) copy = copyOf(site, t, m, original.html, m.files.map((f) => f.name));
        }
        await site.mailer.send({ ...copy, to: email, ...(row.token ? { replyTo: replyAddress(site.mail, t.office, row.token) } : {}), ...(files?.length ? { attachments: files } : {}) });
      }
    } catch (err) {
      ok = 0;
      error = errorCode(err);
      if (lasting(error)) tries = COPY_TRIES;
      else if (tries < ASK_TRIES) done = false;
    }
    await site.db.prepare('UPDATE mail_copies SET at = ?, ok = ?, error = ?, tries = ? WHERE message_id = ? AND email = ?').bind(stamp(new Date()), ok, error, tries, m.id, email).run();
    site.log({ event: 'mail', step: note ? 'note' : 'copy', ok: Boolean(ok), ...(error ? { error } : {}) });
  }
  return done;
}

/**
 * Has another go at copies from the last few days that failed or were never started, for when no mail system
 * will bring the email back: one written on the site, or one whose sender stopped trying. Whoever may not have
 * it any more is left out. It takes a few in no set order, so one that can't go doesn't hold up the rest.
 */
export async function retryCopies(site: MailSite, now = new Date()): Promise<void> {
  if (!site.mailer) return;
  const hourAgo = stamp(new Date(now.getTime() - 3_600_000));
  try {
    const { results } = await site.db
      .prepare(
        `SELECT m.id FROM mail_messages m JOIN mail_threads t ON t.id = m.thread_id
         WHERE m.at > ? AND t.spam_at IS NULL AND (
           (m.copied = 0 AND CASE m.direction WHEN 'in' THEN m.read_at ELSE m.sent_at END < ?)
           OR EXISTS (SELECT 1 FROM mail_copies c WHERE c.message_id = m.id AND c.ok = 0 AND c.tries < ? AND COALESCE(c.tried_at, c.at) < ?))
         ORDER BY random() LIMIT 5`,
      )
      .bind(stamp(new Date(now.getTime() - COPY_DAYS * 86_400_000)), hourAgo, COPY_TRIES, hourAgo)
      .all<{ id: number }>();
    for (const { id } of results) {
      const m = (await getMessage(site.db, id))!;
      await sendCopies(site, (await getThread(site.db, m.thread_id))!, m);
    }
  } catch (err) {
    site.log({ event: 'mail', step: 'copy', ok: false, error: errorCode(err) });
  }
}

/** For when an email has nobody to go to. It says none of what the email said. */
function noteAbout(site: MailSite, t: MailThread, held: boolean): { subject: string; text: string; html: string } {
  const own = addressOf(site.mail, t.office);
  const mail = { site: site.pack.community.shortName, origin: site.origin || '' };
  return compose(mail, `An email to ${own} needs someone to read it`, [
    held ? `An email came to ${own}, and it belongs to a conversation that the people who hold that address can't open.` : `An email came to ${own}, and nobody holds that address right now.`,
    ...(site.origin ? [{ link: `${site.origin}${threadHref(t.id)}`, label: 'Read it on the staff desk' }] : ['Read it on the staff desk, under Mail.']),
    ...(held ? [] : ['An administrator can give the address to someone on the Accounts page.']),
  ]);
}

// ---- What people write

export interface NewOut {
  office: string;
  /** The conversation it goes in, or null for a new one. */
  thread: MailThread | null;
  /** The message it answers. */
  answers: MailMessage | null;
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  /** Its formatting, as `formatOf` gives it. */
  html?: string | null;
  /** Who wrote it: their sign-in, and the name people see. */
  by: string;
  name: string;
  /** The same for the same press of a button or the same email, however often it arrives. */
  key: string;
  /** For one that came by email: the message as it came, and the files in it that go out. */
  stored?: string;
  bytes?: number;
  files?: MailFile[];
}

/** Writes down an email before it's sent, so it's in the archive whatever happens next. Gives back the same one for the same `key`. */
export async function writeOut(site: MailSite, o: NewOut, now = new Date()): Promise<{ id: number; thread: number; stored: string | null }> {
  const at = stamp(now);
  const key = o.thread?.key ?? newMailToken();
  const fresh = 'NOT EXISTS (SELECT 1 FROM mail_messages WHERE once_key = ?)';
  await site.db.batch([
    ...(o.thread
      ? // One that doesn't go out is today's work too, so it moves up the list now. It waits until it's sent.
        [site.db.prepare(`UPDATE mail_threads SET last_at = ? WHERE id = ? AND ${fresh}`).bind(at, o.thread.id, o.key)]
      : [
          site.db
            .prepare(`INSERT INTO mail_threads (key, office, subject, who, started_at, last_at, waits) SELECT ?, ?, ?, ?, ?, ?, 0 WHERE ${fresh}`)
            .bind(key, o.office, oneLine(o.subject, 200) || 'No subject', [...o.to, ...o.cc].join(', ').slice(0, 300), at, at, o.key),
        ]),
    site.db
      .prepare(
        `INSERT INTO mail_messages (thread_id, direction, sender, sender_email, to_list, cc_list, subject, text, html, stored, bytes, files, at, read_at, answers, sent_by, once_key)
         SELECT id, 'out', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM mail_threads WHERE key = ? AND ${fresh}`,
      )
      .bind(
        o.name, addressOf(site.mail, o.office), JSON.stringify(o.to), JSON.stringify(o.cc), oneLine(o.subject, 250) || 'No subject', o.text, o.html ?? null,
        o.stored ?? null, o.bytes ?? 0, JSON.stringify(o.files ?? []), at, at, o.answers?.id ?? null, o.by, o.key, key, o.key,
      ),
  ]);
  return (await site.db.prepare('SELECT id, thread_id AS thread, stored FROM mail_messages WHERE once_key = ?').bind(o.key).first<{ id: number; thread: number; stored: string | null }>())!;
}

/** The message as people outside get it. */
async function outside(site: MailSite, t: MailThread, m: MailMessage): Promise<OutgoingEmail | 'too-big' | 'no-file'> {
  if (m.files.reduce((n, f) => n + travels(f), 0) > OUT_FILES_MAX || m.files.length > ATTACHED_MAX) return 'too-big';
  const files = m.files.length ? await filesFor(site, m.stored, m.files) : [];
  if (!files) return 'no-file';
  const before = m.answers ? await getMessage(site.db, m.answers) : null;
  const zone = timeZoneOf(site.pack);
  const under = before?.text ? quoted(before.text, before.direction === 'in' ? before.sender || before.sender_email : addressOf(site.mail, t.office), showDate(dayOf(zone, before.at))) : '';
  // The newest ones are what mail apps go by, and the header can't be long.
  const known = (await site.db.prepare('SELECT mime_id FROM mail_messages WHERE thread_id = ? AND mime_id IS NOT NULL AND id <> ? ORDER BY id DESC LIMIT 10').bind(t.id, m.id).all<{ mime_id: string }>()).results.map((r) => `<${r.mime_id}>`);
  let refs = threadRef(site.mail, t.key);
  for (const id of known.reverse()) if (/^<[\x21-\x7e]{3,250}>$/.test(id) && refs.length + id.length < 1900) refs += ` ${id}`;
  const headers: Record<string, string> = { References: refs };
  if (before?.mime_id && /^[\x21-\x7e]{3,250}$/.test(before.mime_id)) headers['In-Reply-To'] = `<${before.mime_id}>`;
  const { shortName } = site.pack.community;
  return {
    from: { email: m.sender_email, name: oneLine(`${personName(m.sender, m.sent_by || '')}, ${shortName} ${officeOf(site.mail, t.office).name}`.replace(/["<>]/g, ''), 120) },
    to: m.to,
    ...(m.cc.length ? { cc: m.cc } : {}),
    subject: m.subject,
    text: under ? `${m.text}\n\n${under}` : m.text,
    html: page(bodyHtml(m) + (under ? `\n<blockquote style="margin:24px 0 0;padding:0 0 0 12px;border-left:2px solid #999;color:#555">${wordsHtml(under.replace(/^> ?/gm, ''))}</blockquote>` : '')),
    headers,
    ...(files.length ? { attachments: files } : {}),
  };
}

/**
 * Sends an email that's written down already, or sends it again after it failed. Returns why it didn't go
 * out, or null when it did. 'busy' means someone else is sending it, or it went out before.
 */
export async function sendOut(site: MailSite, id: number, now = new Date()): Promise<string | null> {
  const at = stamp(now);
  const taken = await site.db
    .prepare("UPDATE mail_messages SET tried_at = ?, error = NULL WHERE id = ? AND direction = 'out' AND sent_at IS NULL AND (tried_at IS NULL OR error IS NOT NULL OR tried_at < ?) RETURNING id")
    .bind(at, id, stamp(new Date(now.getTime() - TRYING * 60_000)))
    .first();
  if (!taken) return 'busy';
  const m = (await getMessage(site.db, id))!;
  const t = (await getThread(site.db, m.thread_id))!;
  const fail = async (error: string) => {
    await site.db.prepare('UPDATE mail_messages SET error = ? WHERE id = ?').bind(error, id).run();
    site.log({ event: 'mail', step: 'out', ok: false, error });
    return error;
  };
  if (!site.mailer) return fail('off');
  if (t.spam_at) return fail('spam');
  const today = await site.db
    .prepare('SELECT COUNT(*) AS n FROM mail_messages m JOIN mail_threads t ON t.id = m.thread_id WHERE t.office = ? AND m.sent_at > ?')
    .bind(t.office, stamp(new Date(now.getTime() - 86_400_000)))
    .first<{ n: number }>();
  if ((today?.n ?? 0) >= OUT_A_DAY) return fail('daily-limit');
  let mimeId: string | undefined;
  try {
    const email = await outside(site, t, m);
    if (typeof email === 'string') return fail(email);
    mimeId = (await site.mailer.send(email)).messageId;
  } catch (err) {
    return fail(errorCode(err));
  }
  const sent = stamp(new Date());
  const mark = () => site.db.batch([
    site.db.prepare('UPDATE mail_messages SET sent_at = ?, mime_id = ? WHERE id = ?').bind(sent, mimeId?.replace(/^<|>$/g, '') || null, id),
    // An email that came after the one this answers still waits.
    site.db
      .prepare("UPDATE mail_threads SET last_at = ?, waits = (waits = 1 AND EXISTS (SELECT 1 FROM mail_messages WHERE thread_id = mail_threads.id AND direction = 'in' AND id > ?)) WHERE id = ?")
      .bind(sent, m.answers ?? id, t.id),
  ]);
  // It's out, and without this mark the next try can't tell.
  await mark().catch(mark);
  site.log({ event: 'mail', step: 'out', ok: true });
  return null;
}

/**
 * Sends an email that's written down, then copies of it to the others who hold the address. A copy that fails
 * never sends the email itself again. `done` is false while something is left that's worth another try soon.
 */
export async function sendOn(site: MailSite, id: number, now = new Date()): Promise<{ error: string | null; done: boolean }> {
  const error = await sendOut(site, id, now);
  const m = (await getMessage(site.db, id))!;
  if (!m.sent_at) return { error, done: false };
  try {
    return { error: null, done: await sendCopies(site, (await getThread(site.db, m.thread_id))!, m) };
  } catch (err) {
    site.log({ event: 'mail', step: 'copy', ok: false, error: errorCode(err) });
    return { error: null, done: false };
  }
}

/** Why an email didn't go out, for whoever wrote it. */
export function whyNot(error: string): string {
  const words: Record<string, string> = {
    off: 'Sending email is turned off on this site.',
    busy: 'It is being sent now, or it went out already.',
    stopped: 'The site stopped while it was sending it, so it may have gone out. Ask before you send it again.',
    spam: "Its conversation is marked as spam, so nothing goes out from it. Say it isn't spam first, then send it again.",
    'daily-limit': `This address has sent ${OUT_A_DAY} emails in a day, which is the most it may. Try again tomorrow.`,
    'too-big': 'Its files are too big for one email. Send fewer or smaller ones, or a link.',
    'no-file': "A file in it couldn't be read. Attach it again.",
    E_RECIPIENT_PLAN_RESTRICTED: "The site's email plan sends only to addresses it has confirmed, and this isn't one of them. A paid Cloudflare plan sends to anyone.",
    E_RECIPIENT_NOT_ALLOWED: "The site's settings don't let it send to that address.",
    E_RECIPIENT_SUPPRESSED: 'Emails to that address came back before, so Cloudflare stopped sending to it. Check the address.',
    E_DAILY_LIMIT_EXCEEDED: "The site has sent all the email its plan allows today. Try again tomorrow.",
    E_RATE_LIMIT_EXCEEDED: 'The site is sending too much email at once. Try again in a few minutes.',
    E_CONTENT_TOO_LARGE: 'It is too big for one email. Send fewer or smaller files, or a link.',
    E_DELIVERY_FAILED: "The other side's mail system didn't take it. Check the address and try again.",
  };
  if (Object.hasOwn(words, error)) return words[error];
  return /^E_SENDER/.test(error) ? "The site isn't set up to send from this address yet." : `Cloudflare couldn't send it (${error}). Try again in a few minutes.`;
}

/** Tells someone that what they sent by email didn't go out, or that nobody can say, with their words, so nothing they wrote is lost. False when even that failed. */
export async function sayNotSent(site: MailSite, office: string, to: string, subject: string, { why, words, thread, unsure }: { why: string; words: string; thread?: number; unsure?: boolean }): Promise<boolean> {
  if (!site.mailer) return false;
  const text = words.length > 5000 ? `${words.slice(0, 5000).trimEnd()}\n[Cut here.]` : words;
  const link = thread && site.origin ? `${site.origin}${threadHref(thread)}` : '';
  const lines = [`Your email from ${addressOf(site.mail, office)} ${unsure ? 'may not have been' : 'was not'} sent.`, why];
  try {
    await site.mailer.send({
      from: { email: site.noticeFrom || addressOf(site.mail, office), name: site.pack.community.shortName },
      to,
      subject: oneLine(`${unsure ? 'May not have been sent' : 'Not sent'}: ${subject}`, 200),
      text: [...lines, ...(link ? [`See it on the staff desk, where you can send it again:\n${link}`] : []), ...(text ? [`What you wrote:\n\n${text}`] : [])].join('\n\n'),
      html: page([...lines.map((l) => `<p>${e(l)}</p>`), ...(link ? [`<p><a href="${e(link)}">See it on the staff desk</a>, where you can send it again.</p>`] : []), ...(text ? [`<p>What you wrote:</p>\n<blockquote style="margin:0;padding:0 0 0 12px;border-left:2px solid #999">${wordsHtml(text)}</blockquote>`] : [])].join('\n')),
      headers: { 'Auto-Submitted': 'auto-replied' },
    });
    return true;
  } catch (err) {
    site.log({ event: 'mail', step: 'not-sent-note', ok: false, error: errorCode(err) });
    return false;
  }
}
