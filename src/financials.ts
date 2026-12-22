// Reads the figures of a monthly financial report (balance sheet and budget comparison) with plain
// rules, no AI, and finds what a treasurer would want to ask about. docs/reports.md explains both.

import type { ReportPage } from './report-text.ts';
import { pageKind } from './report-text.ts';

export interface BalanceLine {
  /** The account's number, when it has one. */
  code: string;
  name: string;
  /** The heading it's under, such as "Cash - Reserves". */
  group: string;
  side: 'assets' | 'liabilities';
  cents: number;
}

/** Actual, budget and variance, in cents. */
export type Figures = [actual: number, budget: number, variance: number];

export interface BudgetLine {
  code: string;
  name: string;
  group: string;
  part: 'income' | 'expense' | 'reserve';
  month: Figures;
  year: Figures;
  /** The whole year's budget. */
  annual: number;
}

export interface Total {
  name: string;
  cents: number[];
}

export interface FinancialData {
  /** YYYY-MM */
  period: string;
  /** The day the figures are as of. */
  asOf: string;
  balance: BalanceLine[];
  balanceTotals: Total[];
  budget: BudgetLine[];
  budgetTotals: Total[];
}

// Not a date such as 09.13.27 or a rate such as 4.07%, which account names can hold.
const MONEY = /\(\s*-?\$?\s*[\d,]*\d\.\d\d\s*\)|(?<![\d.,/])-?\$?\s?-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d\d(?![\d.]|\s*%)/g;
const ACCOUNT = /^(\d{3,6}(?:[-.]\d{1,4})?)\s+[-–]\s+(.+)$/;
const DAY = /(\d{1,2})\/(\d{1,2})\/(\d{4})/;

function cents(text: string): number {
  const n = Math.round(Number(text.replace(/[^\d.]/g, '')) * 100);
  return /[(-]/.test(text) ? -n : n;
}

/** A line's words and the money at its end. */
function readLine(line: string): { label: string; money: number[] } {
  const found = [...line.matchAll(MONEY)];
  if (!found.length) return { label: line.trim(), money: [] };
  return { label: line.slice(0, found[0].index).trim(), money: found.map((m) => cents(m[0])) };
}

function isoDay(text: string): string | null {
  const m = DAY.exec(text);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}

/** The name a total closes: "Total Utilities" and "Utilities Total" both close Utilities. */
function totalOf(label: string): string | null {
  const m = /^total\s+(?:for\s+)?(.+)$/i.exec(label) || /^(.+?)\s+total$/i.exec(label);
  return m ? m[1].trim() : null;
}

function readBalance(lines: string[]): Pick<FinancialData, 'balance' | 'balanceTotals'> {
  const balance: BalanceLine[] = [];
  const balanceTotals: Total[] = [];
  let side: BalanceLine['side'] = 'assets';
  let open = 0;
  let waiting = '';
  for (const line of lines) {
    const { label, money } = readLine(line);
    if (money.length !== 1) {
      waiting = !money.length && ACCOUNT.test(label) ? label : '';
      if (!money.length && /^liabilities\b/i.test(label)) side = 'liabilities';
      continue;
    }
    const name = label || waiting;
    waiting = '';
    const total = totalOf(name);
    if (total) {
      for (const row of balance.slice(open)) row.group ||= total;
      open = balance.length;
      balanceTotals.push({ name: total, cents: money });
      if (/^(total )?assets$/i.test(total)) side = 'liabilities';
      continue;
    }
    if (!name) continue;
    const account = ACCOUNT.exec(name);
    balance.push({ code: account?.[1] || '', name: (account?.[2] || name).trim(), group: account ? '' : name, side, cents: money[0] });
  }
  return { balance, balanceTotals };
}

const INCOME_TOTAL = /^(operating |reserve )?(income|revenues?)$/i;
const COLUMNS = /^(actual|budget|variance|annual|\s)+$/i;

function readBudget(lines: string[]): Pick<FinancialData, 'budget' | 'budgetTotals'> {
  const budget: BudgetLine[] = [];
  const budgetTotals: Total[] = [];
  let open = 0;
  let unparted = 0;
  let reserve = false;
  let waiting = '';
  // A long account name wraps around its figures: its first half is on the line above them and the
  // rest on the line below.
  let wrapped: BudgetLine | null = null;
  for (const line of lines) {
    const { label, money } = readLine(line);
    if (!money.length) {
      if (!label || COLUMNS.test(label) || DAY.test(label)) continue;
      if (ACCOUNT.test(label)) waiting = label;
      else if (wrapped) wrapped.name = `${wrapped.name} ${label}`;
      wrapped = null;
      continue;
    }
    if (money.length !== 7) continue;
    const name = label || waiting;
    const total = totalOf(name);
    wrapped = null;
    if (total || (!ACCOUNT.test(name) && /\bnet\b.*\b(income|loss)|surplus|deficit/i.test(name))) {
      const rows = total ? budget.slice(open) : [];
      for (const row of rows) row.group = total!;
      open = budget.length;
      if (!rows.length || !total || INCOME_TOTAL.test(total)) {
        // A total of totals, such as "Total Expense", says what the groups before it were. So does
        // "Total Income" when the income lines have no groups of their own.
        const part = reserve || /reserve/i.test(name) ? 'reserve' : /income|revenue/i.test(name) && total ? 'income' : 'expense';
        for (const row of budget.slice(unparted)) row.part = part;
        unparted = budget.length;
        if (!total && /operating/i.test(name)) reserve = true;
      }
      if (!budgetTotals.some((t) => t.name === (total || name) && t.cents.every((c, i) => c === money[i]))) budgetTotals.push({ name: total || name, cents: money });
      waiting = '';
      continue;
    }
    const account = ACCOUNT.exec(name);
    const row: BudgetLine = {
      code: account?.[1] || '',
      name: (account?.[2] || name).trim(),
      group: '',
      part: 'expense',
      month: [money[0], money[1], money[2]],
      year: [money[3], money[4], money[5]],
      annual: money[6],
    };
    budget.push(row);
    if (!label && waiting) wrapped = row;
    waiting = '';
  }
  return { budget, budgetTotals };
}

/** Reads the balance sheet and budget comparison pages. Says what is missing rather than guessing. */
export function readFinancials(pages: ReportPage[]): { data: FinancialData | null; problems: string[] } {
  const of = (kind: string) => pages.filter((p) => pageKind(p.text) === kind).flatMap((p) => p.text.split('\n').map((l) => l.trim()).filter(Boolean));
  const balanceLines = of('balance');
  const budgetLines = of('budget');
  const problems: string[] = [];
  if (!balanceLines.length) problems.push('No page headed "Balance Sheet" was found.');
  if (!budgetLines.length) problems.push('No page headed "Budget Comparison" was found.');
  const range = budgetLines.map((l) => /(\d{1,2}\/\d{1,2}\/\d{4})\s*(?:-|–|to)\s*(\d{1,2}\/\d{1,2}\/\d{4})/.exec(l)).find(Boolean);
  const asOf = (range && isoDay(range[2])) || balanceLines.map(isoDay).find(Boolean) || null;
  if (!asOf) problems.push('The month the figures are for was not found.');
  if (problems.length || !asOf) return { data: null, problems };
  const data: FinancialData = { period: asOf.slice(0, 7), asOf, ...readBalance(balanceLines), ...readBudget(budgetLines) };
  if (!data.balance.length) problems.push('No accounts could be read from the balance sheet.');
  if (!data.budget.length) problems.push('No lines could be read from the budget comparison.');
  return problems.length ? { data: null, problems } : { data, problems };
}

/** Where the report's own totals don't match the lines above them: a page or a line may be missing. */
export function sumProblems(data: FinancialData): string[] {
  const out: string[] = [];
  for (const total of data.budgetTotals) {
    const rows = data.budget.filter((r) => r.group === total.name);
    if (!rows.length) continue;
    const sums = [0, 1, 2, 3, 4, 5, 6].map((i) => rows.reduce((s, r) => s + [...r.month, ...r.year, r.annual][i], 0));
    if (sums.some((s, i) => Math.abs(s - total.cents[i]) > 2)) out.push(`${total.name} (budget comparison)`);
  }
  for (const total of data.balanceTotals) {
    const rows = data.balance.filter((r) => r.group === total.name);
    if (rows.length && Math.abs(rows.reduce((s, r) => s + r.cents, 0) - total.cents[0]) > 2) out.push(`${total.name} (balance sheet)`);
  }
  return out;
}
