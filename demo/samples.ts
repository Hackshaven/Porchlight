// Made-up people and requests for the public demo. Each sandbox starts with these.
// Ages are in days, so the desk always shows deadlines that are coming up.
// Never put a real person's details here: example.org addresses and 555-01xx numbers only.

import type { Database, Statement } from '../src/db.ts';
import type { Pack } from '../src/types.ts';
import { dueDate, showDate } from '../src/clocks.ts';
import { hashToken, type EventRow, type Kind, type Status, type Urgency } from '../src/requests.ts';
import { stamp } from '../src/signin.ts';

/** The made-up owner a visitor can sign in as. */
export const RESIDENT = 'jordan.lee@example.org';

interface SamplePerson {
  id: string;
  email: string;
  name: string;
  phone?: string;
  joined: number;
  home?: { id: string; label: string; type: string; paint?: string };
}

interface SampleEvent {
  ago: number;
  /** 'requester', or 'staff' for the manager. */
  by: 'requester' | 'staff';
  kind: EventRow['kind'];
  text: string;
}

interface SampleRequest {
  id: string;
  kind: Kind;
  person?: string;
  title: string;
  body: string;
  where: string;
  part?: string;
  urgency?: Urgency;
  name?: string;
  email?: string;
  phone?: string;
  status: Status;
  ago: number;
  events?: SampleEvent[];
  /** Days ago staff marked an architectural application complete. */
  completeAgo?: number;
}

export const PEOPLE: SamplePerson[] = [
  { id: 'p_sample-jordan', email: RESIDENT, name: 'Jordan Lee', phone: '555-0142', joined: 40, home: { id: 'h_sample-orchard-4', label: '4 Orchard Lane', type: 'rowhome', paint: 'A' } },
  { id: 'p_sample-alex', email: 'alex.kim@example.org', name: 'Alex Kim', phone: '555-0117', joined: 33, home: { id: 'h_sample-maple-21', label: '21 Maple Court', type: 'house' } },
  // Signed in but not linked to a home yet, so visitors can try linking.
  { id: 'p_sample-taylor', email: 'taylor.brooks@example.org', name: 'Taylor Brooks', joined: 1 },
];

export const REQUESTS: SampleRequest[] = [
  {
    id: 'M-0001', kind: 'maintenance', title: 'Light out by the mailbox kiosk', where: 'Mailbox kiosk on Orchard Lane', status: 'closed', ago: 24,
    body: 'The light over the mailboxes has been out since the weekend. It is hard to see the keyholes after dark.',
    name: 'Casey Morgan', email: 'casey.morgan@example.org',
    events: [
      { ago: 23, by: 'staff', kind: 'reply', text: 'Thanks for letting us know. The electrician is coming on Thursday.' },
      { ago: 20, by: 'staff', kind: 'status', text: 'closed' },
    ],
  },
  {
    id: 'M-0002', kind: 'maintenance', person: 'p_sample-jordan', title: 'Downspout came loose in the wind', where: '4 Orchard Lane', part: 'gutters', urgency: 'soon', status: 'scheduled', ago: 9,
    body: 'The downspout next to the front door pulled away from the wall in the storm.\nWater now runs onto the steps.',
    name: 'Jordan Lee', email: RESIDENT, phone: '555-0142',
    events: [
      { ago: 8, by: 'staff', kind: 'note', text: 'Same storm as the two reports from Building B. Ask for one visit for all three.' },
      { ago: 7, by: 'staff', kind: 'reply', text: 'The gutter crew will be on Orchard Lane next week and will refasten it then. Please keep the steps salted until they come.' },
      { ago: 7, by: 'staff', kind: 'status', text: 'scheduled' },
      { ago: 6, by: 'requester', kind: 'message', text: 'Thank you. The side gate is unlocked if they need it.' },
    ],
  },
  {
    id: 'M-0003', kind: 'maintenance', title: 'Water pooling on the path by the green', where: 'Path on the east side of the green', part: 'common-landscaping', urgency: 'urgent', status: 'new', ago: 0,
    body: 'There is a wet spot on the path that keeps growing, and it has not rained. It may be a broken sprinkler line.',
    name: 'Robin Diaz', phone: '555-0163',
  },
  {
    id: 'A-0001', kind: 'architectural', person: 'p_sample-alex', title: 'Cedar fence in the back yard', where: '21 Maple Court', status: 'reviewing', ago: 34, completeAgo: 31,
    body: 'We would like to put a cedar fence around the back yard: five feet tall, in the style shown in the design guide, with one gate on the north side.',
    name: 'Alex Kim', email: 'alex.kim@example.org', phone: '555-0117',
    events: [
      { ago: 31, by: 'staff', kind: 'reply', text: 'The drawing and the material list are in, so the application is complete. The committee meets this month.' },
      { ago: 31, by: 'staff', kind: 'status', text: 'reviewing' },
      { ago: 12, by: 'staff', kind: 'note', text: 'The committee walked the lot. The height is fine. Ask about the gate swing over the shared path.' },
    ],
  },
  {
    id: 'A-0002', kind: 'architectural', person: 'p_sample-jordan', title: 'Solar panels on the back roof', where: '4 Orchard Lane', part: 'roof', status: 'waiting', ago: 5,
    body: 'I am planning twelve black panels on the back slope of the roof. The installer can send drawings.',
    name: 'Jordan Lee', email: RESIDENT, phone: '555-0142',
    events: [
      { ago: 3, by: 'staff', kind: 'reply', text: 'Please send the installer\'s roof layout and how the panels attach. Once we have both, the application is complete and the 45 days start.' },
      { ago: 3, by: 'staff', kind: 'status', text: 'waiting' },
    ],
  },
  {
    id: 'D-0001', kind: 'records', title: 'Board minutes from last year', where: '7 Orchard Lane', status: 'reviewing', ago: 6,
    body: 'Please send me the approved minutes of last year\'s board meetings. Email is fine.',
    name: 'Morgan Patel', email: 'morgan.patel@example.org',
    events: [{ ago: 5, by: 'staff', kind: 'status', text: 'reviewing' }],
  },
  {
    id: 'Q-0001', kind: 'question', person: 'p_sample-taylor', title: 'Please link my sign-in to my home', where: '3 Orchard Lane', status: 'new', ago: 1,
    body: 'My address: 3 Orchard Lane\nI am the owner. We moved in this month.',
    name: 'Taylor Brooks', email: 'taylor.brooks@example.org',
  },
  {
    id: 'C-0001', kind: 'concern', title: 'Camper parked in a guest space', where: 'Guest spaces at the end of Maple Court', status: 'new', ago: 2,
    body: 'A camper has been in the guest spaces since last week. There is nowhere for visitors to park.',
  },
];

const DAY = 86_400_000;

/** The private link of a sample request. Fixed, so the demo can show the resident's side of each one. */
export function sampleToken(id: string): string {
  return `sample-link-for-request-${id}`;
}

/** Fills an empty sandbox with the made-up people and requests. */
export async function loadSamples(db: Database, pack: Pack, staff: string, now = new Date()): Promise<void> {
  // A little before now, so nothing is dated in the future.
  const at = (ago: number, minutes = 0) => stamp(new Date(now.getTime() - ago * DAY - (90 - minutes) * 60_000));
  const day = (ago: number) => at(ago).slice(0, 10);
  const run: Statement[] = [];
  const add = (sql: string, ...values: unknown[]) => run.push(db.prepare(sql).bind(...values));

  for (const p of PEOPLE) {
    add('INSERT INTO people (id, email, display_name, phone, created_at) VALUES (?, ?, ?, ?, ?)', p.id, p.email, p.name, p.phone ?? null, at(p.joined));
    if (!p.home) continue;
    add('INSERT INTO homes (id, label, home_type, paint_group, created_at) VALUES (?, ?, ?, ?, ?)', p.home.id, p.home.label, p.home.type, p.home.paint ?? null, at(p.joined));
    add("INSERT INTO memberships (person_id, home_id, role, verified_at) VALUES (?, ?, 'owner', ?)", p.id, p.home.id, at(p.joined - 1));
  }

  const counters = new Map<string, number>();
  const event = (id: string, when: string, actor: string, kind: string, detail: string | null) =>
    add('INSERT INTO request_events (request_id, at, actor, kind, public, detail) VALUES (?, ?, ?, ?, ?, ?)', id, when, actor, kind, kind === 'note' ? 0 : 1, detail);

  for (const r of REQUESTS) {
    const [prefix, number] = r.id.split('-');
    counters.set(prefix, Math.max(counters.get(prefix) ?? 0, Number(number)));
    const events = r.events ?? [];
    const updated = at(Math.min(r.ago, ...events.map((ev) => ev.ago)));
    const token = sampleToken(r.id);
    const home = PEOPLE.find((p) => p.id === r.person)?.home?.id ?? null;
    add(
      `INSERT INTO requests (id, kind, tracking_hash, home_id, opened_by, where_text, part_id, title, body, urgency, contact_name, contact_email, contact_phone, status, created_at, updated_at, closed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r.id, r.kind, await hashToken(token), home, r.person ?? null, r.where, r.part ?? null, r.title, r.body, r.urgency ?? 'routine',
      r.name ?? null, r.email ?? null, r.phone ?? null, r.status, at(r.ago), updated, r.status === 'closed' ? updated : null,
    );
    add('INSERT INTO demo_links (request_id, token) VALUES (?, ?)', r.id, token);
    event(r.id, at(r.ago), 'requester', 'opened', null);

    const records = r.kind === 'records' ? pack.law?.clocks.find((c) => c.id === 'records-request') : undefined;
    if (records) {
      add('INSERT INTO clocks (request_id, rule_id, label, citation, started_on, due_on) VALUES (?, ?, ?, ?, ?, ?)', r.id, records.id, records.label, records.citation, day(r.ago), dueDate(day(r.ago), records.days, records.dayKind));
    }
    const days = pack.community.clocks?.architecturalDecisionDays;
    if (r.completeAgo !== undefined && days) {
      const due = dueDate(day(r.completeAgo), days, 'calendar');
      add('INSERT INTO clocks (request_id, rule_id, label, citation, started_on, due_on) VALUES (?, ?, ?, ?, ?, ?)', r.id, 'architectural-decision', 'Architectural decision', `${days} days from a complete application`, day(r.completeAgo), due);
      event(r.id, at(r.completeAgo), staff, 'clock', `Application marked complete. Decision due by ${showDate(due)}.`);
    }
    events.forEach((ev, i) => event(r.id, at(ev.ago, i + 1), ev.by === 'staff' ? staff : 'requester', ev.kind, ev.text));
  }
  for (const [prefix, value] of counters) add('INSERT INTO counters (prefix, value) VALUES (?, ?)', prefix, value);
  await db.batch(run);
}
