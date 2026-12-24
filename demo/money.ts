// The made-up reserve funds, coverage and accounts of the public demo's Money pages. The balances come
// from the sample financial reports (reports.ts), and the policy from the sample contracts. Years are
// counted from this one, so the work is always still ahead. Every name and amount here is invented.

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
