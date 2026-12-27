// Resident sign-in by email: a six-digit code and a one-time link, then a session cookie.
// No passwords. Only SHA-256 hashes of the code, the link, the browser cookie and the
// session are stored. docs/signin.md explains the choices.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { base64url, hashToken } from './requests.ts';
import { escapeHtml as e } from './markdown.ts';

export interface EmailAddress {
  email: string;
  name: string;
}

export interface OutgoingEmail {
  from: string | EmailAddress;
  to: string | string[];
  subject: string;
  text: string;
  html: string;
  cc?: string[];
  replyTo?: string;
  /** Cloudflare takes only some: In-Reply-To, References, Auto-Submitted and any X- header are among them. */
  headers?: Record<string, string>;
  attachments?: OutgoingFile[];
}

export interface OutgoingFile {
  /** Base64 text, or the file's bytes. */
  content: string | Uint8Array;
  filename: string;
  type: string;
  disposition: 'attachment' | 'inline';
  /** For a picture inside the message: what its HTML calls it. */
  contentId?: string;
}

/** The part of Cloudflare's send_email binding that sign-in uses. Tests pass a fake. */
export interface Mailer {
  send(message: OutgoingEmail): Promise<{ messageId?: string }>;
}

export interface Person {
  id: string;
  email: string;
  display_name: string | null;
  phone: string | null;
}

export const SESSION_COOKIE = '__Host-session';
export const SIGNIN_COOKIE = '__Host-signin';
export const CODE_MINUTES = 10;
export const SESSION_DAYS = 30;
/** Wrong codes allowed before an emailed code stops working. */
export const MAX_TRIES = 5;
/** Wrong codes allowed for one address in a day. After that only the links in its emails sign it in. */
export const MAX_WRONG_DAY = 20;
/** Emails one address can be sent in CODE_MINUTES. */
export const PER_EMAIL = 3;
/** Emails one address can be sent in a day before it gets one an hour, so nobody can fill or lock someone's inbox. */
export const PER_EMAIL_DAY = 12;
/** Sign-in emails the whole site sends in an hour, unless SIGNIN_HOURLY_LIMIT says otherwise. */
export const DEFAULT_HOURLY = 40;
/** The part of the hourly emails that anyone can use. The rest waits for people who have signed in before. */
const NEW_SHARE = 0.75;

const TOKEN = /^[A-Za-z0-9_-]{30,64}$/;

export function stamp(d: Date): string {
  return d.toISOString().slice(0, 19) + 'Z';
}

const minutesAgo = (now: Date, m: number) => stamp(new Date(now.getTime() - m * 60_000));
const minutesFrom = (now: Date, m: number) => stamp(new Date(now.getTime() + m * 60_000));
const randomToken = (bytes: number) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));

/** A trimmed, lowercased address, or null if it doesn't look like one. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(email)) return null;
  return email;
}

/** Six digits, every value equally likely. */
export function newCode(): string {
  const limit = 4_294_000_000; // a multiple of 1,000,000 below 2^32, so every remainder is equally likely
  for (;;) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n < limit) return String(n % 1_000_000).padStart(6, '0');
  }
}

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      const value = part.slice(i + 1).trim();
      return TOKEN.test(value) ? value : null;
    }
  }
  return null;
}

/** A __Host- cookie: this host only, HTTPS only, out of reach of page scripts. */
export function cookie(name: string, value: string, maxAgeSeconds: number): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Lax`;
}

/** What an email needs to sign someone in. */
export interface Attempt {
  code: string;
  linkToken: string;
  browserToken: string;
  /** How long the link works. The code always has CODE_MINUTES. */
  linkMinutes: number;
}

export type StartResult =
  | ({ status: 'ok' } & Attempt)
  /** Too many emails to this address in the last few minutes, or today. */
  | { status: 'limited' | 'many' }
  /** The hour's emails for just anyone are used up. The page must say the same to everyone. */
  | { status: 'known-only'; attempt?: Attempt };

const HOUR = 60;
const DAY = 24 * HOUR;

/**
 * Record a new sign-in attempt, unless this address or the whole site has had too many. What the page says
 * depends on how often people asked, never on who has signed in before, so it can't be used to look that up.
 */
export async function startSignin(db: Database, email: string, options: { hourly?: number; now?: Date } = {}): Promise<StartResult> {
  const now = options.now ?? new Date();
  // Old attempts and expired sessions are of no use to anyone; clear them as we go.
  await db.batch([
    db.prepare('DELETE FROM signin_attempts WHERE created_at < ?').bind(minutesAgo(now, DAY)),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(stamp(now)),
  ]);
  const hourly = options.hourly ?? DEFAULT_HOURLY;
  const site = await db
    .prepare('SELECT COUNT(*) AS asked, COUNT(CASE WHEN expires_at > created_at THEN 1 END) AS sent FROM signin_attempts WHERE created_at > ?')
    .bind(minutesAgo(now, HOUR))
    .first<{ asked: number; sent: number }>();
  const sent = await db
    .prepare('SELECT COUNT(*) AS day, COUNT(CASE WHEN created_at > ? THEN 1 END) AS hour, COUNT(CASE WHEN created_at > ? THEN 1 END) AS now FROM signin_attempts WHERE email = ?')
    .bind(minutesAgo(now, HOUR), minutesAgo(now, CODE_MINUTES), email)
    .first<{ day: number; hour: number; now: number }>();
  const limit = (sent?.now ?? 0) >= PER_EMAIL ? 'limited' : (sent?.day ?? 0) >= PER_EMAIL_DAY && (sent?.hour ?? 0) > 0 ? 'many' : null;
  // From here on an address gets one email an hour, so its link lasts until the next one can go out. Otherwise
  // someone who asks for many emails to another person's address would leave that person with no way in.
  const linkMinutes = (sent?.day ?? 0) + 1 >= PER_EMAIL_DAY ? HOUR : CODE_MINUTES;
  // This comes before the address's own limits: from here on the answer is the same for every address.
  if ((site?.asked ?? 0) >= Math.ceil(hourly * NEW_SHARE)) {
    if (limit) return { status: 'known-only' };
    const known = await db.prepare('SELECT 1 AS yes FROM people WHERE email = ?').bind(email).first();
    // Someone who gets no email is counted as having asked too. Otherwise the next answer would show who was known.
    const sends = Boolean(known) && (site?.sent ?? 0) < hourly;
    const attempt = await newAttempt(db, email, now, sends ? linkMinutes : 0);
    return { status: 'known-only', attempt: sends ? attempt : undefined };
  }
  if (limit) return { status: limit };
  return { status: 'ok', ...(await newAttempt(db, email, now, linkMinutes)) };
}

/** With no minutes it only counts as having asked: it has expired from the start, so nothing can sign in with it. */
async function newAttempt(db: Database, email: string, now: Date, linkMinutes: number): Promise<Attempt> {
  const code = newCode();
  const linkToken = randomToken(32);
  const browserToken = randomToken(32);
  await db
    .prepare('INSERT INTO signin_attempts (email, link_hash, browser_hash, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(email, await hashToken(linkToken), await hashToken(browserToken), await hashToken(`${browserToken}:${code}`), stamp(now), minutesFrom(now, linkMinutes))
    .run();
  return { code, linkToken, browserToken, linkMinutes };
}

/** When the email couldn't be sent, make sure its code and link can never work. */
export async function cancelSignin(db: Database, browserToken: string, now = new Date()): Promise<void> {
  await db.prepare('UPDATE signin_attempts SET used_at = ? WHERE browser_hash = ?').bind(stamp(now), await hashToken(browserToken)).run();
}

/** A code that can still be typed. Its link may last longer. */
const OPEN_CODE = 'browser_hash = ? AND used_at IS NULL AND expires_at > ? AND created_at > ? AND tries < ?';

/** The address a code was sent to, while that code can still be used in this browser. */
export async function pendingEmail(db: Database, browserToken: string, now = new Date()): Promise<string | null> {
  const row = await db
    .prepare(`SELECT email FROM signin_attempts WHERE ${OPEN_CODE}`)
    .bind(await hashToken(browserToken), stamp(now), minutesAgo(now, CODE_MINUTES), MAX_TRIES)
    .first<{ email: string }>();
  return row?.email ?? null;
}

export type CodeResult = { status: 'ok'; email: string; attempt: number } | { status: 'wrong'; left: number } | { status: 'expired' } | { status: 'link-only' };

const WRONG_TODAY = 'SELECT COALESCE(SUM(t.tries), 0) FROM signin_attempts t WHERE t.email = signin_attempts.email AND t.created_at > ?';

export async function checkCode(db: Database, browserToken: string, code: string, now = new Date()): Promise<CodeResult> {
  const browserHash = await hashToken(browserToken);
  // Count the try first, in one statement, so parallel guesses can't get extra tries.
  const counted = await db
    .prepare(`UPDATE signin_attempts SET tries = tries + 1 WHERE ${OPEN_CODE} AND (${WRONG_TODAY}) < ? RETURNING id, tries, code_hash`)
    .bind(browserHash, stamp(now), minutesAgo(now, CODE_MINUTES), MAX_TRIES, minutesAgo(now, DAY), MAX_WRONG_DAY)
    .first<{ id: number; tries: number; code_hash: string }>();
  if (!counted) return { status: (await pendingEmail(db, browserToken, now)) ? 'link-only' : 'expired' };
  if (!/^\d{6}$/.test(code) || (await hashToken(`${browserToken}:${code}`)) !== counted.code_hash) {
    const left = MAX_TRIES - counted.tries;
    return left > 0 ? { status: 'wrong', left } : { status: 'expired' };
  }
  // The right code isn't a wrong try, so it's taken off the day's count.
  const used = await db
    .prepare('UPDATE signin_attempts SET used_at = ?, tries = tries - 1 WHERE id = ? AND used_at IS NULL RETURNING email')
    .bind(stamp(now), counted.id)
    .first<{ email: string }>();
  return used ? { status: 'ok', email: used.email, attempt: counted.id } : { status: 'expired' };
}

/** The address an emailed link was for, if it can still be used. Looking doesn't use it up. */
export async function linkEmail(db: Database, linkToken: string, now = new Date()): Promise<string | null> {
  if (!TOKEN.test(linkToken)) return null;
  const row = await db
    .prepare('SELECT email FROM signin_attempts WHERE link_hash = ? AND used_at IS NULL AND expires_at > ?')
    .bind(await hashToken(linkToken), stamp(now))
    .first<{ email: string }>();
  return row?.email ?? null;
}

/** Use up an emailed link. Returns its address and attempt, or null if it was used, expired or made up. */
export async function useLink(db: Database, linkToken: string, now = new Date()): Promise<{ email: string; attempt: number } | null> {
  if (!TOKEN.test(linkToken)) return null;
  return db
    .prepare('UPDATE signin_attempts SET used_at = ? WHERE link_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING email, id AS attempt')
    .bind(stamp(now), await hashToken(linkToken), stamp(now))
    .first<{ email: string; attempt: number }>();
}

/**
 * Find or add the person with this address and start a session. Returns the cookie value, or null when
 * the person was signed out everywhere since `attempt`, the code or link that is signing them in, was used.
 */
export async function createSession(db: Database, email: string, now?: Date): Promise<string>;
export async function createSession(db: Database, email: string, now: Date, attempt: number): Promise<string | null>;
export async function createSession(db: Database, email: string, now = new Date(), attempt?: number): Promise<string | null> {
  await db
    .prepare('INSERT INTO people (id, email, created_at) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
    .bind(`p_${randomToken(9)}`, email, stamp(now))
    .run();
  const person = await db.prepare('SELECT id FROM people WHERE email = ?').bind(email).first<{ id: string }>();
  const token = randomToken(32);
  const started = await db
    .prepare("INSERT INTO sessions (id_hash, person_id, created_at, expires_at) SELECT ?, ?, ?, ? WHERE ? IS NULL OR EXISTS (SELECT 1 FROM signin_attempts WHERE id = ? AND code_hash <> '') RETURNING id_hash")
    .bind(await hashToken(token), person!.id, stamp(now), minutesFrom(now, SESSION_DAYS * 24 * 60), attempt ?? null, attempt ?? null)
    .first();
  return started ? token : null;
}

/** The signed-in person, from the session cookie. */
export async function currentPerson(db: Database, request: Request, now = new Date()): Promise<Person | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  return db
    .prepare(
      `SELECT p.id, p.email, p.display_name, p.phone FROM sessions s JOIN people p ON p.id = s.person_id
       WHERE s.id_hash = ? AND s.expires_at > ?`,
    )
    .bind(await hashToken(token), stamp(now))
    .first<Person>();
}

export async function endSession(db: Database, request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await db.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await hashToken(token)).run();
}

/** How many browsers this person is signed in on now. */
export async function sessionCount(db: Database, personId: string, now = new Date()): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE person_id = ? AND expires_at > ?').bind(personId, stamp(now)).first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Sign a person out on every browser, and end any code or link that is still waiting for them. Their codes
 * are cleared, used ones too, so a sign-in that is just going through doesn't start a session after this.
 * `staff` is who did it from the desk, for the audit log.
 */
export async function endAllSessions(db: Database, personId: string, staff?: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE person_id = ?').bind(personId),
    db.prepare("UPDATE signin_attempts SET used_at = COALESCE(used_at, ?), code_hash = '' WHERE email = (SELECT email FROM people WHERE id = ?)").bind(at, personId),
    ...(staff ? [db.prepare("INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, 'sign-out-everywhere', ?)").bind(at, staff, personId)] : []),
  ]);
}

/** The sign-in email. Plain text first; the HTML part says the same thing. */
export function signinEmail(pack: Pack, code: string, link: string, linkMinutes = CODE_MINUTES): { subject: string; text: string; html: string } {
  const site = pack.community.shortName;
  const lasts = linkMinutes > CODE_MINUTES ? `The code works for ${CODE_MINUTES} minutes and the link for an hour. Each works once.` : `The code and the link work once, for ${CODE_MINUTES} minutes.`;
  const subject = `${code} is your ${site} sign-in code`;
  const text = [
    `Your sign-in code for ${site} is ${code}`,
    '',
    'Or open this link to sign in:',
    link,
    '',
    lasts,
    `If you didn't ask to sign in, you can ignore this email. Nobody from ${site} will ever ask you for this code.`,
  ].join('\n');
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#22221f">
<p>Your sign-in code for ${e(site)} is</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:8px 0 24px">${e(code)}</p>
<p>Or <a href="${e(link)}">sign in with this link</a>.</p>
<p>${lasts}</p>
<p style="color:#555">If you didn't ask to sign in, you can ignore this email. Nobody from ${e(site)} will ever ask you for this code.</p>
</body></html>`;
  return { subject, text, html };
}
