// What the dues planner checks by itself: that dues pay for the costs, that every cost has someone
// to pay it, that this year's dues come out of the same rules, that the reserves last on what the
// plan puts in, and that nothing the manager's report shows was left out. Each check is a sentence
// or two and a place to go. Nothing here reads the database or renders HTML. See docs/dues.md#checks.

import type { BudgetYear } from './budget.ts';
import { same } from './contracts.ts';
import { adds, duesFor, reportedLines, roundingOf, splitCost, TIMES, unsized, type Dues, type ReportedLine, type Rules } from './dues.ts';
import { dollars, listWords, money, monthLabel } from './findings.ts';
import type { FinancialData } from './financials.ts';
import type { Every, Fund, Line, Plan, Work } from './money-records.ts';
import { amountNeeded, assumptionsOf, codesIn, firstShort, fundBalance, isLine, leftOutOf, project, withYearly } from './reserves.ts';

export interface Check {
  ok: boolean;
  title: string;
  text: string;
  /** Where to do something about it. */
  to?: 'costs' | 'rules' | 'plan' | { fund: number; yearly: number; from: number } | { add: string };
}

export interface ToCheck {
  plan: Plan;
  rules: Rules;
  lines: Line[];
  dues: Dues;
  /** Dues for the year before that someone wrote down, by Homes.id. */
  written: Record<string, number>;
  report: FinancialData | undefined;
  budget: BudgetYear | null;
  funds: Fund[];
  work: Work[];
}

/** How often dues are billed, after an amount. */
export const EACH_TIME: Record<Every, string> = { month: 'a month', quarter: 'every three months', half: 'every six months', year: 'a year' };

const NAMED = 5;
/** Smaller lines of a report aren't worth asking about. */
const WORTH_ASKING = 250_00;

/** Names in a sentence, and how many more there are when it's a long list. */
const some = (names: string[]) => listWords(names.length > NAMED + 1 ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : names);

/** "$2.10 for Rowhome and $1.60 for Flat", for the homes that pay something. */
export const forEach = (rules: Rules, each: number[]) => listWords(rules.homes.flatMap((h, i) => (each[i] ? [`${money(each[i])} for ${h.name}`] : [])));

function pays({ plan, rules, dues, lines }: ToCheck): Check {
  const off = dues.collected - dues.needed;
  const after = lines.some((l) => l.flow === 'income' && l.cents) ? 'After what else comes in, the' : 'The';
  const text = `Dues bring in ${money(dues.collected)} a year. ${after} costs come to ${money(dues.needed)}.`;
  if (Math.abs(dues.left) >= 1) return { ok: false, title: `Dues don't cover ${money(Math.abs(Math.round(dues.left)))}.`, text: `${text} The rest has nobody to pay it.` };
  // Past what rounding can do, the arithmetic itself would be wrong.
  const fine = Math.abs(off) <= roundingOf(rules, plan.every) + 1;
  const cents = Math.round(Math.abs(off));
  return fine ? { ok: true, title: 'Dues match the costs.', text: cents ? `${text} The ${money(cents)} is rounding.` : text } : { ok: false, title: "Dues don't match the costs.", text };
}

function payers({ rules, lines, dues }: ToCheck): Check[] {
  const out: Check[] = [];
  const loose = dues.groups.find((g) => !g.group)?.lines || [];
  if (loose.length) out.push({ ok: false, title: loose.length === 1 ? `Nobody pays for ${loose[0].name} yet.` : `${loose.length} lines have nobody to pay them.`, text: loose.length === 1 ? 'Choose who does.' : `Choose who pays for ${some(loose.map((l) => l.name))}.`, to: 'costs' });
  for (const { group, cents } of dues.groups) {
    if (!group || !cents) continue;
    const without = unsized(group, rules.homes);
    if (without.length) out.push({ ok: false, title: `${group.name} can't be split yet.`, text: `It goes by ${group.split === 'feet' ? 'square feet' : 'share of ownership'}, and nobody has written that down for ${listWords(without.map((h) => h.name))}.`, to: 'rules' });
    else if (Math.abs(splitCost(group, rules.homes, cents).left) >= 1) out.push({ ok: false, title: `Nobody pays all of ${group.name}.`, text: 'Look at which homes pay for it, and who covers the difference.', to: 'rules' });
  }
  const unknown = lines.filter((l) => l.cents === null);
  if (unknown.length) out.push({ ok: false, title: unknown.length === 1 ? `${unknown[0].name} has no amount yet.` : `${unknown.length} lines have no amount yet.`, text: `${unknown.length === 1 ? 'It counts' : `${some(unknown.map((l) => l.name))} count`} as $0 until someone writes it down.`, to: 'costs' });
  const free = rules.homes.filter((h, i) => !dues.each[i]);
  if (!out.length && free.length) out.push({ ok: false, title: `${listWords(free.map((h) => h.name))} would pay nothing.`, text: 'No group with a cost has them as paying.', to: 'rules' });
  return out.length ? out : [{ ok: true, title: 'Every cost has someone paying it.', text: lines.length === 1 ? 'The one line is in a group.' : `All ${lines.length} lines are in a group.` }];
}

/** The rules hold up when last year's budget gives the dues that homes really paid. */
function lastYear({ plan, rules, lines, written }: ToCheck): Check[] {
  const known = rules.homes.map((h, i) => ({ h, i, paid: written[h.id] })).filter((k) => k.paid !== undefined);
  if (!known.length || !lines.some((l) => l.was_cents)) return [];
  const worked = duesFor(rules, lines, plan.every, (l) => l.was_cents).each;
  const before = plan.year - 1;
  // Dues written down for each month and then billed by the quarter were rounded three times.
  const off = known.filter((k) => Math.abs(k.paid - worked[k.i]) > 0.5 + 6 / TIMES[plan.every]);
  if (!off.length) return [{ ok: true, title: `The rules give the ${before} dues.`, text: `Put through these rules, the ${before} budget comes to what homes pay that year.` }];
  return [{
    ok: false,
    title: `The rules don't give the ${before} dues.`,
    text: `Put through these rules, the ${before} budget comes to ${listWords(off.map((k) => `${money(worked[k.i])} for ${k.h.name}, not ${money(k.paid)}`))}. Look at how many homes there are, each percent and the ${before} costs.`,
    to: 'rules',
  }];
}

/** What a plan puts into a fund each year. */
const goesIn = (lines: Line[], fund: Fund) => lines.filter((l) => l.fund_id === fund.id).reduce((s, l) => s + (l.flow === 'income' ? -1 : 1) * (l.cents ?? 0), 0);

function reserves({ plan, rules, lines, report, funds, work }: ToCheck): Check[] {
  if (!report || plan.year < Number(report.asOf.slice(0, 4))) return [];
  return funds.flatMap((fund): Check[] => {
    const own = lines.filter((l) => l.fund_id === fund.id);
    const yearly = goesIn(lines, fund);
    const to = { fund: fund.id, yearly, from: plan.year };
    if (!own.length) {
      return [{ ok: false, title: `Nothing here goes into the ${fund.name} reserve.`, text: fund.yearly_cents ? `Its own page counts on ${dollars(fund.yearly_cents)} a year. Add a line for it, or choose the fund on the line that's for it.` : 'Add a line for it, or choose the fund on the line that is for it.', to: 'costs' }];
    }
    const balance = fundBalance(fund, report);
    const held = balance.own;
    if (held === null) return [{ ok: false, title: `The ${fund.name} reserve can't be checked yet.`, text: `Its balance isn't known. ${fund.accounts ? `The latest report has no account ${listWords(balance.missing)}.` : 'No account is written down for it.'}`, to }];
    const a = withYearly(assumptionsOf(fund), yearly, plan.year);
    const jobs = work.filter((w) => w.fund_id === fund.id);
    const rows = project(held, report.asOf, a, jobs);
    const short = firstShort(rows);
    const last = rows[rows.length - 1].year;
    const puts = `This plan ${yearly < 0 ? 'takes out' : 'puts in'} ${dollars(Math.abs(yearly))} a year.`;
    // Work with no price yet isn't in the forecast, so lasting without it says little.
    const unsure = leftOutOf(fund, jobs, balance, null, a);
    const notes = leftOutOf(fund, jobs, balance, last, a);
    if (!short && unsure.length) return [{ ok: false, title: `The ${fund.name} reserve can't be checked in full yet.`, text: [puts, `As far as anyone has written down, it lasts through ${last}.`, ...notes].join(' '), to }];
    if (!short) return [{ ok: true, title: `The ${fund.name} reserve lasts through ${last}.`, text: [puts, ...notes].join(' '), to }];
    const needed = amountNeeded(held, report.asOf, a, jobs);
    const group = rules.groups.find((g) => g.id === own[0].group_id);
    const more = needed !== null && group ? forEach(rules, adds(group, rules.homes, needed - yearly, plan.every)) : '';
    return [{
      ok: false,
      title: `The ${fund.name} reserve runs short in ${short.year}.`,
      text: [
        puts,
        ...(needed === null ? ['No yearly amount would be enough: the first work costs more than the fund has before then.'] : [`Putting in about ${dollars(needed)} would be enough.`]),
        ...(more ? [`That adds ${more} ${EACH_TIME[plan.every]}.`] : []),
        ...notes,
      ].join(' '),
      to: { ...to, yearly: needed ?? yearly },
    }];
  });
}

/** Lines of the manager's report that nothing here names. Income counts when the budget does, because a board can't plan on the rest. */
function leftOut({ plan, lines, budget }: ToCheck): Check[] {
  const year = budget && Number(budget.latest.period.slice(0, 4));
  if (!budget || !year || year > plan.year || year < plan.year - 1) return [];
  const codes = lines.flatMap((l) => codesIn(l.accounts));
  // Once a cost goes to a reserve fund, the check on that fund says whether what's moved is enough.
  const saving = lines.some((l) => l.fund_id !== null);
  const moved = (r: ReportedLine) => r.flow === 'cost' && budget.transfers.includes(r.row);
  const size = ({ row, flow }: ReportedLine) => Math.max(flow === 'income' ? 0 : Math.abs(row.spent), Math.abs(row.annual));
  const missing = reportedLines(budget)
    .filter((r) => size(r) >= WORTH_ASKING && !(saving && moved(r)) && !codes.some((c) => isLine(r.row.line, c)) && !lines.some((l) => same(l.name, r.row.line.name)))
    .sort((a, b) => size(b) - size(a));
  const shows = `The ${monthLabel(budget.latest.period)} report shows`;
  if (!missing.length) return [{ ok: true, title: "Nothing in the manager's report was left out.", text: `Every cost of ${dollars(WORTH_ASKING)} or more in the ${monthLabel(budget.latest.period)} report is here, and so is the other income it counts on.` }];
  const [named, rest] = missing.length > 3 ? [missing.slice(0, 2), missing.slice(2)] : [missing, []];
  const amounts = (r: ReportedLine) => {
    const [spent, annual] = [dollars(Math.abs(r.row.spent)), dollars(Math.abs(r.row.annual))];
    if (r.flow === 'income') return `${annual} budgeted to come in for ${year}, which would lower the dues`;
    return `${spent} ${moved(r) ? 'moved' : 'spent'} in ${year}${r.row.annual ? ` and ${annual} budgeted` : ', with no budget'}`;
  };
  return [
    ...named.map((r): Check => ({ ok: false, title: `${r.row.line.name} isn't in this plan.`, text: `${shows} ${amounts(r)}.`, to: { add: r.row.line.code || r.row.line.name } })),
    ...(rest.length ? [{ ok: false, title: `${rest.length} more lines of the report aren't in this plan.`, text: `${shows} ${some(rest.map((r) => r.row.line.name))}.`, to: 'costs' as const }] : []),
  ];
}

export const checksOf = (c: ToCheck): Check[] => [pays(c), ...payers(c), ...lastYear(c), ...reserves(c), ...leftOut(c)];
