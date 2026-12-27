// Email that comes to the board's shared addresses (docs/mail.md). Cloudflare Email Routing hands each
// message to the Worker. The whole message goes into the private bucket before anything else happens to
// it, then its words into the records database, and then a copy to each person who holds the address.
//
// Someone who holds an address can write from it with their own mail app: their answer to a copy comes
// back here, and so does an email they send to the address with "To:" on its first line. Both are kept,
// then sent on from the shared address. Logs say what happened and how big it was, and nothing more.

import { addressParser, type Address, type Email } from 'postal-mime';
import type { DeskUser } from './roles.ts';
import { htmlText, senderConfirmed, type InboundMessage } from './intake-email.ts';
import { addressOf, answerTo, getMessage, getThread, holdersOf, mayRead, newMailToken, threadKeyIn, type MailHolder, type MailMessage, type MailThread, type MailTo } from './mail.ts';
import { sayNotSent, sendCopies, sendOn, TO_MAX, TRYING, whyNot, writeOut, type MailSite } from './mail-out.ts';
import { addressed, oneLine, ownWords, plainSubject, unwrapped, type Addressed } from './mail-words.ts';
import { formatOf } from './mail-format.ts';
import { bodyOf, readHead, readMail, type MailFile, type ReadMail } from './mime.ts';
import { normalizeEmail, stamp } from './signin.ts';

/** The most messages the archive takes in a day. Past it, senders' mail systems wait and try again. */
export const IN_A_DAY = 500;
/** How much of a message's words the database keeps. The stored message has the rest. */
export const TEXT_MAX = 100_000;
/** How often the site starts reading one message before it settles for the original alone. */
const READ_TRIES = 3;
const DAY = 86_400_000;

const header = (mail: Pick<Email, 'headers'>, name: string): string => mail.headers.find((h) => h.key === name)?.value.trim() ?? '';
const flat = (list: Address[] | undefined): string[] => [...new Set((list ?? []).flatMap((a) => a.group ?? [a]).map((a) => (a.address || '').trim().toLowerCase()).filter((a) => a.includes('@')))].slice(0, 100);

/** Who a message says it's from, when it names one person and only once. */
function writer(mail: Email): string | null {
  const lines = mail.headers.filter((h) => h.key === 'from');
  const people = lines.length === 1 ? flat(addressParser(lines[0].value)) : [];
  return people.length === 1 ? normalizeEmail(people[0]) : null;
}

/** An out-of-office message, a bounce or anything else no person wrote. */
function automatic(mail: Email, envelope: string | undefined): boolean {
  if (envelope !== undefined && !envelope.replace(/[<>\s]/g, '')) return true;
  const how = header(mail, 'auto-submitted').toLowerCase();
  return Boolean(how && how !== 'no') || Boolean(header(mail, 'x-autoreply') || header(mail, 'x-autorespond')) || /^auto_reply$/i.test(header(mail, 'precedence'));
}

const wordsOf = (mail: Email): string => (mail.text?.trim() ? mail.text : htmlText(mail.html || '')).replace(/\r\n?/g, '\n').trim();
const mimeIdOf = (mail: Email): string | null => /<?([^\s<>]{1,500})>?/.exec(mail.messageId || '')?.[1] ?? null;

/** Whoever holds an address now and can still open the staff desk, by their sign-in. */
async function holderNow(site: MailSite, office: string, email: string): Promise<{ held: MailHolder; user: DeskUser } | null> {
  const held = (await holdersOf(site.db)).find((h) => h.office === office && h.email === email);
  const user = held && (await site.everyone()).find((u) => u.who === email);
  return held && user ? { held, user: { ...user, offices: [office] } } : null;
}

/** Puts the message as it came into the private bucket, and gives back where it is. */
async function store(site: MailSite, raw: Uint8Array, now: Date): Promise<string> {
  const key = `mail/${stamp(now).slice(0, 7).replace('-', '/')}/${newMailToken()}.eml`;
  await site.files!.put(key, raw, { httpMetadata: { contentType: 'message/rfc822' } });
  return key;
}

/** Takes in a message for one of the board's addresses. An error thrown here makes the sender's mail system try again later. */
export async function receiveMail(message: InboundMessage, to: MailTo, site: MailSite, now = new Date()): Promise<void> {
  const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
  const head = await readHead(raw);
  const from = writer(head);
  const auto = automatic(head, message.from);
  if (to.answer !== null) return takeAnswer(message, to.office, to.answer, site, raw, head, from, auto, now);
  // A copy that someone's mail app sends back here would go round for ever.
  if (auto && from && site.mail.offices.some((o) => addressOf(site.mail, o.id) === from)) return site.log({ event: 'mail', step: 'came-back', bytes: raw.length });
  const holder = from ? await holderNow(site, to.office, from) : null;
  if (holder && auto) return site.log({ event: 'mail', step: 'automatic', bytes: raw.length });
  if (holder && senderConfirmed(head)) {
    const read = await tryToRead(raw);
    const letter = read && addressed(wordsOf(read.mail));
    if (letter && (letter.to.length || letter.cc.length || letter.bad.length)) {
      return sendFor(message, site, { office: to.office, holder: holder.held, letter, html: read.mail.html, files: read.files, raw, head, thread: null, answers: null, key: await keyOf(`new:${to.office}`, head, raw, now) }, now);
    }
  }
  await keep(site, to.office, raw, head, now);
}

const tryToRead = (raw: Uint8Array): Promise<ReadMail | null> => readMail(raw).catch(() => null);

const digest = async (bytes: Uint8Array): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * A name for an email that stays the same when a mail system sends it twice. The lines that mail systems add
 * on the way don't count. A sender can leave Message-ID out or use one twice, so what the email says does.
 */
async function keyOf(kind: string, head: Email, raw: Uint8Array, now: Date): Promise<string> {
  const id = mimeIdOf(head);
  const sentOn = header(head, 'date');
  // With neither of those, the same words another day are another email.
  const day = id || sentOn ? '' : stamp(now).slice(0, 10);
  return `mail:${kind}:${await digest(new TextEncoder().encode(JSON.stringify([id, sentOn, head.from?.address, head.subject, day, await digest(bodyOf(raw))])))}`;
}

/** Takes away the extra copy of a message that arrived twice at once, after the other one was kept. */
const dropExtra = (site: MailSite, extra: string): Promise<unknown> => site.files!.delete(extra).catch(() => {});

// ---- Keeping what comes in

/** The conversation a message belongs to: the one its headers name, or the one with a message it answers. */
async function threadFor(site: MailSite, office: string, head: Email): Promise<MailThread | null> {
  const refs = `${header(head, 'references')} ${header(head, 'in-reply-to')}`.split(/[\s,]+/).filter(Boolean).slice(-40);
  if (!refs.length) return null;
  const keys = [...new Set(refs.map((r) => threadKeyIn(site.mail, r)).filter((k) => k !== null))];
  const marks = (list: unknown[]) => list.map(() => '?').join(', ');
  const named = keys.length ? await site.db.prepare(`SELECT * FROM mail_threads WHERE office = ? AND key IN (${marks(keys)}) ORDER BY last_at DESC LIMIT 1`).bind(office, ...keys).first<MailThread>() : null;
  if (named) return named;
  const ids = refs.map((r) => r.replace(/^<|>$/g, ''));
  return site.db.prepare(`SELECT t.* FROM mail_messages m JOIN mail_threads t ON t.id = m.thread_id WHERE t.office = ? AND m.mime_id IN (${marks(ids)}) ORDER BY m.id DESC LIMIT 1`).bind(office, ...ids).first<MailThread>();
}

async function keep(site: MailSite, office: string, raw: Uint8Array, head: Email, now: Date): Promise<void> {
  const key = await keyOf(`in:${office}`, head, raw, now);
  const find = () => site.db.prepare('SELECT id, stored FROM mail_messages WHERE once_key = ?').bind(key).first<{ id: number; stored: string }>();
  let kept = await find();
  let original: Uint8Array | null = null;
  if (!kept) {
    const today = await site.db.prepare("SELECT COUNT(*) AS n FROM mail_messages WHERE direction = 'in' AND at > ?").bind(stamp(new Date(now.getTime() - DAY))).first<{ n: number }>();
    if ((today?.n ?? 0) >= IN_A_DAY) {
      site.log({ event: 'mail', step: 'day-full', bytes: raw.length });
      throw new Error('The archive has taken all the mail it takes in a day.');
    }
    const stored = await store(site, raw, now);
    await writeIn(site, office, raw.length, head, stored, key, now);
    kept = (await find())!;
    if (kept.stored === stored) {
      original = raw;
      site.log({ event: 'mail', step: 'kept', bytes: raw.length });
    } else await dropExtra(site, stored);
  }
  // A file is known by its place in the message that was kept, and one that came again can have more lines on top.
  original ??= await storedMail(site, kept.stored);
  let m = (await getMessage(site.db, kept.id))!;
  let read: ReadMail | null = null;
  if (m.read_at) read = m.cut ? null : await tryToRead(original);
  else {
    // Counted first: if reading it stops the site, the count is all that's left to say so.
    const { tries } = (await site.db.prepare('UPDATE mail_messages SET read_tries = read_tries + 1 WHERE id = ? RETURNING read_tries AS tries').bind(m.id).first<{ tries: number }>())!;
    read = tries > READ_TRIES ? null : await tryToRead(original);
    const all = read ? wordsOf(read.mail) : '[The words of this email could not be read here. The original is kept.]';
    await site.db
      .prepare('UPDATE mail_messages SET text = ?, html = ?, cut = ?, files = ?, read_at = ? WHERE id = ? AND read_at IS NULL')
      .bind(all.slice(0, TEXT_MAX), read ? formatOf(read.mail.html, ownWords(all), 'in') : null, Number(!read || all.length > TEXT_MAX), JSON.stringify(read?.files ?? []), stamp(new Date()), m.id)
      .run();
    m = (await getMessage(site.db, m.id))!;
  }
  const done = await sendCopies(site, (await getThread(site.db, m.thread_id))!, m, { html: m.cut ? undefined : read?.mail.html, raw: original });
  // The sender's mail system brings it again in a while, and then only what's missing is sent.
  if (!done) throw new Error('A copy of this email still has to go out.');
}

async function storedMail(site: MailSite, stored: string): Promise<Uint8Array> {
  const object = await site.files!.get(stored);
  if (!object) throw new Error('The stored message is missing.');
  return new Uint8Array(await new Response(object.body).arrayBuffer());
}

/** Writes down a message that's in the bucket, unless the same one is written down already. */
async function writeIn(site: MailSite, office: string, bytes: number, head: Email, stored: string, once: string, now: Date): Promise<void> {
  const at = stamp(now);
  const sender = head.from?.address?.trim().toLowerCase() || 'unknown';
  const name = oneLine(head.from?.name || '', 100) || sender;
  const subject = oneLine(head.subject || '', 250) || 'No subject';
  const answers = flat(head.replyTo).find((a) => a !== sender) ?? null;
  const thread = await threadFor(site, office, head);
  const key = thread?.key ?? newMailToken();
  const fresh = 'NOT EXISTS (SELECT 1 FROM mail_messages WHERE once_key = ?)';
  await site.db.batch([
    thread
      ? site.db.prepare(`UPDATE mail_threads SET last_at = ?, waits = CASE WHEN spam_at IS NULL THEN 1 ELSE waits END WHERE id = ? AND ${fresh}`).bind(at, thread.id, once)
      : site.db.prepare(`INSERT INTO mail_threads (key, office, subject, who, started_at, last_at) SELECT ?, ?, ?, ?, ?, ? WHERE ${fresh}`).bind(key, office, plainSubject(subject), name, at, at, once),
    site.db
      .prepare(
        `INSERT INTO mail_messages (thread_id, direction, mime_id, sent_on, sender, sender_email, reply_to, to_list, cc_list, subject, trusted, stored, bytes, at, once_key)
         SELECT id, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM mail_threads WHERE key = ? AND ${fresh}`,
      )
      .bind(
        mimeIdOf(head), header(head, 'date').slice(0, 100) || null, name, sender, answers, JSON.stringify(flat(head.to)), JSON.stringify(flat(head.cc)), subject,
        Number(senderConfirmed(head)), stored, bytes, at, once, key, once,
      ),
  ]);
}

// ---- Sending what the holders write

interface Letter {
  office: string;
  holder: MailHolder;
  letter: Addressed;
  /** The email's HTML, for its formatting. */
  html?: string;
  files: MailFile[];
  raw: Uint8Array;
  head: Email;
  thread: MailThread | null;
  answers: MailMessage | null;
  key: string;
}

/** An answer to a copy. Only the person the copy went to may send one, and only while they hold the address. */
async function takeAnswer(message: InboundMessage, office: string, token: string, site: MailSite, raw: Uint8Array, head: Email, from: string | null, auto: boolean, now: Date): Promise<void> {
  const own = addressOf(site.mail, office);
  const refuse = (step: string, reason: string) => {
    site.log({ event: 'mail', step, bytes: raw.length });
    message.setReject(reason);
  };
  const copy = await site.db.prepare('SELECT message_id, email FROM mail_copies WHERE token = ?').bind(token).first<{ message_id: number; email: string }>();
  const answers = copy && (await getMessage(site.db, copy.message_id));
  const thread = answers && (await getThread(site.db, answers.thread_id));
  if (!copy || !answers || !thread || thread.office !== office) return refuse('unknown', `This address doesn't take mail. Write to ${own}.`);
  if (auto) return site.log({ event: 'mail', step: 'automatic', bytes: raw.length });
  if (from !== copy.email || !senderConfirmed(head)) return refuse('not-them', `This wasn't sent. Only the person who got the email from ${own} can answer it, from the address it came to.`);
  const holder = await holderNow(site, office, copy.email);
  if (!holder || !mayRead(holder.user, thread)) return refuse('not-holding', `This wasn't sent. You don't hold ${own} now, or this conversation is closed to you.`);
  const read = await tryToRead(raw);
  const letter = addressed(ownWords(read ? wordsOf(read.mail) : ''));
  if (!letter.to.length) letter.to = answerTo(site.mail, office, answers);
  // Mail apps put a message's own pictures back into the answer. They're in the conversation already.
  const before = new Set(answers.files.map((f) => f.name));
  const files = (read?.files ?? []).filter((f) => !f.inline || !before.has(f.name));
  await sendFor(message, site, { office, holder: holder.held, letter, html: read?.mail.html, files, raw, head, thread, answers, key: await keyOf(`re:${answers.id}`, head, raw, now) }, now);
}

/** What's wrong with an email before anything is sent, in words for whoever wrote it. */
function problemWith({ letter, files }: Letter): string {
  if (letter.bad.length) return `This isn't a whole email address: ${letter.bad.join(', ')}.`;
  if (!letter.to.length) return 'It names nobody to send it to. Start it with a line such as "To: name@example.org".';
  if (letter.to.length + letter.cc.length > TO_MAX) return `It goes to more than ${TO_MAX} people, which is the most for one email.`;
  if (!letter.text && !files.length) return 'It has no words and no files.';
  return '';
}

/** Keeps what a holder wrote with their own mail app, then sends it on from the shared address. */
async function sendFor(message: InboundMessage, site: MailSite, l: Letter, now: Date): Promise<void> {
  const own = addressOf(site.mail, l.office);
  l.letter.to = l.letter.to.filter((a) => a !== own);
  l.letter.cc = l.letter.cc.filter((a) => a !== own && !l.letter.to.includes(a));
  const subject = oneLine(l.head.subject || '', 250) || (l.answers ? `Re: ${plainSubject(l.answers.subject)}` : 'No subject');
  const tell = async (why: string, thread?: number, unsure = false) => {
    // When even the note can't go out, the writer's own mail system tells them.
    if (!(await sayNotSent(site, l.office, l.holder.email, subject, { why, words: l.letter.text, thread, unsure }))) message.setReject(`${unsure ? 'This may not have been sent' : "This wasn't sent"}. ${why}`);
  };
  const problem = problemWith(l);
  if (problem) {
    site.log({ event: 'mail', step: 'not-sent', bytes: l.raw.length });
    return tell(problem);
  }
  const before = await site.db.prepare('SELECT id, thread_id AS thread, sent_at, tried_at, error FROM mail_messages WHERE once_key = ?').bind(l.key).first<Pick<MailMessage, 'id' | 'sent_at' | 'tried_at' | 'error'> & { thread: number }>();
  if (before?.tried_at && !before.sent_at && !before.error) {
    if (Date.parse(before.tried_at) > now.getTime() - TRYING * 60_000) throw new Error('This email is being sent already.');
    // It may have gone out, and a second one can't be taken back. The writer decides.
    return tell(whyNot('stopped'), before.thread, true);
  }
  let out: { id: number; thread: number } | null = before;
  if (!out) {
    const stored = await store(site, l.raw, now);
    const written = await writeOut(site, {
      office: l.office, thread: l.thread, answers: l.answers, to: l.letter.to, cc: l.letter.cc, subject, text: unwrapped(l.letter.text), html: formatOf(l.html, l.letter.text, 'out'), by: l.holder.email, name: l.holder.name, key: l.key,
      stored, bytes: l.raw.length, files: l.files.map((f) => ({ ...f, inline: false })),
    }, now);
    if (written.stored !== stored) await dropExtra(site, stored);
    out = written;
  }
  const { error, done } = await sendOn(site, out.id, now);
  if (error && error !== 'busy') return tell(whyNot(error), out.thread);
  // Their mail system brings it again in a while. By then it's known whether it went, and only copies are left.
  if (!done) throw new Error('This email, or a copy of it, is still on its way.');
}
