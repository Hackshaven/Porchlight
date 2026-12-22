// Live calendar links: a secret address per person that Apple Calendar, Google Calendar or
// Outlook can follow, so the board calendar stays up to date there (docs/board.md). Calendar apps
// can't sign in, so the address itself is the key. Only its hash is stored.

import type { Database } from './db.ts';
import { base64url, hashToken } from './requests.ts';

export interface FeedRow {
  id: number;
  label: string;
  only_meetings: number;
  created_at: string;
  created_by: string;
  last_used_at: string | null;
  turned_off_at: string | null;
  turned_off_by: string | null;
}

export const FEED_LABEL_MAX = 60;
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const stamp = (now: Date) => now.toISOString().slice(0, 19) + 'Z';

/** The address of a link. Shown once, when the link is made. */
export const feedPath = (token: string) => `/feed/board/${token}.ics`;
export const FEED_PATH = /^\/feed\/board\/([A-Za-z0-9_-]{20,64})\.ics$/;

/** Makes a link and returns its secret, which nothing keeps. */
export async function createFeed(db: Database, label: string, onlyMeetings: boolean, actor: string, now = new Date()): Promise<{ id: number; token: string } | { problem: string }> {
  const name = label.trim().replace(/\s+/g, ' ');
  if (!name) return { problem: 'Say whose link this is, so it can be turned off later.' };
  if (name.length > FEED_LABEL_MAX) return { problem: `Keep the name to ${FEED_LABEL_MAX} characters.` };
  const token = base64url(crypto.getRandomValues(new Uint8Array(24)));
  const row = await db.prepare('INSERT INTO calendar_feeds (token_hash, label, only_meetings, created_at, created_by) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(await hashToken(token), name, onlyMeetings ? 1 : 0, stamp(now), actor).first<{ id: number }>();
  return { id: row!.id, token };
}

/** Links still working first, newest first, then those turned off. */
export async function listFeeds(db: Database): Promise<FeedRow[]> {
  const rows = await db.prepare(`SELECT id, label, only_meetings, created_at, created_by, last_used_at, turned_off_at, turned_off_by
      FROM calendar_feeds ORDER BY turned_off_at IS NOT NULL, id DESC`).all<FeedRow>();
  return rows.results;
}

export async function turnOffFeed(db: Database, id: number, actor: string, now = new Date()): Promise<void> {
  await db.prepare('UPDATE calendar_feeds SET turned_off_at = ?, turned_off_by = ? WHERE id = ? AND turned_off_at IS NULL').bind(stamp(now), actor, id).run();
}

/** The working link with this secret, noting that it was used (at most once an hour). */
export async function feedFor(db: Database, token: string, now = new Date()): Promise<FeedRow | null> {
  if (!TOKEN.test(token)) return null;
  const hash = await hashToken(token);
  const row = await db.prepare('SELECT id, label, only_meetings, created_at, created_by, last_used_at, turned_off_at, turned_off_by FROM calendar_feeds WHERE token_hash = ? AND turned_off_at IS NULL')
    .bind(hash).first<FeedRow>();
  if (!row) return null;
  const hourAgo = stamp(new Date(now.getTime() - 3_600_000));
  if (!row.last_used_at || row.last_used_at < hourAgo) {
    // The condition is repeated in the UPDATE, so two calendars checking at the same moment write once.
    await db.prepare('UPDATE calendar_feeds SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at < ?)')
      .bind(stamp(now), row.id, hourAgo).run();
  }
  return row;
}
