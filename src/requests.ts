// Requests: what owners and residents send, and what staff do with them.
// Request numbers start with a letter for the kind. Never use O or I, which read as 0 and 1.
// Everything here reads and writes the records database; nothing here renders HTML.

import type { Database, Statement } from './db.ts';
import type { LawClock, Pack } from './types.ts';
import { dayOf, dueDate, isDay, showDate, today } from './clocks.ts';
import { gapIn } from './gaps.ts';

export const KINDS = {
  maintenance: { prefix: 'M', label: 'Something needs fixing' },
  architectural: { prefix: 'A', label: 'An exterior change (architectural request)' },
  records: { prefix: 'D', label: 'A records or documents request' },
  question: { prefix: 'Q', label: 'A question' },
  concern: { prefix: 'C', label: 'A concern about a neighbor or a rule' },
  other: { prefix: 'X', label: 'Something else' },
} as const;
export type Kind = keyof typeof KINDS;

export const STATUSES = {
  new: 'Received',
  reviewing: 'Being reviewed',
  waiting: 'Waiting on you',
  scheduled: 'Work scheduled',
  decided: 'Decision made',
  closed: 'Closed',
} as const;
export type Status = keyof typeof STATUSES;

export const URGENCIES = { routine: 'Routine', soon: 'Soon, within a few days', urgent: 'Urgent, but not an emergency' } as const;
export type Urgency = keyof typeof URGENCIES;

export interface RequestRow {
  id: string;
  kind: Kind;
  /** The signed-in person who sent it or added it to their page. */
  opened_by: string | null;
  home_id: string | null;
  where_text: string | null;
  part_id: string | null;
  title: string;
  body: string;
  urgency: Urgency;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  /** Who kept it to the board: the person who sent it, or the board. Null when everyone on staff sees it. */
  board_only: 'sender' | 'board' | null;
  /** When someone on staff marked it as spam. It's closed until someone takes that back. Null for every other request. */
  spam_at: string | null;
  /** When it came in on one of the pack's forms: each question with its answer, as JSON (forms.ts). */
  answers?: string | null;
  /** The form behind those answers: the pack's id for it, or GENERAL_FORM (forms.ts). */
  form_id?: string | null;
}

export interface EventRow {
  id: number;
  at: string;
  actor: string;
  kind: 'opened' | 'message' | 'reply' | 'note' | 'status' | 'clock';
  public: number;
  detail: string | null;
}

export interface ClockRow {
  id: number;
  rule_id: string;
  label: string;
  citation: string | null;
  started_on: string;
  due_on: string;
  stopped_on: string | null;
}

export interface NewRequest {
  kind: Kind;
  title: string;
  body: string;
  where?: string;
  partId?: string;
  urgency: Urgency;
  name?: string;
  email?: string;
  phone?: string;
  /** The sender chose that only the board sees it. */
  boardOnly?: boolean;
  /** The signed-in person who sent it, so it shows on their "Your home" page. */
  openedBy?: string;
  /** Their home, when they're linked to exactly one. */
  homeId?: string;
  /** The form it came in on, with the answers as JSON (forms.ts). From the general form, only a marked spot is kept here. */
  form?: { id: string; answers: string };
  /** Where they marked it on a form's photo. It goes on the board's map. */
  spot?: { lon: number; lat: number };
}

/** Said when the form offered "Only the board" and that isn't true any more. */
export const CANT_KEEP = "This site can't keep a request to only the board right now. If you send it again, the board and the manager will both see it.";

const LIMITS = { title: 140, body: 5000, where: 200, name: 120, email: 200, phone: 40 };

/**
 * Checks a submitted form and returns the clean request, or a list of problems to show the person.
 * `offerBoardOnly`: the form asked who should see the request.
 */
export function parseRequestForm(form: FormData, pack: Pack, offerBoardOnly = false): { request?: NewRequest; problems: string[] } {
  const get = (k: string) => String(form.get(k) ?? '').trim();
  const problems: string[] = [];
  const kind = get('kind') as Kind;
  if (!(kind in KINDS)) problems.push('Choose what the request is about.');
  const title = get('title');
  if (!title) problems.push('Give the request a short title.');
  const body = get('body');
  if (!body) problems.push('Describe what you need.');
  const urgency = (get('urgency') || 'routine') as Urgency;
  if (!(urgency in URGENCIES)) problems.push('Choose how soon it needs attention.');
  if (offerBoardOnly && !['', 'all', 'board'].includes(get('to'))) problems.push('Choose who should see the request.');
  // The choice was there when they opened the form and isn't true any more. Never share it without asking.
  if (!offerBoardOnly && get('to') === 'board') problems.push(CANT_KEEP);
  const email = get('email');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('Check the email address.');
  const partId = get('part');
  const parts = pack.maintenance?.parts || [];
  if (partId && !parts.some((p) => p.id === partId)) problems.push('Choose a part of the house from the list.');
  for (const [k, max] of Object.entries(LIMITS)) {
    if (get(k).length > max) problems.push(`Keep the ${k === 'body' ? 'description' : k} under ${max} characters.`);
  }
  if (problems.length) return { problems };
  return {
    problems,
    request: {
      kind,
      title,
      body,
      urgency,
      where: get('where') || undefined,
      partId: partId || undefined,
      name: get('name') || undefined,
      email: email || undefined,
      phone: get('phone') || undefined,
      boardOnly: (offerBoardOnly && get('to') === 'board') || undefined,
    },
  };
}

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timeZoneOf(pack: Pack): string {
  return pack.community.timeZone || 'UTC';
}

/** When a records request that came in at `at` has to be answered, by the law pack's clock. Null without one. */
export function recordsDue(pack: Pack, at: string): { rule: LawClock; start: string; due: string } | null {
  const rule = pack.law?.clocks.find((c) => c.id === 'records-request');
  if (!rule) return null;
  const start = dayOf(timeZoneOf(pack), at);
  return { rule, start, due: dueDate(start, rule.days, rule.dayKind) };
}

/** Saves a new request and starts any clock that runs from receipt. Returns its id and the secret tracking token. */
/** Saves a new request. Null, with nothing saved, when `only` was given and doesn't hold as it's saved. */
export async function createRequest(db: Database, pack: Pack, r: NewRequest, only?: Pick<Condition, 'sql' | 'values'>, now = new Date()): Promise<{ id: string; token: string } | null> {
  const prefix = KINDS[r.kind].prefix;
  const counter = await db
    .prepare('INSERT INTO counters (prefix, value) VALUES (?, 1) ON CONFLICT(prefix) DO UPDATE SET value = value + 1 RETURNING value')
    .bind(prefix)
    .first<{ value: number }>();
  const id = `${prefix}-${String(counter!.value).padStart(4, '0')}`;
  const token = base64url(crypto.getRandomValues(new Uint8Array(24)));
  const at = now.toISOString().slice(0, 19) + 'Z';
  const statements = [
    db
      .prepare(
        `INSERT INTO requests (id, kind, tracking_hash, home_id, opened_by, where_text, part_id, title, body, urgency, contact_name, contact_email, contact_phone, board_only, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${only?.sql ?? '1'} RETURNING id`,
      )
      .bind(id, r.kind, await hashToken(token), r.homeId ?? null, r.openedBy ?? null, r.where ?? null, r.partId ?? null, r.title, r.body, r.urgency, r.name ?? null, r.email ?? null, r.phone ?? null, r.boardOnly ? 'sender' : null, at, at, ...(only?.values ?? [])),
    db.prepare(`INSERT INTO request_events (request_id, at, actor, kind, public, detail) SELECT id, ?, 'requester', 'opened', 1, NULL FROM requests WHERE id = ?`).bind(at, id),
  ];
  if (r.form) statements.push(db.prepare('INSERT INTO request_answers (request_id, form_id, answers) SELECT id, ?, ? FROM requests WHERE id = ?').bind(r.form.id, r.form.answers, id));
  if (r.spot) statements.push(db.prepare("INSERT INTO map_places (request_id, lon, lat, source, at, actor) SELECT id, ?, ?, 'map', ?, 'requester' FROM requests WHERE id = ?").bind(r.spot.lon, r.spot.lat, at, id));
  // A records request starts its legal clock on receipt.
  const clock = r.kind === 'records' ? recordsDue(pack, at) : null;
  if (clock) {
    statements.push(
      db
        .prepare('INSERT INTO clocks (request_id, rule_id, label, citation, started_on, due_on) SELECT id, ?, ?, ?, ?, ? FROM requests WHERE id = ?')
        .bind(clock.rule.id, clock.rule.label, clock.rule.citation, clock.start, clock.due, id),
    );
  }
  return (await db.batch(statements))[0].results.length ? { id, token } : null;
}

/** A request with the answers behind it, when it came in on a form or with a spot marked. */
export const REQUEST_ROW = 'SELECT r.*, a.answers, a.form_id FROM requests r LEFT JOIN request_answers a ON a.request_id = r.id';

export async function findByToken(db: Database, token: string): Promise<RequestRow | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return db.prepare(`${REQUEST_ROW} WHERE r.tracking_hash = ?`).bind(await hashToken(token)).first<RequestRow>();
}

/** `sharedOnly` is for someone whose role leaves out what only the board sees: to them, a request kept to the board isn't there. */
export async function findById(db: Database, id: string, sharedOnly = false): Promise<RequestRow | null> {
  return db.prepare(`${REQUEST_ROW} WHERE r.id = ?${sharedOnly ? ' AND r.board_only IS NULL' : ''}`).bind(id).first<RequestRow>();
}

export async function eventsFor(db: Database, id: string, publicOnly: boolean): Promise<EventRow[]> {
  const sql = `SELECT id, at, actor, kind, public, detail FROM request_events WHERE request_id = ?${publicOnly ? ' AND public = 1' : ''} ORDER BY at, id`;
  return (await db.prepare(sql).bind(id).all<EventRow>()).results;
}

export async function clocksFor(db: Database, id: string): Promise<ClockRow[]> {
  return (await db.prepare('SELECT id, rule_id, label, citation, started_on, due_on, stopped_on FROM clocks WHERE request_id = ? ORDER BY id').bind(id).all<ClockRow>()).results;
}

export interface DeskRow extends RequestRow {
  next_due: string | null;
}

/** The lists on the desk. What's marked as spam is on its own, and on neither of the others. */
export type DeskList = 'open' | 'closed' | 'spam';
const ON_LIST: Record<DeskList, string> = { open: "r.status <> 'closed'", closed: "r.status = 'closed' AND r.spam_at IS NULL", spam: 'r.spam_at IS NOT NULL' };

/** Requests for the staff desk, soonest deadline first, then oldest first. Spam is the last marked first. `sharedOnly` leaves out the board's own. */
export async function listForDesk(db: Database, show: DeskList, sharedOnly = false): Promise<DeskRow[]> {
  const where = `${ON_LIST[show]}${sharedOnly ? ' AND r.board_only IS NULL' : ''}`;
  const sql = `SELECT r.*, (SELECT MIN(due_on) FROM clocks c WHERE c.request_id = r.id AND c.stopped_on IS NULL) AS next_due
    FROM requests r WHERE ${where}
    ORDER BY ${show === 'spam' ? 'r.spam_at DESC, r.created_at DESC' : 'next_due IS NULL, next_due, r.created_at'}
    LIMIT 200`;
  return (await db.prepare(sql).all<DeskRow>()).results;
}

function stamp(now: Date): string {
  return now.toISOString().slice(0, 19) + 'Z';
}

/**
 * A message from the person who sent the request, added from the tracking page. The text
 * may be empty when the message only brings files. Returns the history entry's id, or null
 * when staff closed the request or marked it as spam while the message was on its way.
 */
export async function addRequesterMessage(db: Database, id: string, text: string | null, now = new Date()): Promise<number | null> {
  const at = stamp(now);
  const row = await db
    .prepare(`INSERT INTO request_events (request_id, at, actor, kind, public, detail) SELECT id, ?, 'requester', 'message', 1, ? FROM requests WHERE id = ? AND status <> 'closed' RETURNING id`)
    .bind(at, text || null, id)
    .first<{ id: number }>();
  if (!row) return null;
  await db.prepare('UPDATE requests SET updated_at = ? WHERE id = ?').bind(at, id).run();
  return row.id;
}

/** The history entry for when the request came in. Files sent with the form belong to it. */
export async function openedEventId(db: Database, id: string): Promise<number | null> {
  const row = await db.prepare(`SELECT id FROM request_events WHERE request_id = ? AND kind = 'opened' ORDER BY id LIMIT 1`).bind(id).first<{ id: number }>();
  return row?.id ?? null;
}

export type StaffAction =
  /** `status`: what the request becomes with this reply, such as "waiting" when it asks for something. */
  | { action: 'reply'; text: string; status?: Status }
  | { action: 'note'; text: string }
  | { action: 'status'; status: Status }
  /** `on`: the day the last missing piece came in, when that wasn't today. */
  | { action: 'start-clock'; on?: string }
  | { action: 'stop-clock'; clockId: number }
  /** What it's about, how soon it needs attention and which part of the house, as staff see it. A blank part is none. */
  | { action: 'sort'; kind: Kind; urgency: Urgency; partId: string }
  | { action: 'board-only' }
  | { action: 'share' }
  /** Takes junk off the lists, the counts and the deadlines, and puts it back. The sender hears nothing. */
  | { action: 'spam' }
  | { action: 'not-spam' };

const GONE = 'That request no longer exists.';
const IS_SPAM = 'This request is marked as spam. Press "Not spam" first, then try again.';

/** Something else that has to be true of the request when the action is saved: SQL for its row in `requests`, and what to say when it isn't. */
export interface Condition {
  sql: string;
  /** For the question marks in `sql`. */
  values?: unknown[];
  otherwise: string;
}

/** The clock for deciding an architectural request. It runs from a complete application. */
export const DECISION_CLOCK = 'architectural-decision';

/** A request keeps its kind while something that belongs to that kind hangs on it: a running decision clock, a decision, or a line on the records log. */
const maySort = (kind: Kind): Condition => ({
  sql: `(kind = ? OR NOT EXISTS (SELECT 1 FROM clocks c WHERE c.request_id = requests.id AND c.rule_id = '${DECISION_CLOCK}' AND c.stopped_on IS NULL)
    AND NOT EXISTS (SELECT 1 FROM review_decisions d WHERE d.request_id = requests.id)
    AND NOT EXISTS (SELECT 1 FROM records_requests l WHERE l.request_id = requests.id AND l.archived = 0)) AND status <> 'closed'`,
  values: [kind],
  otherwise: "This request can't be sorted as something else now. It's closed, its decision clock is running, a decision is recorded on it, or it's on the records log.",
});

/** What the board decided or wrote down as a records request is a record to keep, so it can't be put away as junk. */
const MAY_BE_SPAM: Condition = {
  sql: `NOT EXISTS (SELECT 1 FROM review_decisions d WHERE d.request_id = requests.id)
    AND NOT EXISTS (SELECT 1 FROM records_requests l WHERE l.request_id = requests.id AND l.archived = 0)`,
  otherwise: "This request can't be marked as spam. A decision is recorded on it, or it's on the records log.",
};

/** Whether the desk offers to mark a request as spam: only where the mark would be taken. */
export async function maySpam(db: Database, id: string): Promise<boolean> {
  return Boolean(await db.prepare(`SELECT 1 AS yes FROM requests WHERE id = ? AND spam_at IS NULL AND ${MAY_BE_SPAM.sql}`).bind(id).first());
}

const NO_DECISION_CLOCK = 'Only architectural requests have a decision clock.';
/** The decision clock starts only on a request that's still architectural when it's saved: someone may be sorting it as something else. */
const mayDecide = (also?: Condition): Condition => ({
  sql: `kind = 'architectural'${also ? ` AND ${also.sql}` : ''}`,
  values: also?.values ?? [],
  otherwise: also?.otherwise ?? NO_DECISION_CLOCK,
});

/**
 * Applies one staff action and records who did it. Returns a problem to show, or null.
 * `sharedOnly`: this person can't see a request kept to the board, so they can't change one either.
 */
export async function applyStaffAction(db: Database, pack: Pack, id: string, actor: string, a: StaffAction, now = new Date(), sharedOnly = false, also?: Condition): Promise<string | null> {
  const req = await findById(db, id, sharedOnly);
  if (!req) return GONE;
  const undo = a.action === 'not-spam';
  if (Boolean(req.spam_at) !== undo) return undo || a.action === 'spam' ? null : IS_SPAM;
  const at = stamp(now);
  const only = a.action === 'sort' ? maySort(a.kind) : a.action === 'start-clock' ? mayDecide(also) : a.action === 'spam' ? MAY_BE_SPAM : also;
  // Every statement looks for the request again. If the board kept it to itself since the line above, or someone marked it as spam, nothing is saved.
  const its = `FROM requests WHERE id = ? AND spam_at IS ${undo ? 'NOT ' : ''}NULL${sharedOnly ? ' AND board_only IS NULL' : ''}${only ? ` AND ${only.sql}` : ''}`;
  // What `its` needs. It comes last in every statement.
  const itself = [id, ...(only?.values ?? [])];
  const event = (kind: EventRow['kind'], isPublic: boolean, detail: string) =>
    db.prepare(`INSERT INTO request_events (request_id, at, actor, kind, public, detail) SELECT id, ?, ?, ?, ?, ? ${its}`).bind(at, actor, kind, isPublic ? 1 : 0, detail, ...itself);
  const audit = (action: string) => db.prepare(`INSERT INTO audit_log (at, actor, action, target) SELECT ?, ?, ?, id ${its}`).bind(at, actor, action, ...itself);
  const touch = db.prepare(`UPDATE requests SET updated_at = ? WHERE id IN (SELECT id ${its}) RETURNING id`).bind(at, ...itself);
  // What an AI suggested (request-ai.ts) is used up once staff replied, and a closed request or one only the board sees keeps none.
  const forget = db.prepare(`DELETE FROM request_suggestions WHERE request_id IN (SELECT id ${its})`).bind(...itself);
  /** Saves them together. The first one gives the request's id back if it was still there. If not, it says what changed. */
  const save = async (...statements: Statement[]) => {
    if ((await db.batch(statements))[0].results.length) return null;
    const left = await findById(db, id, sharedOnly);
    // Someone else marked it, or took the mark back, in the same moment.
    if (left && Boolean(left.spam_at) !== undo) return undo || a.action === 'spam' ? null : IS_SPAM;
    if (!left || !only) return GONE;
    return a.action === 'start-clock' && left.kind !== 'architectural' ? NO_DECISION_CLOCK : only.otherwise;
  };
  const move = (status: Status): Statement[] => [
    db.prepare(`UPDATE requests SET status = ?, updated_at = ?, closed_at = ? WHERE id IN (SELECT id ${its}) RETURNING id`).bind(status, at, status === 'closed' ? at : null, ...itself),
    event('status', true, status),
    audit(`status:${status}`),
    ...(status === 'closed' ? [forget] : []),
  ];

  switch (a.action) {
    case 'reply':
    case 'note': {
      const text = a.text.trim();
      if (!text) return 'Write something first.';
      if (text.length > 5000) return 'Keep it under 5,000 characters.';
      const gap = a.action === 'reply' && gapIn(text);
      if (gap) return `The reply still has ${gap} in it. Fill that in or take it out, then post it.`;
      const then = a.action === 'reply' && a.status && a.status !== req.status ? move(a.status) : [];
      return save(touch, event(a.action, a.action === 'reply', text), audit(a.action), ...(a.action === 'reply' ? [forget] : []), ...then);
    }
    case 'status': {
      if (!(a.status in STATUSES)) return 'Pick a status from the list.';
      if (a.status === req.status) return null;
      return save(...move(a.status));
    }
    case 'start-clock': {
      // The architectural decision clock starts when the application is complete, which only staff can say.
      const days = pack.community.clocks?.architecturalDecisionDays;
      if (req.kind !== 'architectural' || !days) return NO_DECISION_CLOCK;
      const running = (await clocksFor(db, id)).some((c) => c.rule_id === DECISION_CLOCK && !c.stopped_on);
      if (running) return 'The decision clock is already running.';
      const day = today(timeZoneOf(pack), now);
      const start = a.on ?? day;
      if (!isDay(start) || start > day || start < dayOf(timeZoneOf(pack), req.created_at)) return 'Pick a day between the day the request came in and today.';
      const due = dueDate(start, days, 'calendar');
      return save(
        touch,
        db
          .prepare(`INSERT INTO clocks (request_id, rule_id, label, citation, started_on, due_on) SELECT id, ?, ?, ?, ?, ? ${its}`)
          .bind(DECISION_CLOCK, 'Architectural decision', `${days} days from a complete application`, start, due, ...itself),
        event('clock', true, `${start === day ? 'Application marked complete.' : `Application complete as of ${showDate(start)}.`} Decision due by ${showDate(due)}.`),
        audit('clock:start'),
        // A complete application isn't waiting for its sender any more.
        ...(req.status === 'new' || req.status === 'waiting' ? move('reviewing') : []),
      );
    }
    case 'stop-clock': {
      const clock = (await clocksFor(db, id)).find((c) => c.id === a.clockId && !c.stopped_on);
      if (!clock) return 'That clock is not running.';
      return save(
        touch,
        db.prepare(`UPDATE clocks SET stopped_on = ? WHERE id = ? AND request_id IN (SELECT id ${its})`).bind(today(timeZoneOf(pack), now), clock.id, ...itself),
        event('clock', false, `${clock.label} clock stopped.`),
        audit('clock:stop'),
      );
    }
    case 'sort': {
      const { kind, urgency, partId } = a;
      if (!Object.hasOwn(KINDS, kind) || !Object.hasOwn(URGENCIES, urgency)) return 'Pick from the lists.';
      const parts = pack.maintenance?.parts || [];
      const partName = (part: string | null) => (part ? parts.find((p) => p.id === part)?.label || part : 'none');
      // A part that left the pack since can stay as it was.
      if (partId && partId !== req.part_id && !parts.some((p) => p.id === partId)) return 'Pick a part of the house from the list.';
      const changed = [
        kind === req.kind ? '' : `about: ${KINDS[kind].label} (was: ${KINDS[req.kind].label})`,
        urgency === req.urgency ? '' : `how soon: ${URGENCIES[urgency]} (was: ${URGENCIES[req.urgency]})`,
        partId === (req.part_id || '') ? '' : `part of the house: ${partName(partId)} (was: ${partName(req.part_id)})`,
      ].filter(Boolean);
      if (!changed.length) return null;
      const clocks = kind === req.kind ? [] : (await clocksFor(db, id)).filter((c) => c.rule_id === 'records-request' && !c.stopped_on);
      // The law counts from the day the request came in, whatever its sender called it.
      const due = kind === 'records' && kind !== req.kind && !clocks.length ? recordsDue(pack, req.created_at) : null;
      const left = req.kind === 'records' && clocks.length ? ' The records deadline still runs. Stop it if this was never a records request.' : '';
      return save(
        db.prepare(`UPDATE requests SET kind = ?, urgency = ?, part_id = ?, updated_at = ? WHERE id IN (SELECT id ${its}) RETURNING id`).bind(kind, urgency, partId || null, at, ...itself),
        event('note', false, `Changed how it's sorted. ${changed.map((c) => c.charAt(0).toUpperCase() + c.slice(1)).join('. ')}.${left}`),
        audit('sort'),
        ...(due
          ? [
              db.prepare(`INSERT INTO clocks (request_id, rule_id, label, citation, started_on, due_on) SELECT id, ?, ?, ?, ?, ? ${its} AND NOT EXISTS (SELECT 1 FROM clocks c WHERE c.request_id = requests.id AND c.rule_id = ? AND c.stopped_on IS NULL)`)
                .bind(due.rule.id, due.rule.label, due.rule.citation, due.start, due.due, ...itself, due.rule.id),
              event('clock', true, `This counts as a records request from the day it came in. An answer is due by ${showDate(due.due)}.`),
            ]
          : []),
      );
    }
    case 'spam': {
      const clock = (await clocksFor(db, id)).filter((c) => !c.stopped_on).map((c) => c.due_on).sort()[0];
      return save(
        touch,
        event('note', false, `Marked as spam. The sender got no email about it.${clock ? ` The deadline, ${showDate(clock)}, still counts if this is a real request.` : ''}`),
        audit('spam'),
        forget,
        // Last, because the statements above look for a request that isn't marked yet.
        db.prepare(`UPDATE requests SET spam_at = ?, spam_was = status, status = 'closed', closed_at = COALESCE(closed_at, ?) WHERE id IN (SELECT id ${its})`).bind(at, at, ...itself),
      );
    }
    case 'not-spam':
      return save(
        touch,
        event('note', false, 'Not spam after all. It is back where it was, with the same deadlines.'),
        audit('not-spam'),
        db.prepare(`UPDATE requests SET status = spam_was, closed_at = CASE spam_was WHEN 'closed' THEN closed_at END, spam_at = NULL, spam_was = NULL WHERE id IN (SELECT id ${its})`).bind(...itself),
      );
    case 'board-only':
    case 'share': {
      const keep = a.action === 'board-only';
      if (Boolean(req.board_only) === keep) return null;
      if (req.board_only === 'sender') return 'The person who sent this chose that only the board sees it, so it stays that way.';
      return save(
        db.prepare(`UPDATE requests SET board_only = ?, updated_at = ? WHERE id IN (SELECT id ${its}) AND board_only IS NOT 'sender' RETURNING id`).bind(keep ? 'board' : null, at, ...itself),
        event('note', false, keep ? 'Kept to the board. The manager no longer sees this request.' : 'Shared again. The manager sees this request, with every note on it.'),
        audit(a.action),
        ...(keep ? [forget] : []),
      );
    }
  }
}
