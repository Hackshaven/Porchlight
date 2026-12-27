// The made-up manager's reports, meeting packet and questions of the public demo. The report texts
// are what the reader gets out of a PDF, so the demo and the tests read them the way the app reads a
// real one. Every name, vendor and amount here is invented.

import { addMonths, monthLabel, money } from '../src/findings.ts';
import { weekdayOf } from '../src/management.ts';

const day = (period: string, last = false) => {
  const [y, m] = period.split('-').map(Number);
  return `${m}/${last ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 1}/${y}`;
};
const paren = (cents: number) => (cents < 0 ? `(${money(-cents)})` : money(cents));

interface Account {
  code: string;
  name: string;
  /** A month's budget, in dollars. */
  budget: number;
  /** What a month really was, in dollars, when it wasn't the budget. */
  actual?: (month: number) => number;
}

const INCOME: Account[] = [
  { code: '4000', name: 'Assessments', budget: 8125 },
  { code: '4100', name: 'Interest Income', budget: 40, actual: (m) => 38 + m },
];
export const EXPENSES: Array<{ group: string; accounts: Account[] }> = [
  { group: 'Administration', accounts: [
    { code: '5000', name: 'Management Fee', budget: 900 },
    { code: '5100', name: 'Accounting', budget: 75, actual: (m) => (m === 3 ? 640 : 0) },
    { code: '5200', name: 'Postage and Supplies', budget: 45, actual: (m) => 22 + ((m * 7) % 31) },
  ] },
  { group: 'Insurance', accounts: [{ code: '5500', name: 'Property and Liability', budget: 1850 }] },
  { group: 'Grounds', accounts: [
    { code: '6000', name: 'Landscape Contract', budget: 1400 },
    { code: '6100', name: 'Tree Care', budget: 250, actual: (m) => (m % 4 === 2 ? 1450 : 0) },
    { code: '6200', name: 'Snow Removal', budget: 325, actual: (m) => ([780, 620, 540, 0, 0, 0, 0, 0, 0, 0, 260, 905][m - 1]) },
    { code: '6300', name: 'Pond and Fountain', budget: 120, actual: (m) => 95 + ((m * 13) % 60) },
  ] },
  { group: 'Repairs', accounts: [
    { code: '6500', name: 'Gutters and Roofs', budget: 400, actual: (m) => (m * 211) % 760 },
    { code: '6600', name: 'Fences and Gates', budget: 200, actual: (m) => (m * 97) % 330 },
  ] },
];

const RESERVE_BUDGET = 2600;

/** The garden fee on the sample sale (samples.ts), which reached the books in the third sample month. */
export const SAMPLE_SALE = { cents: 42_000_000, fee: 1050 };
const feeLine = (period: string, steps: number): Account => {
  const came = addMonths(period, 2 - steps);
  return { code: '4300', name: 'Garden Fees from Sales', budget: 0, actual: (m) => (`${period.slice(0, 5)}${String(m).padStart(2, '0')}` === came ? SAMPLE_SALE.fee : 0) };
};

/** A month's financial report: a balance sheet and a budget comparison. `steps` counts the months since the first sample. */
export function sampleFinancials(period: string, steps: number): string {
  const month = Number(period.slice(5));
  const row = (a: Account) => {
    const of = (m: number) => Math.round((a.actual ? a.actual(m) : a.budget) * 100);
    const sum = Array.from({ length: month }, (_, i) => of(i + 1)).reduce((s, c) => s + c, 0);
    const budget = a.budget * 100;
    return { now: of(month), year: sum, budget, yearBudget: budget * month, annual: budget * 12 };
  };
  type Row = ReturnType<typeof row>;
  const add = (rows: Row[]): Row => rows.reduce((s, r) => ({ now: s.now + r.now, year: s.year + r.year, budget: s.budget + r.budget, yearBudget: s.yearBudget + r.yearBudget, annual: s.annual + r.annual }));
  // Income above budget is good and spending above it isn't, so the difference turns around.
  const line = (name: string, r: Row, sign: 1 | -1) => [name, r.now, r.budget, (r.now - r.budget) * sign, r.year, r.yearBudget, (r.year - r.yearBudget) * sign, r.annual].map((v) => (typeof v === 'number' ? paren(v) : v)).join('   ');
  const accounts = (list: Account[], sign: 1 | -1) => list.map((a) => line(`${a.code} - ${a.name}`, row(a), sign));
  const incomes = [...INCOME, feeLine(period, steps)];
  const income = add(incomes.map(row));
  const spent = add(EXPENSES.flatMap((g) => g.accounts).map(row));
  const budget = [
    'Budget Comparison',
    `${day(period)} - ${day(period, true)}`,
    'Actual   Budget   Variance   Actual   Budget   Variance   Annual Budget',
    'Income',
    ...accounts(incomes, 1),
    line('Total Income', income, 1),
    'Expense',
    ...EXPENSES.flatMap((g) => [g.group, ...accounts(g.accounts, -1), line(`Total ${g.group}`, add(g.accounts.map(row)), -1)]),
    line('Total Expense', spent, -1),
    line('Net Operating Income', { now: income.now - spent.now, year: income.year - spent.year, budget: income.budget - spent.budget, yearBudget: income.yearBudget - spent.yearBudget, annual: income.annual - spent.annual }, 1),
  ];
  const checking = 1_824_000 + steps * 21_300 - (month % 3) * 48_000;
  const [reserves, cd] = [6_430_000 + steps * RESERVE_BUDGET * 100, 4_000_000];
  const debt = 320_000;
  // The fees belong here, and nobody has moved them in.
  const garden = 115_000 + steps * 40;
  const balance = [
    'Balance Sheet',
    day(period, true),
    'Assets',
    'Cash - Operating',
    `1000 - Operating Checking 0142   ${money(checking)}`,
    `1050 - Garden Fund 0158   ${money(garden)}`,
    `Total Cash - Operating   ${money(checking + garden)}`,
    'Cash - Reserves',
    `1100 - Reserve Savings 0163   ${money(reserves)}`,
    `1110 - Reserve CD 0177 ${cdDate(period, steps)} 3.9%   ${money(cd)}`,
    `Total Cash - Reserves   ${money(reserves + cd)}`,
    'Other Assets',
    `1500 - Due to Operating from Reserves   ${money(debt)}`,
    `Total Other Assets   ${money(debt)}`,
    `Total Assets   ${money(checking + garden + reserves + cd + debt)}`,
    'Liabilities and Equity',
    'Liabilities',
    `2100 - Due to Operating from Reserves   ${money(debt)}`,
    `Total Liabilities   ${money(debt)}`,
    `Retained Earnings   ${money(checking + garden + reserves + cd)}`,
    `Total Liabilities and Equity   ${money(checking + garden + reserves + cd + debt)}`,
  ];
  return `=== page 1 ===\nMaple Commons Owners Association\n${balance.join('\n')}\n\n=== page 2 ===\nMaple Commons Owners Association\n${budget.join('\n')}`;
}

/** The CD comes due 9 months after the first sample report, so it's always a decision that's coming up. */
function cdDate(period: string, steps: number): string {
  const [y, m] = addMonths(period, 9 - steps).split('-');
  return `${m}/20/${y.slice(2)}`;
}

/** A manager's written report. `n` counts them, oldest first, from 0 to 2. */
export function sampleManagement(date: string, n: number): string {
  const [y, , d] = date.split('-').map(Number);
  const long = `${monthLabel(date).split(' ')[0]} ${d}, ${y}`;
  const done = [
    ['Scheduled the spring gutter cleaning for every building.', 'Asked three companies for bids to replace the pond fountain pump.', 'Replaced two broken sprinkler heads by the green.'],
    ['Received a bid from Pondside Pumps for the fountain pump. Still waiting for the other two companies.', 'The Orchard Lane fence painting has begun.', 'Sent the parking rules draft to the board.'],
    ['Received a second fountain pump bid. The third company has not sent one.', 'Half of the Orchard Lane fences are painted. Waiting on dry weather for the rest.', 'Walked the west side with Example Tree Care and marked the trees to prune.', 'Reset the timer on the path lights by the kiosk.'],
  ][n];
  const lines = [
    'Management Report',
    `Meeting date: ${long}`,
    `The board meeting is scheduled for ${weekdayOf(date)}, ${long}.`,
    'I. Items completed',
    ...['Reviewed the monthly financial report.', ...done].map((t, i) => `${String.fromCharCode(65 + i)}. ${t}`),
    'II. Items in process',
    'A. Scan the old meeting minutes for the website – Ongoing',
    ...(n < 2 ? ['B. Price new signs for the guest spaces'] : []),
    'III. For board discussion',
    'A. Fountain pump bids',
    ...(n ? ['B. Parking rules'] : []),
    'IV. Contacts and contracts',
    'Type   Company   Expires   Cost',
    `Management   Juniper Property Services (sample)   ${day(addMonths(date.slice(0, 7), 4 - n * 3), true)}   $900/month`,
    `Landscape   Green Row Grounds (sample)   ${day(addMonths(date.slice(0, 7), 14 - n * 3), true)}   $1,400/month`,
    `Trees   Example Tree Care (sample)   N/A   Hourly`,
  ];
  return `=== page 1 ===\n${lines.filter(Boolean).join('\n')}`;
}

/** The next meeting's packet, as it reads once pages about owners are left out. */
export const SAMPLE_PACKET = `=== Agenda, page 1 ===
Maple Commons Owners Association
Board meeting agenda
1. Call to order and approval of last meeting's minutes
2. Fountain pump: choose a bid (action needed)
3. Parking rules: send the draft to owners for comment (action needed)
4. Fence painting on Orchard Lane: progress
5. Reserve CD: what to do when it comes due (action needed)
6. Owner comments

=== Pump bids, page 1 ===
Bid from Pondside Pumps (sample)
Replace the fountain pump with a 1 horsepower model, reuse the wiring: $2,400.00
Two-year warranty on parts and labor. Work takes one day. Price is good for 45 days.

=== Pump bids, page 2 ===
Bid from Clearwater Fountains (sample)
Replace the pump and the control box: $3,150.00
Five-year warranty on the pump, one year on labor. Can start two weeks after approval.
A third company, Harbor Aquatics (sample), has not sent its bid.

=== Parking rules draft, page 1 ===
Draft parking rules, for the board to review
Guest spaces are for visitors, for up to 72 hours at a time.
Campers, boats and trailers may use a guest space for up to 24 hours to load and unload.
The first violation brings a written warning. Fines start at $50 after a hearing.
Owners must get 30 days to comment before the board votes.

=== Manager's notes, page 1 ===
Half of the Orchard Lane fences are painted. The painter needs four dry days to finish.
The painter's price is $8,750.00, and nothing has been paid yet.
The reserve CD of $40,000.00 comes due soon. The bank offers 3.6% for 9 months or 3.4% for 15 months.`;

/** The draft an AI wrote from that packet. One line has a note to look up, so visitors can see what checking is like. */
export const SAMPLE_SUMMARY = `# Decisions for the board
! Decide: Choose a fountain pump bid: Pondside Pumps at $2,400.00 or Clearwater Fountains at $3,150.00. (Pump bids, p. 1-2)
! Decide: Whether to send the draft parking rules to owners for comment. (Agenda, p. 1)
! Decide: What to do with the $40,000.00 reserve CD when it comes due. (Agenda, p. 1; Manager's notes, p. 1)

# Fountain pump
- Pondside replaces the pump only, with a two-year warranty on parts and labor. (Pump bids, p. 1)
- Clearwater also replaces the control box, with five years on the pump and one on labor. (Pump bids, p. 2)
- A third bid was asked for and hasn't come. (Pump bids, p. 2)

# Parking rules
- Guest spaces would be for visitors, up to 72 hours at a time. Campers, boats and trailers get 24 hours. (Parking rules draft, p. 1)
- Fines would start at $75 after a written warning and a hearing. (Parking rules draft, p. 1) [check: $75 not found on that page]
- Owners must get 30 days to comment before a vote. (Parking rules draft, p. 1)

# Reserve CD
- The bank offers 3.6% for 9 months or 3.4% for 15 months. (Manager's notes, p. 1)

# Fence painting
- Half of the Orchard Lane fences are done, and the painter needs four dry days to finish. The price is $8,750.00, with nothing paid yet. (Manager's notes, p. 1)`;

export const SAMPLE_PACKET_DOCS = [
  { name: 'Agenda', pages: [1] }, { name: 'Pump bids', pages: [1, 2] }, { name: 'Parking rules draft', pages: [1] }, { name: "Manager's notes", pages: [1] },
];

export const SAMPLE_CHECKED_DOCS = [{ name: 'Tree proposal', pages: [1] }, { name: "Manager's notes", pages: [1] }];

/** The summary of the last meeting's packet, which someone checked. */
export const SAMPLE_CHECKED = `# Decisions for the board
! Decide: Approve the winter tree pruning proposal from Example Tree Care for $5,100. (Tree proposal, p. 1)

# Fountain pump
- The pump stopped in late summer. The manager is asking three companies for bids. (Manager's notes, p. 1)

# Website
- The welcome page and the request form are drafted, and two owners will try them. (Manager's notes, p. 1)`;
