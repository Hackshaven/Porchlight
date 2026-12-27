// Reading and saving the dues planner's years: a plan with its costs, starting one from this year's
// budget or from another plan, changing many amounts at once, and writing down that the board adopted
// it. One record at a time is money-records.ts, and the arithmetic is dues.ts. See docs/dues.md.

import type { Database } from './db.ts';
import type { BudgetYear } from './budget.ts';
import { dayLabel } from './findings.ts';
import { duesFor, reportedLines, rulesFrom, TIMES, type Rules } from './dues.ts';
import { byHome, changedFields, listMoney, plainAmount, type Fund, type Line, type MoneyChoices, type MoneyColumns, type Plan } from './money-records.ts';
import { stamp } from './signin.ts';

/** The rules a plan goes by: the ones kept with it when it was adopted, or today's. */
export async function rulesOf(db: Database, plan?: Plan): Promise<Rules> {
  if (plan?.kept) return JSON.parse(plan.kept) as Rules;
  return rulesFrom(await listMoney(db, 'homes'), await listMoney(db, 'group'));
}

export async function linesOf(db: Database, plan: number, archived = false): Promise<Line[]> {
  return (await db.prepare('SELECT * FROM money_lines WHERE plan_id = ? AND archived = ? ORDER BY id').bind(plan, archived ? 1 : 0).all<Line>()).results;
}

/** Every plan that isn't archived, the latest year first, and the newest first within a year. */
export async function listPlans(db: Database): Promise<Plan[]> {
  return (await listMoney(db, 'plan')).sort((a, b) => b.year - a.year || b.id - a.id);
}

// Starting a year.

export type NewLine = Pick<Line, 'name' | 'flow' | 'group_id' | 'cents' | 'was_cents' | 'heading' | 'accounts' | 'fund_id' | 'rise_bp' | 'note'>;
export interface NewPlan extends Pick<Plan, 'year' | 'every' | 'rise_bp' | 'before_dues'> {
  lines: NewLine[];
}

const EMPTY: NewLine = { name: '', flow: 'cost', group_id: null, cents: null, was_cents: null, heading: null, accounts: null, fund_id: null, rise_bp: null, note: null };

/** This year's budget as the start of a plan. What goes to reserves comes from the report when it's there, and from the funds when it isn't. */
export function planFromBudget(b: BudgetYear, year: number, funds: Fund[], rules: Rules): NewPlan {
  const reported = Number(b.latest.period.slice(0, 4));
  const before = year === reported + 1;
  // With one group there is nothing to choose.
  const group_id = rules.groups.length === 1 ? rules.groups[0].id : null;
  const budgeted = reportedLines(b).filter((r) => r.row.annual);
  const told = budgeted.filter((r) => r.flow === 'cost' && r.reserve);
  const fund_id = told.length === 1 && funds.length === 1 ? funds[0].id : null;
  const lines = budgeted.map((r): NewLine => {
    const cents = Math.abs(r.row.annual);
    return { ...EMPTY, name: r.row.line.name, flow: r.flow, group_id, cents, was_cents: before ? cents : null, heading: r.heading, accounts: r.account, fund_id: r === told[0] ? fund_id : null };
  });
  const kept = told.length
    ? []
    : funds.filter((f) => f.yearly_cents).map((f): NewLine => {
        const already = f.yearly_from === null || f.yearly_from <= reported;
        return { ...EMPTY, name: `Into the ${f.name} reserve`, group_id, cents: f.yearly_cents, was_cents: before ? (already ? f.yearly_cents : 0) : null, heading: 'Reserves', fund_id: f.id };
      });
  return { year, every: 'month', rise_bp: null, before_dues: null, lines: [...lines, ...kept] };
}

/** Another plan as the start of one: next year's from this year's, or a second look at the same year. */
export function planFromPlan(plan: Plan, rules: Rules, lines: Line[], year: number): NewPlan {
  const [same, next] = [plan.year === year, plan.year + 1 === year];
  const paid = () => JSON.stringify(Object.fromEntries(duesFor(rules, lines, plan.every).each.map((cents, i) => [rules.homes[i].id, cents])));
  return {
    year,
    every: plan.every,
    rise_bp: plan.rise_bp,
    before_dues: same ? plan.before_dues : next && lines.length ? paid() : null,
    lines: lines.map((l) => ({ name: l.name, flow: l.flow, group_id: l.group_id, cents: l.cents, was_cents: same ? l.was_cents : next ? l.cents : null, heading: l.heading, accounts: l.accounts, fund_id: l.fund_id, rise_bp: l.rise_bp, note: same ? l.note : null })),
  };
}

/** Saves a new plan with all of its lines. The history says the plan was added, and not each line. */
export async function startPlan(db: Database, p: NewPlan, actor: string, now = new Date()): Promise<number> {
  const at = stamp(now);
  const names = Object.keys(EMPTY);
  const [made] = await db.batch<{ id: number }>([
    db.prepare('INSERT INTO money_plans (year, every, rise_bp, before_dues, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id').bind(p.year, p.every, p.rise_bp, p.before_dues, at, actor, at, actor),
    db.prepare("INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT 'plan', MAX(id), ?, ?, 'added' FROM money_plans").bind(at, actor),
    // IDs only go up, so the newest plan is the one just added.
    db.prepare(`INSERT INTO money_lines (plan_id, ${names.join(', ')}, created_at, created_by, updated_at, updated_by)
        SELECT (SELECT MAX(id) FROM money_plans), ${names.map((n) => `value ->> '${n}'`).join(', ')}, ?, ?, ?, ? FROM json_each(?) ORDER BY key`)
      .bind(at, actor, at, actor, JSON.stringify(p.lines)),
  ]);
  return made.results[0].id;
}

/** Adds a cost to a draft. Null when the board adopted the plan or someone archived it in the meantime, and then nothing is added. */
export async function addCost(db: Database, plan: number, row: MoneyColumns, actor: string, now = new Date()): Promise<number | null> {
  const at = stamp(now);
  const all: MoneyColumns = { ...row, plan_id: plan, created_at: at, created_by: actor, updated_at: at, updated_by: actor };
  const names = Object.keys(all);
  const open = 'WHERE EXISTS (SELECT 1 FROM money_plans WHERE id = ? AND adopted_on IS NULL AND archived = 0)';
  const [made] = await db.batch<{ id: number }>([
    db.prepare(`INSERT INTO money_lines (${names.join(', ')}) SELECT ${names.map(() => '?').join(', ')} ${open} RETURNING id`).bind(...Object.values(all), plan),
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what) SELECT 'line', (SELECT MAX(id) FROM money_lines), ?, ?, 'added' ${open}`).bind(at, actor, plan),
  ]);
  return made.results[0]?.id ?? null;
}

// Changing many costs at once.

export interface CostChange {
  line: Line;
  /** The revision the person was looking at. */
  seen: number;
  cents: number | null;
  group_id: number | null;
}

/** Saves the changes to a draft's costs, all or none. False when someone else changed one of them since, or the plan was adopted. */
export async function saveCosts(db: Database, changes: CostChange[], groupName: (id: number | null) => string | null, actor: string, now = new Date()): Promise<boolean> {
  if (!changes.length) return true;
  const at = stamp(now);
  const text = (cents: number | null) => (cents === null ? null : plainAmount(cents));
  const told = changes.flatMap(({ line, cents, group_id }) => [
    ...(cents === line.cents ? [] : [{ id: line.id, field: 'cents', old: text(line.cents), new: text(cents) }]),
    ...(group_id === line.group_id ? [] : [{ id: line.id, field: 'group_id', old: groupName(line.group_id), new: groupName(group_id) }]),
  ]);
  const rows = JSON.stringify(changes.map(({ line, seen, cents, group_id }) => ({ id: line.id, seen, cents, group_id })));
  const all = `(SELECT COUNT(*) FROM json_each(?) j JOIN money_lines l ON l.id = j.value ->> 'id' AND l.revision = j.value ->> 'seen' AND l.archived = 0
      JOIN money_plans p ON p.id = l.plan_id AND p.adopted_on IS NULL AND p.archived = 0) = ?`;
  const [, done] = await db.batch<{ id: number }>([
    // The history goes first, while the old revisions still match.
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new)
        SELECT 'line', value ->> 'id', ?, ?, 'changed', value ->> 'field', value ->> 'old', value ->> 'new' FROM json_each(?) WHERE ${all} ORDER BY key`)
      .bind(at, actor, JSON.stringify(told), rows, changes.length),
    db.prepare(`UPDATE money_lines SET cents = c.cents, group_id = c.group_id, revision = revision + 1, updated_at = ?, updated_by = ?
        FROM (SELECT value ->> 'id' AS id, value ->> 'cents' AS cents, value ->> 'group_id' AS group_id FROM json_each(?) WHERE ${all}) AS c
        WHERE money_lines.id = c.id RETURNING money_lines.id`)
      .bind(at, actor, rows, rows, changes.length),
  ]);
  return done.results.length > 0;
}

// The board's vote.

const revisions = (table: string, where: string) => `COALESCE((SELECT GROUP_CONCAT(v) FROM (SELECT id || '.' || revision AS v FROM ${table} WHERE ${where} ORDER BY id)), '')`;
/** What a plan's dues are worked out from, besides the plan itself: its costs and the rules, each by its revision. */
const WORKED_FROM = [revisions('money_lines', 'plan_id = money_plans.id AND archived = 0'), revisions('money_homes', 'archived = 0'), revisions('money_groups', 'archived = 0')].join(" || '/' || ");

/** Changes whenever the dues could. Read it before the costs and the rules, so that a change in between shows. */
export async function workedFrom(db: Database, plan: number): Promise<string> {
  return (await db.prepare(`SELECT ${WORKED_FROM} AS v FROM money_plans WHERE id = ?`).bind(plan).first<{ v: string }>())?.v ?? '';
}

// What someone brings back in a spreadsheet.

/** What a file's rows are compared with besides what the dues are worked out from: the plan's archived costs, and the reserve funds. */
const COMPARED_WITH = [revisions('money_lines', 'plan_id = money_plans.id AND archived = 1'), revisions('money_funds', 'archived = 0')].join(" || '/' || ");
const SHEET_FROM = `${WORKED_FROM} || '/' || ${COMPARED_WITH}`;

/** Changes whenever what a file would do could. `worked` is from workedFrom. Read this before the archived costs and the funds. */
export async function sheetFrom(db: Database, plan: number, worked: string): Promise<string> {
  return `${worked}/${(await db.prepare(`SELECT ${COMPARED_WITH} AS v FROM money_plans WHERE id = ?`).bind(plan).first<{ v: string }>())?.v ?? ''}`;
}

export interface SheetSave {
  edits: Array<{ line: Line; row: MoneyColumns }>;
  adds: MoneyColumns[];
  /** Costs to take off the plan. They're archived, as they would be from their own page. */
  drops: Line[];
}

/** A list as JSON, in pieces the database takes: a value it's given can be 2 MB at most, and a file can hold more. */
function pieces(list: unknown[]): string[] {
  const out: string[] = [];
  let [part, size]: [string[], number] = [[], 0];
  for (const x of list) {
    const json = JSON.stringify(x);
    const bytes = new TextEncoder().encode(json).length + 1;
    if (part.length && size + bytes > 1_500_000) {
      out.push(`[${part.join(',')}]`);
      [part, size] = [[], 0];
    }
    part.push(json);
    size += bytes;
  }
  return part.length ? [...out, `[${part.join(',')}]`] : out;
}

/** Saves what a person picked from a file, all or none. False when a cost, a rule or a fund changed since `from` was read (sheetFrom), or when someone saved, adopted or archived the plan since `plan` was. */
export async function saveSheet(db: Database, plan: Pick<Plan, 'id' | 'revision'>, from: string, { edits, adds, drops }: SheetSave, choices: MoneyChoices, actor: string, now = new Date()): Promise<boolean> {
  const at = stamp(now);
  const names = Object.keys(EMPTY);
  const same = `EXISTS (SELECT 1 FROM money_plans WHERE id = ? AND revision = ? AND adopted_on IS NULL AND archived = 0 AND ${SHEET_FROM} = ?)`;
  const told = [
    ...edits.flatMap(({ line, row }) => changedFields('line', line, row, choices).map((c) => ({ id: line.id, what: 'changed', ...c }))),
    ...drops.map((l) => ({ id: l.id, what: 'archived' })),
  ];
  const by = [at, actor];
  /** `sql` for a list, whose rows it takes as its last value. */
  const forAll = (list: unknown[], sql: string, ...values: unknown[]) => pieces(list).map((json) => db.prepare(sql).bind(...values, json));
  try {
    await db.batch([
      // The first statement fails when something moved, and then the database undoes the whole batch.
      db.prepare(`SELECT json(CASE WHEN ${same} THEN '1' ELSE 'changed' END)`).bind(plan.id, plan.revision, from),
      ...forAll(told, `INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new, via)
          SELECT 'line', value ->> 'id', ?, ?, value ->> 'what', value ->> 'field', value ->> 'old', value ->> 'new', 'import' FROM json_each(?) ORDER BY key`, ...by),
      ...forAll(edits.map(({ line, row }) => ({ ...row, id: line.id })), `UPDATE money_lines SET ${names.map((n) => `${n} = c.value ->> '${n}'`).join(', ')}, revision = revision + 1, updated_at = ?, updated_by = ?
          FROM json_each(?) AS c WHERE money_lines.id = c.value ->> 'id'`, ...by),
      ...forAll(drops.map((l) => l.id), 'UPDATE money_lines SET archived = 1, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id IN (SELECT value FROM json_each(?))', ...by),
      ...forAll(adds, `INSERT INTO money_lines (plan_id, ${names.join(', ')}, created_at, created_by, updated_at, updated_by)
          SELECT ?, ${names.map((n) => `value ->> '${n}'`).join(', ')}, ?, ?, ?, ? FROM json_each(?) ORDER BY key`, plan.id, ...by, ...by),
      // IDs only go up, so the newest lines are the ones just added.
      db.prepare("INSERT INTO board_changes (kind, item_id, at, actor, what, via) SELECT 'line', id, ?, ?, 'added', 'import' FROM (SELECT id FROM money_lines ORDER BY id DESC LIMIT ?) ORDER BY id")
        .bind(...by, adds.length),
    ]);
    return true;
  } catch (err) {
    const still = await db.prepare(`SELECT ${same} AS yes`).bind(plan.id, plan.revision, from).first<{ yes: number }>();
    if (still?.yes) throw err;
    return false;
  }
}

/**
 * Writes down the day the board adopted a plan and keeps the rules it was worked out with, or with no
 * day makes it a draft again. False when someone saved it since. Adopting also takes what the dues
 * were worked out from, so a cost or a rule that changed since stops it.
 */
export async function settlePlan(db: Database, plan: Plan, vote: { day: string; from: string } | null, rules: Rules, actor: string, now = new Date()): Promise<boolean> {
  const at = stamp(now);
  const day = vote && vote.day;
  const where = `WHERE id = ? AND revision = ? AND archived = 0${vote ? ` AND ${WORKED_FROM} = ?` : ''}`;
  const same = [plan.id, plan.revision, ...(vote ? [vote.from] : [])];
  const [, done] = await db.batch<{ id: number }>([
    db.prepare(`INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new)
        SELECT 'plan', id, ?, ?, 'changed', 'adopted_on', ?, ? FROM money_plans ${where}`)
      .bind(at, actor, plan.adopted_on && dayLabel(plan.adopted_on), day && dayLabel(day), ...same),
    db.prepare(`UPDATE money_plans SET adopted_on = ?, kept = ?, revision = revision + 1, updated_at = ?, updated_by = ? ${where} RETURNING id`)
      .bind(day, day && JSON.stringify(rules), at, actor, ...same),
  ]);
  return done.results.length > 0;
}

export const writtenDues = (plan: Pick<Plan, 'before_dues'>) => byHome<number>(plan.before_dues);

/** When how often dues are billed changes, the ones written down for the year before change with it, except where someone typed another amount. */
export function rebilled(was: Plan, next: MoneyColumns): MoneyColumns {
  const { every, before_dues } = next as unknown as Pick<Plan, 'every' | 'before_dues'>;
  if (every === was.every || !before_dues) return next;
  const old = writtenDues(was);
  const dues = Object.entries(writtenDues({ before_dues })).map(([id, cents]) => [id, cents === old[id] ? Math.round((cents * TIMES[was.every]) / TIMES[every]) : cents]);
  return { ...next, before_dues: JSON.stringify(Object.fromEntries(dues)) };
}
