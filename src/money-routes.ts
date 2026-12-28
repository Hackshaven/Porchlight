// The addresses for the Money pages. board-routes.ts has read the form and checked who's asking
// before this runs. They're on when the pack's reports are, since balances and spending come from there.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { BoardHttp } from './board-routes.ts';
import { has, type BoardContext } from './pages-board.ts';
import { changesFor, STALE_EDIT } from './board.ts';
import { boardFiles, chooseAgain, saveWithFiles } from './board-files.ts';
import { budgetCsv, budgetYear } from './budget.ts';
import { contractViews, listContracts, readAmount } from './contracts.ts';
import { yearOf } from './financial-checks.ts';
import { lateReports, listReports, type FinancialReport } from './reports.ts';
import { addMoney, archiveMoney, getMoney, isYear, listMoney, moneyValues, readMoney, readPercent, updateMoney, type Fund, type MoneyKind, type MoneyRows, type MoneyValues, type Work } from './money-records.ts';
import { amountNeeded, assumptionsOf, fundBalance, leftOutOf, looseReserves, project, type Assumptions } from './reserves.ts';
import { accountHref, accountPage, ACCOUNTS, accountsPage, accountViews, budgetPage, DUES, hiddenFrom, INSURANCE, MONEY, newMoneyPage, RESERVES, SALES, type EditOptions } from './pages-money.ts';
import { fundCsv, fundHref, fundPage, reservesPage, TRIES, workHref, workPage, type FundView, type Trial } from './pages-reserves.ts';
import { duesRoutes } from './dues-routes.ts';
import { checkSale, listSales, salesRead, uncheckSale } from './property.ts';
import { salePage, salesPage } from './pages-sales.ts';
import { coverHref, coverPage, insurancePage, policiesIn, policyBegan } from './pages-insurance.ts';

const CSV = 'text/csv; charset=utf-8';

export async function moneyRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response | null> {
  if (!pack.board?.reports || (path !== MONEY && !path.startsWith(`${MONEY}/`))) return null;
  const reports = await listReports(db);
  const report: FinancialReport | undefined = reports.financials[reports.financials.length - 1];
  const late = lateReports(pack, reports, ctx.today).find((l) => l.kind === 'financial')?.late || [];
  const nothingToSend = () => http.refused(405, 'Nothing to send here.');
  const whole = url.searchParams.get('history') === 'all';
  const history = (kind: MoneyKind, id: number) => changesFor(db, kind, String(id), whole ? 0 : undefined, hiddenFrom(ctx));
  const filesOf = (kind: MoneyKind, id: number) => boardFiles(db, kind, [String(id)]);
  const field = (key: string) => form!.get(key);
  // What vendors charge is a part of its own, so a role without it gets the figures alone.
  const vendors = has(ctx, 'contracts');

  /** Archives, restores or saves a record from its own page. `show` draws that page again, with what went wrong. */
  const change = async <K extends MoneyKind>(kind: K, row: MoneyRows[K], here: string, show: (fresh: MoneyRows[K], options: EditOptions) => Promise<string>): Promise<Response> => {
    const step = String(field('form-action') || '');
    if (step === 'archive' || step === 'restore') {
      await archiveMoney(db, kind, row.id, step === 'archive', ctx.staff, now);
      return http.redirect(here);
    }
    // One press says that a row still holds, with nothing else in the form.
    const kept: MoneyValues | null = step === 'checked' && kind === 'cover' ? { ...moneyValues(kind, row), checked_on: ctx.today } : null;
    const { values, row: next, problems } = readMoney(kind, kept ? (key) => kept[key] : field);
    // Said before what's wrong with the form: the page that comes back carries the latest revision, so
    // the next save would go over the other person's changes without a word.
    const again = async (text: string[], status: number) => http.page(await show(status === 409 ? (await getMoney(db, kind, row.id))! : row, { problems: text, values }), status);
    if (String(field('form-seen')) !== String(row.revision)) return again([STALE_EDIT, ...problems, ...chooseAgain(http, form!)], 409);
    if (!next) return again([...problems, ...chooseAgain(http, form!)], 422);
    const id = String(row.id);
    const saved = await saveWithFiles(db, http, form!, kind, id, ctx.staff, now, async (files) => ((await updateMoney(db, kind, row, next, ctx.staff, now, files)) ? { id } : { problems: [STALE_EDIT] }));
    return saved.id ? http.redirect(`${here}?saved=1`) : again(saved.problems, saved.status);
  };
  /** Adds a record from its own form. `show` draws the form again, with what went wrong. */
  const add = async (kind: MoneyKind, fixed: { fund_id?: number }, show: (values: MoneyValues, problems: string[]) => string, href: (id: number) => string): Promise<Response> => {
    const { values, row, problems } = readMoney(kind, field);
    if (!row) return http.page(show(values, [...problems, ...chooseAgain(http, form!)]), 422);
    const saved = await saveWithFiles(db, http, form!, kind, null, ctx.staff, now, async (files) => ({ id: String(await addMoney(db, kind, row, ctx.staff, now, fixed, files)) }));
    return saved.id ? http.redirect(`${href(Number(saved.id))}?saved=1`) : http.page(show(values, saved.problems), saved.status);
  };
  const seen: EditOptions = { saved: url.searchParams.has('saved'), wholeHistory: whole };

  // The budget.
  if (path === MONEY || path === `${MONEY}/budget.csv`) {
    if (form) return nothingToSend();
    const all = reports.financials;
    const years = [...new Set(all.map((r) => r.period.slice(0, 4)))].reverse();
    const asked = url.searchParams.get('year');
    const until = asked && years.includes(asked) ? all.filter((r) => r.period.slice(0, 4) === asked) : all;
    const shown = until[until.length - 1];
    if (!shown) return path === MONEY ? http.page(budgetPage(pack, ctx, null)) : http.notFound();
    const budget = budgetYear(yearOf(until.map((r) => r.data)), vendors ? await listContracts(db) : []);
    if (path !== MONEY) return http.download(budgetCsv(budget), `budget-${shown.period}.csv`, CSV);
    return http.page(budgetPage(pack, ctx, budget, { report: shown, years, late: shown === report ? late : [] }));
  }

  // What each home pays.
  if (path === DUES || path.startsWith(`${DUES}/`)) return duesRoutes(form, url, path, db, pack, ctx, http, reports.financials, now);

  // Where the money is kept.
  if (path === ACCOUNTS || path.startsWith(`${ACCOUNTS}/`)) {
    const known = await listMoney(db, 'account');
    const views = report ? accountViews(report.data.balance, known) : [];
    if (path === ACCOUNTS) return form ? nothingToSend() : http.page(accountsPage(pack, ctx, report, views, late));
    const asked = decoded(path.slice(ACCOUNTS.length + 1));
    const same = (code: string) => code.toLowerCase() === asked.toLowerCase();
    const view = views.find((v) => same(v.code));
    const row = known.find((k) => same(k.code)) || null;
    if (!view && !row) return http.notFound();
    const code = view?.code || row!.code;
    const show = async (options: EditOptions, status = 200) => {
      const fresh = (await listMoney(db, 'account')).find((k) => same(k.code)) || null;
      const now2 = report && accountViews(report.data.balance, fresh ? [fresh] : []).find((v) => same(v.code));
      return http.page(accountPage(pack, ctx, code, now2, fresh, options.values || moneyValues('account', fresh || {}), fresh ? await history('account', fresh.id) : [], { ...options, files: fresh ? await filesOf('account', fresh.id) : [] }), status);
    };
    if (!form) return show(seen);
    const { values, row: next, problems } = readMoney('account', field);
    if (String(field('form-seen')) !== String(row?.revision ?? 0)) return show({ problems: [STALE_EDIT, ...problems, ...chooseAgain(http, form)], values }, 409);
    if (!next) return show({ problems: [...problems, ...chooseAgain(http, form)], values }, 422);
    const saved = await saveWithFiles(db, http, form, 'account', row && String(row.id), ctx.staff, now, async (files) => {
      const stale = { problems: [STALE_EDIT] };
      if (row) return (await updateMoney(db, 'account', row, next, ctx.staff, now, files)) ? { id: String(row.id) } : stale;
      try {
        return { id: String(await addMoney(db, 'account', next, ctx.staff, now, { code }, files)) };
      } catch (err) {
        // An account has one row. When someone else added it a moment ago, theirs is the one to look at first.
        if (!(await listMoney(db, 'account')).some((k) => same(k.code))) throw err;
        return stale;
      }
    });
    return saved.id ? http.redirect(`${accountHref(code)}?saved=1`) : show({ problems: saved.problems, values }, saved.status);
  }

  // Insurance.
  if (path === INSURANCE) {
    if (form) return nothingToSend();
    // Everyone here hears that coverage was looked up before the policy began. Only the policies themselves are left out.
    const views = contractViews(await listContracts(db), ctx.today);
    return http.page(insurancePage(pack, ctx, await listMoney(db, 'cover'), vendors ? policiesIn(views) : null, policyBegan(views), report?.data, await listMoney(db, 'cover', true)));
  }
  if (path === `${INSURANCE}/new`) {
    const page = (values: MoneyValues, problems: string[] = []) => newMoneyPage(pack, ctx, 'insurance', 'Add coverage', { href: INSURANCE, name: 'Insurance' }, 'cover', values, path, problems);
    return form ? add('cover', {}, page, coverHref) : http.page(page(moneyValues('cover', { state: 'yes' })));
  }
  if (path.startsWith(`${INSURANCE}/`)) {
    const cover = await byId(db, 'cover', path.slice(INSURANCE.length + 1));
    if (!cover) return http.notFound();
    const began = policyBegan(contractViews(await listContracts(db), ctx.today));
    const show = async (fresh: typeof cover, options: EditOptions) => coverPage(pack, ctx, fresh, began, await history('cover', fresh.id), { ...options, files: await filesOf('cover', fresh.id) });
    return form ? change('cover', cover, coverHref(cover.id), show) : http.page(await show(cover, seen));
  }

  // Sales the county recorded.
  if (path === SALES || path.startsWith(`${SALES}/`)) {
    if (!pack.property?.sales) return http.notFound();
    const sales = await listSales(db, pack);
    if (path === SALES) return form ? nothingToSend() : http.page(salesPage(pack, ctx, sales, await salesRead(db), reports.financials, url.searchParams.has('saved')));
    const sale = sales.find((s) => String(s.id) === path.slice(SALES.length + 1));
    if (!sale) return http.notFound();
    if (!form) return http.page(salePage(pack, ctx, sale));
    const step = String(field('form-action') || '');
    if (step !== 'check' && step !== 'undo') return http.refused(400, 'That form could not be read.');
    const typed = step === 'check' ? { noFee: field('no-fee') === 'yes', note: String(field('note') || '') } : undefined;
    const seen = Number(field('form-seen'));
    if (typed ? await checkSale(db, sale.id, seen, typed, ctx.today, ctx.staff) : await uncheckSale(db, sale.id, seen)) return http.redirect(`${SALES}?saved=1`);
    // Someone else changed it, or the county did.
    const fresh = (await listSales(db, pack)).find((s) => s.id === sale.id);
    return fresh ? http.page(salePage(pack, ctx, fresh, [STALE_EDIT], typed), 409) : http.notFound();
  }

  // Reserves.
  if (path !== RESERVES && !path.startsWith(`${RESERVES}/`)) return http.notFound();
  const viewOf = (fund: Fund, work: Work[], a: Assumptions): FundView => {
    const balance = fundBalance(fund, report?.data);
    return { fund, balance, work, rows: balance.own === null ? null : project(balance.own, report!.as_of, a, work) };
  };
  if (path === RESERVES) {
    if (form) return nothingToSend();
    const funds = await listMoney(db, 'fund');
    const work = await listMoney(db, 'work');
    const views = funds.map((f) => viewOf(f, work.filter((w) => w.fund_id === f.id), assumptionsOf(f)));
    return http.page(reservesPage(pack, ctx, report, late, views, looseReserves(funds, report?.data), await listMoney(db, 'fund', true)));
  }
  const rest = path.slice(RESERVES.length + 1);
  if (rest === 'new') {
    const page = (values: MoneyValues, problems: string[] = []) => newMoneyPage(pack, ctx, 'reserves', 'Add a fund', { href: RESERVES, name: 'Reserves' }, 'fund', values, path, problems);
    return form ? add('fund', {}, page, fundHref) : http.page(page(moneyValues('fund')));
  }
  const [, fundId, csv, workId] = /^(\d+)(?:(\.csv)|\/work\/(new|\d+))?$/.exec(rest) || [];
  const fund = fundId ? await byId(db, 'fund', fundId) : null;
  if (!fund) return http.notFound();

  if (workId === 'new') {
    const page = (values: MoneyValues, problems: string[] = []) => newMoneyPage(pack, ctx, 'reserves', 'Add work', { href: fundHref(fund.id), name: fund.name }, 'work', values, path, problems);
    return form ? add('work', { fund_id: fund.id }, page, (id) => workHref({ fund_id: fund.id, id })) : http.page(page(moneyValues('work')));
  }
  if (workId) {
    const work = await byId(db, 'work', workId);
    if (!work || work.fund_id !== fund.id) return http.notFound();
    const show = async (fresh: Work, options: EditOptions) => workPage(pack, ctx, fund, fresh, await history('work', fresh.id), { ...options, files: await filesOf('work', fresh.id) });
    return form ? change('work', work, workHref(work), show) : http.page(await show(work, seen));
  }

  const ofFund = async (archived: boolean) => (await listMoney(db, 'work', archived)).filter((w) => w.fund_id === fund.id);
  const work = await ofFund(false);
  if (csv) {
    if (form) return nothingToSend();
    const a = trialOf(fund, url.searchParams).assumptions;
    const { rows } = viewOf(fund, work, a);
    return rows ? http.download(fundCsv(fund, a, rows), `reserves-${fund.id}-${ctx.today}.csv`, CSV) : http.notFound();
  }
  const show = async (fresh: Fund, options: EditOptions) => {
    const trial = trialOf(fresh, url.searchParams);
    const view = viewOf(fresh, work, trial.assumptions);
    const needed = view.rows ? amountNeeded(view.balance.own!, report!.as_of, trial.assumptions, work) : null;
    return fundPage(pack, ctx, { view, trial, needed, notes: leftOutOf(fresh, work, view.balance, view.rows ? view.rows[view.rows.length - 1].year : null, trial.assumptions), report, late, archivedWork: await ofFund(true), changes: await history('fund', fresh.id) }, { ...options, files: await filesOf('fund', fresh.id) });
  };
  return form ? change('fund', fund, fundHref(fund.id), show) : http.page(await show(fund, seen));
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return '';
  }
}

async function byId<K extends MoneyKind>(db: Database, kind: K, text: string): Promise<MoneyRows[K] | null> {
  return /^[1-9]\d{0,9}$/.test(text) ? getMoney(db, kind, Number(text)) : null;
}

/** An amount that may have a minus: a year's budget can take more out of a fund than it puts in. */
function readSigned(text: string): number | null {
  const cents = readAmount(text.replace(/^-/, ''));
  return cents !== null && text.startsWith('-') ? -cents : cents;
}

/** The numbers in the address, over the saved ones. One that can't be read is said, and the saved one stands. With a first year, the saved amount goes in until then. */
function trialOf(fund: Fund, query: URLSearchParams): Trial {
  const saved = assumptionsOf(fund);
  let assumptions = { ...saved };
  const problems: string[] = [];
  for (const [name] of TRIES) {
    const text = query.get(name)?.trim();
    if (!text) continue;
    const value = name === 'yearly' ? readSigned(text) : readPercent(text);
    if (value === null) problems.push(name === 'yearly' ? 'Write what goes in each year as an amount, such as $30,000.' : `Write "${text.slice(0, 20)}" as a percent, such as 3 or 1.25.`);
    else assumptions[name] = value;
  }
  const year = query.get('from')?.trim();
  if (year && !isYear(year)) problems.push(`Write "${year.slice(0, 20)}" as a year, such as 2031.`);
  else if (year && Number(year) !== saved.from) assumptions = { ...assumptions, from: Number(year), before: { yearly: saved.yearly, from: saved.from } };
  return { assumptions, changed: [...TRIES.map(([name]) => name), 'from' as const].some((name) => assumptions[name] !== saved[name]), problems };
}
