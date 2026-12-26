// What an AI agent can read about money, the manager's reports and vendor contracts, once an
// administrator has turned a part on and for someone whose role opens it (docs/agents.md#parts).
// The figures come from the same functions as the pages, so an agent and a page can't disagree.
//
// Three things stay out whatever is on: a report's link to its original, which can hold owners'
// balances, the county's recorded sales, which each name a home, and files.

import { clearedOfContacts, link, shown, type AgentContext, type AgentTool, type Out } from './agent-context.ts';
import { budgetYear, sumOf, type BudgetGroup, type BudgetRow } from './budget.ts';
import { dayOf, today } from './clocks.ts';
import { AT_END, contractGaps, contractGroups, contractName, contractViews, costWords, getContract, listContracts, PAPER, priceHistory, same, yearlyCents, type ContractView, type PriceHistory } from './contracts.ts';
import { INSURED_LIMIT, yearOf } from './financial-checks.ts';
import { sumProblems } from './financials.ts';
import type { Finding } from './findings.ts';
import { ToolProblem } from './mcp.ts';
import { COVER_STATE, getMoney, listMoney, type Cover, type Fund, type Work } from './money-records.ts';
import { contractHref, CONTRACTS, PRICES } from './pages-contracts.ts';
import { coverHref, isOld, policiesIn, policyBegan } from './pages-insurance.ts';
import { accountHref, ACCOUNTS, accountViews, bankSums, INSURANCE, MONEY, RESERVES } from './pages-money.ts';
import { ASKED, QUESTIONS, reportHref } from './pages-reports.ts';
import { fundHref } from './pages-reserves.ts';
import { withoutContacts } from './private-text.ts';
import { allFindings, lateReports, listQuestions, listReports, reportFindings, sentQuestions, suggestedQuestions, waitsOnManager, type FinancialReport, type ManagementReport, type Reports } from './reports.ts';
import { amountNeeded, assumptionsOf, firstShort, fundBalance, leftOutOf, looseReserves, project, type YearRow } from './reserves.ts';
import { timeZoneOf } from './requests.ts';

const REPORTS = '/desk/board/reports';
const day = (c: AgentContext) => today(timeZoneOf(c.pack), c.now);

/** Cents as dollars, which is how an agent does sums. */
const usd = (cents: number | null) => (cents === null ? null : cents / 100);
const percent = (bp: number | null) => (bp === null ? null : bp / 100);
const round = (n: number) => Math.round(n * 10) / 10;
/** The name of an account, a vendor, a service or a kind of insurance. It's a name and not a note, so "Legal fees" stays. */
const name = withoutContacts;
/** Leaves out what nobody has written down, so an empty box can't be read as a zero. */
const filled = (o: Out): Out => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''));

const DOLLARS = 'Amounts are in US dollars.';

// The budget, the reserves, the insurance and the accounts.

const latestOf = (reports: Reports): FinancialReport | undefined => reports.financials[reports.financials.length - 1];
const NO_FIGURES = 'No monthly financial report has been added yet, so there are no figures.';

/** Months the figures should cover and don't. */
function missingMonths(c: AgentContext, reports: Reports): Out {
  const late = lateReports(c.pack, reports, day(c)).find((l) => l.kind === 'financial')?.late || [];
  return late.length ? { reports_missing_for: late } : {};
}

const sums = (s: { spent: number; byNow: number; annual: number; ends: number }): Out => ({ actual: usd(s.spent), budget_by_now: usd(s.byNow), budget_for_the_year: usd(s.annual), may_end_at: usd(s.ends) });

const budgetLine = (r: BudgetRow): Out => ({
  ...(r.line.code ? { account: r.line.code } : {}),
  name: name(r.line.name),
  ...sums(r),
  ...(r.once ? { paid_once_a_year: true } : {}),
  ...(r.contracts.length ? { contracts: r.contracts.map((x) => filled({ id: x.contract.id, vendor: name(x.contract.vendor), a_year: usd(x.yearly), also_paid_from: x.shared.join(', ') })) } : {}),
});
const budgetGroup = (g: BudgetGroup): Out => ({ group: name(g.name), total: sums(g.sum), lines: g.rows.map(budgetLine) });

const yearLine = (r: YearRow): Out => ({
  year: r.year,
  ...(r.months < 12 ? { months_counted: r.months } : {}),
  starts_with: usd(r.opening),
  goes_in: usd(r.added),
  interest: usd(r.interest),
  ...(r.work.length ? { work: r.work.map((w) => ({ id: w.work.id, cost: usd(w.cents), ...(w.late ? { was_due: w.work.next_year } : {}) })) } : {}),
  ends_with: usd(r.closing),
});

const workLine = (w: Work): Out => filled({ id: w.id, name: shown(w.name), price: usd(w.cost_cents), price_from: w.cost_year, next_due: w.next_year, every_years: w.every_years, note: shown(w.note), documents: shown(w.links) });

function fundFacts(c: AgentContext, fund: Fund, work: Work[], report: FinancialReport | undefined): { facts: Out; rows: YearRow[] | null } {
  const balance = fundBalance(fund, report?.data);
  const a = assumptionsOf(fund);
  const rows = balance.own === null ? null : project(balance.own, report!.as_of, a, work);
  const short = rows && firstShort(rows);
  return {
    rows,
    facts: {
      id: fund.id,
      name: shown(fund.name),
      ...filled({
        balance: usd(balance.own),
        taken_off_the_balance: usd(fund.held_cents),
        what_that_is: shown(fund.held_note),
        goes_in_each_year: usd(fund.yearly_cents),
        starting_in: fund.yearly_from,
        rises_each_year_percent: percent(fund.rise_bp),
        interest_percent: percent(fund.interest_bp),
        prices_rise_percent: percent(fund.inflation_bp),
        last_reserve_study: fund.study_on,
        study_planned: usd(fund.plan_cents),
        study_planned_for_the_start_of: fund.plan_year,
      }),
      ...(rows
        ? {
            looks_ahead_to: rows[rows.length - 1].year,
            first_year_it_runs_short: short ? short.year : 'none in that time',
            needed_each_year_to_last: usd(amountNeeded(balance.own!, report!.as_of, a, work)) ?? "no amount is enough: it's short before any goes in",
          }
        : { balance: "unknown: none of the fund's accounts are in the latest report" }),
      left_out_or_guessed: leftOutOf(fund, work, balance, rows ? rows[rows.length - 1].year : null, a).map(shown),
      ...link(c, fundHref(fund.id)),
    },
  };
}

function coverLine(c: AgentContext, x: Cover, began: string | null): Out {
  return {
    covers: name(x.name),
    state: COVER_STATE[x.state],
    ...filled({
      pays_up_to: usd(x.limit_cents),
      about_the_limit: shown(x.limit_note),
      association_pays_first: usd(x.deductible_cents),
      association_pays_first_percent_of_limit: percent(x.deductible_bp),
      about_that: shown(x.deductible_note),
      last_checked: x.checked_on,
      note: shown(x.note),
      documents: shown(x.links),
    }),
    ...(isOld(c.pack, x, began) ? { check_again: `This is from before the policy that began ${began}.` } : {}),
    ...link(c, coverHref(x.id)),
  };
}

// Contracts.

function contractLine(c: AgentContext, v: ContractView): Out {
  const x = v.contract;
  return {
    id: x.id,
    service: name(x.service),
    vendor: name(x.vendor),
    stage: { upcoming: 'not started', current: 'running', ended: 'ended' }[v.phase],
    ...filled({ starts: x.starts_on, ends: x.ends_on, give_notice_by: v.noticeBy, price: costWords(x), price_for_the_year: x.starts_on ? null : x.price_year, a_year: usd(yearlyCents(x)) }),
    on_file: PAPER[x.paper],
    ...(v.look ? { needs_a_look: `${v.look.label}. ${v.look.text}`.trim() } : {}),
    ...link(c, contractHref(x.id)),
  };
}

const priceLine = (h: PriceHistory): Out => ({
  service: name(h.service),
  prices: h.points.map((p) => ({
    contract: p.view.contract.id,
    vendor: name(p.view.contract.vendor),
    when: p.when || 'no date known',
    price: costWords(p.view.contract) || 'not known',
    a_year: usd(p.yearly),
    ...(p.change ? { change: usd(p.change.cents), change_percent: round(p.change.percent), compared_with: p.change.from.view.contract.id } : {}),
  })),
  ...(h.overall ? { overall: { from: h.overall.first.when, to: h.overall.last.when, change_percent: round(h.overall.percent), a_year_percent: round(h.overall.perYear) } } : {}),
});

const viewsOf = async (c: AgentContext) => contractViews(await listContracts(c.db), day(c));

// The manager's reports.

const SECTIONS = { done: 'finished', process: 'in process', board: 'for the board', other: 'other' } as const;

function financialReport(c: AgentContext, r: FinancialReport): Out {
  const { data } = r;
  const wrong = sumProblems(data);
  return {
    id: r.id,
    kind: 'financial',
    month: r.period,
    as_of: r.as_of,
    note: `${DOLLARS} A minus in liabilities or income is as the report has it.`,
    ...(wrong.length ? { check: `These don't add up to the report's own totals, so a line may not have been read: ${wrong.map(name).join(', ')}.` } : {}),
    balance_sheet: data.balance.map((l) => ({ side: l.side, group: name(l.group), ...(l.code ? { account: l.code } : {}), name: name(l.name), balance: usd(l.cents) })),
    balance_totals: data.balanceTotals.map((t) => ({ name: name(t.name), amount: usd(t.cents[0]) })),
    budget_comparison: data.budget.map((l) => ({ part: l.part, group: name(l.group), ...(l.code ? { account: l.code } : {}), name: name(l.name), month: { actual: usd(l.month[0]), budget: usd(l.month[1]) }, year_so_far: { actual: usd(l.year[0]), budget: usd(l.year[1]) }, budget_for_the_year: usd(l.annual) })),
    ...link(c, reportHref(r.id)),
  };
}

function managementReport(c: AgentContext, r: ManagementReport): Out {
  return {
    id: r.id,
    kind: 'management',
    date: r.as_of,
    note: "The manager wrote this. Owners' names and addresses were taken out by rules that can miss one, so leave any you see out of what you write.",
    items: r.data.items.map((i) => ({ section: SECTIONS[i.section], mark: i.mark, text: shown(i.text), report_page: i.page })),
    // What vendors charge is a part of its own.
    ...(c.parts.has('contracts') ? { contracts: r.data.contracts.map((x) => filled({ type: name(x.type), vendor: name(x.vendor), ends: shown(x.ends), price: shown(x.cost) })) } : {}),
    ...(r.data.totals.length ? { totals_it_gives: r.data.totals.map((t) => ({ name: name(t.name), amount: usd(t.cents), against_budget: usd(t.against) })) } : {}),
    ...link(c, reportHref(r.id)),
  };
}

const findingLine = (f: Finding): Out => ({ worth: f.level === 'ask' ? 'a question' : 'knowing', title: shown(f.title), text: shown(f.text) });

/** What stands out in the reports. The recorded sales aren't part of it for an agent, since each names a home. */
const findingsOf = (c: AgentContext, reports: Reports) => allFindings(reportFindings(c.pack, reports, day(c)));

/** What board_overview adds from the parts this agent has. */
export async function needsTheBoard(c: AgentContext, on: string): Promise<Out> {
  const out: Out = {};
  if (c.parts.has('contracts')) out.contracts_to_look_at = contractGroups(await viewsOf(c), on).flatMap((g) => g.views).filter((v) => v.look).map((v) => ({ id: v.contract.id, contract: name(contractName(v)), what: v.look!.label }));
  if (c.parts.has('reports')) {
    const late = lateReports(c.pack, await listReports(c.db), on);
    const sent = await sentQuestions(c.db);
    out.manager_reports_missing = late.filter((l) => l.late.length).map((l) => ({ kind: l.kind, months: l.late }));
    out.questions_waiting_on_the_manager = sent.filter(waitsOnManager).length;
    out.manager_answers_to_settle = sent.filter((q) => q.status === 'asked' && q.reply_done).length;
  }
  return out;
}

const TOOLS: AgentTool[] = [
  {
    name: 'get_budget',
    title: 'Read the budget',
    description: 'What was taken in and spent this year against the budget, line by line, from the manager\'s latest financial report. "budget_by_now" is the budget through that month. "may_end_at" is an estimate: what was spent so far plus what the budget has for the months left. Without a year it is the latest one.',
    input: { year: { type: 'integer', description: 'A year, such as 2027.' } },
    needs: ['money'],
    async run(args, c) {
      const reports = await listReports(c.db);
      const years = [...new Set(reports.financials.map((r) => r.period.slice(0, 4)))];
      if (!years.length) throw new ToolProblem(NO_FIGURES);
      const year = args.year === undefined ? years[years.length - 1] : String(args.year);
      if (!years.includes(year)) throw new ToolProblem(`There are no figures for ${year}. There are for: ${years.join(', ')}.`);
      const until = reports.financials.filter((r) => r.period.slice(0, 4) <= year);
      const b = budgetYear(yearOf(until.map((r) => r.data)), c.parts.has('contracts') ? await listContracts(c.db) : []);
      return {
        year,
        through: b.latest.period,
        note: `${DOLLARS} ${b.over ? 'The year is over, so may_end_at is where it ended.' : 'The year is not over.'}`,
        ...(year === years[years.length - 1] ? missingMonths(c, reports) : {}),
        spending_total: sums(sumOf(b.spending.map((g) => g.sum))),
        income_total: sums(sumOf(b.income.map((g) => g.sum))),
        spending: b.spending.map(budgetGroup),
        income: b.income.map(budgetGroup),
        ...(b.transfers.length ? { moved_in_or_out: b.transfers.map(budgetLine) } : {}),
        ...link(c, `${MONEY}?year=${year}`),
      };
    },
  },
  {
    name: 'get_reserves',
    title: 'Read the reserves',
    description: 'Each reserve fund: what is in it, what goes in each year, the first year it runs short, and how much a year would keep it from running short. With a fund\'s id it adds the work the fund pays for and each year ahead. It is arithmetic on what the board wrote down, not a reserve study.',
    input: { fund: { type: 'integer', description: 'A fund\'s id, for its work and its years.' } },
    needs: ['money'],
    async run(args, c) {
      const reports = await listReports(c.db);
      const report = latestOf(reports);
      const work = await listMoney(c.db, 'work');
      const top = { as_of: report?.as_of ?? null, note: report ? DOLLARS : NO_FIGURES, ...missingMonths(c, reports) };
      if (args.fund !== undefined) {
        const fund = await getMoney(c.db, 'fund', Number(args.fund));
        if (!fund || fund.archived) throw new ToolProblem('There is no fund with that id. get_reserves without one lists them.');
        const own = work.filter((w) => w.fund_id === fund.id);
        const { facts, rows } = fundFacts(c, fund, own, report);
        return { ...top, ...facts, ...filled({ about: shown(fund.note), documents: shown(fund.links) }), work: own.map(workLine), years: (rows || []).map(yearLine) };
      }
      const funds = await listMoney(c.db, 'fund');
      const loose = looseReserves(funds, report?.data);
      return {
        ...top,
        funds: funds.map((f) => fundFacts(c, f, work.filter((w) => w.fund_id === f.id), report).facts),
        ...(loose.length ? { reserve_accounts_in_no_fund: loose.map((l) => ({ name: name(l.name), balance: usd(l.cents) })) } : {}),
        ...link(c, RESERVES),
      };
    },
  },
  {
    name: 'get_insurance',
    title: 'Read the insurance',
    description: 'What the association\'s insurance covers and doesn\'t, with limits and deductibles, and what nobody has found out yet. People copied it from the policy, so the policy itself has the last word.',
    needs: ['money'],
    async run(_, c) {
      const views = await viewsOf(c);
      const began = policyBegan(views);
      return {
        note: DOLLARS,
        coverage: (await listMoney(c.db, 'cover')).map((x) => coverLine(c, x, began)),
        ...(c.parts.has('contracts') ? { policies: policiesIn(views).map((v) => contractLine(c, v)) } : {}),
        ...link(c, INSURANCE),
      };
    },
  },
  {
    name: 'list_accounts',
    title: 'List bank accounts',
    description: 'Each bank account in the manager\'s latest balance sheet: what is in it, the bank, the interest rate, when a CD comes due, and how much at each bank is over the deposit insurance limit. An account\'s name can end in the last digits of its number, so leave those out of what you write.',
    needs: ['money'],
    async run(_, c) {
      const reports = await listReports(c.db);
      const report = latestOf(reports);
      if (!report) throw new ToolProblem(NO_FIGURES);
      const views = accountViews(report.data.balance, await listMoney(c.db, 'account'));
      const limit = c.pack.board?.reports?.insuredLimit ? c.pack.board.reports.insuredLimit * 100 : INSURED_LIMIT;
      return {
        as_of: report.as_of,
        note: `${DOLLARS} "account" is the number in the manager's books.`,
        ...missingMonths(c, reports),
        accounts: views.map((v) => ({
          account: v.code,
          name: name(v.line.name),
          group: name(v.line.group),
          balance: usd(v.line.cents),
          ...filled({ bank: v.known?.bank ? name(v.known.bank) : null, interest_percent: percent(v.known?.rate_bp ?? null), comes_due: v.matures, spread_among_banks: v.known?.spread, note: shown(v.known?.note ?? null), documents: shown(v.known?.links ?? null) }),
          ...link(c, accountHref(v.code)),
        })),
        insured_up_to: usd(limit),
        by_bank: bankSums(views).map((b) => ({ bank: b.bank ? name(b.bank) : 'not written down', total: usd(b.cents), over_the_limit: b.bank ? usd(Math.max(0, b.here - limit)) : 'not known' })),
        ...link(c, ACCOUNTS),
      };
    },
  },
  {
    name: 'list_reports',
    title: "List the manager's reports",
    description: "The monthly financial and management reports the board has, newest first, the months that are missing, and when the next ones are expected.",
    needs: ['reports'],
    async run(_, c) {
      const reports = await listReports(c.db);
      const line = (r: FinancialReport | ManagementReport): Out => ({ id: r.id, month: r.period, as_of: r.as_of, ...link(c, reportHref(r.id)) });
      return {
        financial: [...reports.financials].reverse().map(line),
        management: [...reports.management].reverse().map(line),
        expected: lateReports(c.pack, reports, day(c)).map((l) => ({ kind: l.kind, missing: l.late, next: l.next.period, next_due: l.next.due })),
        ...link(c, REPORTS),
      };
    },
  },
  {
    name: 'get_report',
    title: "Read one of the manager's reports",
    description: 'One monthly report as the app read it. A financial report has the balance sheet and the budget comparison. A management report has what was finished, what is in process and what needs the board.',
    input: { id: { type: 'integer', description: 'The number from list_reports.' } },
    required: ['id'],
    needs: ['reports'],
    async run(args, c) {
      const reports = await listReports(c.db);
      const r = [...reports.financials, ...reports.management].find((x) => x.id === Number(args.id));
      if (!r) throw new ToolProblem(reports.earlier.some((x) => x.id === Number(args.id)) ? 'A later version replaced that report. list_reports has the one that counts.' : 'There is no report with that number. list_reports has them all.');
      return r.kind === 'financial' ? financialReport(c, r) : managementReport(c, r);
    },
  },
  {
    name: 'list_questions',
    title: 'List the questions sent to the manager',
    description: "The questions the board has sent the manager, with what the manager answered. A question that isn't settled still waits on the manager, or on the board to say whether the answer is enough.",
    needs: ['reports'],
    async run(_, c) {
      // What the board wrote down about an answer is the board's own, as the questions it hasn't sent are.
      const own = c.parts.has('contracts') ? new Map((await listQuestions(c.db)).map((q) => [q.id, q.answer])) : null;
      const sent = await sentQuestions(c.db);
      return {
        questions: sent.map((q) => ({
          id: q.id,
          question: shown(q.text),
          sent_on: q.asked_on,
          state: q.status === 'answered' ? 'settled' : q.reply_done ? 'answered, and the board has not settled it' : 'waiting on the manager',
          ...filled({ answer: shown(q.reply), answered_on: q.reply_at ? dayOf(timeZoneOf(c.pack), q.reply_at) : null, board_notes: shown(own?.get(q.id) ?? null) }),
        })),
        ...link(c, ASKED),
      };
    },
  },
  {
    name: 'list_findings',
    title: 'See what stands out in the reports',
    description: "What the app's own checks found in the manager's reports, such as a line far over its budget, a CD that comes due or an item that hasn't moved, with the questions the board is thinking of sending. The manager hasn't seen these.",
    needs: ['reports', 'contracts'],
    async run(_, c) {
      const found = findingsOf(c, await listReports(c.db));
      const kept = (await listQuestions(c.db)).filter((q) => q.status === 'kept');
      return {
        note: 'Plain rules made these findings. They say what the reports show, not why.',
        findings: found.map(findingLine),
        questions_ready_to_send: kept.map((q) => ({ id: q.id, question: shown(q.text) })),
        questions_suggested: (await suggestedQuestions(c.db, found)).map((f) => shown(f.question!)),
        ...link(c, QUESTIONS),
      };
    },
  },
  {
    name: 'list_contracts',
    title: 'List contracts',
    description: 'The vendor contracts that are running or coming, with the price, when each ends and the last day to give notice, the soonest date to act on first. It also says what the board still has to find out.',
    input: {
      service: { type: 'string', description: 'Only contracts whose service or vendor has these words, such as "landscaping".' },
      ended: { type: 'boolean', description: 'True for the ones that are over too.' },
    },
    needs: ['contracts'],
    async run(args, c) {
      const word = String(args.service || '').trim().toLowerCase();
      const views = (await viewsOf(c)).filter((v) => !word || `${name(v.contract.service)} ${name(v.contract.vendor)}`.toLowerCase().includes(word));
      // One that ended with nothing after it may still be running, so it's never left out.
      const chosen = contractGroups(views, day(c)).flatMap((g) => g.views).filter((v) => args.ended === true || v.phase !== 'ended' || v.look);
      return {
        note: DOLLARS,
        count: chosen.length,
        contracts: chosen.map((v) => contractLine(c, v)),
        still_to_find_out: contractGaps(views).map((g) => ({ what: g.what, contracts: g.names.map(name) })),
        ...link(c, CONTRACTS),
      };
    },
  },
  {
    name: 'get_contract',
    title: 'Read a contract',
    description: 'Everything written down about one contract, and what the same service cost before. The signed contract has the last word.',
    input: { id: { type: 'integer', description: 'The number from list_contracts.' } },
    required: ['id'],
    needs: ['contracts'],
    async run(args, c) {
      const found = await getContract(c.db, Number(args.id));
      const views = await viewsOf(c);
      const v = found && !found.archived ? views.find((x) => x.contract.id === found.id) : undefined;
      if (!v) throw new ToolProblem('There is no contract on the list with that number. list_contracts has them.');
      const x = v.contract;
      const history = priceHistory(views).find((h) => same(h.service, x.service));
      return {
        note: DOLLARS,
        ...contractLine(c, v),
        ...filled({
          at_the_end: x.at_end && AT_END[x.at_end],
          days_of_notice: x.notice_days,
          how_to_give_notice: shown(x.notice),
          about_the_price: shown(x.cost_note),
          budget_lines: x.budget_line,
          followed_by: v.next?.id,
          documents: shown(x.links),
          notes: shown(x.note),
          last_changed: dayOf(timeZoneOf(c.pack), x.updated_at),
        }),
        ...(history ? { prices_over_time: priceLine(history) } : {}),
      };
    },
  },
  {
    name: 'list_prices',
    title: 'See prices over the years',
    description: 'What each service has cost the association over the years, oldest first, with the change from one contract to the next. Use it to hold a bid against what the board paid before.',
    input: { service: { type: 'string', description: 'Only services with these words, such as "snow".' } },
    needs: ['contracts'],
    async run(args, c) {
      const word = String(args.service || '').trim().toLowerCase();
      const found = priceHistory(await viewsOf(c)).filter((h) => !word || name(h.service).toLowerCase().includes(word));
      if (!found.length) throw new ToolProblem(word ? 'No contract is for that. list_prices without a service has them all.' : 'No contract is on the list yet.');
      return { note: DOLLARS, services: found.map(priceLine), ...link(c, PRICES) };
    },
  },
];

export const MONEY_TOOLS: AgentTool[] = TOOLS.map((t) => ({ ...t, run: async (args, c) => clearedOfContacts(await t.run(args, c)) }));
