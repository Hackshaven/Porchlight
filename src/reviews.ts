// Architectural reviews: working through a request to change the outside of a home, from "is it
// complete?" to the letter that tells the owner. People check, people decide and people send. Nothing
// here approves or denies anything by itself. docs/reviews.md explains it. No HTML in this file.

import type { Database, Statement } from './db.ts';
import type { LawLimit, Pack, ReviewItem } from './types.ts';
import { stemsOf } from './answers.ts';
import { dayOf, dueDate, isDay, showDate } from './clocks.ts';
import { answerText, formForKind, GENERAL_FORM, parseAnswers, plainWords, type Answer } from './forms.ts';
import { homeKey } from './homes.ts';
import { DECISION_CLOCK, timeZoneOf, type Condition, type EventRow, type RequestRow, type Status } from './requests.ts';
import { stamp } from './signin.ts';

export const OUTCOMES = { approved: 'Approved', conditions: 'Approved with conditions', part: 'Approved in part', denied: 'Not approved' } as const;
export type Outcome = keyof typeof OUTCOMES;

/** What a reviewer can tell the others. */
export const VIEWS = { approve: 'Approve it', conditions: 'Approve it with conditions', deny: "Don't approve it", unsure: 'I need to know more first', aside: "I'm stepping aside" } as const;
export type View = keyof typeof VIEWS;

export const CHECK_ANSWERS = ['yes', 'no', 'na'] as const;
export type CheckAnswer = (typeof CHECK_ANSWERS)[number];

export const REVIEW_MAX = { note: 500, comment: 2000, about: 200, place: 200, how: 200, vote: 200, conditions: 3000, reasons: 3000, variance: 1000, source: 300, why: 500, letter: 5000 } as const;

export interface ReviewRow {
  /** JSON list, when staff set them. */
  changes: string | null;
  home_type: string | null;
  /** The type of the home the sender is linked to. */
  linked_type: string | null;
  ai_text: string | null;
  ai_sources: string | null;
  ai_model: string | null;
  ai_at: string | null;
  ai_by: string | null;
}

export interface CheckRow {
  item_id: string;
  answer: CheckAnswer;
  note: string | null;
  at: string;
  actor: string;
}

export interface ViewRow {
  who: string;
  view: View;
  comment: string | null;
  at: string;
}

export interface DecisionRow {
  id: number;
  request_id: string | null;
  outcome: Outcome;
  changes: string;
  about: string;
  place: string | null;
  decided_on: string;
  how: string | null;
  vote: string | null;
  conditions: string | null;
  reasons: string | null;
  variance: string | null;
  finish_by: string | null;
  source: string | null;
  letter: string | null;
  sent_at: string | null;
  sent_by: string | null;
  /** Whether the letter's email went out, 1 or 0. Null when none was tried. */
  emailed: number | null;
  finished_on: string | null;
  revision: number;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  replaced_at: string | null;
  replaced_by: string | null;
  replaced_why: string | null;
}

// ---------------------------------------------------------------------------
// What the request is about, and the checks that fit it

/** The kinds of change people can pick from: the options of the request form's subject question, or what the checklists name. */
export function changeOptions(pack: Pack): string[] {
  const form = formForKind(pack, 'architectural');
  const subject = form?.sections.flatMap((s) => s.fields).find((f) => f.id === form.subject);
  if (subject?.options) return subject.options;
  return [...new Set([...(pack.reviews?.complete || []), ...(pack.reviews?.rules || [])].flatMap((i) => i.for || []))];
}

export function listOf(json: string | null | undefined): string[] {
  try {
    const list: unknown = JSON.parse(json || '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export interface Facts {
  changes: string[];
  /** A home type's id, when it's known. */
  homeType?: string;
  answers: Answer[];
}

/** What kind of change this is and what kind of home it's for: what staff said first, then the form's answers, then the home it's linked to. */
export function factsOf(pack: Pack, req: Pick<RequestRow, 'answers'>, review: Pick<ReviewRow, 'changes' | 'home_type' | 'linked_type'> | null): Facts {
  const answers = parseAnswers(req.answers) || [];
  const subject = formForKind(pack, 'architectural')?.subject;
  const picked = answers.find((a) => a.id === subject)?.value;
  const options = changeOptions(pack);
  const changes = review?.changes ? listOf(review.changes) : [picked || []].flat().filter((c) => options.includes(c));
  const types = pack.community.homeTypes;
  const said = types.find((t) => answers.some((a) => a.value === t.label))?.id;
  return { changes, homeType: review?.home_type || said || types.find((t) => t.id === review?.linked_type)?.id, answers };
}

/** What the sender wrote in their own words, when the answers don't already say it. The general form's only answer is the spot they marked. */
export const ownWords = (req: Pick<RequestRow, 'body' | 'form_id'>, answers: Answer[]): string | null => (!answers.length || req.form_id === GENERAL_FORM ? req.body : null);

/** The lines of a checklist that apply to this request. While the kind of home isn't known, lines for one kind stay in. */
export function itemsFor(items: ReviewItem[], { changes, homeType }: Pick<Facts, 'changes' | 'homeType'>): ReviewItem[] {
  return items.filter((i) => (!i.for || i.for.some((c) => changes.includes(c))) && (!i.homes || !homeType || i.homes.includes(homeType)));
}

/** What the law keeps the reviewers from refusing, for these kinds of change. The ones for every request come last. */
export function limitsFor(pack: Pack, changes: string[]): LawLimit[] {
  const topics = pack.reviews?.law || {};
  const about = (l: LawLimit) => l.topic !== 'any' && (Object.hasOwn(topics, l.topic) ? topics[l.topic] : []).some((c) => changes.includes(c));
  const limits = pack.law?.limits || [];
  return [...limits.filter(about), ...limits.filter((l) => l.topic === 'any')];
}

/** The day the last piece came in from the sender: the first guess for when the application was complete. */
export function lastFromSender(pack: Pack, req: Pick<RequestRow, 'created_at'>, events: Array<Pick<EventRow, 'actor' | 'at'>>): string {
  return dayOf(timeZoneOf(pack), events.filter((ev) => ev.actor === 'requester').reduce((last, ev) => (ev.at > last ? ev.at : last), req.created_at));
}

// ---------------------------------------------------------------------------
// The list

export const STAGES = {
  check: "Check that it's complete",
  owner: 'Waiting for the owner',
  decide: 'Ready to decide',
  record: 'Record the decision',
  letter: 'Send the letter',
  work: 'Approved, work under way',
  done: 'Decided',
} as const;
export type Stage = keyof typeof STAGES;

export interface QueueRow {
  id: string;
  title: string;
  status: Status;
  where_text: string | null;
  board_only: string | null;
  created_at: string;
  due_on: string | null;
  /** The latest word from the sender, and the latest from staff that the sender could read. */
  last_from: string | null;
  last_to: string | null;
  views: number;
  outcome: Outcome | null;
  sent_at: string | null;
  finish_by: string | null;
  finished_on: string | null;
}

export function stageOf(r: Pick<QueueRow, 'status' | 'due_on' | 'last_from' | 'last_to' | 'outcome' | 'sent_at' | 'finished_on'>): Stage {
  if (r.outcome) return !r.sent_at ? 'letter' : r.outcome === 'denied' || r.finished_on ? 'done' : 'work';
  if (r.status === 'decided') return 'record';
  if (r.due_on) return 'decide';
  // Once the owner answers, it's the reviewers' turn again.
  return r.status === 'waiting' && !(r.last_from && r.last_to && r.last_from > r.last_to) ? 'owner' : 'check';
}

/** What someone who can't open the board's own requests doesn't get, for a query on requests as `r`. */
const notKept = (sharedOnly: boolean) => (sharedOnly ? ' AND r.board_only IS NULL' : '');

/** Open architectural requests, soonest deadline first, and approved work nobody has marked finished. */
export async function reviewQueue(db: Database, sharedOnly = false): Promise<QueueRow[]> {
  const sql = `SELECT r.id, r.title, r.status, r.where_text, r.board_only, r.created_at, d.outcome, d.sent_at, d.finish_by, d.finished_on,
      (SELECT MIN(due_on) FROM clocks c WHERE c.request_id = r.id AND c.rule_id = '${DECISION_CLOCK}' AND c.stopped_on IS NULL) AS due_on,
      (SELECT MAX(at) FROM request_events ev WHERE ev.request_id = r.id AND ev.actor = 'requester') AS last_from,
      (SELECT MAX(at) FROM request_events ev WHERE ev.request_id = r.id AND ev.actor <> 'requester' AND ev.kind = 'reply') AS last_to,
      (SELECT COUNT(*) FROM review_views v WHERE v.request_id = r.id) AS views
    FROM requests r LEFT JOIN review_decisions d ON d.request_id = r.id AND d.replaced_at IS NULL
    WHERE r.kind = 'architectural' AND (r.status <> 'closed' OR (d.sent_at IS NOT NULL AND d.finished_on IS NULL AND d.outcome <> 'denied'))${notKept(sharedOnly)}
    ORDER BY due_on IS NULL, due_on, r.created_at, r.id`;
  return (await db.prepare(sql).all<QueueRow>()).results;
}

/** When a request's decision would be due if it was complete the day it came in, which is the earliest it could be. */
export function earliestDue(pack: Pack, createdAt: string): string | null {
  const days = pack.community.clocks?.architecturalDecisionDays;
  return days ? dueDate(dayOf(timeZoneOf(pack), createdAt), days, 'calendar') : null;
}

// ---------------------------------------------------------------------------
// One request's review

export async function reviewOf(db: Database, id: string): Promise<ReviewRow | null> {
  return db
    .prepare(`SELECT v.changes, v.home_type, h.home_type AS linked_type, v.ai_text, v.ai_sources, v.ai_model, v.ai_at, v.ai_by
      FROM requests r LEFT JOIN reviews v ON v.request_id = r.id LEFT JOIN homes h ON h.id = r.home_id WHERE r.id = ?`)
    .bind(id)
    .first<ReviewRow>();
}

export async function checksOf(db: Database, id: string): Promise<Map<string, CheckRow>> {
  const { results } = await db.prepare('SELECT item_id, answer, note, at, actor FROM review_checks WHERE request_id = ?').bind(id).all<CheckRow>();
  return new Map(results.map((c) => [c.item_id, c]));
}

export async function viewsOf(db: Database, id: string): Promise<ViewRow[]> {
  return (await db.prepare('SELECT who, view, comment, at FROM review_views WHERE request_id = ? ORDER BY at, who').bind(id).all<ViewRow>()).results;
}

/** The request's decisions, the one that stands first. */
export async function decisionsOf(db: Database, id: string): Promise<DecisionRow[]> {
  return (await db.prepare('SELECT * FROM review_decisions WHERE request_id = ? ORDER BY replaced_at IS NOT NULL, id DESC').bind(id).all<DecisionRow>()).results;
}

/** What someone does here counts only while the request is open. */
const OPEN = "FROM requests WHERE id = ? AND kind = 'architectural' AND status <> 'closed'";
const SENT = 'EXISTS (SELECT 1 FROM review_decisions d WHERE d.request_id = requests.id AND d.replaced_at IS NULL AND d.sent_at IS NOT NULL)';
/** Once a letter goes out, what was checked and said before it is the record of that decision, so nothing more is added to it. */
const UNTOLD = `${OPEN} AND NOT ${SENT}`;
/** The same, for what the request page's own actions save. */
export const BEFORE_LETTER: Condition = { sql: `status <> 'closed' AND NOT ${SENT}`, otherwise: 'While you had this open, someone sent the letter or closed the request, so nothing was saved or sent.' };

/**
 * What this application needs that a reviewer marked missing, and what has to hold for the decision clock to start:
 * none of it is missing, the change is still the one these lines are for, and no letter has gone out.
 */
export async function readyForClock(db: Database, pack: Pack, req: RequestRow): Promise<{ missing: ReviewItem[]; only: Condition }> {
  const review = await reviewOf(db, req.id);
  const needed = itemsFor(pack.reviews?.complete || [], factsOf(pack, req, review));
  const checks = await checksOf(db, req.id);
  return {
    missing: needed.filter((i) => checks.get(i.id)?.answer === 'no'),
    only: {
      sql: `${BEFORE_LETTER.sql}
        AND NOT EXISTS (SELECT 1 FROM review_checks c WHERE c.request_id = requests.id AND c.answer = 'no' AND c.item_id IN (SELECT value FROM json_each(?)))
        AND (SELECT v.changes FROM reviews v WHERE v.request_id = requests.id) IS ? AND (SELECT v.home_type FROM reviews v WHERE v.request_id = requests.id) IS ?
        AND (SELECT h.home_type FROM homes h WHERE h.id = requests.home_id) IS ?`,
      values: [JSON.stringify(needed.map((i) => i.id)), review?.changes ?? null, review?.home_type ?? null, review?.linked_type ?? null],
      otherwise: "While you had this open, someone marked a line missing, changed what the request is about, sent the letter or closed the request, so the clock didn't start.",
    },
  };
}

const audit = (db: Database, at: string, actor: string, action: string, target: string) => db.prepare('INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, ?, ?)').bind(at, actor, `review:${action}`, target);
/** The same, for something that's saved only while `holds` is true of the request. */
const auditIf = (db: Database, at: string, actor: string, action: string, holds: string, ...values: unknown[]) => db.prepare(`INSERT INTO audit_log (at, actor, action, target) SELECT ?, ?, ?, id ${holds}`).bind(at, actor, `review:${action}`, ...values);
/** The highest revision of the request's decisions, replaced ones too. A new decision goes one higher, so no two ever share a revision. */
const LAST = 'COALESCE((SELECT MAX(d.revision) FROM review_decisions d WHERE d.request_id = requests.id), 0)';
export const lastRevision = (decisions: Array<Pick<DecisionRow, 'revision'>>) => Math.max(0, ...decisions.map((d) => d.revision));
/** The request's decision is the one this person was looking at (its revision), and its letter hasn't gone out. */
const UNSENT = `${OPEN} AND EXISTS (SELECT 1 FROM review_decisions d WHERE d.request_id = requests.id AND d.replaced_at IS NULL AND d.sent_at IS NULL AND d.revision = ?)`;
/** No decision stands, and none was made since this person looked. */
const UNDECIDED = `${OPEN} AND NOT EXISTS (SELECT 1 FROM review_decisions d WHERE d.request_id = requests.id AND d.replaced_at IS NULL) AND ${LAST} = ?`;

/** One of the conditions above, for someone whose role leaves out what only the board sees: once the board keeps the request to itself, nothing they had open is saved. */
const within = (holds: string, sharedOnly: boolean) => (sharedOnly ? holds.replace(OPEN, `${OPEN} AND board_only IS NULL`) : holds);

/** Saves them together. False when the first one saved nothing, because the letter went out or the request was closed. */
const savedAll = async (db: Database, statements: Statement[]) => (await db.batch(statements))[0].results.length > 0;

/** Staff say what kind of change it is, when the form didn't ask or the answer was wrong. */
export async function setFacts(db: Database, id: string, changes: string[], homeType: string | null, actor: string, now: Date, sharedOnly = false): Promise<boolean> {
  const untold = within(UNTOLD, sharedOnly);
  const at = stamp(now);
  return savedAll(db, [
    db.prepare(`INSERT INTO reviews (request_id, changes, home_type) SELECT id, ?, ? ${untold}
      ON CONFLICT(request_id) DO UPDATE SET changes = excluded.changes, home_type = excluded.home_type RETURNING request_id`).bind(JSON.stringify(changes), homeType, id),
    auditIf(db, at, actor, 'facts', untold, id),
  ]);
}

export interface NewCheck {
  item: string;
  answer: CheckAnswer;
  note: string | null;
}

/**
 * The checks someone changed on the form. Each line says what it held when the page was opened, so
 * saving one line can't put back an old answer over another reviewer's newer one.
 */
export function changedChecks(form: FormData, items: ReviewItem[]): { checks: NewCheck[]; problems: string[]; lines: Record<string, { answer: string; note: string }> } {
  const checks: NewCheck[] = [];
  const problems: string[] = [];
  /** What was typed on the lines with a problem, to show again. */
  const lines: Record<string, { answer: string; note: string }> = {};
  for (const { id, label } of items) {
    const answer = String(form.get(`c-${id}`) || '');
    const note = String(form.get(`n-${id}`) || '').replace(/\s+/g, ' ').trim();
    if (`${answer}|${note}` === String(form.get(`was-${id}`) ?? '|')) continue;
    const problem = note.length > REVIEW_MAX.note ? `Keep the note on "${plainWords(label)}" under ${REVIEW_MAX.note} characters.` : (CHECK_ANSWERS as readonly string[]).includes(answer) ? '' : `Pick an answer for "${plainWords(label)}" to go with the note.`;
    if (!problem) checks.push({ item: id, answer: answer as CheckAnswer, note: note || null });
    else {
      problems.push(problem);
      lines[id] = { answer, note };
    }
  }
  return { checks, problems, lines };
}

/** What a line's form fields hold, to tell later whether someone changed it. */
export const checkSeen = (c: CheckRow | undefined) => `${c?.answer || ''}|${c?.note || ''}`;

export async function saveChecks(db: Database, id: string, checks: NewCheck[], actor: string, now: Date, sharedOnly = false): Promise<boolean> {
  const untold = within(UNTOLD, sharedOnly);
  if (!checks.length) return true;
  const at = stamp(now);
  return savedAll(db, [
    ...checks.map((c) =>
      db.prepare(`INSERT INTO review_checks (request_id, item_id, answer, note, at, actor) SELECT id, ?, ?, ?, ?, ? ${untold}
        ON CONFLICT(request_id, item_id) DO UPDATE SET answer = excluded.answer, note = excluded.note, at = excluded.at, actor = excluded.actor RETURNING request_id`).bind(c.item, c.answer, c.note, at, actor, id),
    ),
    auditIf(db, at, actor, 'checks', untold, id),
  ]);
}

export async function saveView(db: Database, id: string, who: string, view: View, comment: string | null, now: Date, sharedOnly = false): Promise<boolean> {
  const untold = within(UNTOLD, sharedOnly);
  const at = stamp(now);
  return savedAll(db, [
    db.prepare(`INSERT INTO review_views (request_id, who, view, comment, at) SELECT id, ?, ?, ?, ? ${untold}
      ON CONFLICT(request_id, who) DO UPDATE SET view = excluded.view, comment = excluded.comment, at = excluded.at RETURNING request_id`).bind(who, view, comment, at, id),
    auditIf(db, at, who, 'view', untold, id),
  ]);
}

export async function saveFirstRead(db: Database, id: string, read: { text: string; sources: Array<{ label: string; href: string }>; model: string }, actor: string, now: Date, sharedOnly = false): Promise<boolean> {
  const untold = within(UNTOLD, sharedOnly);
  const at = stamp(now);
  return savedAll(db, [
    db.prepare(`INSERT INTO reviews (request_id, ai_text, ai_sources, ai_model, ai_at, ai_by) SELECT id, ?, ?, ?, ?, ? ${untold}
      ON CONFLICT(request_id) DO UPDATE SET ai_text = excluded.ai_text, ai_sources = excluded.ai_sources, ai_model = excluded.ai_model, ai_at = excluded.ai_at, ai_by = excluded.ai_by RETURNING request_id`)
      .bind(read.text, JSON.stringify(read.sources), read.model, at, actor, id),
    auditIf(db, at, actor, 'ai-read', untold, id),
  ]);
}

/** A first draft of the message that asks for what's missing, from the lines someone marked missing. */
export function askDraft(pack: Pack, req: Pick<RequestRow, 'id' | 'contact_name'>, missing: Array<{ item: ReviewItem; note: string | null }>): string {
  const days = pack.community.clocks?.architecturalDecisionDays;
  return [
    req.contact_name ? `Hello ${req.contact_name},` : 'Hello,',
    `Thank you for your request ${req.id}. Before the review can start, we need:`,
    missing.map(({ item, note }) => `- ${plainWords(item.label)}${note ? ` (${note})` : ''}`).join('\n'),
    `Please add ${missing.length === 1 ? 'it' : 'these'} to your request, or write back if you have a question.${days ? ` Once everything is in, the ${days} days for a decision start.` : ''} Please don't start the work before you have the decision in writing.`,
  ].join('\n\n');
}

// ---------------------------------------------------------------------------
// Decisions

export type DecisionValues = Record<'outcome' | 'about' | 'place' | 'decided_on' | 'how' | 'vote' | 'conditions' | 'reasons' | 'variance' | 'finish_by' | 'source', string> & { changes: string[] };

export type NewDecision = Pick<DecisionRow, 'outcome' | 'about' | 'place' | 'decided_on' | 'how' | 'vote' | 'conditions' | 'reasons' | 'variance' | 'finish_by' | 'source'> & { changes: string[] };

const FIELDS = ['outcome', 'about', 'place', 'decided_on', 'how', 'vote', 'conditions', 'reasons', 'variance', 'finish_by', 'source'] as const;

export function valuesOf(d: DecisionRow): DecisionValues {
  return { ...(Object.fromEntries(FIELDS.map((f) => [f, d[f] ?? ''])) as Omit<DecisionValues, 'changes'>), changes: listOf(d.changes) };
}

const NAMES: Partial<Record<(typeof FIELDS)[number], string>> = { about: 'the change', place: 'the place', how: 'how it was decided', vote: 'the vote', conditions: 'the conditions', reasons: 'the reasons', variance: 'the variance', source: 'where the record is' };

/**
 * Reads the decision form. `since`: the day the request came in, for a decision on a request. An
 * earlier decision, entered from old papers, may know less about itself.
 */
export function readDecision(form: FormData, options: string[], day: string, since?: string): { values: DecisionValues; row?: NewDecision; problems: string[] } {
  const text = (f: string) => String(form.get(f) ?? '').replace(/\r\n?/g, '\n').trim();
  const values = { ...(Object.fromEntries(FIELDS.map((f) => [f, text(f)])) as Omit<DecisionValues, 'changes'>), changes: options.filter((o) => form.getAll('changes').includes(o)) };
  const problems: string[] = [];
  const { outcome } = values;
  const approves = outcome !== 'denied';
  if (!Object.hasOwn(OUTCOMES, outcome)) problems.push('Pick what was decided.');
  if (!values.about) problems.push('Say what the decision was about, in one line.');
  if (!isDay(values.decided_on)) problems.push('Give the day of the decision.');
  else if (values.decided_on > day) problems.push("The day of the decision can't be in the future.");
  else if (since && values.decided_on < since) problems.push(`The day of the decision can't be before the request came in, on ${showDate(since)}.`);
  if (since && !values.how) problems.push('Say how it was decided, such as the meeting it was decided at.');
  if (outcome === 'conditions' && !values.conditions) problems.push('Write the conditions, one on each line.');
  if (since && (outcome === 'denied' || outcome === 'part') && !values.reasons) problems.push(outcome === 'part' ? "Say which part isn't approved, and why." : "Give the reasons, with the rule each one comes from. An owner has a right to know why, and the letter has to say it.");
  if (values.finish_by && !isDay(values.finish_by)) problems.push('Give a real day for finishing the work, or leave it empty.');
  else if (values.finish_by && approves && isDay(values.decided_on) && values.finish_by < values.decided_on) problems.push("The day to finish the work can't be before the decision.");
  for (const [f, name] of Object.entries(NAMES)) {
    const max = REVIEW_MAX[f as keyof typeof NAMES & keyof typeof REVIEW_MAX];
    if (values[f as keyof typeof NAMES].length > max) problems.push(`Keep ${name} under ${max.toLocaleString('en-US')} characters.`);
  }
  if (problems.length) return { values, problems };
  const or = (v: string) => v || null;
  return {
    values,
    problems,
    row: {
      outcome: outcome as Outcome,
      changes: values.changes,
      about: values.about.replace(/\s+/g, ' '),
      place: or(values.place),
      decided_on: values.decided_on,
      how: or(values.how),
      vote: or(values.vote),
      // What doesn't go with the outcome isn't kept, so the letter can't say it.
      conditions: outcome === 'conditions' || outcome === 'part' ? or(values.conditions) : null,
      reasons: or(values.reasons),
      variance: approves ? or(values.variance) : null,
      finish_by: approves ? or(values.finish_by) : null,
      source: or(values.source),
    },
  };
}

const COLUMNS = ['outcome', 'changes', 'about', 'place', 'decided_on', 'how', 'vote', 'conditions', 'reasons', 'variance', 'finish_by', 'source'] as const;
const columnValues = (d: NewDecision) => COLUMNS.map((c) => (c === 'changes' ? JSON.stringify(d.changes) : d[c]));

/**
 * Records a decision on a request, or changes the one that's there until its letter goes out.
 * `seen` is the last revision the person had in front of them, 0 when there was no decision yet. False
 * means someone else was first, and nothing was saved.
 */
export async function saveDecision(db: Database, requestId: string, d: NewDecision, seen: number, actor: string, now: Date, sharedOnly = false): Promise<boolean> {
  const untold = within(UNTOLD, sharedOnly);
  const unsent = within(UNSENT, sharedOnly);
  const undecided = within(UNDECIDED, sharedOnly);
  const at = stamp(now);
  // At most one of the two finds its row: the first changes the decision that stands, the second adds one when none does.
  const [, changed, added] = await db.batch<{ id: number }>([
    auditIf(db, at, actor, `decision:${d.outcome}`, `${untold} AND ${LAST} = ?`, requestId, seen),
    db.prepare(`UPDATE review_decisions SET ${COLUMNS.map((c) => `${c} = ?`).join(', ')}, letter = NULL, revision = revision + 1, updated_at = ?, updated_by = ?
      WHERE replaced_at IS NULL AND request_id IN (SELECT id ${unsent}) RETURNING id`).bind(...columnValues(d), at, actor, requestId, seen),
    db.prepare(`INSERT INTO review_decisions (request_id, ${COLUMNS.join(', ')}, revision, created_at, created_by, updated_at, updated_by)
      SELECT id, ${COLUMNS.map(() => '?').join(', ')}, ${LAST} + 1, ?, ?, ?, ? ${undecided} RETURNING id`).bind(...columnValues(d), at, actor, at, actor, requestId, seen),
  ]);
  return changed.results.length + added.results.length > 0;
}

const LONG_DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
/** A date for a letter: "January 5, 2027". */
export const letterDate = (day: string) => LONG_DATE.format(new Date(`${day}T00:00:00Z`));

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** Typed lines as a list. One line alone stays a sentence. */
const bullets = (text: string) => {
  const lines = text.split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  return lines.length > 1 ? lines.map((l) => `- ${l}`).join('\n') : lines.join('');
};

const SAYS: Record<Outcome, string> = {
  approved: 'Your request is approved.',
  conditions: 'Your request is approved, with the conditions below.',
  part: 'Part of your request is approved.',
  denied: 'Your request is not approved.',
};

/** The letter's first draft, written from the recorded decision alone. A person reads it, changes it and sends it. */
export function draftLetter(pack: Pack, req: Pick<RequestRow, 'id' | 'contact_name'>, d: Omit<NewDecision, 'changes'>, day: string): string {
  const { reviewer, letter } = pack.reviews!;
  const approves = d.outcome !== 'denied';
  return [
    letterDate(day),
    `Request ${req.id}: ${d.about}${d.place ? `\n${d.place}` : ''}`,
    req.contact_name ? `Dear ${req.contact_name},` : 'Hello,',
    `${capital(reviewer)} decided on your request on ${letterDate(d.decided_on)}${d.how ? ` (${d.how})` : ''}. **${SAYS[d.outcome]}**`,
    d.conditions ? `${d.outcome === 'part' ? 'What was approved has these conditions:' : 'The conditions:'}\n\n${bullets(d.conditions)}` : '',
    d.reasons ? `${d.outcome === 'denied' ? 'The reasons:' : d.outcome === 'part' ? "What isn't approved, and why:" : 'The reasons:'}\n\n${bullets(d.reasons)}` : '',
    d.variance ? `This approval includes a variance: ${d.variance}` : '',
    d.finish_by ? `Please finish the work by ${letterDate(d.finish_by)}, and tell us when it's done.` : '',
    (approves ? letter?.approved : letter?.denied) || '',
    `${capital(reviewer)}\n${pack.community.name}`,
  ].filter(Boolean).join('\n\n');
}

export async function saveLetter(db: Database, requestId: string, letter: string | null, seen: number, actor: string, now: Date, sharedOnly = false): Promise<boolean> {
  const unsent = within(UNSENT, sharedOnly);
  const at = stamp(now);
  const [, { results }] = await db.batch<{ id: number }>([
    auditIf(db, at, actor, 'letter', unsent, requestId, seen),
    db.prepare(`UPDATE review_decisions SET letter = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE replaced_at IS NULL AND request_id IN (SELECT id ${unsent}) RETURNING id`).bind(letter, at, actor, requestId, seen),
  ]);
  return results.length > 0;
}

/**
 * Sends the letter: it becomes a reply the owner can read, the request says "Decision made" and the
 * decision clock stops, all together or not at all. Returns the decision's id, or null when someone
 * changed or sent it first.
 */
export async function sendLetter(db: Database, pack: Pack, requestId: string, letter: string, seen: number, actor: string, now: Date, sharedOnly = false): Promise<number | null> {
  const unsent = within(UNSENT, sharedOnly);
  const at = stamp(now);
  const day = dayOf(timeZoneOf(pack), at);
  // Every line looks for the decision as this person saw it, not yet sent. The last one marks it sent.
  const event = (kind: EventRow['kind'], isPublic: 0 | 1, detail: string) =>
    db.prepare(`INSERT INTO request_events (request_id, at, actor, kind, public, detail) SELECT id, ?, ?, ?, ?, ? ${unsent}`).bind(at, actor, kind, isPublic, detail, requestId, seen);
  const statements: Statement[] = [
    event('reply', 1, letter),
    db.prepare(`INSERT INTO request_events (request_id, at, actor, kind, public, detail) SELECT id, ?, ?, 'status', 1, 'decided' ${unsent} AND status <> 'decided'`).bind(at, actor, requestId, seen),
    db.prepare(`INSERT INTO request_events (request_id, at, actor, kind, public, detail) SELECT id, ?, ?, 'clock', 0, 'Architectural decision clock stopped.' ${unsent} AND EXISTS (SELECT 1 FROM clocks c WHERE c.request_id = requests.id AND c.rule_id = '${DECISION_CLOCK}' AND c.stopped_on IS NULL)`).bind(at, actor, requestId, seen),
    db.prepare(`UPDATE clocks SET stopped_on = ? WHERE rule_id = '${DECISION_CLOCK}' AND stopped_on IS NULL AND request_id IN (SELECT id ${unsent})`).bind(day, requestId, seen),
    auditIf(db, at, actor, 'letter-sent', unsent, requestId, seen),
    db.prepare(`UPDATE requests SET status = 'decided', updated_at = ? WHERE id IN (SELECT id ${unsent})`).bind(at, requestId, seen),
    // The letter is a reply, so a draft an AI wrote before it (request-ai.ts) is out of date.
    db.prepare(`DELETE FROM request_suggestions WHERE request_id IN (SELECT id ${unsent})`).bind(requestId, seen),
    db.prepare(`UPDATE review_decisions SET letter = ?, sent_at = ?, sent_by = ?, revision = revision + 1, updated_at = ?, updated_by = ?
      WHERE replaced_at IS NULL AND request_id IN (SELECT id ${unsent}) RETURNING id`).bind(letter, at, actor, at, actor, requestId, seen),
  ];
  const results = await db.batch<{ id: number }>(statements);
  return results[results.length - 1].results[0]?.id ?? null;
}

/** Notes on the decision itself whether its letter's email went out, so the page never takes another email for it. */
export async function noteEmailed(db: Database, id: number, ok: boolean): Promise<void> {
  await db.prepare('UPDATE review_decisions SET emailed = ? WHERE id = ?').bind(ok ? 1 : 0, id).run();
}

/** Whether the letter for the decision that stands has gone out. */
export async function letterSent(db: Database, requestId: string): Promise<boolean> {
  return Boolean(await db.prepare('SELECT 1 AS yes FROM review_decisions WHERE request_id = ? AND replaced_at IS NULL AND sent_at IS NOT NULL').bind(requestId).first());
}

/** Takes a request up again. The old decision stays on the record as replaced, and a new one can be written. */
export async function reopenDecision(db: Database, requestId: string, why: string, seen: number, actor: string, now: Date, sharedOnly = false): Promise<boolean> {
  const at = stamp(now);
  const still = within(`${OPEN} AND EXISTS (SELECT 1 FROM review_decisions d WHERE d.request_id = requests.id AND d.replaced_at IS NULL AND d.revision = ?)`, sharedOnly);
  const results = await db.batch([
    db.prepare(`INSERT INTO request_events (request_id, at, actor, kind, public, detail) SELECT id, ?, ?, 'status', 1, 'reviewing' ${still} AND status <> 'reviewing'`).bind(at, actor, requestId, seen),
    auditIf(db, at, actor, 'reopen', still, requestId, seen),
    db.prepare(`UPDATE requests SET status = 'reviewing', updated_at = ? WHERE id IN (SELECT id ${still})`).bind(at, requestId, seen),
    db.prepare(`UPDATE review_decisions SET replaced_at = ?, replaced_by = ?, replaced_why = ?, revision = revision + 1 WHERE replaced_at IS NULL AND request_id IN (SELECT id ${still}) RETURNING id`).bind(at, actor, why, requestId, seen),
  ]);
  return results[results.length - 1].results.length > 0;
}

/** The day the approved work was finished, or null to take it back. Works after the request is closed too. False when the approval isn't the one this person was looking at. */
export async function setFinished(db: Database, requestId: string, day: string | null, seen: number, actor: string, now: Date, sharedOnly = false): Promise<boolean> {
  const at = stamp(now);
  const approval = `request_id = ? AND replaced_at IS NULL AND sent_at IS NOT NULL AND outcome <> 'denied' AND revision = ?${sharedOnly ? ' AND request_id IN (SELECT id FROM requests WHERE board_only IS NULL)' : ''}`;
  const [, { results }] = await db.batch([
    auditIf(db, at, actor, day ? 'finished' : 'not-finished', `FROM requests WHERE id IN (SELECT request_id FROM review_decisions WHERE ${approval})`, requestId, seen),
    db.prepare(`UPDATE review_decisions SET finished_on = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE ${approval} RETURNING id`).bind(day, at, actor, requestId, seen),
  ]);
  return results.length > 0;
}

// ---------------------------------------------------------------------------
// Past decisions

/** Decisions that stand and that owners were told about, with the ones entered from old papers, newest first. */
export async function pastDecisions(db: Database, sharedOnly = false): Promise<DecisionRow[]> {
  const seen = sharedOnly ? ' AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.id = review_decisions.request_id AND r.board_only IS NOT NULL)' : '';
  return (await db.prepare(`SELECT * FROM review_decisions WHERE replaced_at IS NULL AND (request_id IS NULL OR sent_at IS NOT NULL)${seen} ORDER BY decided_on DESC, id DESC`).all<DecisionRow>()).results;
}

/** A decision entered from old papers. One that came from a request is on the request's review. */
export async function earlierDecision(db: Database, id: number): Promise<DecisionRow | null> {
  return db.prepare('SELECT * FROM review_decisions WHERE id = ? AND request_id IS NULL AND replaced_at IS NULL').bind(id).first<DecisionRow>();
}

/** Adds an earlier decision, or changes one. Returns its id, or null when someone else changed it first. */
export async function saveEarlier(db: Database, d: NewDecision, change: { id: number; seen: number } | null, actor: string, now: Date): Promise<number | null> {
  const at = stamp(now);
  const row = change
    ? await db.prepare(`UPDATE review_decisions SET ${COLUMNS.map((c) => `${c} = ?`).join(', ')}, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ? AND request_id IS NULL AND replaced_at IS NULL AND revision = ? RETURNING id`)
        .bind(...columnValues(d), at, actor, change.id, change.seen).first<{ id: number }>()
    : await db.prepare(`INSERT INTO review_decisions (${COLUMNS.join(', ')}, created_at, created_by, updated_at, updated_by) VALUES (${COLUMNS.map(() => '?').join(', ')}, ?, ?, ?, ?) RETURNING id`)
        .bind(...columnValues(d), at, actor, at, actor).first<{ id: number }>();
  if (row) await audit(db, at, actor, change ? 'earlier-changed' : 'earlier-added', `decision ${row.id}`).run();
  return row?.id ?? null;
}

/** Takes an earlier decision off the list. The row stays, with who did it. */
export async function removeEarlier(db: Database, id: number, actor: string, now: Date): Promise<void> {
  const at = stamp(now);
  await db.batch([
    db.prepare("UPDATE review_decisions SET replaced_at = ?, replaced_by = ?, replaced_why = 'Taken off the list' WHERE id = ? AND request_id IS NULL AND replaced_at IS NULL").bind(at, actor, id),
    audit(db, at, actor, 'earlier-removed', `decision ${id}`),
  ]);
}

/** The ones that have every word of a search, whatever its ending. */
export function searchDecisions(rows: DecisionRow[], q: string, change = ''): DecisionRow[] {
  const wanted = stemsOf(q);
  return rows.filter((d) => {
    if (change && !listOf(d.changes).includes(change)) return false;
    if (!q.trim()) return true;
    const text = [d.about, d.place, d.conditions, d.reasons, d.variance, d.source, d.request_id, OUTCOMES[d.outcome], ...listOf(d.changes)].filter(Boolean).join(' ');
    if (!wanted.length) return text.toLowerCase().includes(q.trim().toLowerCase());
    const has = new Set(stemsOf(text));
    return wanted.every((w) => has.has(w));
  });
}

/** Past decisions on the same kinds of change, the ones that share the most kinds first. */
export function similarTo(rows: DecisionRow[], changes: string[], requestId: string): DecisionRow[] {
  const shared = (d: DecisionRow) => listOf(d.changes).filter((c) => changes.includes(c)).length;
  return rows.filter((d) => d.request_id !== requestId && shared(d) > 0).sort((a, b) => shared(b) - shared(a));
}

/** Whether two places are the same home, down to the unit. */
export function sameHome(a: string | null, b: string | null): boolean {
  const [x, y] = [a, b].map((p) => (p ? homeKey(p) : null));
  return x !== null && x === y;
}

/** Other architectural requests from the same home, without the ones marked as spam. */
export async function othersAt(db: Database, req: Pick<RequestRow, 'id' | 'where_text'>, sharedOnly = false): Promise<Array<Pick<RequestRow, 'id' | 'title' | 'status' | 'created_at' | 'where_text'>>> {
  if (!req.where_text || !homeKey(req.where_text)) return [];
  const { results } = await db.prepare(`SELECT r.id, r.title, r.status, r.created_at, r.where_text FROM requests r WHERE r.kind = 'architectural' AND r.id <> ? AND r.spam_at IS NULL AND r.where_text IS NOT NULL${notKept(sharedOnly)} ORDER BY r.created_at DESC`).bind(req.id).all<Pick<RequestRow, 'id' | 'title' | 'status' | 'created_at' | 'where_text'>>();
  return results.filter((r) => sameHome(r.where_text, req.where_text));
}

/** Every past decision as a table, for a spreadsheet. */
export function decisionTable(rows: DecisionRow[]): string[][] {
  return [
    ['Decided on', 'Outcome', 'Change', 'Kinds of change', 'Place', 'How', 'Vote', 'Conditions', 'Reasons', 'Variance', 'Finish by', 'Finished on', 'Request', 'Where the record is'],
    ...rows.map((d) => [d.decided_on, OUTCOMES[d.outcome], d.about, listOf(d.changes).join('; '), d.place, d.how, d.vote, d.conditions, d.reasons, d.variance, d.finish_by, d.finished_on, d.request_id, d.source].map((v) => v ?? '')),
  ];
}

/** The question a checklist line points at, and what the owner answered. */
export function answerFor(item: ReviewItem, answers: Answer[]): { question: string; answer: string } | null {
  const a = item.field ? answers.find((x) => x.id === item.field) : undefined;
  return a ? { question: plainWords(a.label), answer: answerText(a) } : null;
}
