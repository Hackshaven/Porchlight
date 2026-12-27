// The arithmetic of dues: what each home would pay for a year's budget. A community's own rules say
// which homes pay for what: its kinds of homes, and its groups of costs, each with who pays, how it's
// split and who covers the difference when some pay less than a full share. Nothing here knows any
// community's rules, reads the database or renders HTML. docs/dues.md follows one example by hand.

import type { BudgetRow, BudgetYear } from './budget.ts';
import { byHome, type Every, type Group, type Homes, type Line, type Share, type Split } from './money-records.ts';

export interface HomesRule {
  id: number;
  name: string;
  homes: number;
  feet: number | null;
  part: number | null;
}

export interface GroupRule {
  id: number;
  name: string;
  split: Split;
  /** By HomesRule.id. Homes that aren't here pay nothing. */
  shares: Record<string, Share>;
  /** Where the rule comes from, such as a section of the declaration. */
  source: string | null;
}

/** What a plan needs to work out its dues. An adopted one keeps a copy, so later changes leave it alone. */
export interface Rules {
  homes: HomesRule[];
  groups: GroupRule[];
}

export const rulesFrom = (homes: Homes[], groups: Group[]): Rules => ({
  homes: homes.map(({ id, name, homes: count, feet, part }) => ({ id, name, homes: count, feet, part })),
  groups: groups.map(({ id, name, split, shares, source }) => ({ id, name, split, shares: byHome<Share>(shares), source })),
});

/** How many times a year dues are billed. */
export const TIMES: Record<Every, number> = { month: 12, quarter: 4, half: 2, year: 1 };

const FULL = 10_000;

/** A home's size, as the group counts it. Null when it's needed and nobody has written it down. */
const sizeFor = (g: GroupRule, h: HomesRule) => (g.split === 'each' ? 1 : g.split === 'feet' ? h.feet : h.part);

/** The homes that pay for a group and have no size, so the group can't be split. */
export const unsized = (g: GroupRule, homes: HomesRule[]) => homes.filter((h) => g.shares[h.id] && sizeFor(g, h) === null);

/**
 * Splits a year's cost over a group. `each` is what one home of each kind pays for the year, in the
 * order of `homes` and not rounded. `left` is what nobody pays.
 *
 * A full share is the cost over all the homes that pay, by number or by size. A home that pays 75%
 * pays 75% of that, and the homes that cover the difference share what's missing in the same way.
 */
export function splitCost(g: GroupRule, homes: HomesRule[], cents: number): { each: number[]; left: number } {
  const nobody = { each: homes.map(() => 0), left: cents };
  if (unsized(g, homes).length) return nobody;
  const own = homes.map((h) => ({ share: g.shares[h.id], size: g.shares[h.id] ? sizeFor(g, h)! : 0, homes: h.homes }));
  const total = (pick: (o: (typeof own)[number]) => number) => own.reduce((s, o) => s + o.homes * o.size * pick(o), 0);
  const all = total(() => 1);
  if (!all) return nobody;
  const full = cents / all;
  const missing = cents - full * total((o) => (o.share?.pays ?? 0) / FULL);
  const covering = total((o) => (o.share?.covers ? 1 : 0));
  const more = covering ? missing / covering : 0;
  return {
    each: own.map((o) => (o.share ? o.size * ((full * o.share.pays) / FULL + (o.share.covers ? more : 0)) : 0)),
    left: covering ? 0 : missing,
  };
}

/** A line's part of what dues have to pay for. Money that comes in lowers it. */
export const weigh = (l: Line, cents: number | null) => (l.flow === 'income' ? -1 : 1) * (cents ?? 0);

/**
 * Rounds to the cent the way a spreadsheet does: half a cent goes up, though the arithmetic may have left it a hair
 * short. The hair grows with the amount, as a computer's rounding error does, so an amount that's really below stays below.
 */
export const toCent = (cents: number) => Math.sign(cents) * Math.round(Math.abs(cents) * (1 + 2 ** -44));

export interface GroupDues {
  /** Null for lines that nobody pays yet. */
  group: GroupRule | null;
  lines: Line[];
  cents: number;
  was: number;
  /** What one home of each kind pays for the year, not rounded. */
  each: number[];
}

export interface Dues {
  /** What one home of each kind pays each time, to the cent. In the order of the rules' homes. */
  each: number[];
  /** What the dues have to bring in for the year. */
  needed: number;
  /** What they do bring in, after rounding to the cent. */
  collected: number;
  /** What has nobody to pay it. */
  left: number;
  groups: GroupDues[];
}

/** Works out the dues for some lines. `amountOf` picks the year: what a line costs in the plan's, or the one before. */
export function duesFor(rules: Rules, lines: Line[], every: Every, amountOf: (l: Line) => number | null = (l) => l.cents): Dues {
  const known = new Set(rules.groups.map((g) => g.id));
  const groups = [...rules.groups, null].map((group): GroupDues => {
    const own = lines.filter((l) => (group ? l.group_id === group.id : l.group_id === null || !known.has(l.group_id)));
    const sum = (pick: (l: Line) => number | null) => own.reduce((s, l) => s + weigh(l, pick(l)), 0);
    const cents = sum(amountOf);
    return { group, lines: own, cents, was: sum((l) => l.was_cents), each: group ? splitCost(group, rules.homes, cents).each : rules.homes.map(() => 0) };
  });
  const times = TIMES[every];
  const each = rules.homes.map((_, i) => toCent(groups.reduce((s, g) => s + g.each[i], 0) / times));
  return {
    each,
    needed: groups.reduce((s, g) => s + g.cents, 0),
    collected: rules.homes.reduce((s, h, i) => s + h.homes * each[i] * times, 0),
    left: groups.reduce((s, g) => s + (g.group ? splitCost(g.group, rules.homes, g.cents).left : g.cents), 0),
    groups: groups.filter((g) => g.group || g.lines.length),
  };
}

/** The most that rounding each home's dues to the cent can add or take away in a year. */
export const roundingOf = (rules: Rules, every: Every) => (rules.homes.reduce((s, h) => s + h.homes, 0) * TIMES[every]) / 2;

/** What another cost of `cents` a year in a group would add to one home of each kind, each time. */
export const adds = (g: GroupRule, homes: HomesRule[], cents: number, every: Every): number[] => splitCost(g, homes, cents).each.map((c) => toCent(c / TIMES[every]));

/** What one home paid the year before, for each kind: written down, or worked out from that year's budget. Null when neither is known. */
export function duesBefore(rules: Rules, lines: Line[], every: Every, written: Record<string, number>): Array<number | null> {
  const worked = lines.some((l) => l.was_cents !== null) ? duesFor(rules, lines, every, (l) => l.was_cents).each : null;
  return rules.homes.map((h, i) => written[h.id] ?? (worked ? worked[i] : null));
}

/** A line of the manager's report, as a plan would have it. */
export interface ReportedLine {
  row: BudgetRow;
  flow: Line['flow'];
  heading: string | null;
  /** How a plan's cost names the line. One that has a comma in it can't be named. */
  account: string | null;
  /** Money for the reserves. */
  reserve: boolean;
}

/** What owners pay is what the plan works out, so it isn't one of its lines. */
const IS_DUES = /\b(?:assessments?|dues|hoa fees?|condo fees?|common charges)\b/i;
const IS_RESERVE = /\breserves?\b/i;

/** Every line of the report that a plan could have: spending, money moved to or from the reserves, and income other than dues. */
export function reportedLines(b: BudgetYear): ReportedLine[] {
  const rows = (groups: BudgetYear['spending']) => groups.flatMap((g) => g.rows);
  const read = (row: BudgetRow, flow: Line['flow'], reserve: boolean, heading: string | null): ReportedLine => {
    const account = row.line.code || row.line.name;
    return { row, flow, reserve, heading, account: /[,;]/.test(account) ? null : account };
  };
  return [
    ...rows(b.spending).map((r) => {
      const reserve = IS_RESERVE.test(r.line.name);
      return read(r, r.annual < 0 ? 'income' : 'cost', reserve, reserve ? 'Reserves' : r.line.group || null);
    }),
    // The report shows what goes out as a minus.
    ...b.transfers.map((r) => read(r, (r.annual || r.spent) < 0 ? 'cost' : 'income', true, 'Reserves')),
    ...rows(b.income).filter((r) => r.annual >= 0 && !IS_DUES.test(`${r.line.name} ${r.line.group}`)).map((r) => read(r, 'income', false, null)),
  ];
}

/** Years shown after the plan's own. */
export const YEARS_AFTER = 4;

/** The dues for the plan's year and those after it, when each line goes up by its own percent or by everyone's. */
export function yearsAhead(rules: Rules, lines: Line[], every: Every, riseOf: (l: Line) => number): number[][] {
  return Array.from({ length: YEARS_AFTER + 1 }, (_, y) => duesFor(rules, lines, every, (l) => (l.cents ?? 0) * (1 + riseOf(l) / FULL) ** y).each);
}
