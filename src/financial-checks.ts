// Checks over a year of monthly financial reports: what changed, what hasn't, and what a treasurer
// may want to ask. Plain rules only. Each check says what the reports show, not why.

import { daysBetween } from './clocks.ts';
import { addMonths, dayLabel, dollars, listWords, money, monthLabel, type Finding } from './findings.ts';
import { sumProblems, type BalanceLine, type BudgetLine, type FinancialData } from './financials.ts';

/** Deposit insurance covers this much per owner at one bank (fdic.gov, "Understanding Deposit Insurance"). */
export const INSURED_LIMIT = 250_000_00;
/** Smaller differences aren't worth a question. */
const WORTH_ASKING = 500_00;
const CD_NOTICE_DAYS = 60;

export function isCash(line: BalanceLine): boolean {
  return line.side === 'assets' && /\b(cash|bank|checking|savings|money market|reserves?)\b/i.test(line.group);
}

export function isReserve(line: BalanceLine): boolean {
  return isCash(line) && /\breserves?\b/i.test(line.group);
}

const total = (data: FinancialData, pick: (l: BalanceLine) => boolean) => data.balance.filter(pick).reduce((s, l) => s + l.cents, 0);
export const reserveCash = (data: FinancialData) => total(data, isReserve);
export const operatingCash = (data: FinancialData) => total(data, (l) => isCash(l) && !isReserve(l));

/** How an account is named in a sentence. */
const named = (l: { code: string; name: string }) => (l.code ? `${l.name} (account ${l.code})` : l.name);
/** What an account is matched by from month to month: its number, or its name when it has none. */
const id = (l: { code: string; name: string }) => l.code || l.name.toLowerCase();

/** A maturity date in a CD's account name, such as "CD 1234 10/22/27 3.5%". */
export function maturityOf(name: string): string | null {
  if (!/\bcds?\b|certificate/i.test(name)) return null;
  const m = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/.exec(name);
  if (!m || Number(m[1]) > 12 || Number(m[2]) > 31) return null;
  return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

export interface ReportSchedule {
  /** The day of the next month a month's report is expected by. */
  due: number;
  /** The first month to expect, YYYY-MM. */
  from?: string;
}

/** Months whose report should be here by `day` and isn't, oldest first, and the next one coming. */
export function lateMonths(periods: string[], schedule: ReportSchedule, day: string): { late: string[]; next: { period: string; due: string } } {
  const dueOn = (period: string) => `${addMonths(period, 1)}-${String(schedule.due).padStart(2, '0')}`;
  const have = new Set(periods);
  const first = schedule.from || [...periods].sort()[0] || addMonths(day, -1);
  // A year back is far enough: older gaps are history, not something to chase.
  let period = first > addMonths(day, -13) ? first : addMonths(day, -13);
  const late: string[] = [];
  for (; dueOn(period) < day; period = addMonths(period, 1)) if (!have.has(period)) late.push(period);
  while (have.has(period)) period = addMonths(period, 1);
  return { late, next: { period, due: dueOn(period) } };
}

export interface MonthFigure {
  period: string;
  cents: number;
  budget: number;
  /** Worked out from the year-to-date columns of the months around it, because its own report isn't here. */
  worked?: boolean;
}

/** One budget line's actual month by month through a year. Fills a single missing month from the year-to-date columns. */
export function monthsOf(reports: FinancialData[], line: string): MonthFigure[] {
  const out: MonthFigure[] = [];
  reports.forEach((r, i) => {
    const now = r.budget.find((b) => id(b) === line);
    const before = reports[i - 1];
    if (before && addMonths(before.period, 2) === r.period) {
      const then = before.budget.find((b) => id(b) === line);
      const cents = (now?.year[0] ?? 0) - (now?.month[0] ?? 0) - (then?.year[0] ?? 0);
      const budget = (now?.year[1] ?? 0) - (now?.month[1] ?? 0) - (then?.year[1] ?? 0);
      out.push({ period: addMonths(before.period, 1), cents, budget, worked: true });
    }
    out.push({ period: r.period, cents: now?.month[0] ?? 0, budget: now?.month[1] ?? 0 });
  });
  return out;
}

/** The reports of the latest one's year, oldest first, with the last version of each month. */
export function yearOf(reports: FinancialData[]): FinancialData[] {
  const latest = reports[reports.length - 1];
  return latest ? reports.filter((r) => r.period.slice(0, 4) === latest.period.slice(0, 4)) : [];
}

function unchangedDebts(reports: FinancialData[]): Finding[] {
  const latest = reports[reports.length - 1];
  const out = new Map<string, Finding>();
  for (const l of latest.balance) {
    if (!/\bdue (to|from)\b/i.test(l.name) || Math.abs(l.cents) < WORTH_ASKING) continue;
    let since = reports.length - 1;
    while (since > 0 && reports[since - 1].balance.some((b) => id(b) === id(l) && b.cents === l.cents)) since--;
    const count = reports.length - since;
    // The same debt shows once as something owed and once as something due.
    if (count < 3 || out.has(String(Math.abs(l.cents)))) continue;
    out.set(String(Math.abs(l.cents)), {
      key: `unchanged:${Math.abs(l.cents)}`,
      level: 'ask',
      title: `${money(Math.abs(l.cents))} between funds hasn't moved since ${monthLabel(reports[since].period)}`,
      text: `"${l.name}" is the same in all ${count} reports from ${monthLabel(reports[since].period)} to ${monthLabel(latest.period)}. Money one fund owes another is usually paid back or written off by a board vote.`,
      question: `The balance sheet has shown ${money(Math.abs(l.cents))} as "${l.name}" since at least ${monthLabel(reports[since].period)}, with no change. What is it for, and how and when will it be settled?`,
    });
  }
  return [...out.values()];
}

function certificates(latest: FinancialData, day: string): Finding[] {
  const out: Finding[] = [];
  for (const l of latest.balance) {
    const matures = maturityOf(l.name);
    if (!matures) continue;
    const left = daysBetween(day, matures);
    if (left > CD_NOTICE_DAYS) continue;
    const past = left < 0;
    out.push({
      key: `cd:${id(l)}:${matures}`,
      level: 'ask',
      title: `${past ? 'A CD matured' : 'A CD matures'} on ${dayLabel(matures)}`,
      text: `The ${monthLabel(latest.period)} balance sheet lists ${money(l.cents)} in "${l.name}". ${past ? 'That date has passed, and no report here shows what happened next.' : 'The board may want to choose what happens to it before then.'}`,
      question: past
        ? `The CD in ${l.code ? `account ${l.code}` : l.name} (${money(l.cents)} at the end of ${monthLabel(latest.period)}) had a maturity date of ${dayLabel(matures)}. Was it renewed, for how long and at what rate?`
        : `The CD in ${l.code ? `account ${l.code}` : l.name} matures on ${dayLabel(matures)}. What are the current rates, and when does the bank need the board's decision?`,
    });
  }
  return out;
}

function overInsured(latest: FinancialData, limit: number): Finding[] {
  return latest.balance
    .filter((l) => isCash(l) && l.cents > limit)
    .map((l) => ({
      key: `insured:${id(l)}`,
      level: 'ask' as const,
      title: `${dollars(l.cents)} is in one account, above the ${dollars(limit)} insurance limit`,
      text: `${named(l)} held ${money(l.cents)} on ${dayLabel(latest.asOf)}. Deposit insurance covers ${dollars(limit)} for one owner at one bank, across all its accounts there, unless the bank spreads the money among others.`,
      question: `${named(l)} held ${money(l.cents)} at the end of ${monthLabel(latest.period)}. Is the part above the ${dollars(limit)} deposit insurance limit covered, for example by a service that spreads it among banks?`,
    }));
}

function spending(latest: FinancialData): Finding[] {
  const out: Finding[] = [];
  const year = latest.period.slice(0, 4);
  const through = monthLabel(latest.period);
  for (const l of latest.budget.filter((b) => b.part === 'expense')) {
    const spent = l.year[0];
    const over = spent - l.year[1];
    if (!l.annual && !l.year[1]) {
      if (spent < WORTH_ASKING) continue;
      // When other lines in the group are under by as much, the bill was likely posted to a different
      // account from the one that was budgeted.
      const spare = latest.budget.filter((b) => b.group === l.group && b !== l && b.annual > 0).reduce((s, b) => s + Math.max(0, b.year[2]), 0);
      const elsewhere = spare >= spent * 0.9;
      out.push({
        key: `unbudgeted:${year}:${id(l)}`,
        level: elsewhere ? 'note' : 'ask',
        title: `${dollars(spent)} for ${l.name}, which has no ${year} budget`,
        text: `${named(l)} shows ${money(spent)} through ${through} and no budget for the year.${elsewhere ? ` Other lines under ${l.group} are under budget by about as much, so it may be posted to a different account from the one that was budgeted.` : ''}`,
        question: elsewhere
          ? `${named(l)} shows ${money(spent)} with no budget, while other ${l.group} lines are under by about the same amount. Should it be moved to the account that was budgeted?`
          : `${named(l)} shows ${money(spent)} through ${through} with no ${year} budget. What was it for, is more expected, and should next year's budget include it?`,
      });
    } else if (l.annual > 0 && spent > l.annual + 100_00) {
      out.push({
        key: `over-year:${year}:${id(l)}`,
        level: 'ask',
        title: `${l.name} has passed its budget for all of ${year}`,
        text: `${named(l)} shows ${money(spent)} through ${through}. The whole year's budget is ${money(l.annual)}.`,
        question: `${named(l)} is at ${money(spent)} through ${through}, past the ${money(l.annual)} budgeted for all of ${year}. What drove it, and is more expected this year?`,
      });
    } else if (l.annual > 0 && over > WORTH_ASKING && over > l.year[1] * 0.2) {
      out.push({
        key: `over-date:${year}:${id(l)}`,
        level: 'note',
        title: `${l.name} is ${dollars(over)} over budget so far`,
        text: `${named(l)} shows ${money(spent)} through ${through}, against ${money(l.year[1])} budgeted by now and ${money(l.annual)} for the year.`,
        question: `${named(l)} is ${money(over)} over budget through ${through}. Is that timing, or will it end the year over?`,
      });
    }
  }
  return out;
}

function oppositeSigns(latest: FinancialData): Finding[] {
  const lines = latest.budget.filter((l) => (l.year[0] > 0 && l.year[1] < 0) || (l.year[0] < 0 && l.year[1] > 0));
  if (!lines.length) return [];
  const year = latest.period.slice(0, 4);
  const said = lines.reduce((s, l) => s + l.year[2], 0);
  const real = lines.reduce((s, l) => s + (Math.abs(l.year[0]) - Math.abs(l.year[1])), 0);
  return [{
    key: `signs:${year}`,
    level: 'ask',
    title: 'Some budget lines have the opposite sign from what they track',
    text: `${listWords(lines.map(named))} ${lines.length === 1 ? 'is' : 'are'} budgeted as a negative while the money is recorded as a positive, or the other way round. The report shows a variance of ${money(said)} on ${lines.length === 1 ? 'it' : 'them'}; with matching signs it would be ${money(real)}.`,
    question: `In the budget comparison, ${listWords(lines.map(named))} ${lines.length === 1 ? 'has a budget' : 'have budgets'} with the opposite sign from the actual, so the report shows a variance of ${money(said)} where the real one is ${money(real)}. Can the budget entries be corrected?`,
  }];
}

/** A charge that was the same for three months or more and then changed, such as a monthly fee. */
function steadyCharges(year: FinancialData[]): Finding[] {
  const latest = year[year.length - 1];
  const out: Finding[] = [];
  for (const l of latest.budget.filter((b) => b.part === 'expense')) {
    const months = monthsOf(year, id(l));
    let run = 1;
    for (let i = 1; i < months.length; i++) {
      const before = months[i - 1].cents;
      if (months[i].cents === before) {
        run += 1;
        continue;
      }
      // It stays changed for two months or more: a single odd month is a one-time bill, not a new price.
      const since = months.slice(i);
      const holds = since.length >= 2 && since.every((m) => m.cents === months[i].cents);
      if (run >= 3 && before > 0 && months[i].cents > 0 && holds && Math.abs(months[i].cents - before) >= 5_00) {
        const yearly = (months[i].cents - before) * 12;
        out.push({
          key: `steady:${id(l)}:${months[i].cents}`,
          level: 'ask',
          title: `${l.name} went from ${money(before)} to ${money(months[i].cents)} a month`,
          text: `${named(l)} was ${money(before)} a month and changed in ${monthLabel(months[i].period)}${months[i].worked ? ' (worked out from the year-to-date figures, since that month has no report here)' : ''}. That is ${money(Math.abs(yearly))} ${yearly > 0 ? 'more' : 'less'} over a year.`,
          question: `${named(l)} changed from ${money(before)} to ${money(months[i].cents)} a month in ${monthLabel(months[i].period)}. Which agreement or notice does that come from, and can the board have a copy?`,
        });
      }
      run = 1;
    }
  }
  return out;
}

/** A large account that left the balance sheet, and the account that rose by about as much. */
function movedAccounts(year: FinancialData[]): Finding[] {
  const out: Finding[] = [];
  for (let i = 1; i < year.length; i++) {
    const [before, after] = [year[i - 1], year[i]];
    for (const l of before.balance.filter((b) => isCash(b) && b.cents >= 10_000_00)) {
      const now = after.balance.find((b) => id(b) === id(l));
      if (now && now.cents >= l.cents * 0.1) continue;
      const lost = l.cents - (now?.cents ?? 0);
      const near = (b: BalanceLine) => {
        const rose = b.cents - (before.balance.find((x) => id(x) === id(b))?.cents ?? 0);
        return isCash(b) && rose > lost * 0.85 && rose < lost * 1.15 ? rose : 0;
      };
      const to = after.balance.filter((b) => near(b)).sort((a, b) => Math.abs(near(a) - lost) - Math.abs(near(b) - lost))[0];
      const crossed = to && isReserve(to) !== isReserve(l);
      const where = to ? `${named(to)} rose by ${money(near(to))} in the same report.` : 'No other account rose by about as much.';
      const mayAsk = crossed || !to;
      out.push({
        key: `moved:${id(l)}:${after.period}`,
        level: mayAsk ? 'ask' : 'note',
        title: `${dollars(lost)} left ${l.name}${crossed ? `, and ${isReserve(to) ? 'reserves' : 'operating cash'} rose by about as much` : ''}`,
        text: `${named(l)} held ${money(l.cents)} in the ${monthLabel(before.period)} report and ${now ? `${money(now.cents)}` : 'is gone'} in ${monthLabel(after.period)}. ${where}${crossed ? ' That looks like money moving between operating and reserves.' : ''}`,
        ...(mayAsk
          ? {
              question: crossed
                ? `Between the ${monthLabel(before.period)} and ${monthLabel(after.period)} reports, ${named(l)} (${money(l.cents)}) closed and ${named(to)} rose by ${money(near(to))}. Was operating money moved into reserves or the other way round, and which board decision covers it?`
                : `${named(l)} (${money(l.cents)}) is gone from the ${monthLabel(after.period)} balance sheet. Where did the money go?`,
            }
          : {}),
      });
    }
  }
  return out;
}

/** Where a month's year-to-date isn't last month's plus this month: entries for earlier months were changed. */
function changedEarlier(year: FinancialData[]): Finding[] {
  const out: Finding[] = [];
  for (let i = 1; i < year.length; i++) {
    const [before, after] = [year[i - 1], year[i]];
    if (addMonths(before.period, 1) !== after.period) continue;
    const moved: string[] = [];
    let largest = 0;
    for (const key of new Set([...before.budget, ...after.budget].map(id))) {
      const then = before.budget.find((b) => id(b) === key);
      const now = after.budget.find((b) => id(b) === key);
      const by = (now?.year[0] ?? 0) - (now?.month[0] ?? 0) - (then?.year[0] ?? 0);
      if (Math.abs(by) < 100_00) continue;
      largest = Math.max(largest, Math.abs(by));
      moved.push(`${(now || then)!.name} ${by > 0 ? 'up' : 'down'} ${money(Math.abs(by))}`);
    }
    if (!moved.length) continue;
    out.push({
      key: `restated:${after.period}`,
      level: 'note',
      title: `Earlier months were changed in the ${monthLabel(after.period)} report`,
      text: `Its year-to-date isn't ${monthLabel(before.period)}'s plus the month's own figures: ${moved.join('; ')}. That happens when a bill is moved to another account or month after the report went out.`,
      question: `The ${monthLabel(after.period)} report changes figures from earlier months: ${moved.join('; ')}. What was corrected?`,
    });
  }
  return out;
}

function changedBudget(year: FinancialData[]): Finding[] {
  const out: Finding[] = [];
  for (let i = 1; i < year.length; i++) {
    const changed = year[i].budget.flatMap((l) => {
      const then = year[i - 1].budget.find((b) => id(b) === id(l));
      return then && then.annual !== l.annual ? [`${l.name} from ${money(then.annual)} to ${money(l.annual)}`] : [];
    });
    if (!changed.length) continue;
    out.push({
      key: `budget:${year[i].period}`,
      level: 'ask',
      title: `The year's budget changed in the ${monthLabel(year[i].period)} report`,
      text: `${changed.join('; ')}.`,
      question: `The ${year[i].period.slice(0, 4)} budget in the ${monthLabel(year[i].period)} report isn't the one in earlier reports: ${changed.join('; ')}. When did the board approve that?`,
    });
  }
  return out;
}

function doesNotAddUp(latest: FinancialData): Finding[] {
  const out: Finding[] = [];
  const assets = latest.balanceTotals.find((t) => /^(total )?assets$/i.test(t.name));
  const other = latest.balanceTotals.find((t) => /liabilit.*(equity|fund|capital)/i.test(t.name));
  if (assets && other && Math.abs(assets.cents[0] - other.cents[0]) > 2) {
    out.push({
      key: `balance:${latest.period}`,
      level: 'ask',
      title: `The ${monthLabel(latest.period)} balance sheet doesn't balance`,
      text: `Assets are ${money(assets.cents[0])}, and liabilities and equity are ${money(other.cents[0])}.`,
      question: `On the ${monthLabel(latest.period)} balance sheet, assets (${money(assets.cents[0])}) and liabilities plus equity (${money(other.cents[0])}) don't match. Can you send a corrected one?`,
    });
  }
  const sums = sumProblems(latest);
  if (sums.length) {
    out.push({
      key: `sums:${latest.period}`,
      level: 'note',
      title: 'Some lines may not have been read',
      text: `The lines read from the ${monthLabel(latest.period)} report don't add up to its own totals for ${listWords(sums)}. Compare them with the original before relying on them.`,
    });
  }
  return out;
}

export interface CheckOptions {
  /** Today, YYYY-MM-DD. */
  day: string;
  insuredLimit?: number;
}

/** Everything worth knowing from the reports, questions first. `reports` holds one per month, oldest first. */
export function checkFinancials(reports: FinancialData[], { day, insuredLimit = INSURED_LIMIT }: CheckOptions): Finding[] {
  const latest = reports[reports.length - 1];
  if (!latest) return [];
  const year = yearOf(reports);
  const all = [
    ...doesNotAddUp(latest),
    ...certificates(latest, day),
    ...unchangedDebts(reports),
    ...movedAccounts(year),
    ...overInsured(latest, insuredLimit),
    ...steadyCharges(year),
    ...spending(latest),
    ...oppositeSigns(latest),
    ...changedBudget(year),
    ...changedEarlier(year),
  ];
  return [...all.filter((f) => f.level === 'ask'), ...all.filter((f) => f.level === 'note')];
}

/** What changed between two versions of one month's report, or nothing. */
export function versionChanges(first: FinancialData, second: FinancialData): string[] {
  const out: string[] = [];
  const pair = <T extends { code: string; name: string }>(a: T[], b: T[], value: (l: T) => number, what: string) => {
    for (const key of new Set([...a, ...b].map(id))) {
      const [x, y] = [a.find((l) => id(l) === key), b.find((l) => id(l) === key)];
      const [was, now] = [x ? value(x) : 0, y ? value(y) : 0];
      if (was !== now) out.push(`${(y || x)!.name}${what}: ${money(was)} became ${money(now)}`);
    }
  };
  pair<BalanceLine>(first.balance, second.balance, (l) => l.cents, '');
  for (const [part, words] of [['month', 'month'], ['year', 'year to date']] as const) {
    pair<BudgetLine>(first.budget, second.budget, (l) => l[part][0], ` (${words})`);
    pair<BudgetLine>(first.budget, second.budget, (l) => l[part][1], ` (budget, ${words})`);
  }
  pair<BudgetLine>(first.budget, second.budget, (l) => l.annual, " (year's budget)");
  // A variance follows from the two columns before it, so it's listed only when it changed some other way.
  for (const key of new Set([...first.budget, ...second.budget].map(id))) {
    const [x, y] = [first.budget.find((l) => id(l) === key), second.budget.find((l) => id(l) === key)];
    for (const [part, words] of [['month', 'month'], ['year', 'year to date']] as const) {
      const by = (n: 0 | 1 | 2) => (y ? y[part][n] : 0) - (x ? x[part][n] : 0);
      if (by(2) && Math.abs(by(2)) !== Math.abs(by(0) - by(1))) out.push(`${(y || x)!.name} (variance, ${words}): ${money(x ? x[part][2] : 0)} became ${money(y ? y[part][2] : 0)}`);
    }
  }
  return out;
}
