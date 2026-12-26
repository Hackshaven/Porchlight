// Neighbor cards, Lend a hand and the messages between neighbors: what is stored, who may see it, and
// what someone checking reports can do (docs/neighbors.md). Only people linked to a home get here
// (neighbor-routes.ts), and nothing in this file is offered to AI agents or to the staff's other pages.

import type { Database, Statement } from './db.ts';
import type { Pack } from './types.ts';
import { ENJOY, hasPhrase, MORE, OWN_MAX, sameWord, stops, capital } from './neighbor-words.ts';
import { QUILTS, QUILT_SETS } from './quilts.ts';
import { stamp } from './signin.ts';

/** The lines of a card that each have their own switch. */
export const LINES = ['ask', 'likes', 'pets', 'langs'] as const;
export type Line = (typeof LINES)[number];
/** What each line is called on a card. */
export const LINE_NAMES: Record<Line, string> = { ask: 'Ask me about', likes: 'Enjoys', pets: 'Pets', langs: 'Speaks' };

export const CARD_MAX = { name: 30, ask: 90, pets: 80, langs: 80 } as const;
export const POST_MAX = { title: 70, more: 300 } as const;
export const MESSAGE_MAX = 600;
/** How long a post can stay up, in days, with the word for it. */
export const SPANS = { 7: 'One week', 14: 'Two weeks', 30: 'A month' } as const;
/** Caps for one person, so one person can't fill the page or everyone's inbox. */
export const MOST = { posts: 5, messages: 60, talks: 10, reports: 10, hides: 5 } as const;
const YEAR = 365;
const KEEP_REPORTS = 90;

export const WHYS = ["It's unkind", "It's about another neighbor", "It's selling something", 'Something else'] as const;
export type Why = (typeof WHYS)[number];

export interface CardText {
  name: string;
  block: number;
  color: number;
  /** '', 'street:Orchard Lane' or 'type:townhome'. */
  place: string;
  ask: string;
  likes: string[];
  pets: string;
  langs: string;
  /** Lines their owner keeps to themselves. */
  off: Line[];
}

export interface Card extends CardText {
  id: number;
  person_id: string;
  shared_at: string | null;
  /** What someone checking reports took down, until its owner has read it. */
  note: string;
}

export const BLANK: CardText = { name: '', block: 0, color: 0, place: '', ask: '', likes: [], pets: '', langs: '', off: [] };

/** What one neighbor sees of another. A hidden line is blank here, so no page can show it by mistake. */
export interface Face {
  id: number;
  person: string;
  /** "A neighbor" when they gave no name, or while someone checks a report about the whole card. */
  name: string;
  block: number;
  color: number;
  where: string;
  ask: string;
  likes: string[];
  pets: string;
  langs: string;
  /** Whether the card itself is up for this viewer. Someone can post or write with their card hidden. */
  up: boolean;
  sharedAt: string;
}

const NOBODY = 'A neighbor';

interface CardRow extends Omit<Card, 'likes' | 'off'> {
  likes: string;
  off: string;
}

function list(json: string): string[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const toCard = (r: CardRow): Card => ({ ...r, likes: list(r.likes), off: list(r.off).filter((l): l is Line => LINES.includes(l as Line)) });

// ---- Where someone lives, without their house number

interface Lives {
  label: string;
  home_type: string;
}

/** The street in an address, as it's written there: "Orchard Lane" from "12 Orchard Lane, unit 2". */
const streetOf = (label: string): string =>
  (/^\s*\d+[a-z]?\s+([^,#]+)/i.exec(label)?.[1] ?? '').replace(/\b(?:unit|apt|apartment|suite)\b.*$/i, '').trim();

/** What someone can say about where they live, from the homes they're linked to. */
export function placesFor(pack: Pack, homes: Lives[]): Array<{ value: string; label: string }> {
  const all = new Map<string, string>();
  for (const h of homes) {
    const street = streetOf(h.label);
    if (street) all.set(`street:${street}`, street);
  }
  for (const h of homes) {
    const type = pack.community.homeTypes.find((t) => t.id === h.home_type);
    if (type) all.set(`type:${type.id}`, type.label);
  }
  return [...all].map(([value, label]) => ({ value, label }));
}

// ---- Who can see what

/** Everything one page needs about the neighbors who have a card, as one person may see it. */
export interface Circle {
  me: string;
  mine: Card | null;
  faces: Map<string, Face>;
  /** People I hid my card from. */
  hid: Set<string>;
  /** People who hid theirs from me. No page says so. */
  hidFromMe: Set<string>;
  /** People who can't share or write for now. */
  stopped: Set<string>;
  /** People still linked to a home, and in the trial while there is one. */
  linked: Set<string>;
  /** Parts of my own card that nobody sees until someone has looked: 'card', or a line and its text. */
  held: Array<{ field: Line | ''; text: string }>;
}

const LINKED = "m.verified_at IS NOT NULL AND m.role IN ('owner', 'resident')";

/**
 * A neighborhood has a few hundred cards at most, so each page reads them all and picks in code. During a trial
 * `testers` has the emails of the people in it, and anyone else counts as having no home: their card and posts
 * don't show, and nobody can write to them.
 */
export async function circle(db: Database, pack: Pack, me: string, testers: string[] | null = null): Promise<Circle> {
  const [cards, homes, held, blocks, stops] = await db.batch([
    db.prepare('SELECT * FROM neighbor_cards'),
    db.prepare(`SELECT m.person_id, p.email, h.label, h.home_type FROM memberships m JOIN homes h ON h.id = m.home_id JOIN people p ON p.id = m.person_id WHERE ${LINKED} ORDER BY h.label`),
    db.prepare("SELECT kind, ref, field, text FROM neighbor_reports WHERE settled_at IS NULL AND hides = 1 AND kind IN ('card', 'line')"),
    db.prepare('SELECT person_id, other_id FROM neighbor_blocks WHERE person_id = ? OR other_id = ?').bind(me, me),
    db.prepare('SELECT person_id FROM neighbor_stops'),
  ]);
  const living = new Map<string, Lives[]>();
  const all = homes.results as unknown as Array<Lives & { person_id: string; email: string }>;
  for (const h of testers ? all.filter((x) => testers.includes(x.email)) : all) living.set(h.person_id, [...(living.get(h.person_id) || []), h]);
  const waiting = held.results as unknown as Array<{ kind: 'card' | 'line'; ref: number; field: Line | ''; text: string }>;
  const both = blocks.results as unknown as Array<{ person_id: string; other_id: string }>;
  const c: Circle = {
    me,
    mine: null,
    faces: new Map(),
    hid: new Set(both.filter((b) => b.person_id === me).map((b) => b.other_id)),
    hidFromMe: new Set(both.filter((b) => b.other_id === me).map((b) => b.person_id)),
    stopped: new Set((stops.results as Array<{ person_id: string }>).map((s) => s.person_id)),
    linked: new Set(living.keys()),
    held: [],
  };
  for (const card of (cards.results as unknown as CardRow[]).map(toCard)) {
    const mine = card.person_id === me;
    const about = waiting.filter((w) => w.ref === card.id);
    if (mine) {
      c.mine = card;
      c.held = about.map((w) => ({ field: w.kind === 'card' ? '' : w.field, text: w.text }));
    }
    const heldCard = about.some((w) => w.kind === 'card');
    const shows = (line: Line, text: string) => !card.off.includes(line) && !about.some((w) => w.kind === 'line' && w.field === line && sameWord(w.text, text));
    const line = (l: Exclude<Line, 'likes'>) => (shows(l, card[l]) ? card[l] : '');
    const up = Boolean(card.shared_at) && c.linked.has(card.person_id) && !c.stopped.has(card.person_id) && !heldCard && !c.hidFromMe.has(card.person_id);
    c.faces.set(card.person_id, {
      id: card.id,
      person: card.person_id,
      name: (!heldCard || mine) && card.name ? card.name : NOBODY,
      block: card.block,
      color: card.color,
      // A place that isn't theirs any more, after a move, says nothing.
      where: (card.shared_at && placesFor(pack, living.get(card.person_id) || []).find((p) => p.value === card.place)?.label) || '',
      ask: line('ask'),
      likes: card.likes.filter((l) => shows('likes', l)),
      pets: line('pets'),
      langs: line('langs'),
      up,
      sharedAt: card.shared_at || '',
    });
  }
  return c;
}

/** Someone who has no card any more, for a report or a conversation that is still open. */
export const stranger = (person: string): Face => ({ id: 0, person, name: NOBODY, block: 0, color: 0, where: '', ask: '', likes: [], pets: '', langs: '', up: false, sharedAt: '' });
export const faceOf = (c: Circle, person: string): Face => c.faces.get(person) ?? stranger(person);
export const faceById = (c: Circle, id: number): Face | undefined => [...c.faces.values()].find((f) => f.id === id);

/** The cards this person can look through: their own first, then the newest. */
export function shownCards(c: Circle): Face[] {
  const up = [...c.faces.values()].filter((f) => f.up).sort((a, b) => (a.sharedAt < b.sharedAt ? 1 : a.sharedAt > b.sharedAt ? -1 : b.id - a.id));
  return [...up.filter((f) => f.person === c.me), ...up.filter((f) => f.person !== c.me)];
}

/** Whether I can write to someone: 'ok', 'hid' when I hid my card from them, or 'no', which never says why. */
export function mayWrite(c: Circle, other: string, closed = false): 'ok' | 'hid' | 'no' {
  if (c.hid.has(other)) return 'hid';
  return !closed && !c.stopped.has(c.me) && !c.stopped.has(other) && !c.hidFromMe.has(other) && c.linked.has(other) && c.faces.has(other) ? 'ok' : 'no';
}

// ---- Cards

/** What a card says that can't go up, by the box it's in. */
export function cardProblems(card: CardText, blocked: string[]): Partial<Record<'name' | Line, string>> {
  const found: Partial<Record<'name' | Line, string>> = {};
  for (const k of ['name', 'ask', 'pets', 'langs'] as const) {
    const why = card[k] && stops(card[k], blocked);
    if (why) found[k] = why;
  }
  // The words the app offers too: someone checking reports can turn any of them away.
  const word = card.likes.map((l) => stops(l, blocked)).find(Boolean);
  if (word) found.likes = word;
  return found;
}

export const anyWords = (card: CardText): boolean => Boolean(card.name || card.ask || card.pets || card.langs || card.likes.length);

/** Reads a card from its form. Anything the form didn't offer is left out. */
export function readCard(form: FormData | URLSearchParams, places: Array<{ value: string }>): CardText {
  const line = (k: string, max: number) => String(form.get(k) || '').slice(0, max * 4).replace(/\s+/g, ' ').trim().slice(0, max);
  const pick = (k: string, most: number) => {
    const n = Number(form.get(k));
    return Number.isInteger(n) && n >= 0 && n < most ? n : 0;
  };
  const likes: string[] = [];
  for (const raw of form.getAll('likes').slice(0, 60)) {
    const t = String(raw).slice(0, OWN_MAX * 4).replace(/\s+/g, ' ').trim().slice(0, OWN_MAX);
    if (t && !likes.some((l) => sameWord(l, t))) likes.push(ENJOY.concat(MORE).find((l) => sameWord(l, t)) ?? t);
  }
  const place = String(form.get('place') || '');
  return {
    name: line('name', CARD_MAX.name),
    block: pick('block', QUILTS.length),
    color: pick('color', QUILT_SETS),
    place: places.some((p) => p.value === place) ? place : '',
    ask: line('ask', CARD_MAX.ask),
    likes: [...ENJOY.filter((l) => likes.includes(l)), ...likes.filter((l) => !ENJOY.includes(l))],
    pets: line('pets', CARD_MAX.pets),
    langs: line('langs', CARD_MAX.langs),
    // A box that isn't ticked sends nothing, so the form says which lines it had switches for.
    off: LINES.filter((l) => form.has(`has_${l}`) && !form.has(`show_${l}`)),
  };
}

/** Saves someone's card. Sharing one that is already up keeps its place among the others. */
export async function saveCard(db: Database, person: string, t: CardText, share: boolean, now: Date): Promise<void> {
  const at = stamp(now);
  await db
    .prepare(
      `INSERT INTO neighbor_cards (person_id, name, block, color, place, ask, likes, pets, langs, off, shared_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (person_id) DO UPDATE SET name = excluded.name, block = excluded.block, color = excluded.color, place = excluded.place, ask = excluded.ask, likes = excluded.likes, pets = excluded.pets, langs = excluded.langs, off = excluded.off,
        shared_at = CASE WHEN excluded.shared_at IS NULL THEN NULL ELSE COALESCE(shared_at, excluded.shared_at) END, note = '', updated_at = excluded.updated_at`,
    )
    .bind(person, t.name, t.block, t.color, t.place, t.ask, JSON.stringify(t.likes), t.pets, t.langs, JSON.stringify(t.off), share ? at : null, at, at)
    .run();
}

/** Gives someone a hidden card with only a name, so they can post or write. Their other lines stay as they are. */
export async function saveName(db: Database, person: string, name: string, now: Date): Promise<void> {
  const at = stamp(now);
  await db
    .prepare('INSERT INTO neighbor_cards (person_id, name, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (person_id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at')
    .bind(person, name, at, at)
    .run();
}

export const hideCard = (db: Database, person: string, now: Date): Promise<unknown> =>
  db.prepare('UPDATE neighbor_cards SET shared_at = NULL, updated_at = ? WHERE person_id = ?').bind(stamp(now), person).run();

export const cardOf = async (db: Database, person: string): Promise<Card | null> => {
  const row = await db.prepare('SELECT * FROM neighbor_cards WHERE person_id = ?').bind(person).first<CardRow>();
  return row && toCard(row);
};

export const readNote = (db: Database, person: string): Promise<unknown> => db.prepare("UPDATE neighbor_cards SET note = '' WHERE person_id = ?").bind(person).run();

const theirs = "IN (SELECT id FROM neighbor_talks WHERE a_id = ? OR b_id = ?)";

/**
 * Takes away everything someone put here: the card, posts, conversations and settled reports. An open
 * report keeps its copy of the words until someone has looked, or deleting a card would be a way out.
 */
export async function removeCard(db: Database, person: string): Promise<void> {
  await db.batch([
    db.prepare(`DELETE FROM neighbor_messages WHERE talk_id ${theirs}`).bind(person, person),
    db.prepare('DELETE FROM neighbor_talks WHERE a_id = ? OR b_id = ?').bind(person, person),
    db.prepare('DELETE FROM neighbor_posts WHERE person_id = ?').bind(person),
    db.prepare('DELETE FROM neighbor_reports WHERE person_id = ? AND settled_at IS NOT NULL').bind(person),
    db.prepare('DELETE FROM neighbor_cards WHERE person_id = ?').bind(person),
  ]);
}

export async function hideFrom(db: Database, me: string, other: string, hide: boolean, now: Date): Promise<void> {
  if (hide) await db.prepare('INSERT OR IGNORE INTO neighbor_blocks (person_id, other_id, at) VALUES (?, ?, ?)').bind(me, other, stamp(now)).run();
  else await db.prepare('DELETE FROM neighbor_blocks WHERE person_id = ? AND other_id = ?').bind(me, other).run();
}

// ---- Lend a hand

export type PostKind = 'ask' | 'offer';

export interface PostText {
  kind: PostKind;
  title: string;
  more: string;
}

export interface Post extends PostText {
  id: number;
  person_id: string;
  until: string;
  created_at: string;
}

/** The posts this person can see today, newest first. */
export async function postsFor(db: Database, c: Circle, day: string): Promise<Post[]> {
  const { results } = await db
    .prepare("SELECT * FROM neighbor_posts p WHERE until >= ? AND NOT EXISTS (SELECT 1 FROM neighbor_reports r WHERE r.kind = 'post' AND r.ref = p.id AND r.settled_at IS NULL AND r.hides = 1 AND p.person_id <> ?) ORDER BY id DESC")
    .bind(day, c.me)
    .all<Post>();
  return results.filter((p) => p.person_id === c.me || (c.linked.has(p.person_id) && !c.stopped.has(p.person_id) && !c.hidFromMe.has(p.person_id) && c.faces.has(p.person_id)));
}

/** Puts a post up, unless this person has as many up as one person can. Counted as it's saved, so two at once can't slip past. */
export async function addPost(db: Database, me: string, p: PostText, until: string, day: string, now: Date): Promise<boolean> {
  const { results } = await db
    .prepare(
      `INSERT INTO neighbor_posts (person_id, kind, title, more, until, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
      WHERE (SELECT COUNT(*) FROM neighbor_posts WHERE person_id = ?1 AND until >= ?7) < ${MOST.posts} RETURNING id`,
    )
    .bind(me, p.kind, p.title, p.more, until, stamp(now), day)
    .all();
  return results.length > 0;
}

export const takeDownPost = (db: Database, me: string, id: number): Promise<unknown> => db.prepare('DELETE FROM neighbor_posts WHERE id = ? AND person_id = ?').bind(id, me).run();

// ---- Messages

export interface Talk {
  id: number;
  a_id: string;
  b_id: string;
  a_seen: number;
  b_seen: number;
  last_at: string;
  closed_at: string | null;
}

export interface Message {
  id: number;
  from_id: string;
  about: string;
  body: string;
  at: string;
}

export const otherOf = (t: Pick<Talk, 'a_id' | 'b_id'>, me: string): string => (t.a_id === me ? t.b_id : t.a_id);

export interface TalkLine extends Talk {
  last: string;
  unread: number;
}

const UNREAD = "(SELECT COUNT(*) FROM neighbor_messages m WHERE m.talk_id = t.id AND m.from_id <> ?1 AND m.id > CASE WHEN t.a_id = ?1 THEN t.a_seen ELSE t.b_seen END)";

export async function talksFor(db: Database, me: string): Promise<TalkLine[]> {
  return (
    await db
      .prepare(`SELECT t.*, (SELECT body FROM neighbor_messages m WHERE m.talk_id = t.id ORDER BY m.id DESC LIMIT 1) AS last, ${UNREAD} AS unread FROM neighbor_talks t WHERE t.a_id = ?1 OR t.b_id = ?1 ORDER BY t.last_at DESC, t.id DESC`)
      .bind(me)
      .all<TalkLine>()
  ).results;
}

/** How many messages someone hasn't opened yet. */
export async function unreadFor(db: Database, me: string): Promise<number> {
  return (await db.prepare(`SELECT COALESCE(SUM(${UNREAD}), 0) AS n FROM neighbor_talks t WHERE t.a_id = ?1 OR t.b_id = ?1`).bind(me).first<{ n: number }>())?.n ?? 0;
}

/** How many messages one page of a conversation has. */
export const TALK_PAGE = 200;

/** One of this person's conversations, or none: its newest messages, or the ones before a message. `earlier` is whether there are more. */
export async function talkFor(db: Database, me: string, id: number, before = 0): Promise<{ talk: Talk; messages: Message[]; earlier: boolean } | null> {
  const talk = await db.prepare('SELECT * FROM neighbor_talks WHERE id = ? AND (a_id = ? OR b_id = ?)').bind(id, me, me).first<Talk>();
  if (!talk) return null;
  const { results } = await db
    .prepare('SELECT id, from_id, about, body, at FROM neighbor_messages WHERE talk_id = ?1 AND (?2 = 0 OR id < ?2) ORDER BY id DESC LIMIT ?3')
    .bind(id, before, TALK_PAGE + 1)
    .all<Message>();
  return { talk, messages: results.slice(0, TALK_PAGE).reverse(), earlier: results.length > TALK_PAGE };
}

const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

export async function talkBetween(db: Database, me: string, other: string): Promise<Talk | null> {
  return db.prepare('SELECT * FROM neighbor_talks WHERE a_id = ? AND b_id = ?').bind(...pair(me, other)).first<Talk>();
}

export async function sawTalk(db: Database, me: string, talk: Talk, last: number): Promise<void> {
  const seen = talk.a_id === me ? 'a_seen' : 'b_seen';
  if (last > talk[seen]) await db.prepare(`UPDATE neighbor_talks SET ${seen} = MAX(${seen}, ?) WHERE id = ?`).bind(last, talk.id).run();
}

/**
 * Sends one message, or answers null when this person has written as much as one person can in a day.
 * `tell` is whether the other person had read everything, and so gets an email about it.
 */
export async function writeTo(db: Database, me: string, other: string, about: string, body: string, now: Date): Promise<{ talk: number; tell: boolean } | null> {
  const at = stamp(now);
  const since = stamp(new Date(now.getTime() - 86_400_000));
  const [a, b] = pair(me, other);
  const seen = a === me ? 'b_seen' : 'a_seen';
  // Counted as it's saved, so two at once can't slip past.
  const room = `(SELECT COUNT(*) FROM neighbor_messages WHERE from_id = ?3 AND at > ?4) < ${MOST.messages}`;
  const [, waiting, sent] = await db.batch<{ n: number }>([
    db
      .prepare(
        `INSERT OR IGNORE INTO neighbor_talks (a_id, b_id, started_by, created_at, last_at) SELECT ?1, ?2, ?3, ?5, ?5
        WHERE ${room} AND (SELECT COUNT(*) FROM neighbor_talks WHERE started_by = ?3 AND created_at > ?4) < ${MOST.talks}`,
      )
      .bind(a, b, me, since, at),
    db.prepare(`SELECT COUNT(*) AS n FROM neighbor_messages m JOIN neighbor_talks t ON t.id = m.talk_id WHERE t.a_id = ? AND t.b_id = ? AND m.from_id = ? AND m.id > t.${seen}`).bind(a, b, me),
    db.prepare(`INSERT INTO neighbor_messages (talk_id, from_id, about, body, at) SELECT id, ?3, ?5, ?6, ?7 FROM neighbor_talks WHERE a_id = ?1 AND b_id = ?2 AND ${room} RETURNING talk_id AS n`).bind(a, b, me, since, about, body, at),
    db.prepare('UPDATE neighbor_talks SET last_at = COALESCE((SELECT MAX(at) FROM neighbor_messages WHERE talk_id = neighbor_talks.id), last_at) WHERE a_id = ? AND b_id = ?').bind(a, b),
  ]);
  const talk = sent.results[0]?.n;
  return talk ? { talk, tell: !waiting.results[0]?.n } : null;
}

// ---- Reports

export type ReportKind = 'card' | 'line' | 'post' | 'talk';

export interface NewReport {
  kind: ReportKind;
  ref: number;
  field: Line | '';
  text: string;
  why: Why;
  /** Whose words they are. */
  about: Face;
}

/** The parts of a card someone can report. Each carries its words, so a report never lands on what took their place. */
export function reportable(f: Face): Array<{ value: string; field: Line | ''; text: string; label: string }> {
  return [
    { value: 'card', field: '' as const, text: cardAsText(f), label: 'The whole card' },
    ...(f.ask ? [{ value: `ask:${f.ask}`, field: 'ask' as const, text: f.ask, label: LINE_NAMES.ask }] : []),
    ...f.likes.map((l) => ({ value: `likes:${l}`, field: 'likes' as const, text: l, label: capital(l) })),
    ...(f.pets ? [{ value: `pets:${f.pets}`, field: 'pets' as const, text: f.pets, label: LINE_NAMES.pets }] : []),
    ...(f.langs ? [{ value: `langs:${f.langs}`, field: 'langs' as const, text: f.langs, label: LINE_NAMES.langs }] : []),
  ];
}

const cardAsText = (f: Face): string =>
  [f.name, f.ask && `${LINE_NAMES.ask}: ${f.ask}`, f.likes.length && `${LINE_NAMES.likes}: ${f.likes.join(', ')}`, f.pets && `${LINE_NAMES.pets}: ${f.pets}`, f.langs && `${LINE_NAMES.langs}: ${f.langs}`].filter(Boolean).join('\n');

/** How much of a conversation a report keeps, newest first in the count and oldest first on the page. */
const TALK_KEPT = 30;
export interface Said {
  who: string;
  at: string;
  text: string;
}
export const talkAsText = (c: Circle, messages: Message[]): string =>
  JSON.stringify(messages.slice(-TALK_KEPT).map((m): Said => ({ who: faceOf(c, m.from_id).name, at: m.at, text: m.body })));
export function saidIn(text: string): Said[] {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? (v as Said[]) : [];
  } catch {
    return [];
  }
}

/**
 * Takes a report and, from the first one, hides the thing until someone has looked. It doesn't hide what
 * was looked at before and put back, or anything past one person's first few reports in a day.
 */
export async function report(db: Database, me: string, r: NewReport, now: Date): Promise<{ took: boolean; hidden: boolean; first: boolean }> {
  const since = stamp(new Date(now.getTime() - 86_400_000));
  const same = 'kind = ?1 AND ref = ?2 AND field = ?3 AND text = ?4';
  const waiting = `${same} AND by_person = ?5 AND settled_at IS NULL`;
  const it = [r.kind, r.ref, r.field, r.text, me] as const;
  // Counted as it's saved, so several at once can't slip past what one person can report or hide.
  const today = '(SELECT COUNT(*) FROM neighbor_reports WHERE by_person = ?5 AND at > ?6)';
  // A conversation stays as it is: hiding it would tell the other person who reported it.
  const hides = `?1 <> 'talk' AND ${today} < ${MOST.hides} AND NOT EXISTS (SELECT 1 FROM neighbor_reports WHERE ${same} AND outcome = 'back')`;
  const [open, , took] = await db.batch<{ n: number }>([
    db.prepare('SELECT COUNT(*) AS n FROM neighbor_reports WHERE settled_at IS NULL'),
    db
      .prepare(
        `INSERT INTO neighbor_reports (kind, ref, field, text, by_person, why, person_id, name, at, hides) SELECT ?1, ?2, ?3, ?4, ?5, ?7, ?8, ?9, ?10, ${hides}
        WHERE ${today} < ${MOST.reports} AND NOT EXISTS (SELECT 1 FROM neighbor_reports WHERE ${waiting})`,
      )
      .bind(...it, since, r.why, r.about.person, r.about.name, stamp(now)),
    db.prepare(`SELECT hides AS n FROM neighbor_reports WHERE ${waiting}`).bind(...it),
  ]);
  const mine = took.results[0];
  return { took: Boolean(mine), hidden: Boolean(mine?.n), first: Boolean(mine) && !open.results[0]?.n };
}

// ---- For whoever checks reports

export interface Case {
  /** The first of the reports about this. Settling it settles them all. */
  id: number;
  reports: number[];
  kind: ReportKind;
  ref: number;
  field: Line | '';
  text: string;
  /** Whose words were reported. In a conversation it can be both people, each by the other. */
  about: Array<{ person: string; name: string }>;
  at: string;
  /** What each neighbor said was wrong. */
  whys: string[];
  hidden: boolean;
}

interface ReportRow extends Omit<Case, 'whys' | 'hidden' | 'reports' | 'about'> {
  person_id: string;
  name: string;
  why: string;
  hides: number;
}

const OPEN = 'SELECT id, kind, ref, field, text, why, person_id, name, hides, at FROM neighbor_reports WHERE settled_at IS NULL ORDER BY id';

/** What is waiting to be looked at, oldest first. Reports about the same words are one case. */
export async function openCases(db: Database): Promise<Case[]> {
  const cases = new Map<string, Case>();
  for (const r of (await db.prepare(OPEN).all<ReportRow>()).results) {
    // A conversation grows between two reports about it.
    const key = JSON.stringify([r.kind, r.ref, r.field, r.kind === 'talk' ? '' : r.text.toLowerCase()]);
    const was = cases.get(key);
    if (was) {
      was.reports.push(r.id);
      was.whys.push(r.why);
      if (!was.about.some((p) => p.person === r.person_id)) was.about.push({ person: r.person_id, name: r.name });
      was.hidden ||= r.hides === 1;
      if (r.kind === 'talk') was.text = r.text;
    } else cases.set(key, { id: r.id, reports: [r.id], kind: r.kind, ref: r.ref, field: r.field, text: r.text, about: [{ person: r.person_id, name: r.name }], at: r.at, whys: [r.why], hidden: r.hides === 1 });
  }
  return [...cases.values()];
}

/** How many things wait to be looked at, for the staff menu. */
export const casesWaiting = async (db: Database): Promise<number> => (await openCases(db)).length;

/** A condition for a statement that should run only if this decision was the one that settled the reports. */
interface If {
  sql: string;
  values: unknown[];
}
const ALWAYS: If = { sql: '1 = 1', values: [] };

const audit = (db: Database, by: { actor: string; at: string }, action: string, target: string, only = ALWAYS): Statement =>
  db.prepare(`INSERT INTO audit_log (at, actor, action, target) SELECT ?, ?, ?, ? WHERE ${only.sql}`).bind(by.at, by.actor, `neighbors:${action}`, target, ...only.values);

/** What their owner reads about something that came down. It says what and why, and never who reported it. */
function noteFor(c: Case): string {
  const why = [...new Set(c.whys)].filter((w) => w !== 'Something else').map((w) => `“${w}.”`).join(' and ');
  const said = why ? ` A neighbor said: ${why}` : '';
  if (c.kind === 'card') return `Your card came down after someone checked a report about it.${said} Change what it says, add your name again, and you can share it.`;
  if (c.kind === 'line') return `“${capital(c.text)}” came off your card after someone checked a report about it.${said} You can write something else.`;
  return `Your post “${c.text.split('\n')[0]}” came down after someone checked a report about it.${said} You can post something else.`;
}

/** Adds to what someone will read, since two things can come down before they look. */
const leaveNote = (db: Database, person: string, note: string, only = ALWAYS): Statement =>
  db.prepare(`UPDATE neighbor_cards SET note = CASE WHEN note = '' THEN ?1 WHEN instr(note, ?1) THEN note ELSE note || char(10) || ?1 END WHERE person_id = ?2 AND ${only.sql}`).bind(note, person, ...only.values);

/**
 * Takes a word off one card, or, when it isn't allowed any more, off every card with it anywhere in a
 * line, as `stops` would. Each owner gets a note.
 */
async function takeWordOff(db: Database, word: string, card: string | null, note: string, only = ALWAYS): Promise<{ work: Statement[]; people: string[] }> {
  const { results } = await db.prepare("SELECT * FROM neighbor_cards WHERE likes <> '[]'").all<CardRow>();
  const cards = results
    .map(toCard)
    .filter((c) => !card || c.person_id === card)
    .map((c) => ({ ...c, gone: c.likes.filter((l) => sameWord(l, word) || (!card && hasPhrase(l, [word]))) }))
    .filter((c) => c.gone.length);
  return {
    people: cards.map((c) => c.person_id),
    work: cards.flatMap((c) => [
      // Taken out of what the card has by then, so nothing else that changed in between comes back.
      db
        .prepare(`UPDATE neighbor_cards SET likes = (SELECT json_group_array(value) FROM (SELECT value FROM json_each(neighbor_cards.likes) WHERE value NOT IN (SELECT value FROM json_each(?)) ORDER BY key)) WHERE id = ? AND ${only.sql}`)
        .bind(JSON.stringify(c.gone), c.id, ...only.values),
      leaveNote(db, c.person_id, note, only),
    ]),
  };
}

export type Verdict = 'off' | 'ban' | 'back';

/**
 * Settles a case: takes the words down, takes them down for good ('ban', for a word on "Things you
 * enjoy"), or puts them back. Answers with whoever should hear that something of theirs came down, or
 * null when someone else settled it first, and then nothing else happens either.
 */
export async function settle(db: Database, c: Case, verdict: Verdict, by: { actor: string; at: string }): Promise<string[] | null> {
  const outcome = verdict === 'back' ? 'back' : 'off';
  const only: If = { sql: 'EXISTS (SELECT 1 FROM neighbor_reports WHERE id = ? AND settled_at = ? AND settled_by = ? AND outcome = ?)', values: [c.id, by.at, by.actor, outcome] };
  const [{ person }] = c.about;
  const work: Statement[] = [];
  let tell: string[] = [];
  if (verdict !== 'back') {
    if (c.kind === 'line' && c.field === 'likes') {
      const off = await takeWordOff(db, c.text, verdict === 'ban' ? null : person, noteFor(c), only);
      work.push(...off.work);
      tell = off.people;
      if (verdict === 'ban') work.push(wordState(db, c.text, 'blocked', by, only));
    } else if (c.kind === 'talk') {
      // No note: only two people are in it, so it would say who reported it.
      work.push(db.prepare(`UPDATE neighbor_talks SET closed_at = ? WHERE id = ? AND ${only.sql}`).bind(by.at, c.ref, ...only.values));
    } else {
      if (c.kind === 'card') work.push(db.prepare(`UPDATE neighbor_cards SET shared_at = NULL, name = '' WHERE id = ? AND ${only.sql}`).bind(c.ref, ...only.values));
      if (c.kind === 'post') work.push(db.prepare(`DELETE FROM neighbor_posts WHERE id = ? AND ${only.sql}`).bind(c.ref, ...only.values));
      if (c.kind === 'line' && LINES.includes(c.field as Line)) {
        // The line may say something else by now, and that stays. The same words in other capitals don't.
        const now = (await db.prepare(`SELECT ${c.field} AS text FROM neighbor_cards WHERE id = ?`).bind(c.ref).first<{ text: string }>())?.text ?? '';
        if (sameWord(now, c.text)) work.push(db.prepare(`UPDATE neighbor_cards SET ${c.field} = '' WHERE id = ? AND ${c.field} = ? AND ${only.sql}`).bind(c.ref, now, ...only.values));
      }
      work.push(leaveNote(db, person, noteFor(c), only));
      tell = [person];
    }
  }
  const [settled] = await db.batch<{ id: number }>([
    db
      .prepare('UPDATE neighbor_reports SET settled_at = ?, settled_by = ?, outcome = ? WHERE settled_at IS NULL AND id IN (SELECT value FROM json_each(?)) RETURNING id')
      .bind(by.at, by.actor, outcome, JSON.stringify(c.reports)),
    ...work,
    audit(db, by, verdict, `report ${c.id}`, only),
  ]);
  return settled.results.length ? tell : null;
}

export interface Stop {
  person_id: string;
  name: string;
  at: string;
}

export const stoppedPeople = async (db: Database): Promise<Stop[]> => (await db.prepare('SELECT person_id, name, at FROM neighbor_stops ORDER BY at DESC').all<Stop>()).results;

/** Stops someone from sharing, posting and writing, or lets them again. */
export async function stopPerson(db: Database, who: { person: string; name: string }, stop: boolean, by: { actor: string; at: string }): Promise<void> {
  await db.batch([
    stop
      ? db.prepare('INSERT OR IGNORE INTO neighbor_stops (person_id, name, at, by) VALUES (?, ?, ?, ?)').bind(who.person, who.name, by.at, by.actor)
      : db.prepare('DELETE FROM neighbor_stops WHERE person_id = ?').bind(who.person),
    audit(db, by, stop ? 'stop' : 'let-back', who.person),
  ]);
}

// ---- Words people added to "Things you enjoy"

export type WordState = 'listed' | 'left' | 'blocked';

export interface Words {
  listed: string[];
  left: string[];
  blocked: string[];
}

export async function words(db: Database): Promise<Words> {
  const { results } = await db.prepare('SELECT word, state FROM neighbor_words ORDER BY word').all<{ word: string; state: WordState }>();
  const of = (s: WordState) => results.filter((r) => r.state === s).map((r) => r.word);
  return { listed: of('listed'), left: of('left'), blocked: of('blocked') };
}

const wordState = (db: Database, word: string, state: WordState, by: { actor: string; at: string }, only = ALWAYS): Statement =>
  db.prepare(`INSERT INTO neighbor_words (word, state, at, by) SELECT ?, ?, ?, ? WHERE ${only.sql} ON CONFLICT (word) DO UPDATE SET state = excluded.state, at = excluded.at, by = excluded.by`).bind(word, state, by.at, by.actor, ...only.values);

/** Decides about a word, or forgets what was decided (null). One that isn't allowed comes off every card. */
export async function decideWord(db: Database, word: string, state: WordState | null, by: { actor: string; at: string }): Promise<string[]> {
  const off = state === 'blocked' ? await takeWordOff(db, word, null, `“${capital(word)}” came off your card. Whoever checks the cards doesn't allow it here. You can write something else.`) : { work: [], people: [] };
  // The audit log keeps the word's number and not the word, which its writer can take back.
  const log = db.prepare("INSERT INTO audit_log (at, actor, action, target) SELECT ?, ?, ?, 'word ' || id FROM neighbor_words WHERE word = ?").bind(by.at, by.actor, `neighbors:${state ? `word-${state}` : 'word-allowed'}`, word);
  await db.batch([...off.work, ...(state ? [wordState(db, word, state, by), log] : [log, db.prepare('DELETE FROM neighbor_words WHERE word = ?').bind(word)])]);
  return off.people;
}

/** What the app offers someone who types their own word, with how many cards say it. */
export function suggestions(c: Circle, w: Words): Array<{ word: string; cards: number }> {
  const all = ENJOY.concat(MORE, w.listed).filter((l) => !stops(l, w.blocked));
  const cards = shownCards(c);
  return all.map((word) => ({ word, cards: cards.filter((f) => f.likes.some((l) => sameWord(l, word))).length }));
}

/** Words on cards that nobody has decided about, with how many cards have each and one name. */
export function newWords(c: Circle, w: Words): Array<{ word: string; names: string[] }> {
  const known = [...ENJOY, ...MORE, ...w.listed, ...w.left, ...w.blocked].map((x) => x.toLowerCase());
  const found = new Map<string, { word: string; names: string[] }>();
  for (const f of shownCards(c)) {
    for (const l of f.likes) {
      const key = l.toLowerCase();
      if (known.includes(key)) continue;
      const was = found.get(key);
      if (was) was.names.push(f.name);
      else found.set(key, { word: l, names: [f.name] });
    }
  }
  return [...found.values()].sort((a, b) => a.word.localeCompare(b.word));
}

// ---- Clearing out

/**
 * Takes away what is over: posts past their last day, conversations nobody has written in for a year,
 * settled reports, and the cards of people who no longer have a home here. The app has no daily job, so
 * this runs when someone saves something.
 */
export async function tidy(db: Database, day: string, now: Date): Promise<void> {
  const ago = (days: number) => stamp(new Date(now.getTime() - days * 86_400_000));
  await db.batch([
    db.prepare('DELETE FROM neighbor_posts WHERE until < ?').bind(day),
    db.prepare('DELETE FROM neighbor_messages WHERE talk_id IN (SELECT id FROM neighbor_talks WHERE last_at < ?)').bind(ago(YEAR)),
    db.prepare('DELETE FROM neighbor_talks WHERE last_at < ?').bind(ago(YEAR)),
    db.prepare('DELETE FROM neighbor_reports WHERE settled_at < ?').bind(ago(KEEP_REPORTS)),
    db.prepare('DELETE FROM neighbor_mail WHERE at < ?').bind(ago(KEEP_REPORTS)),
  ]);
  // Counted from the first time someone is seen without a home here, not from their last change to the card.
  const home = `EXISTS (SELECT 1 FROM memberships m WHERE m.person_id = neighbor_cards.person_id AND ${LINKED})`;
  const [, , { results }] = await db.batch<{ person_id: string }>([
    db.prepare(`UPDATE neighbor_cards SET unlinked_at = NULL WHERE unlinked_at IS NOT NULL AND ${home}`),
    db.prepare(`UPDATE neighbor_cards SET unlinked_at = ? WHERE unlinked_at IS NULL AND NOT ${home}`).bind(stamp(now)),
    db.prepare('SELECT person_id FROM neighbor_cards WHERE unlinked_at < ? LIMIT 5').bind(ago(YEAR)),
  ]);
  for (const r of results) await removeCard(db, r.person_id);
}
