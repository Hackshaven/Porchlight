// Emails about neighbor cards and messages. Each says only that something is waiting and where to read
// it, so a message never leaves the site and nobody learns anyone's address. The log keeps no addresses.

import type { Database } from './db.ts';
import type { Mailer } from './signin.ts';
import { compose, DEFAULT_NOTICE_HOURLY, errorCode, type NoticeEnv } from './notices.ts';
import type { Pack } from './types.ts';
import { stamp } from './signin.ts';

export type NeighborMailKind = 'message' | 'note' | 'report';

export interface NeighborMail {
  mailer: Mailer;
  from: string;
  site: string;
  origin: string;
  hourly: number;
  /** Staff accounts that check reports and asked for emails. */
  checkers: () => Promise<string[]>;
}

/** Turned on by the same settings as sign-in, which already sends to these people. */
export function neighborMail(env: NoticeEnv, pack: Pack, origin: string, checkers: () => Promise<string[]>): NeighborMail | null {
  const from = env.NOTICE_FROM || env.EMAIL_FROM;
  if (!env.EMAIL || !from) return null;
  const hourly = Number(env.NOTICE_HOURLY_LIMIT);
  return { mailer: env.EMAIL, from, site: pack.community.shortName, origin, hourly: Number.isInteger(hourly) && hourly > 0 ? hourly : DEFAULT_NOTICE_HOURLY, checkers };
}

/** Sends one email to each address and logs each try. Never throws: an email must not undo what was saved. */
async function deliver(db: Database, m: NeighborMail, kind: NeighborMailKind, to: string[], mail: ReturnType<typeof compose>): Promise<void> {
  for (const address of to) {
    const now = new Date();
    let error: string | null = null;
    try {
      const since = stamp(new Date(now.getTime() - 3600_000));
      const sent = await db.prepare("SELECT COUNT(*) AS n FROM neighbor_mail WHERE at > ? AND (error IS NULL OR error <> 'hourly-limit')").bind(since).first<{ n: number }>();
      if ((sent?.n ?? 0) >= m.hourly) error = 'hourly-limit';
      else await m.mailer.send({ from: { email: m.from, name: m.site }, to: address, ...mail });
    } catch (err) {
      error = errorCode(err);
    }
    try {
      await db.prepare('INSERT INTO neighbor_mail (at, kind, ok, error) VALUES (?, ?, ?, ?)').bind(stamp(now), kind, error ? 0 : 1, error).run();
    } catch {
      // Only a count, for the hourly limit.
    }
    console.log(JSON.stringify({ event: 'neighbors', step: 'email', kind, ok: !error, ...(error ? { error } : {}) }));
  }
}

const addressOf = async (db: Database, person: string): Promise<string[]> => {
  const row = await db.prepare('SELECT email FROM people WHERE id = ?').bind(person).first<{ email: string }>();
  return row?.email ? [row.email] : [];
};

const NO_REPLIES = "Replies to this email aren't read.";

/** One email when someone writes, and no more until they've read it. */
export async function tellOfMessage(db: Database, m: NeighborMail, person: string, talk: number): Promise<void> {
  await deliver(db, m, 'message', await addressOf(db, person), compose(m, `A neighbor wrote to you on ${m.site}`, [
    `A neighbor wrote to you on ${m.site}. Who it is and what they said stay on the site.`,
    { link: `${m.origin}/neighbors/messages/${talk}`, label: 'Read it and write back (sign in first)' },
    `You won't get another email about this conversation until you've read it. To stop hearing from this neighbor, open the conversation and choose "Stop messages". ${NO_REPLIES}`,
  ]));
}

/** Something of theirs came down after someone checked a report. What and why are on the site. */
export async function tellOfNote(db: Database, m: NeighborMail, person: string): Promise<void> {
  await deliver(db, m, 'note', await addressOf(db, person), compose(m, `Something you shared on ${m.site} came down`, [
    `Someone checked a report about something you shared with neighbors on ${m.site}, and it came down.`,
    { link: `${m.origin}/neighbors`, label: 'See what it was and why (sign in first)' },
    `You can write something else in its place. ${NO_REPLIES}`,
  ]));
}

/** The first report to wait. More of them don't send more emails. */
export async function tellCheckers(db: Database, m: NeighborMail): Promise<void> {
  await deliver(db, m, 'report', await m.checkers(), compose(m, `A neighbor reported something on ${m.site}`, [
    `A neighbor reported something on ${m.site}, and it is waiting for you to look.`,
    { link: `${m.origin}/desk/neighbors`, label: 'Open "Cards to check"' },
    `You get these because your account checks reports from neighbors. You won't get another until this one is settled. ${NO_REPLIES}`,
  ]));
}
