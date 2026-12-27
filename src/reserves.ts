// How long a reserve fund lasts: its balance, what goes in, what it earns, and the work it has to
// pay for, year by year. Plain arithmetic on the numbers the board wrote down, so anyone can follow
// it with a calculator. docs/money.md#reserves says how each number is counted.

import { dollars, listWords } from './findings.ts';
import type { BalanceLine, FinancialData } from './financials.ts';
import { isCash, isReserve } from './financial-checks.ts';
import type { Fund, Work } from './money-records.ts';

/** Years looked ahead. Reserve studies use 30. */
export const YEARS_AHEAD = 30;

/** The accounts a fund or a contract names, such as "1100, 1110". */
export const codesIn = (text: string | null): string[] => (text || '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
/** Whether a line of a report is the one meant, by its number or its name. */
export const isLine = (l: { code: string; name: string }, code: string) => (l.code || l.name).toLowerCase() === code.toLowerCase() || l.name.toLowerCase() === code.toLowerCase();

export interface FundBalance {
  lines: BalanceLine[];
  /** Accounts the fund names that the report doesn't have, such as a CD that got a new number. */
  missing: string[];
  /** Null when the report has none of its accounts. */
  held: number | null;
  /** What is the fund's own, after what isn't is taken off. Null when `held` is. */
  own: number | null;
}

export function fundBalance(fund: Fund, data: FinancialData | undefined): FundBalance {
  const codes = codesIn(fund.accounts);
  const lines = data ? data.balance.filter((l) => l.side === 'assets' && codes.some((c) => isLine(l, c))) : [];
  const missing = data ? codes.filter((c) => !lines.some((l) => isLine(l, c))) : codes;
  const held = lines.length ? lines.reduce((s, l) => s + l.cents, 0) : null;
  return { lines, missing, held, own: held === null ? null : held - (fund.held_cents ?? 0) };
}

/** Reserve accounts in the report that no fund counts. */
export function looseReserves(funds: Fund[], data: FinancialData | undefined): BalanceLine[] {
  const codes = funds.flatMap((f) => codesIn(f.accounts));
  return data ? data.balance.filter((l) => isCash(l) && isReserve(l) && l.cents !== 0 && !codes.some((c) => isLine(l, c))) : [];
}

/** What a projection takes for granted. A number nobody has written down counts as 0. */
export interface Assumptions {
  yearly: number;
  /** The first year `yearly` goes in. Null when it already does. */
  from: number | null;
  /** What goes in until then, when that isn't nothing: the amount before it, and the first year of that one. */
  before?: { yearly: number; from: number | null };
  rise: number;
  interest: number;
  inflation: number;
}

export const assumptionsOf = (f: Fund): Assumptions => ({ yearly: f.yearly_cents ?? 0, from: f.yearly_from, rise: f.rise_bp ?? 0, interest: f.interest_bp ?? 0, inflation: f.inflation_bp ?? 0 });

/** The fund's own numbers with another amount from some year on. Until then, what goes in is what was going to. */
export const withYearly = (saved: Assumptions, yearly: number, from: number): Assumptions => ({ ...saved, yearly, from, before: { yearly: saved.yearly, from: saved.from } });

/** What goes in each year before a new amount starts, when something does. */
export const untilThen = (a: Assumptions): number => (a.before && a.from !== null && (a.before.from ?? 0) < a.from ? a.before.yearly : 0);

export interface YearRow {
  year: number;
  /** Months of the year still to come after the report. Under 12 only in the first row. */
  months: number;
  opening: number;
  added: number;
  interest: number;
  work: Array<{ work: Work; cents: number; late: boolean }>;
  spent: number;
  closing: number;
}

/** Work with a price and a year, which is all a projection can count. */
export const canCount = (w: Work) => w.cost_cents !== null && w.next_year !== null;

const grown = (cents: number, bp: number, years: number) => cents * (1 + bp / 10_000) ** Math.max(0, years);

/** The fund year by year, from the day of the report. */
export function project(opening: number, asOf: string, a: Assumptions, work: Work[], ahead = YEARS_AHEAD): YearRow[] {
  const [year, month] = asOf.split('-').map(Number);
  const whole = year + 1;
  const first = month < 12 ? year : whole;
  const counted = work.filter(canCount);
  const rows: YearRow[] = [];
  let balance = opening;
  for (let y = first; y < whole + ahead; y++) {
    const months = y === year ? 12 - month : 12;
    const due = counted.flatMap((w) => {
      // Work that should have been done by now is still to be paid for, so it counts in the first whole year.
      const late = w.next_year! < first;
      const next = late ? whole : w.next_year!;
      const now = y === next || (w.every_years !== null && y > next && (y - next) % w.every_years === 0);
      return now ? [{ work: w, late: late && y === next, cents: Math.round(grown(w.cost_cents!, a.inflation, y - (w.cost_year ?? y))) }] : [];
    });
    const now = a.before && a.from !== null && y < a.from ? a.before : a;
    const added = Math.round(((now.from !== null && y < now.from ? 0 : grown(now.yearly, a.rise, y - (now.from ?? whole))) * months) / 12);
    const interest = Math.round((Math.max(0, balance) * a.interest * months) / 10_000 / 12);
    const spent = due.reduce((s, d) => s + d.cents, 0);
    const closing = balance + added + interest - spent;
    rows.push({ year: y, months, opening: balance, added, interest, work: due.sort((p, q) => q.cents - p.cents), spent, closing });
    balance = closing;
  }
  return rows;
}

/** The first year the fund can't pay for its work. */
export const firstShort = (rows: YearRow[]): YearRow | undefined => rows.find((r) => r.closing < 0);

/** The smallest yearly amount, to the next $100, that keeps the fund from running short. Null when no amount can, because it's short before any goes in. */
export function amountNeeded(opening: number, asOf: string, a: Assumptions, work: Work[], ahead = YEARS_AHEAD): number | null {
  const lasts = (hundreds: number) => !firstShort(project(opening, asOf, { ...a, yearly: hundreds * 100_00 }, work, ahead));
  if (lasts(0)) return 0;
  let high = 1;
  while (!lasts(high)) {
    high *= 2;
    if (high > 10_000_000) return null;
  }
  let low = Math.floor(high / 2);
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (lasts(mid)) high = mid;
    else low = mid;
  }
  return high * 100_00;
}

/** What a projection had to leave out or guess, in sentences. `last` is the last year it looks at. */
export function leftOutOf(fund: Fund, work: Work[], balance: FundBalance, last: number | null = null, a: Assumptions = assumptionsOf(fund)): string[] {
  const unknown = [
    // Nothing rises from nothing.
    ...(fund.rise_bp === null && !a.rise && a.yearly ? ['how much more goes in each year'] : []),
    ...(fund.interest_bp === null && !a.interest ? ['what the money earns'] : []),
    ...(fund.inflation_bp === null && !a.inflation ? ['how fast prices rise'] : []),
  ];
  const skipped = work.filter((w) => !canCount(w)).map((w) => w.name);
  const after = last === null ? [] : work.filter((w) => canCount(w) && w.next_year! > last).sort((a, b) => a.next_year! - b.next_year!);
  return [
    ...(fund.yearly_cents === null && !a.yearly ? ["What goes in each year isn't known, so nothing is counted going in."] : []),
    ...(unknown.length ? [`Nobody has written down ${listWords(unknown)}, so ${unknown.length === 1 ? 'it counts' : 'they count'} as 0%.`] : []),
    ...(skipped.length ? [`Not counted, because the price or the year isn't known: ${listWords(skipped)}.`] : []),
    ...(after.length ? [`Not counted, because it comes after ${last}: ${listWords(after.map((w) => `${w.name} (${w.next_year}, ${dollars(w.cost_cents!)} at ${w.cost_year} prices)`))}. The money for it has to build up before then.`] : []),
    ...(work.length ? [] : ['No work is listed yet, so nothing is counted going out.']),
    ...(balance.lines.length && balance.missing.length ? [`The latest report has no account ${listWords(balance.missing)}, so ${balance.missing.length === 1 ? "it isn't" : "they aren't"} in the balance.`] : []),
  ];
}
