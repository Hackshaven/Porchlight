// What the dues planner checks by itself: that dues pay for the costs, that every cost has someone
// to pay it, that this year's dues come out of the same rules, that the reserves last on what the
// plan puts in, and that nothing the manager's report shows was left out. Each check is a sentence
// or two and a place to go. Nothing here reads the database or renders HTML. See docs/dues.md#checks.

import type { BudgetYear } from './budget.ts';
import { same } from './contracts.ts';
import { adds, duesFor, roundingOf, splitCost, unsized, type Dues, type Rules } from './dues.ts';
import { dollars, listWords, money, monthLabel } from './findings.ts';
import type { FinancialData } from './financials.ts';
import type { Every, Fund, Line, Plan, Work } from './money-records.ts';
import { amountNeeded, assumptionsOf, codesIn, firstShort, fundBalance, isLine, project, type Assumptions } from './reserves.ts';

export interface Check {
  ok: boolean;
  title: string;
  text: string;
  /** Where to do something about it. */
  to?: 'costs' | 'rules' | 'plan' | { fund: number; yearly: number } | { add: string };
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
  const off = known.filter((k) => Math.abs(k.paid - worked[k.i]) > 1);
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
    const to = { fund: fund.id, yearly };
    if (!own.length) {
      return [{ ok: false, title: `Nothing here goes into the ${fund.name} reserve.`, text: fund.yearly_cents ? `Its own page counts on ${dollars(fund.yearly_cents)} a year. Add a line for it, or choose the fund on the line that's for it.` : 'Add a line for it, or choose the fund on the line that is for it.', to: 'costs' }];
    }
    const { own: held } = fundBalance(fund, report);
    if (held === null) return [];
    const saved = assumptionsOf(fund);
    // The plan's amount goes in from its year on. Until then, what goes in now does.
    const until = saved.from !== null && saved.from >= plan.year ? 0 : saved.yearly;
    const a: Assumptions = { ...saved, yearly, from: plan.year, until };
    const jobs = work.filter((w) => w.fund_id === fund.id);
    const rows = project(held, report.asOf, a, jobs);
    const short = firstShort(rows);
    const puts = `This plan puts in ${dollars(yearly)} a year.`;
    if (!short) return [{ ok: true, title: `The ${fund.name} reserve lasts through ${rows[rows.length - 1].year}.`, text: puts, to }];
    const needed = amountNeeded(held, report.asOf, a, jobs);
    const group = rules.groups.find((g) => g.id === own[0].group_id);
    const more = needed !== null && group ? forEach(rules, adds(group, rules.homes, needed - yearly, plan.every)) : '';
    return [{
      ok: false,
      title: `The ${fund.name} reserve runs short in ${short.year}.`,
      text: needed === null ? `${puts} No yearly amount would be enough: the first work costs more than the fund has before then.` : `${puts} It would take about ${dollars(needed)}.${more ? ` That adds ${more} ${EACH_TIME[plan.every]}.` : ''}`,
      to: { fund: fund.id, yearly: needed ?? yearly },
    }];
  });
}

/** Lines of the manager's report that no cost here names. */
function leftOut({ plan, lines, budget }: ToCheck): Check[] {
  const year = budget && Number(budget.latest.period.slice(0, 4));
  if (!budget || !year || year > plan.year || year < plan.year - 1) return [];
  const codes = lines.flatMap((l) => codesIn(l.accounts));
  const missing = budget.spending
    .flatMap((g) => g.rows)
    .filter((r) => Math.max(r.spent, r.annual) >= WORTH_ASKING && !codes.some((c) => isLine(r.line, c)) && !lines.some((l) => same(l.name, r.line.name)))
    .sort((a, b) => Math.max(b.spent, b.annual) - Math.max(a.spent, a.annual));
  const shows = `The ${monthLabel(budget.latest.period)} report shows`;
  if (!missing.length) return [{ ok: true, title: "Nothing in the manager's report was left out.", text: `Every line with ${dollars(WORTH_ASKING)} or more in the ${monthLabel(budget.latest.period)} report has a cost here.` }];
  const [named, rest] = missing.length > 3 ? [missing.slice(0, 2), missing.slice(2)] : [missing, []];
  return [
    ...named.map((r): Check => ({ ok: false, title: `${r.line.name} isn't in this plan.`, text: `${shows} ${dollars(r.spent)} spent in ${year}${r.annual ? ` and ${dollars(r.annual)} budgeted` : ', with no budget'}.`, to: { add: r.line.code || r.line.name } })),
    ...(rest.length ? [{ ok: false, title: `${rest.length} more lines of the report aren't in this plan.`, text: `${shows} ${some(rest.map((r) => r.line.name))}.`, to: 'costs' as const }] : []),
  ];
}

export const checksOf = (c: ToCheck): Check[] => [pays(c), ...payers(c), ...lastYear(c), ...reserves(c), ...leftOut(c)];
