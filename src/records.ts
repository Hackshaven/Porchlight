// Owners' requests to see the association's records: who asked for what, by when they had to have an
// answer, what they got, and what was held back and why. Requests sent on the site show here by
// themselves; the rest are written down by hand. Nothing here renders HTML. See docs/records.md.

import type { Database } from './db.ts';
import type { Need } from './board.ts';
import type { HoldReason, LawClock, Pack, RecordsRequestRules } from './types.ts';
import { dayOf, daysBetween, dueDate, isDay } from './clocks.ts';
import { readAmount } from './contracts.ts';
import { toCsv } from './csv.ts';
import { dayLabel, listWords, money } from './findings.ts';
import { timeZoneOf } from './requests.ts';
import { stamp } from './signin.ts';
import { documentsText, type Along, type BoardFile } from './board-files.ts';

export type Outcome = 'open' | 'given' | 'partly' | 'withheld' | 'nothing' | 'withdrawn';
export type Came = 'site' | 'email' | 'letter' | 'certified' | 'hand';

/** The menus' choices, in the words the pages use. */
export const OUTCOMES: Record<Outcome, string> = {
  open: 'Not answered yet',
  given: 'They got everything they asked for',
  partly: 'They got part of it',
  withheld: 'All of it was held back',
  nothing: 'There is no such record',
  withdrawn: 'They no longer want it',
};
export const CAME: Record<Came, string> = { site: 'On this site', email: 'Email', letter: 'Letter', certified: 'Certified mail', hand: 'Handed in' };
/** The same, after "Asked December 17, 2026". */
export const CAME_WORDS: Record<Came, string> = { site: 'on this site', email: 'by email', letter: 'by letter', certified: 'by certified mail', hand: 'in person' };

export interface RecordsRow {
  id: number;
  request_id: string | null;
  asked_on: string;
  due_on: string | null;
  who: string | null;
  what: string;
  came: Came | null;
  outcome: Outcome;
  answered_on: string | null;
  gave: string | null;
  held: string | null;
  held_note: string | null;
  fee_cents: number | null;
  links: string | null;
  note: string | null;
  revision: number;
  archived: number;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
}

export const RECORDS_FIELDS = [
  ['asked_on', 'The day it came'],
  ['who', 'Who asked'],
  ['what', 'What they asked for'],
  ['came', 'How it came'],
  ['outcome', 'The answer'],
  ['answered_on', 'The day it was answered'],
  ['gave', 'What they saw or got'],
  ['held', 'Why some was held back'],
  ['held_note', 'What was held back'],
  ['fee', 'What they paid for copies'],
  ['links', 'Documents'],
  ['note', 'Notes'],
] as const;
export type RecordsKey = (typeof RECORDS_FIELDS)[number][0];
export type RecordsValues = Record<RecordsKey, string>;
export const recordsLabel = (key: string): string => RECORDS_FIELDS.find(([k]) => k === key)?.[1] || key;

const LONG = new Set<RecordsKey>(['what', 'gave', 'held_note', 'links', 'note']);
export const recordsLimit = (key: RecordsKey) => (LONG.has(key) ? 4000 : 400);

/** The law pack's deadline for an answer. */
export const recordsClock = (pack: Pick<Pack, 'law'>): LawClock | undefined => pack.law?.clocks?.find((c) => c.id === 'records-request');
export const clockWords = (c: LawClock) => `${c.days} ${c.dayKind === 'business' ? 'business ' : ''}day${c.days === 1 ? '' : 's'}`;
export const holdReasons = (rules: RecordsRequestRules | undefined): HoldReason[] => [...(rules?.must || []), ...(rules?.may || [])];
export const heldIds = (held: string | null) => (held || '').split(',').filter(Boolean);
export const shortReason = (r: HoldReason) => r.short || r.label;

/** Working days after `from`, up to and with `to`. Holidays count, as they do in the deadline. */
export function businessDays(from: string, to: string): number {
  let n = 0;
  for (let d = from; d < to;) {
    d = dueDate(d, 1, 'calendar');
    const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) n++;
  }
  return n;
}

export function recordsValues(r: RecordsRow): RecordsValues {
  return {
    asked_on: r.asked_on, who: r.who || '', what: r.what, came: r.came || '', outcome: r.outcome, answered_on: r.answered_on || '', gave: r.gave || '', held: r.held || '',
    held_note: r.held_note || '', fee: r.fee_cents === null ? '' : money(r.fee_cents), links: r.links || '', note: r.note || '',
  };
}

export const emptyRecords = (): RecordsValues => ({ ...(Object.fromEntries(RECORDS_FIELDS.map(([key]) => [key, ''])) as RecordsValues), outcome: 'open' });

/** A field's value the way people read it, for the history and the spreadsheet. */
export function shownRecords(pack: Pack, key: RecordsKey, value: string): string {
  if (!value) return '';
  if (key.endsWith('_on')) return dayLabel(value);
  if (key === 'came') return CAME[value as Came] || value;
  if (key === 'outcome') return OUTCOMES[value as Outcome] || value;
  if (key === 'held') return heldIds(value).map((id) => holdReasons(pack.law?.requests).find((r) => r.id === id)?.label || id).join('; ');
  return value;
}

type Columns = Pick<RecordsRow, 'asked_on' | 'due_on' | 'who' | 'what' | 'came' | 'outcome' | 'answered_on' | 'gave' | 'held' | 'held_note' | 'fee_cents' | 'links' | 'note'>;

/** Reads the form: what was typed, tidied, and the row to save when nothing is wrong with it. `all` gives every box ticked under one name. */
export function readRecords(pack: Pack, day: string, field: (key: string) => unknown, all: (key: string) => unknown[]): { values: RecordsValues; row: Columns | null; problems: string[] } {
  const reasons = holdReasons(pack.law?.requests);
  const values = Object.fromEntries(RECORDS_FIELDS.map(([key]) => {
    const text = String(field(key) ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
    return [key, (LONG.has(key) ? text : text.replace(/\s+/g, ' ')).slice(0, recordsLimit(key))];
  })) as RecordsValues;
  const ticked = new Set(all('held').map(String));
  values.held = reasons.filter((r) => ticked.has(r.id)).map((r) => r.id).join(',');
  const problems: string[] = [];
  if (!isDay(values.asked_on)) problems.push('Choose the day the request came. Its deadline counts from then.');
  else if (values.asked_on > day) problems.push("The day it came hasn't come yet.");
  if (!values.what) problems.push('Say what they asked for.');
  if (values.came && !Object.hasOwn(CAME, values.came)) problems.push('Choose how it came from the menu.');
  if (!Object.hasOwn(OUTCOMES, values.outcome)) problems.push('Choose the answer from the menu.');
  const answered = values.outcome !== 'open';
  if (!answered && values.answered_on) problems.push('It has the day it was answered, and also says that it isn\'t answered yet. Change one of the two.');
  else if (answered && !isDay(values.answered_on)) problems.push(values.outcome === 'withdrawn' ? 'Choose the day they said so.' : 'Choose the day it was answered.');
  else if (answered && values.answered_on < values.asked_on) problems.push('It was answered before it came. Check the two days.');
  else if (answered && values.answered_on > day) problems.push("The day it was answered hasn't come yet.");
  const back = values.outcome === 'partly' || values.outcome === 'withheld';
  if (back && !values.held && !values.held_note) problems.push('Say why some was held back.');
  if (!back && values.held) problems.push(`Reasons for holding records back are ticked. Untick them, or choose "${OUTCOMES.partly}".`);
  const fee = values.fee ? readAmount(values.fee) : null;
  if (values.fee && fee === null) problems.push('Write what they paid as an amount, such as $4.50.');
  if (problems.length) return { values, row: null, problems };
  const clock = recordsClock(pack);
  const text = (key: RecordsKey) => values[key] || null;
  return {
    values,
    problems,
    row: {
      asked_on: values.asked_on, due_on: clock ? dueDate(values.asked_on, clock.days, clock.dayKind) : null, who: text('who'), what: values.what, came: (values.came || null) as Came | null,
      outcome: values.outcome as Outcome, answered_on: text('answered_on'), gave: text('gave'), held: text('held'), held_note: text('held_note'), fee_cents: fee, links: text('links'), note: text('note'),
    },
  };
}

// Reading and saving.

export async function getRecords(db: Database, id: number, sharedOnly = false): Promise<RecordsRow | null> {
  return db.prepare(`SELECT * FROM records_requests WHERE id = ?${sharedOnly ? LOG_NOT_KEPT : ''}`).bind(id).first<RecordsRow>();
}

const COLUMNS = ['asked_on', 'due_on', 'who', 'what', 'came', 'outcome', 'answered_on', 'gave', 'held', 'held_note', 'fee_cents', 'links', 'note'] as const;

/** True for a line whose request is still a records request, or that has none. Staff can sort a request as something else, or mark it as spam. */
const stillRecords = (sharedOnly: boolean) => `EXISTS (SELECT 1 FROM requests q WHERE q.kind = 'records' AND q.spam_at IS NULL${sharedOnly ? ' AND q.board_only IS NULL' : ''} AND q.id =`;

/** Writes one down. For one sent on the site, null when someone else already did, when it isn't a records request any more, or, with `sharedOnly`, when only the board sees it now. */
export async function addRecords(db: Database, row: Columns, requestId: string | null, actor: string, now = new Date(), sharedOnly = false, files?: Along): Promise<number | null> {
  const at = stamp(now);
  // The newest row is the one just added, and it has no history yet. When nothing was added, the newest one does.
  const added = `FROM records_requests r WHERE r.id = (SELECT MAX(id) FROM records_requests)
          AND NOT EXISTS (SELECT 1 FROM board_changes c WHERE c.kind = 'records' AND c.item_id = CAST(r.id AS TEXT))`;
  const [made] = await db.batch<{ id: number }>([
    db.prepare(`INSERT INTO records_requests (request_id, ${COLUMNS.join(', ')}, created_at, created_by, updated_at, updated_by) SELECT ?, ${COLUMNS.map(() => '?').join(', ')}, ?, ?, ?, ? WHERE ? IS NULL OR ${stillRecords(sharedOnly)} ?) ON CONFLICT DO NOTHING RETURNING id`)
      .bind(requestId, ...COLUMNS.map((c) => row[c]), at, actor, at, actor, requestId, requestId),
    ...(files ? [files.keep({ sql: `SELECT CAST(r.id AS TEXT) ${added}`, values: [] })] : []),
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT 'records', r.id, ?, ?, 'added' ${added}`).bind(at, actor),
    ...(files ? [files.told] : []),
  ]);
  return made.results[0]?.id ?? null;
}

/** Saves over `was`, and records each changed field. False when someone else saved it since, or this person can't see it any more, and then nothing is. */
export async function updateRecords(db: Database, pack: Pack, was: RecordsRow, row: Columns, actor: string, now = new Date(), sharedOnly = false, files?: Along): Promise<boolean> {
  const [old, next] = [recordsValues(was), recordsValues({ ...was, ...row })];
  const changed = RECORDS_FIELDS.map(([key]) => key).filter((key) => old[key] !== next[key]);
  if (!changed.length && !files) return true;
  const at = stamp(now);
  const found = [was.id, was.revision];
  const same = `WHERE id = ? AND revision = ?${sharedOnly ? LOG_NOT_KEPT : ''}`;
  const done = await db.batch<{ id: number }>([
    // The files and the history go first, while the old revision still matches.
    ...(files ? [files.keep({ sql: `SELECT CAST(id AS TEXT) FROM records_requests ${same}`, values: found }), files.told] : []),
    ...changed.map((key) =>
      db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new)
          SELECT 'records', id, ?, ?, 'changed', ?, ?, ? FROM records_requests ${same}`)
        .bind(at, actor, key, shownRecords(pack, key, old[key]) || null, shownRecords(pack, key, next[key]) || null, ...found)),
    changed.length
      ? db.prepare(`UPDATE records_requests SET ${COLUMNS.map((c) => `${c} = ?`).join(', ')}, revision = revision + 1, updated_at = ?, updated_by = ? ${same} RETURNING id`)
        .bind(...COLUMNS.map((c) => row[c]), at, actor, ...found)
      : db.prepare(`SELECT id FROM records_requests ${same}`).bind(...found),
  ]);
  return done[done.length - 1].results.length > 0;
}

/** Takes one that was added by mistake off the log, so it isn't counted, or puts it back. Nothing is deleted. One goes back only while its request is still a records request. */
export async function archiveRecords(db: Database, id: number, archived: boolean, actor: string, now = new Date(), sharedOnly = false): Promise<void> {
  const at = stamp(now);
  const [to, from] = archived ? [1, 0] : [0, 1];
  const may = (archived ? '' : ` AND (request_id IS NULL OR ${stillRecords(sharedOnly)} request_id))`) + (sharedOnly ? LOG_NOT_KEPT : '');
  await db.batch([
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT 'records', id, ?, ?, ? FROM records_requests WHERE id = ? AND archived = ?${may}`).bind(at, actor, archived ? 'archived' : 'restored', id, from),
    db.prepare(`UPDATE records_requests SET archived = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ? AND archived = ?${may}`).bind(to, at, actor, id, from),
  ]);
}

// The list: what's written down here, and what came in on the site.

/** A records request that someone sent on the site. */
export interface SiteRequest {
  id: string;
  title: string;
  status: string;
  created_at: string;
  contact_name: string | null;
  where_text: string | null;
  due_on: string | null;
}

export interface RecordsView {
  row: RecordsRow | null;
  /** The request on the desk, when it came in on the site. */
  request: SiteRequest | null;
  asked: string;
  due: string | null;
  /** 'closed' is one that was closed on the desk with no answer written down here. */
  outcome: Outcome | 'closed';
  answered: string | null;
  /** How long the answer took, counted as the deadline is. Null for one that was withdrawn, which got none. */
  took: number | null;
  /** The answer came after the deadline, or it's past and there's none yet. */
  late: boolean;
}

const SITE = `SELECT r.id, r.title, r.status, r.created_at, r.contact_name, r.where_text,
    (SELECT due_on FROM clocks WHERE request_id = r.id AND rule_id = 'records-request' ORDER BY id DESC LIMIT 1) AS due_on
  FROM requests r WHERE r.kind = 'records' AND r.spam_at IS NULL`;

/** What someone who can't open requests sent to only the board doesn't get. */
const NOT_KEPT = ' AND r.board_only IS NULL';
/** The same for what was written down about one of those requests. */
const LOG_NOT_KEPT = ' AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.id = records_requests.request_id AND r.board_only IS NOT NULL)';

/** The same, for a file on the log's record `id`: what has to hold while it's renamed or removed. */
export const stillShared = (id: string) => ({ sql: `EXISTS (SELECT 1 FROM records_requests WHERE id = CAST(? AS INTEGER)${LOG_NOT_KEPT})`, values: [id] });

export async function siteRequest(db: Database, id: string, sharedOnly = false): Promise<SiteRequest | null> {
  return db.prepare(`${SITE}${sharedOnly ? NOT_KEPT : ''} AND r.id = ?`).bind(id).first<SiteRequest>();
}

/** What the desk already knows about one sent on the site. Its deadline counts from that day, so the form doesn't ask for it. */
export const sentValues = (pack: Pack, s: SiteRequest) => ({ asked_on: dayOf(timeZoneOf(pack), s.created_at), came: 'site' }) as const;

function viewOf(pack: Pack, day: string, row: RecordsRow | null, request: SiteRequest | null): RecordsView {
  const asked = row?.asked_on || sentValues(pack, request!).asked_on;
  const due = request?.due_on || row?.due_on || null;
  const outcome = row ? row.outcome : request!.status === 'closed' ? 'closed' : 'open';
  const answered = row?.answered_on || null;
  const clock = recordsClock(pack);
  const took = answered === null || outcome === 'withdrawn' ? null : clock?.dayKind === 'business' ? businessDays(asked, answered) : daysBetween(asked, answered);
  const late = Boolean(due && (outcome === 'open' ? day > due : took !== null && answered! > due));
  return { row, request, asked, due, outcome, answered, took, late };
}

/** Every request on the log, the newest first. */
export async function recordsViews(db: Database, pack: Pack, day: string, sharedOnly = false): Promise<RecordsView[]> {
  const rows = (await db.prepare(`SELECT * FROM records_requests WHERE 1${sharedOnly ? LOG_NOT_KEPT : ''}`).all<RecordsRow>()).results;
  const sent = (await db.prepare(`${SITE}${sharedOnly ? NOT_KEPT : ''}`).all<SiteRequest>()).results;
  const logged = rows.filter((r) => !r.archived).map((r) => viewOf(pack, day, r, sent.find((s) => s.id === r.request_id) || null));
  // One that was taken off the log stays off, wherever it came from.
  const waiting = sent.filter((s) => !rows.some((r) => r.request_id === s.id)).map((s) => viewOf(pack, day, null, s));
  return [...logged, ...waiting].sort((a, b) => b.asked.localeCompare(a.asked) || (b.row?.id || 0) - (a.row?.id || 0));
}

export async function recordsView(db: Database, pack: Pack, day: string, row: RecordsRow): Promise<RecordsView> {
  return viewOf(pack, day, row, row.request_id ? await siteRequest(db, row.request_id) : null);
}

export async function archivedRecords(db: Database, sharedOnly = false): Promise<RecordsRow[]> {
  return (await db.prepare(`SELECT * FROM records_requests WHERE archived = 1${sharedOnly ? LOG_NOT_KEPT : ''} ORDER BY asked_on DESC, id DESC`).all<RecordsRow>()).results;
}

/** The day an owner who asked by certified mail, and paid any fee, can start to claim money for not getting an answer. Null when that can't happen. */
export function claimFrom(pack: Pack, v: RecordsView): string | null {
  const rule = pack.law?.requests?.certified;
  return rule && v.row?.came === 'certified' && v.outcome === 'open' ? dueDate(v.asked, rule.days, 'calendar') : null;
}

// The year in numbers, to read out at the annual meeting. It names nobody.

export interface RecordsYear {
  year: string;
  asked: number;
  inTime: number;
  late: number;
  open: number;
  /** Closed on the desk with no answer written down here. */
  closed: number;
  withdrawn: number;
  partly: number;
  withheld: number;
  nothing: number;
  fees: number;
  reasons: string[];
}

export function recordsYear(pack: Pack, views: RecordsView[], year: string): RecordsYear {
  const of = views.filter((v) => v.asked.startsWith(year));
  const n = (test: (v: RecordsView) => boolean) => of.filter(test).length;
  const answered = (v: RecordsView) => v.took !== null;
  const held = new Set(of.flatMap((v) => heldIds(v.row?.held || null)));
  return {
    year, asked: of.length, inTime: n((v) => answered(v) && !v.late), late: n((v) => answered(v) && v.late), open: n((v) => v.outcome === 'open'), closed: n((v) => v.outcome === 'closed'),
    withdrawn: n((v) => v.outcome === 'withdrawn'), partly: n((v) => v.outcome === 'partly'), withheld: n((v) => v.outcome === 'withheld'), nothing: n((v) => v.outcome === 'nothing'),
    fees: of.reduce((sum, v) => sum + (v.row?.fee_cents || 0), 0), reasons: holdReasons(pack.law?.requests).filter((r) => held.has(r.id)).map(shortReason),
  };
}

/** The year in a few sentences. */
export function yearWords(pack: Pack, y: RecordsYear): string {
  if (!y.asked) return `Nobody asked to see the association's records in ${y.year}.`;
  const clock = recordsClock(pack);
  const by = clock ? ` within ${clockWords(clock)}` : '';
  const say = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [`In ${y.year} the association got ${say(y.asked, 'request', 'requests')} to see its records.`];
  if (y.inTime + y.late) parts.push(clock ? `It answered ${y.inTime}${by}${y.late ? ` and ${y.late} later than that` : ''}.` : `It answered ${y.inTime + y.late}.`);
  if (y.open) parts.push(`${say(y.open, "isn't", "aren't")} answered yet.`);
  if (y.withdrawn) parts.push(`${say(y.withdrawn, 'was', 'were')} withdrawn.`);
  if (y.nothing) parts.push(`${say(y.nothing, 'was', 'were')} for something the association doesn't have.`);
  if (y.partly + y.withheld) {
    const what = [y.partly ? `Part of ${y.partly}` : '', y.withheld ? `${y.partly ? 'all' : 'All'} of ${y.withheld}` : ''].filter(Boolean).join(' and ');
    parts.push(`${what} was held back${y.reasons.length ? `: ${listWords(y.reasons.map((r) => r.charAt(0).toLowerCase() + r.slice(1)))}` : ''}.`);
  }
  parts.push(y.fees ? `Owners paid ${money(y.fees)} for copies.` : 'Nobody paid for copies.');
  return parts.join(' ');
}

export function recordsCsv(pack: Pack, views: RecordsView[], files: Map<string, BoardFile[]>): string {
  const rows = views.map((v) => {
    const values = v.row ? recordsValues(v.row) : { ...emptyRecords(), ...sentValues(pack, v.request!), who: v.request!.contact_name || '', what: v.request!.title };
    return [
      v.request?.id || v.row?.request_id || '',
      // Days stay as 2027-03-04, which spreadsheets read as dates.
      ...RECORDS_FIELDS.map(([key]) => (key.endsWith('_on') ? values[key] : key === 'outcome' && v.outcome === 'closed' ? 'Closed, with no answer written down' : key === 'links' ? documentsText(values.links, v.row ? files.get(String(v.row.id)) : []) : shownRecords(pack, key, values[key]))),
      v.due || '', v.took !== null && v.due ? (v.late ? 'Late' : 'In time') : '',
    ];
  });
  return toCsv([['Request', ...RECORDS_FIELDS.map(([, label]) => label), 'Answer due', 'In time'], ...rows]);
}

// The front page.

const CARD_AHEAD = 14;
const CARDS = 3;

/** A card for each request written down here that needs an answer soon. While one sent on the site has a clock running on the desk, that gets the card. */
export async function recordsNeeds(db: Database, pack: Pack, day: string, sharedOnly = false): Promise<Need[]> {
  if (!pack.board?.records) return [];
  const rows = (await db
    .prepare(`SELECT * FROM records_requests WHERE archived = 0 AND outcome = 'open' AND due_on <= ?${sharedOnly ? LOG_NOT_KEPT : ''}
        AND NOT EXISTS (SELECT 1 FROM clocks c JOIN requests q ON q.id = c.request_id WHERE c.request_id = records_requests.request_id AND c.stopped_on IS NULL AND q.status <> 'closed')
      ORDER BY due_on, id`)
    .bind(dueDate(day, CARD_AHEAD, 'calendar'))
    .all<RecordsRow>()).results;
  const cards = rows.slice(0, CARDS).map((r): Need => {
    const from = claimFrom(pack, viewOf(pack, day, r, null));
    return {
      tone: r.due_on! < day ? 'late' : 'soon',
      label: `${r.due_on! < day ? 'Was due' : 'Answer by'} ${dayLabel(r.due_on!)}`,
      title: 'Answer an owner who asked to see records',
      text: `They asked on ${dayLabel(r.asked_on)}.${from ? ` It came by certified mail, so once any fee is paid they can claim money from ${dayLabel(from)}.` : ''}`,
      href: `/desk/board/records/requests/${r.id}`,
      action: 'Open request',
      when: r.due_on!,
    };
  });
  const more = rows.length - cards.length;
  if (more) {
    cards.push({
      tone: rows[CARDS].due_on! < day ? 'late' : 'soon', label: `Next due ${dayLabel(rows[CARDS].due_on!)}`, title: `${more} more records request${more === 1 ? '' : 's'} to answer`, text: '',
      href: '/desk/board/records/requests', action: 'Open the list', when: rows[CARDS].due_on!,
    });
  }
  return cards;
}
