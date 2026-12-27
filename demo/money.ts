// The made-up reserve funds, coverage, accounts and dues of the public demo's Money pages. The balances
// come from the sample financial reports (reports.ts), and the policy from the sample contracts. Years
// are counted from this one, so the work is always still ahead. Every name and amount here is invented.

import { EXPENSES } from './reports.ts';

type Row = Record<string, string | number>;

interface SampleFund {
  fund: Row;
  /** Years since the study, which is also the year its prices are from. */
  studyAgo: number;
  /** `next` is how many years from now the work is due. `priced` is how many years ago its price is from, when it isn't the study's. */
  work: Array<Row & { name: string; next?: number; priced?: number }>;
}

const STUDY = 'Reserve study: https://example.org/files/reserve-study';

export const SAMPLE_FUNDS: SampleFund[] = [
  {
    fund: { name: 'Buildings', accounts: '1100', held_cents: 320_000, held_note: 'Owed back to operating for a repair it paid for', yearly_cents: 2_400_000, rise_bp: 300, interest_bp: 150, inflation_bp: 300, plan_cents: 10_800_000, links: STUDY, note: 'What goes in is from the budget. The interest and the price rise are the study\'s.' },
    studyAgo: 4,
    work: [
      { name: 'Paint the siding', cost_cents: 4_600_000, next: 3, every_years: 8, note: 'The study\'s price. Nobody has asked for bids yet.' },
      { name: 'Replace the gutters', cost_cents: 2_800_000, next: 6, every_years: 25 },
      { name: 'Replace the roofs', cost_cents: 31_000_000, next: 12, every_years: 25, note: 'Every building in one summer. Doing them in two would spread the price.' },
      { name: 'Replace the porch lights', cost_cents: 900_000, next: -1, every_years: 20, note: 'Put off last year.' },
    ],
  },
  {
    fund: { name: 'Grounds', accounts: '1110', yearly_cents: 720_000, rise_bp: 300, interest_bp: 250, inflation_bp: 300, links: STUDY },
    studyAgo: 4,
    work: [
      { name: 'Replace the fountain pump', cost_cents: 240_000, priced: 0, next: 0, every_years: 10, note: 'The lower of the two bids so far.' },
      { name: 'Resurface the paths', cost_cents: 1_400_000, next: 5, every_years: 12 },
      { name: 'Replace the rail fences', cost_cents: 1_800_000, next: 9, every_years: 20 },
      { name: 'Reline the pond', cost_cents: 2_200_000, next: 14, every_years: 25 },
      { name: 'Repave the guest spaces', next: 8, note: 'Not in the study. Someone has to measure it first.' },
    ],
  },
];

const POLICY = 'Policy: https://example.org/files/policy';

export const SAMPLE_COVER: Array<Row & { name: string; state: string }> = [
  { name: 'Buildings', state: 'yes', limit_cents: 640_000_000, limit_note: 'All of the buildings together', deductible_cents: 1_000_000, deductible_note: 'For each claim', links: POLICY, note: 'Fixtures inside a home are the owner\'s to insure.' },
  { name: 'Wind and hail', state: 'yes', limit_cents: 640_000_000, limit_note: 'Part of the buildings limit', deductible_bp: 200, links: POLICY, note: 'It was 1% before the last renewal.' },
  { name: 'Someone hurt on the common grounds', state: 'yes', limit_cents: 100_000_000, limit_note: 'For each claim, and twice that in a year', deductible_cents: 0, links: POLICY },
  { name: 'Theft of association money', state: 'yes', limit_cents: 15_000_000, deductible_cents: 100_000, deductible_note: 'The manager is covered too', links: POLICY },
  { name: 'Lawsuits over board decisions', state: 'yes', limit_cents: 100_000_000, deductible_cents: 250_000, links: POLICY },
  { name: 'Flood', state: 'no', note: 'The homes nearest the pond are in the flood zone on the map.' },
  { name: 'Volunteers hurt while helping', state: 'unknown', note: 'Neighbors clean up around the pond each spring.' },
];

export const SAMPLE_ACCOUNTS: Array<Row & { code: string }> = [
  { code: '1000', bank: 'First Meadow Bank (sample)', rate_bp: 0, spread: 'no' },
  { code: '1100', bank: 'First Meadow Bank (sample)', rate_bp: 150 },
  { code: '1110', bank: 'Orchard Savings (sample)', rate_bp: 390, spread: 'no', note: 'The bank offers 3.6% for 9 months or 3.4% for 15 months. The board decides at the next meeting.' },
];

// Dues. Maple Commons splits some costs by size and some evenly, and its houses pay less for the
// grounds. The rules are made up, and picked to show each way a community can split a cost.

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
