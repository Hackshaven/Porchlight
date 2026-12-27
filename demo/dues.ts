// The made-up dues plan of the public demo. Maple Commons splits some costs by size and some evenly,
// and its houses pay less for the grounds. The rules are picked to show each way a community can split
// a cost. This year's budget is the one in the sample financial reports (reports.ts).

import { EXPENSES } from './reports.ts';

type Row = Record<string, string | number>;

export const SAMPLE_HOMES: Array<Row & { name: string }> = [
  { name: 'Middle rowhome', homes: 5, feet: 1400 },
  { name: 'End rowhome', homes: 4, feet: 1650, note: 'The porch counts as part of the home.' },
  { name: 'House', homes: 4, feet: 2100 },
];

const ALL = { pays: 10_000 };
export const SAMPLE_GROUPS: Array<Row & { name: string }> = [
  { name: 'Management and insurance', split: 'feet', shares: JSON.stringify({ 1: ALL, 2: ALL, 3: ALL }), source: 'Demo Declaration 6.2' },
  { name: 'Grounds and snow', split: 'each', shares: JSON.stringify({ 1: { ...ALL, covers: true }, 2: { ...ALL, covers: true }, 3: { pays: 6000 } }), source: 'Demo Declaration 6.3', note: 'Houses clear their own walks, so they pay 60% of a share.' },
  { name: 'Rowhome outsides', split: 'feet', shares: JSON.stringify({ 1: ALL, 2: ALL }), source: 'Demo Declaration 6.4' },
];

/** What this year's budget has for an account of the sample reports, in cents. */
const budgeted = (code: string) => {
  const group = EXPENSES.find((g) => g.accounts.some((a) => a.code === code))!;
  const account = group.accounts.find((a) => a.code === code)!;
  return { name: account.name, heading: group.group, accounts: code, was_cents: account.budget * 1200 };
};
const cost = (code: string, group_id: number, cents: number, more: Row = {}): Row => ({ flow: 'cost', group_id, cents, ...budgeted(code), ...more });

/** What one home of each kind pays now, as this year's budget works out. */
export const SAMPLE_PLAN: Row = { every: 'month', rise_bp: 300, before_dues: JSON.stringify({ 1: 68_943, 2: 76_571, 3: 40_375 }) };
export const SAMPLE_LINES: Row[] = [
  cost('5000', 1, 1_080_000),
  cost('5100', 1, 90_000),
  cost('5200', 1, 48_000),
  cost('5500', 1, 2_340_000, { rise_bp: 800, note: 'The agent\'s price for the renewal. The board has not voted on it.' }),
  { name: 'Bank interest', flow: 'income', group_id: 1, cents: 48_000, was_cents: 48_000, accounts: '4100' },
  cost('6000', 2, 1_740_000),
  cost('6100', 2, 360_000, { note: 'Two storms took down limbs this year.' }),
  cost('6200', 2, 390_000),
  cost('6300', 2, 144_000),
  cost('6600', 2, 180_000),
  { name: 'Into the Grounds reserve', flow: 'cost', group_id: 2, cents: 742_000, was_cents: 720_000, heading: 'Reserves', fund_id: 2 },
  cost('6500', 3, 420_000),
  { name: 'Into the Buildings reserve', flow: 'cost', group_id: 3, cents: 2_472_000, was_cents: 2_400_000, heading: 'Reserves', fund_id: 1 },
];
