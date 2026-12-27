// Budget against actual, line by line, from the manager's monthly reports: what was spent, what the
// budget had for by now, an estimate of where the year ends, and which contracts each line pays.
// docs/money.md#budget says how the estimate is made.

import type { BudgetLine, FinancialData } from './financials.ts';
import { monthsOf } from './financial-checks.ts';
import { contractViews, runsIn, same, startOf, yearlyCents, type ContractView, type VendorContract } from './contracts.ts';
import { codesIn, isLine } from './reserves.ts';
import { toCsv } from './csv.ts';

export interface LineContract {
  contract: VendorContract;
  /** What it costs in a year, when it has one price. */
  yearly: number | null;
  /** Other lines the same contract is paid from. */
  shared: string[];
}

export interface BudgetRow {
  line: BudgetLine;
  spent: number;
  /** Budgeted through the report's month. */
  byNow: number;
  annual: number;
  /** Where the line may end the year. */
  ends: number;
  /** A bill that comes once and was paid, so nothing more is expected. */
  once: boolean;
  contracts: LineContract[];
}

export interface BudgetSum {
  spent: number;
  byNow: number;
  annual: number;
  ends: number;
}

export interface BudgetGroup {
  name: string;
  rows: BudgetRow[];
  sum: BudgetSum;
}

export interface BudgetYear {
  latest: FinancialData;
  /** The year is over, so its figures are results and not estimates. */
  over: boolean;
  income: BudgetGroup[];
  /** Money moved in or out of operating, mostly out to reserves. The report lists it with income, and what goes out as a minus. */
  transfers: BudgetRow[];
  spending: BudgetGroup[];
}

const NOTHING: BudgetSum = { spent: 0, byNow: 0, annual: 0, ends: 0 };
export const sumOf = (rows: BudgetSum[]): BudgetSum =>
  rows.reduce((s, r) => ({ spent: s.spent + r.spent, byNow: s.byNow + r.byNow, annual: s.annual + r.annual, ends: s.ends + r.ends }), NOTHING);

/** By its group, or words such as "Transfer to Reserves". A fee for the transfer of a home is income. */
const isTransfer = (l: BudgetLine) => l.part === 'income' && (/\btransfers?\b/i.test(l.group) || /\btransfers? (?:to|from|out|in)\b/i.test(l.name));

/** One month holds nearly all of the line, and it's about the whole year's budget. Far more than that is a surprise, not the yearly bill. */
function paidOnce(year: FinancialData[], l: BudgetLine): boolean {
  if (l.annual <= 0 || l.year[0] < l.annual * 0.9 || l.year[0] > l.annual * 1.25) return false;
  const months = monthsOf(year, l.code || l.name.toLowerCase());
  return Math.max(...months.map((m) => m.cents)) >= l.year[0] * 0.8;
}

/** Whether a contract is for this budget line and runs at some point in that year. */
export const isFor = (v: ContractView, l: BudgetLine, year: string): boolean => codesIn(v.contract.budget_line).some((code) => isLine(l, code)) && runsIn(v, year);

/** The contracts a line pays in a year. */
export function contractsFor(l: BudgetLine, views: ContractView[], year: string): LineContract[] {
  return views
    .filter((v) => isFor(v, l, year))
    .map((v) => v.contract)
    .sort((a, b) => (startOf(a) || '').localeCompare(startOf(b) || ''))
    // A vendor's newest one says enough about a year that two of them share.
    .filter((c, i, all) => !all.slice(i + 1).some((later) => same(later.vendor, c.vendor) && same(later.service, c.service)))
    .map((contract) => ({ contract, yearly: yearlyCents(contract), shared: codesIn(contract.budget_line).filter((code) => !isLine(l, code)) }));
}

/** The budget as the year's last report has it. `year` holds that year's reports, oldest first. */
export function budgetYear(year: FinancialData[], contracts: VendorContract[]): BudgetYear {
  const latest = year[year.length - 1];
  const over = latest.period.endsWith('-12');
  // Which one replaces which comes from all of them, before any is left out for its year or its line.
  const views = contractViews(contracts, latest.asOf);
  const row = (line: BudgetLine): BudgetRow => {
    const once = !over && paidOnce(year, line);
    const left = line.annual - line.year[1];
    // Money that moves out is budgeted as a minus, and so is what's left of it.
    const rest = over || once ? 0 : line.annual < 0 ? Math.min(0, left) : Math.max(0, left);
    return { line, spent: line.year[0], byNow: line.year[1], annual: line.annual, ends: line.year[0] + rest, once, contracts: contractsFor(line, views, latest.period.slice(0, 4)) };
  };
  const groups = (lines: BudgetLine[]): BudgetGroup[] =>
    [...new Set(lines.map((l) => l.group))].map((name) => {
      const rows = lines.filter((l) => l.group === name).map(row);
      return { name, rows, sum: sumOf(rows) };
    });
  return {
    latest,
    over,
    income: groups(latest.budget.filter((l) => l.part === 'income' && !isTransfer(l))),
    transfers: latest.budget.filter(isTransfer).map(row),
    spending: groups(latest.budget.filter((l) => l.part === 'expense')),
  };
}

export function budgetCsv(b: BudgetYear): string {
  const head = ['Part', 'Group', 'Account', 'Name', `Through ${b.latest.period}`, 'Budget by then', "Year's budget", b.over ? 'Year ended at' : 'Year may end at', 'Contracts'];
  const rows = (part: string, list: BudgetRow[]) =>
    list.map((r) => [part, r.line.group, r.line.code, r.line.name, r.spent / 100, r.byNow / 100, r.annual / 100, r.ends / 100, r.contracts.map((c) => c.contract.vendor).join('; ')]);
  return toCsv([head, ...rows('Income', b.income.flatMap((g) => g.rows)), ...rows('Transfers', b.transfers), ...rows('Spending', b.spending.flatMap((g) => g.rows))]);
}
