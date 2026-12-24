// The made-up yearly disclosures and records requests of the public demo's Records pages. Which year is
// being worked on follows the calendar, and until its deadline passes some of it is still to do. Every
// name, record and amount here is invented.

import type { Pack } from '../src/types.ts';
import { dueDate } from '../src/clocks.ts';
import { DISCLOSURE, disclosureList, dueOn, ITEM_STATES, workingYear, yearStart, type ItemState } from '../src/disclosures.ts';
import { recordsClock, type Came, type Outcome } from '../src/records.ts';

interface SampleState {
  state: ItemState;
  links?: string;
  note?: string;
}

/** Where things stood last year. The ones that aren't named were ready. */
const LAST_YEAR: Record<string, SampleState> = {
  association: { state: 'ready', links: 'Contact sheet: https://example.org/files/contact-sheet' },
  'fiscal-year': { state: 'ready', note: 'January 1.' },
  audit: { state: 'none', note: 'The association has never had an audit or a review.' },
  bylaws: { state: 'ready', links: 'Bylaws: https://example.org/files/bylaws' },
  articles: { state: 'ready', links: 'Articles of incorporation: https://example.org/files/articles' },
  'policy-investing': { state: 'missing', note: 'Never adopted. The attorney is writing a draft.' },
  'policy-collection': { state: 'ready', links: 'Collection policy: https://example.org/files/collection-policy' },
};

/** What's been written down for the year being worked on. The rest hasn't been looked at. */
const THIS_YEAR: Record<string, SampleState> = {
  association: LAST_YEAR.association,
  'fiscal-year': LAST_YEAR['fiscal-year'],
  budget: { state: 'ready', links: 'Budget: https://example.org/files/budget' },
  assessments: { state: 'missing', note: 'Casey is making a one-page table by type of home.' },
  statements: { state: 'missing', note: 'The manager sends them once the books for the year are closed.' },
  audit: LAST_YEAR.audit,
  insurance: { state: 'missing', note: 'Ask the agent for the new deductibles.' },
  bylaws: LAST_YEAR.bylaws,
  articles: LAST_YEAR.articles,
  minutes: { state: 'missing', note: 'The board still has to approve the last ones.' },
  'policy-collection': LAST_YEAR['policy-collection'],
  'policy-investing': { state: 'missing', note: 'The attorney\'s draft is in. The board votes on it at the next meeting.' },
};

const REQUESTS: Array<{ ago: number; took?: number; who: string; what: string; came: Came; outcome: Outcome; gave?: string; held?: string; held_note?: string; fee_cents?: number }> = [
  { ago: 290, took: 5, who: 'Alex Kim, 16 Maple Court', what: 'What the association paid for snow removal last winter', came: 'email', outcome: 'given', gave: 'Copies of the five invoices, by email.' },
  { ago: 150, took: 11, who: 'Robin Diaz', what: 'Everything about repainting the Orchard Lane fences', came: 'letter', outcome: 'partly', gave: 'Looked at the contract and the photos in the office, and took copies.', held: 'bids', held_note: 'Two bids for the second half of the work.', fee_cents: 450 },
  { ago: 97, took: 3, who: 'Morgan Patel', what: 'A survey of the pond from before the association began', came: 'hand', outcome: 'nothing', gave: 'The county may have one. Gave the owner its address.' },
  { ago: 62, took: 21, who: 'Casey Morgan', what: 'Board minutes from the last three years', came: 'email', outcome: 'given', gave: 'All twelve sets, by email.' },
  { ago: 4, who: 'Robin Diaz', what: 'The contract with the manager', came: 'certified', outcome: 'open' },
];

type Add = (sql: string, ...values: unknown[]) => unknown;

export function recordsSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string, pack: Pack): void {
  const list = disclosureList(pack);
  const clock = recordsClock(pack);
  if (list) {
    const year = workingYear(list, day(0));
    const over = dueOn(list, year) < day(0);
    const put = (y: number, id: string, s: SampleState, when: string) => {
      add('INSERT INTO disclosure_items (year, item, state, links, note, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', y, id, s.state, s.links ?? null, s.note ?? null, when, staff, when, staff);
      add("INSERT INTO board_changes (kind, item_id, at, actor, what, field, new) VALUES (?, ?, ?, ?, 'changed', 'state', ?)", DISCLOSURE, `${y}/${id}`, when, staff, ITEM_STATES[s.state]);
    };
    const finish = (y: number) => {
      const given = dueDate(yearStart(list, y), 51, 'calendar');
      const when = `${dueDate(given, -7, 'calendar')}T18:00:00Z`;
      for (const { id } of list.items) put(y, id, LAST_YEAR[id] ?? { state: 'ready' }, when);
      const saved = `${given}T18:00:00Z`;
      add("INSERT INTO disclosure_years (year, shared_on, way, place, told_on, created_at, created_by, updated_at, updated_by) VALUES (?, ?, 'web', 'https://example.org/disclosures', ?, ?, ?, ?, ?)", y, given, given, saved, staff, saved, staff);
    };
    finish(year - 1);
    if (over) finish(year);
    else Object.entries(THIS_YEAR).filter(([id]) => list.items.some((i) => i.id === id)).forEach(([id, s], i) => put(year, id, s, at(8 - (i % 5), 600 + i)));
  }
  REQUESTS.forEach((r, i) => {
    const asked = day(r.ago);
    const answered = r.took === undefined ? null : day(r.ago - r.took);
    const saved = at(r.ago - (r.took ?? 0), 600);
    add(`INSERT INTO records_requests (asked_on, due_on, who, what, came, outcome, answered_on, gave, held, held_note, fee_cents, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      asked, clock ? dueDate(asked, clock.days, clock.dayKind) : null, r.who, r.what, r.came, r.outcome, answered, r.gave ?? null, r.held ?? null, r.held_note ?? null, r.fee_cents ?? null, saved, staff, saved, staff);
    add("INSERT INTO board_changes (kind, item_id, at, actor, what) VALUES ('records', ?, ?, ?, 'added')", String(i + 1), saved, staff);
  });
}
