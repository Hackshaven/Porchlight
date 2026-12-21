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
  to: string;
  subject: string;
  text: string;
  html: string;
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
export const CODE_MINUTES = 15;
export const SESSION_DAYS = 30;
/** Wrong codes allowed before an emailed code stops working. */
export const MAX_TRIES = 5;
/** Emails one address can be sent in CODE_MINUTES. */
export const PER_EMAIL = 3;
/** Sign-in emails the whole site sends in an hour, unless SIGNIN_HOURLY_LIMIT says otherwise. */
export const DEFAULT_HOURLY = 40;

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

export type StartResult =
  | { status: 'ok'; code: string; linkToken: string; browserToken: string }
  | { status: 'limited' }
  | { status: 'busy' };

/** Record a new sign-in attempt, unless this address or the whole site has had too many. */
export async function startSignin(db: Database, email: string, options: { hourly?: number; now?: Date } = {}): Promise<StartResult> {
  const now = options.now ?? new Date();
  // Old attempts and expired sessions are of no use to anyone; clear them as we go.
  await db.batch([
    db.prepare('DELETE FROM signin_attempts WHERE created_at < ?').bind(minutesAgo(now, 24 * 60)),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(stamp(now)),
  ]);
  const recent = await db
    .prepare('SELECT COUNT(*) AS n FROM signin_attempts WHERE email = ? AND created_at > ?')
    .bind(email, minutesAgo(now, CODE_MINUTES))
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= PER_EMAIL) return { status: 'limited' };
  const hour = await db.prepare('SELECT COUNT(*) AS n FROM signin_attempts WHERE created_at > ?').bind(minutesAgo(now, 60)).first<{ n: number }>();
  if ((hour?.n ?? 0) >= (options.hourly ?? DEFAULT_HOURLY)) return { status: 'busy' };
  const code = newCode();
  const linkToken = randomToken(32);
  const browserToken = randomToken(32);
  await db
    .prepare('INSERT INTO signin_attempts (email, link_hash, browser_hash, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(email, await hashToken(linkToken), await hashToken(browserToken), await hashToken(`${browserToken}:${code}`), stamp(now), minutesFrom(now, CODE_MINUTES))
    .run();
  return { status: 'ok', code, linkToken, browserToken };
}

/** When the email couldn't be sent, make sure its code and link can never work. */
export async function cancelSignin(db: Database, browserToken: string, now = new Date()): Promise<void> {
  await db.prepare('UPDATE signin_attempts SET used_at = ? WHERE browser_hash = ?').bind(stamp(now), await hashToken(browserToken)).run();
}

/** The address a code was sent to, while that code can still be used in this browser. */
export async function pendingEmail(db: Database, browserToken: string, now = new Date()): Promise<string | null> {
  const row = await db
    .prepare('SELECT email FROM signin_attempts WHERE browser_hash = ? AND used_at IS NULL AND expires_at > ? AND tries < ?')
    .bind(await hashToken(browserToken), stamp(now), MAX_TRIES)
    .first<{ email: string }>();
  return row?.email ?? null;
}

export type CodeResult = { status: 'ok'; email: string } | { status: 'wrong'; left: number } | { status: 'expired' };

export async function checkCode(db: Database, browserToken: string, code: string, now = new Date()): Promise<CodeResult> {
  const browserHash = await hashToken(browserToken);
  // Count the try first, in one statement, so parallel guesses can't get extra tries.
  const counted = await db
    .prepare('UPDATE signin_attempts SET tries = tries + 1 WHERE browser_hash = ? AND used_at IS NULL AND expires_at > ? AND tries < ? RETURNING id, tries, code_hash')
    .bind(browserHash, stamp(now), MAX_TRIES)
    .first<{ id: number; tries: number; code_hash: string }>();
  if (!counted) return { status: 'expired' };
  if (!/^\d{6}$/.test(code) || (await hashToken(`${browserToken}:${code}`)) !== counted.code_hash) {
    const left = MAX_TRIES - counted.tries;
    return left > 0 ? { status: 'wrong', left } : { status: 'expired' };
  }
  const used = await db
    .prepare('UPDATE signin_attempts SET used_at = ? WHERE id = ? AND used_at IS NULL RETURNING email')
    .bind(stamp(now), counted.id)
    .first<{ email: string }>();
  return used ? { status: 'ok', email: used.email } : { status: 'expired' };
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

/** Use up an emailed link. Returns its address, or null if it was used, expired or made up. */
export async function useLink(db: Database, linkToken: string, now = new Date()): Promise<string | null> {
  if (!TOKEN.test(linkToken)) return null;
  const row = await db
    .prepare('UPDATE signin_attempts SET used_at = ? WHERE link_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING email')
    .bind(stamp(now), await hashToken(linkToken), stamp(now))
    .first<{ email: string }>();
  return row?.email ?? null;
}

/** Find or add the person with this address and start a session. Returns the cookie value. */
export async function createSession(db: Database, email: string, now = new Date()): Promise<string> {
  await db
    .prepare('INSERT INTO people (id, email, created_at) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
    .bind(`p_${randomToken(9)}`, email, stamp(now))
    .run();
  const person = await db.prepare('SELECT id FROM people WHERE email = ?').bind(email).first<{ id: string }>();
  const token = randomToken(32);
  await db
    .prepare('INSERT INTO sessions (id_hash, person_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await hashToken(token), person!.id, stamp(now), minutesFrom(now, SESSION_DAYS * 24 * 60))
    .run();
  return token;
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

/** The sign-in email. Plain text first; the HTML part says the same thing. */
export function signinEmail(pack: Pack, code: string, link: string): { subject: string; text: string; html: string } {
  const site = pack.community.shortName;
  const subject = `${code} is your ${site} sign-in code`;
  const text = [
    `Your sign-in code for ${site} is ${code}`,
    '',
    'Or open this link to sign in:',
    link,
    '',
    `The code and the link work once, for ${CODE_MINUTES} minutes.`,
    `If you didn't ask to sign in, you can ignore this email. Nobody from ${site} will ever ask you for this code.`,
  ].join('\n');
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#22221f">
<p>Your sign-in code for ${e(site)} is</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:6px;margin:8px 0 24px">${e(code)}</p>
<p>Or <a href="${e(link)}">sign in with this link</a>.</p>
<p>The code and the link work once, for ${CODE_MINUTES} minutes.</p>
<p style="color:#555">If you didn't ask to sign in, you can ignore this email. Nobody from ${e(site)} will ever ask you for this code.</p>
</body></html>`;
  return { subject, text, html };
}
