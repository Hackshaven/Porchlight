// The manager's monthly reports in the records database: saving what was read, comparing one with
// the last, and the questions a person has kept, asked or left out. See docs/reports.md.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { ReportKind } from './report-text.ts';
import type { FinancialData } from './financials.ts';
import type { ManagementData } from './management.ts';
import { checkFinancials, lateMonths } from './financial-checks.ts';
import { checkManagement } from './management-checks.ts';
import { listWords, monthLabel, type Finding } from './findings.ts';
import { dayOf, dueDate } from './clocks.ts';
import { timeZoneOf } from './requests.ts';
import { stamp } from './signin.ts';
import { saleFindings, type Sale } from './property.ts';

interface ReportBase {
  id: number;
  /** YYYY-MM */
  period: string;
  as_of: string;
  source: string | null;
  created_at: string;
  created_by: string;
}
export interface FinancialReport extends ReportBase {
  kind: 'financial';
  data: FinancialData;
}
export interface ManagementReport extends ReportBase {
  kind: 'management';
  data: ManagementData;
}
export type Report = FinancialReport | ManagementReport;

/** Reports read at once: about four years of both kinds. */
const MOST_REPORTS = 100;

type ReportRow = ReportBase & { kind: ReportKind; data: string };

const toReport = (row: ReportRow): Report => ({ ...row, data: JSON.parse(row.data) }) as Report;

export async function addReport(db: Database, data: { kind: 'financial'; data: FinancialData } | { kind: 'management'; data: ManagementData }, source: string | null, actor: string, now = new Date()): Promise<number> {
  const asOf = data.kind === 'financial' ? data.data.asOf : data.data.date;
  const row = await db
    .prepare('INSERT INTO board_reports (kind, period, as_of, data, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(data.kind, asOf.slice(0, 7), asOf, JSON.stringify(data.data), source, stamp(now), actor)
    .first<{ id: number }>();
  return row!.id;
}

/** Takes a report off the list. The row stays, marked removed, with who did it. */
export async function removeReport(db: Database, id: number, actor: string, now = new Date()): Promise<void> {
  await db.prepare('UPDATE board_reports SET removed_at = ?, removed_by = ? WHERE id = ? AND removed_at IS NULL').bind(stamp(now), actor, id).run();
}

export interface Reports {
  /** The last version of each month's financial report, oldest first. */
  financials: FinancialReport[];
  /** The last version of each management report, oldest first. */
  management: ManagementReport[];
  /** Versions that a later one replaced, oldest first. */
  earlier: Report[];
}

export async function listReports(db: Database): Promise<Reports> {
  const rows = await db
    .prepare(`SELECT id, kind, period, as_of, data, source, created_at, created_by FROM
      (SELECT * FROM board_reports WHERE removed_at IS NULL ORDER BY as_of DESC, id DESC LIMIT ?) ORDER BY as_of, id`)
    .bind(MOST_REPORTS)
    .all<ReportRow>();
  const all = rows.results.map(toReport);
  // Two management reports can fall in one month, so they are told apart by their date.
  const same = (r: Report) => `${r.kind}:${r.kind === 'financial' ? r.period : r.as_of}`;
  const last = new Map(all.map((r) => [same(r), r.id]));
  const current = all.filter((r) => last.get(same(r)) === r.id);
  return {
    financials: current.filter((r) => r.kind === 'financial'),
    management: current.filter((r) => r.kind === 'management'),
    earlier: all.filter((r) => last.get(same(r)) !== r.id),
  };
}

export const REPORT_WORDS: Record<ReportKind, string> = { financial: 'financial report', management: 'management report' };

/** Months whose report should have come and hasn't, for each kind the pack expects. */
export function lateReports(pack: Pack, reports: Reports, day: string): Array<{ kind: ReportKind; late: string[]; next: { period: string; due: string } }> {
  const settings = pack.board?.reports;
  const out: ReturnType<typeof lateReports> = [];
  for (const [kind, schedule, have] of [
    ['financial', settings?.financials, reports.financials],
    ['management', settings?.management, reports.management],
  ] as const) {
    if (schedule) out.push({ kind, ...lateMonths(have.map((r) => r.period), schedule, day) });
  }
  return out;
}

/** What the reports raise together, questions first: missing months, then the figures, then the manager's report. */
export function reportFindings(pack: Pack, reports: Reports, day: string, sales: Sale[] = []): { late: Finding[]; money: Finding[]; management: Finding[] } {
  const financials = reports.financials.map((r) => r.data);
  return {
    late: lateReports(pack, reports, day)
      .filter((l) => l.late.length)
      .map(({ kind, late }) => {
        const months = listWords(late.map(monthLabel));
        const word = `${REPORT_WORDS[kind]}${late.length === 1 ? '' : 's'}`;
        return {
          key: `late:${kind}:${late.join(',')}`,
          level: 'ask' as const,
          title: `The ${word} for ${months} ${late.length === 1 ? "isn't" : "aren't"} here`,
          text: `Each month's is expected by day ${pack.board!.reports![kind === 'financial' ? 'financials' : 'management']!.due} of the next month. If it came, add it; if not, ask for it.`,
          question: `Please send the board the ${word} for ${months}.`,
        };
      }),
    money: [...saleFindings(pack, sales, reports.financials), ...checkFinancials(financials, { day, insuredLimit: pack.board?.reports?.insuredLimit ? pack.board.reports.insuredLimit * 100 : undefined })],
    management: checkManagement(reports.management.map((r) => r.data), { day, financials }),
  };
}

export interface ReportsWaiting {
  /** Months whose report should be here and isn't. */
  late: Array<{ kind: ReportKind; late: string[] }>;
  /** The next one coming, for each kind the pack expects. */
  next: Array<{ kind: ReportKind; period: string; due: string }>;
  /** The newest report, when it came in the last two weeks and nobody has gone through the questions since. */
  fresh?: { id: number; kind: ReportKind; period: string; as_of: string };
  /** Questions ready to send, and ones the manager answered that nobody on the board has settled. */
  ready: number;
  replied: number;
}

/** What the reports need from someone, without reading any report's figures: the front page asks on every visit. */
export async function reportsWaiting(db: Database, pack: Pack, day: string): Promise<ReportsWaiting> {
  const rows = (await db.prepare('SELECT id, kind, period, as_of, created_at FROM board_reports WHERE removed_at IS NULL ORDER BY id DESC LIMIT ?').bind(MOST_REPORTS).all<{ id: number; kind: ReportKind; period: string; as_of: string; created_at: string }>()).results;
  const settings = pack.board?.reports;
  const late: ReportsWaiting['late'] = [];
  const next: ReportsWaiting['next'] = [];
  for (const [kind, schedule] of [['financial', settings?.financials], ['management', settings?.management]] as const) {
    // With no report yet, only a schedule that says where it starts says which one is next.
    if (!schedule || !(rows.length || schedule.from)) continue;
    const months = lateMonths(rows.filter((r) => r.kind === kind).map((r) => r.period), schedule, day);
    // A board that has never added a report isn't behind on them yet.
    if (rows.length && months.late.length) late.push({ kind, late: months.late });
    next.push({ kind, ...months.next });
  }
  const q = await db.prepare("SELECT SUM(status = 'kept') AS ready, SUM(status = 'asked' AND reply_done) AS replied, MAX(updated_at) AS last FROM board_questions").first<{ ready: number | null; replied: number | null; last: string | null }>();
  const [newest] = rows;
  const isNew = newest && newest.created_at > (q?.last || '') && dayOf(timeZoneOf(pack), newest.created_at) >= dueDate(day, -14, 'calendar');
  return { late, next, ...(isNew ? { fresh: newest } : {}), ready: q?.ready || 0, replied: q?.replied || 0 };
}

export const allFindings = (f: ReturnType<typeof reportFindings>): Finding[] => [...f.late, ...f.money, ...f.management];

// Questions for the manager.

export type QuestionStatus = 'kept' | 'dropped' | 'asked' | 'answered';

export interface QuestionRow {
  id: number;
  key: string;
  text: string;
  status: QuestionStatus;
  answer: string | null;
  asked_on: string | null;
  updated_at: string;
  updated_by: string;
  /** What the manager wrote back, kept apart from `answer`, which is the board's own record. */
  reply: string | null;
  reply_at: string | null;
  reply_by: string | null;
  /** 1 once the manager says that's the whole answer. */
  reply_done: number;
}

/** A question as the manager sees it: never the board's own record of the answer. */
export type SentQuestion = Pick<QuestionRow, 'id' | 'text' | 'reply' | 'reply_at' | 'reply_by' | 'reply_done'> & { status: 'asked' | 'answered'; asked_on: string };

export const QUESTION_MAX = 1500;
const KEY_MAX = 200;
export const tidyQuestion = (v: unknown) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, QUESTION_MAX);

/** Answered and left-out questions shown on the page, newest first. Open ones are always all there. */
const MOST_CLOSED = 300;

/** Every question still open, and the latest closed ones, oldest first. */
export async function listQuestions(db: Database): Promise<QuestionRow[]> {
  return (await db
    .prepare(`SELECT id, key, text, status, answer, asked_on, updated_at, updated_by, reply, reply_at, reply_by, reply_done FROM board_questions
      WHERE status IN ('kept', 'asked') OR id IN (SELECT id FROM board_questions WHERE status IN ('answered', 'dropped') ORDER BY id DESC LIMIT ?) ORDER BY id`)
    .bind(MOST_CLOSED)
    .all<QuestionRow>()).results;
}

/** Settled questions the manager's page keeps, the last ones settled first. */
const MOST_SETTLED = 50;

/** The questions the board has sent: open ones by when they were asked, settled ones by when they were settled, oldest first. Ones it only drafted or left out aren't here. */
export async function sentQuestions(db: Database): Promise<SentQuestion[]> {
  return (await db
    .prepare(`SELECT id, text, status, asked_on, reply, reply_at, reply_by, reply_done FROM board_questions WHERE asked_on IS NOT NULL
      AND (status = 'asked' OR id IN (SELECT id FROM board_questions WHERE status = 'answered' AND asked_on IS NOT NULL ORDER BY updated_at DESC, id DESC LIMIT ?))
      ORDER BY CASE status WHEN 'answered' THEN updated_at ELSE asked_on END, id`)
    .bind(MOST_SETTLED)
    .all<SentQuestion>()).results;
}

/** Whether a sent question waits on the manager: nothing has come, or the board needs the rest. */
export const waitsOnManager = (q: Pick<SentQuestion, 'status' | 'reply_done'>): boolean => q.status === 'asked' && !q.reply_done;

/** Findings with a draft question that nobody has ever kept or left out, however long ago. */
export async function suggestedQuestions(db: Database, findings: Finding[]): Promise<Finding[]> {
  const decided = new Set((await db.prepare('SELECT key FROM board_questions').all<{ key: string }>()).results.map((q) => q.key));
  return findings.filter((f) => f.level === 'ask' && f.question && !decided.has(f.key.slice(0, KEY_MAX)));
}

/** Keeps or leaves out suggested questions, with whatever wording the reviewer gave them. */
export async function decideQuestions(db: Database, chosen: Array<{ key: string; text: string; keep: boolean }>, actor: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  const rows = chosen.map((c) => ({ ...c, text: tidyQuestion(c.text) })).filter((c) => c.text);
  if (!rows.length) return;
  await db.batch(rows.map((c) =>
    // Someone else may have decided the same one a moment ago. Theirs stands.
    db.prepare('INSERT INTO board_questions (key, text, status, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING')
      .bind(c.key.slice(0, KEY_MAX), c.text, c.keep ? 'kept' : 'dropped', at, actor, at, actor)));
}

/** Adds a question a person wrote. */
export async function addQuestion(db: Database, text: string, actor: string, now = new Date()): Promise<boolean> {
  const clean = tidyQuestion(text);
  if (clean.length < 5) return false;
  await decideQuestions(db, [{ key: `own:${crypto.randomUUID()}`, text: clean, keep: true }], actor, now);
  return true;
}

/** Marks every kept question as asked on `day`, once a person has sent them. */
export async function markAsked(db: Database, ids: number[], day: string, actor: string, now = new Date()): Promise<void> {
  if (!ids.length) return;
  await db.prepare("UPDATE board_questions SET status = 'asked', asked_on = ?, reply_done = 0, updated_at = ?, updated_by = ? WHERE status = 'kept' AND id IN (SELECT value FROM json_each(?))")
    .bind(day, stamp(now), actor, JSON.stringify(ids)).run();
}

/** The board's word on what the manager wrote back: it settles the question, or the board still needs the rest. */
export async function settleReply(db: Database, id: number, settled: boolean, actor: string, now = new Date()): Promise<void> {
  await db
    .prepare(settled
      ? "UPDATE board_questions SET status = 'answered', updated_at = ?, updated_by = ? WHERE id = ? AND status = 'asked' AND reply_done"
      : "UPDATE board_questions SET status = 'asked', reply_done = 0, updated_at = ?, updated_by = ? WHERE id = ? AND status IN ('asked', 'answered') AND reply_at IS NOT NULL")
    .bind(stamp(now), actor, id)
    .run();
}

/** Changes a question's wording, or moves it back to the list or off it. Answers are in question-files.ts. */
export async function updateQuestion(db: Database, id: number, change: { text: string } | { status: 'kept' | 'dropped' }, actor: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  if ('text' in change) {
    const text = tidyQuestion(change.text);
    if (text.length < 5) return;
    await db.prepare("UPDATE board_questions SET text = ?, updated_at = ?, updated_by = ? WHERE id = ? AND status = 'kept'").bind(text, at, actor, id).run();
  } else await db.prepare('UPDATE board_questions SET status = ?, updated_at = ?, updated_by = ? WHERE id = ?').bind(change.status, at, actor, id).run();
}
