// The addresses for the dues planner, under /desk/board/money/dues. money-routes.ts passes them on
// once it has the reports. Someone who may only look gets the same pages without the forms, and
// index.ts turns their forms away before anything here runs.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { BoardHttp } from './board-routes.ts';
import { has, type BoardContext } from './pages-board.ts';
import { changesFor, STALE_EDIT } from './board.ts';
import { budgetYear, contractsFor, type BudgetRow, type BudgetYear, type LineContract } from './budget.ts';
import { isDay } from './clocks.ts';
import { contractViews, listContracts, readAmount, type VendorContract } from './contracts.ts';
import { checksOf } from './dues-checks.ts';
import { duesBefore, duesFor, reportedLines, yearsAhead, type Rules } from './dues.ts';
import { compareCosts, costsWith, readCostFile, readKept, SHEET_LIMIT, type CostFile } from './dues-import.ts';
import { addCost, linesOf, listPlans, planFromBudget, planFromPlan, rebilled, rulesOf, saveCosts, saveSheet, settlePlan, sheetFrom, startPlan, workedFrom, writtenDues, type CostChange, type NewPlan } from './dues-records.ts';
import { duesWorkbook, namedIn } from './dues-sheet.ts';
import { yearOf } from './financial-checks.ts';
import { listWords, monthLabel } from './findings.ts';
import { addMoney, archiveMoney, getMoney, isYear, listMoney, moneyValues, readMoney, readPercent, updateMoney, type DuesKind, type Line, type MoneyChoices, type MoneyColumns, type MoneyRows, type MoneyValues, type Plan } from './money-records.ts';
import {
  costsHref, costsPage, duesStart, groupChoices, groupHref, groupPage, homesHref, homesPage, lineChoices, lineHref, linePage, newGroupPage, newHomesPage, newLinePage, ownersPage,
  planChoices, planHref, planPage, planTitle, riseBox, RULES, rulesPage, startPage, voteSeen, type Reference, type Rises, type StartChoices, type TypedCosts,
} from './pages-dues.ts';
import { askFirst, firstPicks, pickOf, reviewPage, sheetPage } from './pages-dues-sheet.ts';
import { DUES, hiddenFrom, readsNotes, type EditOptions } from './pages-money.ts';
import { codesIn, isLine } from './reserves.ts';
import type { FinancialReport } from './reports.ts';
import { XLSX_TYPE } from './xlsx.ts';

const ADOPTED = 'The board adopted this plan, so its numbers stay as they are. To change them, make it a draft again first.';
const ARCHIVED = 'This plan is archived. Bring it back to change it.';
const MOVED = "Someone changed this plan or the rules while you had it open, so the vote isn't written down yet. The page now shows the latest dues. Check them and write it down again.";
const LOOKED = "Someone changed this plan or the rules after you looked, so nothing was saved. This is what the file would change now. Check it and save again.";
/** Where a spreadsheet comes back in. Its form is bigger than the others. */
export const isSheetPath = (path: string) => path.startsWith(DUES) && /^\/\d+\/spreadsheet$/.test(path.slice(DUES.length));
/** Why a plan and its costs can't change, if they can't. */
const closed = (p: Plan) => (p.archived ? ARCHIVED : p.adopted_on ? ADOPTED : null);

export async function duesRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, financials: FinancialReport[], now: Date): Promise<Response> {
  const report = financials[financials.length - 1];
  const whole = url.searchParams.get('history') === 'all';
  const history = (kind: DuesKind, id: number) => changesFor(db, kind, String(id), whole ? 0 : undefined, hiddenFrom(ctx));
  const nothingToSend = () => http.refused(405, 'Nothing to send here.');
  const seen: EditOptions = { saved: url.searchParams.has('saved'), wholeHistory: whole };
  const field = (key: string) => form!.get(key);
  const rest = path.slice(DUES.length + 1);

  /** Archives, restores or saves a record from its own page. `show` draws that page again, with what went wrong. */
  const change = async <K extends DuesKind>(kind: K, row: MoneyRows[K], here: string, choices: MoneyChoices | undefined, show: (fresh: MoneyRows[K], options: EditOptions) => Promise<string>, settle = (next: MoneyColumns) => next): Promise<Response> => {
    const step = String(field('form-action') || '');
    if (step === 'archive' || step === 'restore') {
      const done = await archiveMoney(db, kind, row.id, step === 'archive', ctx.staff, now);
      const fresh = (await getMoney(db, kind, row.id))!;
      return done || Boolean(fresh.archived) === (step === 'archive') ? http.redirect(here) : http.page(await show(fresh, { problems: [STALE_EDIT] }), 409);
    }
    const { values, row: next, problems } = readMoney(kind, boxes(form!, choices), choices);
    // The page that comes back carries the latest revision, so this is said before what's wrong with the form.
    const again = async (text: string[], status: number) => http.page(await show(status === 409 ? (await getMoney(db, kind, row.id))! : row, { problems: text, values }), status);
    if (String(field('form-seen')) !== String(row.revision)) return again([STALE_EDIT, ...problems], 409);
    if (!next) return again(problems, 422);
    return (await updateMoney(db, kind, row, settle(next), ctx.staff, now, undefined, choices)) ? http.redirect(`${here}?saved=1`) : again([STALE_EDIT], 409);
  };
  const addRule = async (kind: 'homes' | 'group', choices: MoneyChoices | undefined, show: (values: MoneyValues, problems: string[]) => string): Promise<Response> => {
    const { values, row, problems } = readMoney(kind, boxes(form!, choices), choices);
    if (!row) return http.page(show(values, problems), 422);
    await addMoney(db, kind, row, ctx.staff, now);
    return http.redirect(RULES);
  };

  // The rules.
  if (path === RULES || path.startsWith(`${RULES}/`)) {
    const rules = await rulesOf(db);
    if (path === RULES) {
      if (form) return nothingToSend();
      return http.page(rulesPage(pack, ctx, rules, { homes: await listMoney(db, 'homes', true), groups: await listMoney(db, 'group', true) }));
    }
    const [, kind, id] = /^\/(homes|groups)\/(new|[1-9]\d{0,9})$/.exec(path.slice(RULES.length)) || [];
    if (kind === 'homes') {
      if (id === 'new') {
        const show = (values: MoneyValues, problems: string[] = []) => newHomesPage(pack, ctx, values, problems);
        return form ? addRule('homes', undefined, show) : http.page(show(moneyValues('homes')));
      }
      const homes = await getMoney(db, 'homes', Number(id));
      if (!homes) return http.notFound();
      const show = async (fresh: typeof homes, options: EditOptions) => homesPage(pack, ctx, fresh, await history('homes', fresh.id), options);
      return form ? change('homes', homes, homesHref(homes.id), undefined, show) : http.page(await show(homes, seen));
    }
    if (kind === 'groups') {
      const choices = groupChoices(rules);
      if (id === 'new') {
        // Without a kind of home there is nobody to pick.
        if (!rules.homes.length) return http.redirect(RULES);
        const show = (values: MoneyValues, problems: string[] = []) => newGroupPage(pack, ctx, rules, values, problems);
        return form ? addRule('group', choices, show) : http.page(show(moneyValues('group', { split: 'each' })));
      }
      const group = await getMoney(db, 'group', Number(id));
      if (!group) return http.notFound();
      const show = async (fresh: typeof group, options: EditOptions) => {
        const draft = (await listPlans(db)).find((p) => !p.adopted_on);
        const dues = draft && duesFor(rules, await linesOf(db, draft.id), draft.every);
        const cents = dues?.groups.find((g) => g.group?.id === fresh.id)?.cents;
        return groupPage(pack, ctx, fresh, rules, draft && cents !== undefined ? { plan: draft, cents } : null, await history('group', fresh.id), options);
      };
      return form ? change('group', group, groupHref(group.id), choices, show) : http.page(await show(group, seen));
    }
    return http.notFound();
  }

  // What the manager's reports and the contracts say, for the pages that set a cost beside them.
  const vendors: VendorContract[] = has(ctx, 'contracts') ? await listContracts(db) : [];
  const budget: BudgetYear | null = report ? budgetYear(yearOf(financials.map((r) => r.data)), []) : null;
  const plans = await listPlans(db);

  // Starting one.
  if (rest === 'new') {
    const rules = await rulesOf(db);
    if (!rules.homes.length || !rules.groups.length) return http.redirect(DUES);
    const reported = budget && Number(budget.latest.period.slice(0, 4));
    const choices: StartChoices = [
      ...(budget ? [['report', `The ${reported} budget`, `From the ${monthLabel(report!.period)} report. Then choose who pays for each line.`] as StartChoices[number]] : []),
      ...plans.map((p): StartChoices[number] => [String(p.id), planTitle(p), `${p.adopted_on ? 'Adopted' : 'A draft'}. Its costs and who pays for them are copied.`]),
      ['nothing', 'Nothing', 'Add each cost yourself.'],
    ];
    const next = String((plans[0] ? plans[0].year : reported ?? Number(ctx.today.slice(0, 4))) + 1);
    if (!form) {
      const from = url.searchParams.get('from') || '';
      return http.page(startPage(pack, ctx, { year: next, from: choices.some(([v]) => v === from) ? from : plans[0] ? String(plans[0].id) : choices[0][0] }, choices));
    }
    const asked = { year: String(field('year') || '').trim().slice(0, 4), from: String(field('from') || '') };
    const problems = [
      ...(isYear(asked.year) ? [] : ['Write the year, such as 2028.']),
      ...(choices.some(([v]) => v === asked.from) ? [] : ['Choose what it starts from.']),
    ];
    if (problems.length) return http.page(startPage(pack, ctx, asked, choices, problems), 422);
    const year = Number(asked.year);
    const old = plans.find((p) => String(p.id) === asked.from);
    const start: NewPlan = old
      ? planFromPlan(old, await rulesOf(db, old), await linesOf(db, old.id), year)
      : asked.from === 'report'
        ? planFromBudget(budget!, year, await listMoney(db, 'fund'), rules)
        : { year, every: 'month', rise_bp: null, before_dues: null, lines: [] };
    const id = await startPlan(db, start, ctx.staff, now);
    // From another plan, who pays is settled already, so the dues are what to see first.
    return http.redirect(old ? planHref(id) : costsHref(id));
  }

  const [, planId, more = ''] = /^([1-9]\d{0,9})(\.xlsx|\/owners|\/spreadsheet|\/costs(?:\/(?:new|[1-9]\d{0,9}))?)?$/.exec(rest) || [];
  if (rest && !planId) return http.notFound();
  const plan = rest ? await getMoney(db, 'plan', Number(planId)) : plans[0] || null;
  if (!plan) {
    if (rest) return http.notFound();
    return form ? nothingToSend() : http.page(duesStart(pack, ctx, await rulesOf(db), await listMoney(db, 'plan', true)));
  }
  if (!rest && form) return nothingToSend();

  /** What the dues of a plan are worked out from, and what they come to. */
  const workOut = async (p: Plan) => {
    const from = await workedFrom(db, p.id);
    const [rules, lines, written] = [await rulesOf(db, p), await linesOf(db, p.id), writtenDues(p)];
    return { from, rules, lines, written, dues: duesFor(rules, lines, p.every), before: duesBefore(rules, lines, p.every, written) };
  };
  const worked = await workOut(plan);
  const { from, rules, lines, dues, before } = worked;
  const contracts = contractsOf(lines, budget, vendors, plan.year);

  if (more === '.xlsx') {
    if (form) return nothingToSend();
    const seen = referencesOf(lines, budget, plan.year);
    const shown = readsNotes(ctx) ? lines : lines.map((l) => ({ ...l, note: null }));
    const book = duesWorkbook({ plan, title: planTitle(plan), site: pack.community.name, day: ctx.today, rules, lines: shown, dues, before, written: worked.written, seen, funds: await listMoney(db, 'fund') });
    return http.download(book, `dues-${plan.year}.xlsx`, XLSX_TYPE);
  }
  if (more === '/owners') return form ? nothingToSend() : http.page(ownersPage(pack, ctx, plan, rules, dues, before, lines));

  // One plan. The costs form comes back here too, when the plan can't change any more.
  const showPlan = async (fresh: Plan, options: EditOptions) => {
    const { from, rules, lines, dues, before, written } = fresh === plan ? worked : await workOut(fresh);
    const rises = risesOf(fresh, lines, url.searchParams);
    const own = new Map(rises.own.map((r) => [r.line.id, r.bp]));
    const checks = checksOf({ plan: fresh, rules, lines, dues, written, report: report?.data, budget, funds: await listMoney(db, 'fund'), work: await listMoney(db, 'work') });
    return planPage(pack, ctx, {
      plan: fresh, from, rules, dues, before, checks, rises, contracts, plans,
      years: yearsAhead(rules, lines, fresh.every, (l) => own.get(l.id) ?? rises.all ?? 0),
      archivedLines: await linesOf(db, plan.id, true),
      changes: await history('plan', plan.id),
    }, options);
  };
  const stop = async (problem: string, status = 409, fresh = plan) => http.page(await showPlan(fresh, { problems: [problem] }), status);
  if (!more) {
    if (!form) return http.page(await showPlan(plan, seen));
    const step = String(field('form-action') || '');
    const why = step === 'archive' || step === 'restore' || (step === 'reopen' && !plan.archived) ? null : closed(plan);
    if (why) return stop(why);
    if (step === 'adopt' || step === 'reopen') {
      const day = String(field('adopted_on') || '');
      if (String(field('form-seen')) !== voteSeen(plan, from) || Boolean(plan.adopted_on) !== (step === 'reopen')) return stop(MOVED);
      if (step === 'adopt' && (!isDay(day) || day > ctx.today)) return stop("Choose the day the board voted. It can't be a day that hasn't come yet.", 422);
      const done = await settlePlan(db, plan, step === 'adopt' ? { day, from } : null, rules, ctx.staff, now);
      return done ? http.redirect(`${planHref(plan.id)}?saved=1`) : stop(MOVED, 409, (await getMoney(db, 'plan', plan.id))!);
    }
    return change('plan', plan, planHref(plan.id), planChoices(rules), showPlan, (next) => rebilled(plan, next));
  }

  // A spreadsheet of its costs that someone brings back. Nothing is saved before they've seen what's different.
  if (more === '/spreadsheet') {
    const why = closed(plan);
    if (!form && (why || !ctx.canAct)) return http.redirect(planHref(plan.id));
    if (why) return stop(why);
    if (!form) return http.page(sheetPage(pack, ctx, plan));
    const step = String(field('step') || '');
    let file: CostFile | null = null;
    if (step === 'read') {
      const chosen = field('file');
      if (!(chosen instanceof File) || !chosen.size) return http.page(sheetPage(pack, ctx, plan, ['Choose the file first.']), 422);
      if (chosen.size > SHEET_LIMIT) return http.page(sheetPage(pack, ctx, plan, [`That file is bigger than ${SHEET_LIMIT / 1_000_000} MB, which is the most this takes. Try a smaller one.`]), 422);
      const read = await readCostFile(new Uint8Array(await chosen.arrayBuffer()), chosen.name.slice(0, 120), { id: plan.id, year: plan.year, site: pack.community.name });
      if ('problem' in read) return http.page(sheetPage(pack, ctx, plan, [read.problem]), 422);
      file = read.file;
    } else file = readKept(String(field('kept') || ''));
    if (!file) return http.refused(400, 'That form could not be read. Go back and choose the file again.');
    const ticked = step === 'read' ? null : new Set(form.getAll('pick').map(String));
    // How often dues are billed is the plan's own, so what someone saw goes by the plan too.
    const look = async (p: Plan, w: typeof worked) => {
      const from = await sheetFrom(db, p.id, w.from);
      const seen = voteSeen(p, from);
      const funds = await listMoney(db, 'fund');
      const choices = lineChoices(w.rules, funds);
      const compared = compareCosts(file, p.year, w.lines, await linesOf(db, p.id, true), namedIn(w.rules, funds), choices);
      // A change that would now write over someone else's has to be ticked again.
      const late = seen !== String(field('from')) ? askFirst(compared) : [];
      const picked = ticked ? new Set([...ticked].filter((t) => !late.includes(t))) : firstPicks(compared);
      const edits = compared.edits.filter((x) => picked.has(pickOf.edit(x.line)));
      const adds = compared.adds.filter((a) => picked.has(pickOf.add(a.at)));
      const drops = compared.missing.filter((l) => picked.has(pickOf.drop(l)));
      const next = duesFor(w.rules, costsWith(w.lines, edits, adds, drops), p.every).each;
      return { from, save: { edits, adds: adds.map((a) => a.row), drops }, choices, page: { plan: p, rules: w.rules, file, compared, picked, from: seen, now: w.dues.each, next } };
    };
    const { from, save, choices, page } = await look(plan, worked);
    if (step !== 'save') return http.page(reviewPage(pack, ctx, page));
    if (page.from !== String(field('from'))) return http.page(reviewPage(pack, ctx, page, [LOOKED]), 409);
    if (!save.edits.length && !save.adds.length && !save.drops.length) return http.page(reviewPage(pack, ctx, page, ['Tick what to save first.']), 422);
    if (await saveSheet(db, plan, from, save, choices, ctx.staff, now)) return http.redirect(`${planHref(plan.id)}?saved=1`);
    const latest = (await getMoney(db, 'plan', plan.id))!;
    if (closed(latest)) return stop(closed(latest)!, 409, latest);
    return http.page(reviewPage(pack, ctx, (await look(latest, await workOut(latest))).page, [LOOKED]), 409);
  }

  // Its costs, all in one form.
  const references = referencesOf(lines, budget, plan.year);
  if (more === '/costs') {
    // The plan's own page lists them all for someone who only looks.
    const why = closed(plan);
    if (!form && (why || !ctx.canAct)) return http.redirect(planHref(plan.id));
    if (why) return stop(why);
    const show = (problems: string[] = [], typed?: TypedCosts, rows = dues.groups) => costsPage(pack, ctx, { plan, rules, groups: rows, references, contracts, report }, problems, typed);
    if (!form) return http.page(show());
    const { changes, typed, problems, stale, gone } = readCosts(form, lines, await linesOf(db, plan.id, true), rules);
    const late = (names: string[]) => (names.length ? `${listWords(names)} ${names.length === 1 ? 'was' : 'were'} archived while you had this open, so nothing was saved. Everything else you typed is still here. Check it and save again.` : STALE_EDIT);
    if (stale || gone.length) return http.page(show([late(gone), ...problems], typed), 409);
    if (problems.length) return http.page(show(problems, typed), 422);
    const names = new Map(rules.groups.map((g) => [g.id, g.name]));
    if (await saveCosts(db, changes, (id) => (id === null ? null : names.get(id) || 'A group no longer listed'), ctx.staff, now)) return http.redirect(`${planHref(plan.id)}?saved=1`);
    const latest = (await getMoney(db, 'plan', plan.id))!;
    if (closed(latest)) return stop(closed(latest)!, 409, latest);
    const fresh = await linesOf(db, plan.id);
    return http.page(show([late(readCosts(form, fresh, await linesOf(db, plan.id, true), rules).gone)], typed, duesFor(rules, fresh, plan.every).groups), 409);
  }

  // One cost.
  const choices = lineChoices(rules, await listMoney(db, 'fund'));
  const id = more.slice('/costs/'.length);
  if (id === 'new') {
    const show = (values: MoneyValues, problems: string[] = []) => newLinePage(pack, ctx, plan, choices, values, problems);
    if (!form) return closed(plan) ? http.redirect(planHref(plan.id)) : http.page(show(moneyValues('line', suggested(url.searchParams.get('add'), budget, plan, rules))));
    const { values, row, problems } = readMoney('line', boxes(form, choices), choices);
    if (!row) return http.page(show(values, problems), 422);
    if ((await addCost(db, plan.id, row, ctx.staff, now)) !== null) return http.redirect(planHref(plan.id));
    return http.page(show(values, [closed((await getMoney(db, 'plan', plan.id))!) || STALE_EDIT]), 409);
  }
  const line = await getMoney(db, 'line', Number(id));
  if (!line || line.plan_id !== plan.id) return http.notFound();
  // The plan is read again after a save that didn't go through, because the board may have adopted it since.
  const show = async (fresh: Line, options: EditOptions) => linePage(pack, ctx, fresh === line ? plan : (await getMoney(db, 'plan', plan.id))!, fresh, choices, contracts.get(line.id) || [], references.get(line.id), await history('line', fresh.id), options);
  if (!form) return http.page(await show(line, seen));
  const why = closed(plan);
  if (why) return http.page(await show(line, { problems: [why] }), 409);
  return change('line', line, lineHref(line), choices, show);
}

/** A form's boxes by field. The ones with a box for each kind of home come together as one text (money-records.ts reads it). */
function boxes(form: FormData, choices: MoneyChoices | undefined): (key: string) => unknown {
  const text = (name: string) => String(form.get(name) || '').trim().slice(0, 20);
  const each = (key: string, read: (id: string) => unknown) => JSON.stringify(Object.fromEntries(Object.keys(choices?.[key] || {}).map((id) => [id, read(id)]).filter(([, v]) => v)));
  return (key) =>
    key === 'shares' ? each(key, (id) => form.get(`pays-${id}`) === 'yes' && { pays: text(`part-${id}`), covers: form.get(`covers-${id}`) === 'yes' })
    : key === 'before_dues' ? each(key, (id) => text(`before-${id}`))
    : form.get(key);
}

/** What the costs form changes. A box that came back as it was sent is no change, whoever else saved that line since. `gone` names the archived costs that someone changed here. */
function readCosts(form: FormData, lines: Line[], archived: Line[], rules: Rules): { changes: CostChange[]; typed: TypedCosts; problems: string[]; stale: boolean; gone: string[] } {
  const changes: CostChange[] = [];
  const typed: TypedCosts = new Map();
  const problems: string[] = [];
  const gone: string[] = [];
  let stale = false;
  for (const line of [...lines, ...archived]) {
    const [amount, group, seen] = ['a', 'g', 'r'].map((k) => form.get(`${k}-${line.id}`));
    if (amount === null || group === null || seen === null) continue;
    const text = { cents: String(amount).trim().slice(0, 20), group: String(group) };
    const cents = text.cents ? readAmount(text.cents) : null;
    // A group that was archived isn't in the menu, so the line has nobody to pay it.
    const group_id = rules.groups.find((g) => String(g.id) === text.group)?.id ?? null;
    const unread = Boolean(text.cents) && cents === null;
    const changed = unread || cents !== line.cents || group_id !== line.group_id;
    if (line.archived) {
      if (changed) gone.push(cents === line.cents ? line.name : `${line.name} (you typed ${text.cents || 'nothing'})`);
      continue;
    }
    typed.set(line.id, text);
    if (unread) problems.push(`Write ${line.name} as an amount, such as $1,250.`);
    if (!changed) continue;
    if (String(seen) !== String(line.revision)) stale = true;
    changes.push({ line, seen: Number(seen), cents, group_id });
  }
  return { changes, typed, problems, stale, gone };
}

/** The report's lines a cost names. */
const rowsFor = (l: Line, budget: BudgetYear | null): BudgetRow[] => {
  const codes = codesIn(l.accounts);
  if (!budget || !codes.length) return [];
  return [...budget.spending, ...budget.income].flatMap((g) => g.rows).concat(budget.transfers).filter((r) => codes.some((c) => isLine(r.line, c)));
};

/** The contracts behind each cost: the ones for the plan's year, or the report's year when there is none yet. */
function contractsOf(lines: Line[], budget: BudgetYear | null, vendors: VendorContract[], year: number): Map<number, LineContract[]> {
  if (!budget || !vendors.length) return new Map();
  const views = contractViews(vendors, budget.latest.asOf);
  return new Map(lines.map((l) => {
    const rows = rowsFor(l, budget);
    const of = (y: string) => [...new Map(rows.flatMap((r) => contractsFor(r.line, views, y)).map((c) => [c.contract.id, c])).values()];
    const planned = of(String(year));
    return [l.id, planned.length ? planned : of(budget.latest.period.slice(0, 4))];
  }));
}

/** Where the report says each cost's lines may end the year, or did. Only for a report from the plan's year or the one before. */
function referencesOf(lines: Line[], budget: BudgetYear | null, year: number): Map<number, Reference> {
  const reported = budget ? Number(budget.latest.period.slice(0, 4)) : 0;
  if (!budget || (reported !== year && reported !== year - 1)) return new Map();
  const rows = new Map(lines.map((l) => [l.id, rowsFor(l, budget)]));
  return new Map(lines.flatMap((l): Array<[number, Reference]> => {
    const own = rows.get(l.id)!;
    if (!own.length) return [];
    const shared = lines.filter((o) => o.id !== l.id && rows.get(o.id)!.some((r) => own.includes(r))).length;
    return [[l.id, { words: budget.over ? `${reported} ended at` : `${reported} may end at`, cents: Math.abs(own.reduce((s, r) => s + r.ends, 0)), shared }]];
  }));
}

/** The boxes of a new cost, from the line of the report it's for. */
function suggested(code: string | null, budget: BudgetYear | null, plan: Plan, rules: Rules): Partial<Line> {
  const start: Partial<Line> = { flow: 'cost', group_id: rules.groups.length === 1 ? rules.groups[0].id : null };
  const found = code && budget ? reportedLines(budget).find((r) => isLine(r.row.line, code)) : undefined;
  if (!found) return start;
  const before = Number(budget!.latest.period.slice(0, 4)) === plan.year - 1;
  return { ...start, name: found.row.line.name, flow: found.flow, heading: found.heading, accounts: found.account, was_cents: before ? Math.abs(found.row.annual) : null };
}

/** How fast costs go up in the years ahead: the saved percents, with any in the address over them. */
function risesOf(plan: Plan, lines: Line[], query: URLSearchParams): Rises {
  const problems: string[] = [];
  const read = (name: string, saved: number | null): number | null => {
    const text = query.get(name)?.trim();
    if (!text) return saved;
    const bp = readPercent(text);
    if (bp === null) problems.push(`Write "${text.slice(0, 20)}" as a percent, such as 3 or 1.25.`);
    return bp ?? saved;
  };
  const own = lines.filter((l) => l.rise_bp !== null).map((line) => ({ line, bp: read(riseBox(line), line.rise_bp)! }));
  const all = read('up', plan.rise_bp);
  return { all, own, problems, changed: all !== plan.rise_bp || own.some((r) => r.bp !== r.line.rise_bp) };
}
