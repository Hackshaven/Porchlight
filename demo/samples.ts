// Made-up people and requests for the public demo. Each sandbox starts with these.
// Ages are in days, so the desk always shows deadlines that are coming up.
// Never put a real person's details here: example.org addresses and 555-01xx numbers only.

import type { Database, Statement } from '../src/db.ts';
import type { MapArea } from '../src/map.ts';
import type { FormDef, Pack } from '../src/types.ts';
import { dueDate, showDate } from '../src/clocks.ts';
import { hashToken, timeZoneOf, type EventRow, type Kind, type Status, type Urgency } from '../src/requests.ts';
import { DEFAULT_MODEL } from '../src/ask.ts';
import type { Deed } from '../src/visits.ts';
import { stamp } from '../src/signin.ts';
import { generalSpot, readAnswers, requestFrom, whoFor, type Typed } from '../src/forms.ts';
import type { PinKind } from '../src/map-notes.ts';
import { addAnswer, addNote, packAnswers, saveVersions } from '../src/answers.ts';
import { addMonths } from '../src/findings.ts';
import { draftLetter, type NewDecision } from '../src/reviews.ts';
import { readFinancials } from '../src/financials.ts';
import { readManagement } from '../src/management.ts';
import { sortPages, splitPages } from '../src/report-text.ts';
import { lonlat } from '../viewer/geo.js';
import { SAMPLE_GROUPS, SAMPLE_HOMES, SAMPLE_LINES, SAMPLE_PLAN } from './dues.ts';
import { SAMPLE_DETAILS, SAMPLE_EMAIL, SAMPLE_FILED_EMAIL, SAMPLE_MINUTES, SAMPLE_TRANSCRIPT, SAMPLE_WALK, SAMPLE_WALK_TITLE } from './minutes.ts';
import { SAMPLE_ACCOUNTS, SAMPLE_COVER, SAMPLE_FUNDS } from './money.ts';
import { mailSamples } from './mail.ts';
import { neighborSamples } from './neighbors.ts';
import { recordsSamples } from './records.ts';
import type { DemoWeather } from './weather.ts';
import { SAMPLE_CHECKED, SAMPLE_CHECKED_DOCS, SAMPLE_PACKET_DOCS, SAMPLE_SALE, SAMPLE_SUMMARY, sampleFinancials, sampleManagement } from './reports.ts';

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
  /** 'requester', 'staff' for the manager, or 'board' for someone on the board. */
  by: 'requester' | 'staff' | 'board';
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
  /** The person who sent it asked that only the board see it. */
  boardOnly?: boolean;
  /** Days ago staff marked it as spam. Its status is closed then. */
  spamAgo?: number;
  /** Days ago staff marked an architectural application complete. */
  completeAgo?: number;
  /** What the person answered, when it came in on one of the pack's forms. Its title and body come from these. */
  form?: { id: string; typed: Typed };
  /** Where its sender marked it on the general form's photo, as the form sends it. */
  spot?: string;
}

/** People the board let onto the staff desk, for the Accounts page. Days ago, as everywhere here. */
export const ACCOUNTS: Array<{ name: string; email: string; role: string; roleName: string; notices?: boolean; added: number; seen?: number; ended?: number }> = [
  { name: 'Pat Olsen', email: 'pat.olsen@example.org', role: 'board', roleName: 'Board member', added: 400, seen: 47, ended: 45 },
  { name: 'Priya Shah', email: 'priya.shah@example.org', role: 'board', roleName: 'Board member', notices: true, added: 120, seen: 3 },
  { name: 'Ellis Grant', email: 'ellis.grant@example.org', role: 'review', roleName: 'Review committee', notices: true, added: 60, seen: 6 },
  { name: 'Lee Novak', email: 'lee.novak@example.org', role: 'look', roleName: 'Look only', added: 2 },
  { name: 'Jamie Cole', email: 'jamie.cole@example.org', role: 'manager', roleName: 'Community manager', added: 30, seen: 1 },
];

export const PEOPLE: SamplePerson[] = [
  { id: 'p_sample-jordan', email: RESIDENT, name: 'Jordan Lee', phone: '555-0142', joined: 40, home: { id: 'h_sample-orchard-4', label: '4 Orchard Lane', type: 'rowhome', paint: 'A' } },
  { id: 'p_sample-alex', email: 'alex.kim@example.org', name: 'Alex Kim', phone: '555-0117', joined: 33, home: { id: 'h_sample-maple-16', label: '16 Maple Court', type: 'house' } },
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
    id: 'M-0002', kind: 'maintenance', person: 'p_sample-jordan', title: 'Repair request: Downspout came loose in the wind', where: '4 Orchard Lane', part: 'gutters', urgency: 'soon', status: 'scheduled', ago: 9,
    body: 'The downspout next to the front door pulled away from the wall in the storm.\nWater now runs onto the steps.',
    form: {
      id: 'repair',
      typed: {
        'f-what': ['Downspout came loose in the wind'],
        'f-part': ['gutters'],
        'f-spot': ['commons:32.8,73.6'],
        'f-home': ['Rowhome'],
        'f-describe': ['The downspout next to the front door pulled away from the wall in the storm.\nWater now runs onto the steps.'],
        'f-since': ['In the past week'],
        'f-water': ['No'],
        'f-soon': ['soon'],
        'f-access': ['The side gate sticks. Push hard.'],
      },
    },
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
    id: 'A-0001', kind: 'architectural', person: 'p_sample-alex', title: 'Cedar fence in the back yard', where: '16 Maple Court', status: 'reviewing', ago: 34, completeAgo: 31,
    body: 'We would like to put a cedar fence around the back yard: five feet tall, in the style shown in the design guide, with one gate on the north side.',
    name: 'Alex Kim', email: 'alex.kim@example.org', phone: '555-0117',
    events: [
      { ago: 31, by: 'staff', kind: 'reply', text: 'The drawing and the material list are in, so the application is complete. The committee meets this month.' },
      { ago: 31, by: 'staff', kind: 'status', text: 'reviewing' },
      { ago: 12, by: 'staff', kind: 'note', text: 'The committee walked the lot. The height is fine. Ask about the gate swing over the shared path.' },
    ],
  },
  {
    id: 'A-0002', kind: 'architectural', person: 'p_sample-jordan', title: 'Exterior change request: Solar panels', where: '4 Orchard Lane', part: 'roof', status: 'waiting', ago: 5,
    body: 'I am planning twelve black panels on the back slope of the roof. The installer can send drawings.',
    form: {
      id: 'exterior-change',
      typed: {
        'f-change': ['Solar panels'],
        'f-describe': ['Twelve black panels on the back slope of the roof, flat against the shingles. The installer can send drawings.'],
        'f-solar-count': ['12'],
        'f-solar-where': ['The back, facing south'],
        'f-wait': ['Yes'],
        'f-permits': ['Yes'],
      },
    },
    name: 'Jordan Lee', email: RESIDENT, phone: '555-0142',
    events: [
      { ago: 3, by: 'staff', kind: 'reply', text: 'Please send:\n\n- the installer\'s **roof layout**\n- how the panels **attach**\n\nOnce we have both, the application is complete and the 45 days start.' },
      { ago: 3, by: 'staff', kind: 'status', text: 'waiting' },
    ],
  },
  {
    id: 'A-0003', kind: 'architectural', title: 'Two new front windows', where: '7 Orchard Lane', status: 'decided', ago: 52, completeAgo: 48,
    body: 'The two front windows leak. We would like to replace them with the same size and shape, with white frames like the ones next door.',
    name: 'Morgan Patel', email: 'morgan.patel@example.org',
    events: [{ ago: 20, by: 'board', kind: 'status', text: 'decided' }],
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
  // Sent as a question, though something is broken. The AI's suggestion for it is in SAMPLE_SUGGESTION.
  {
    id: 'Q-0002', kind: 'question', title: 'Railing by the mailboxes', where: 'Mailbox kiosk on Orchard Lane', status: 'new', ago: 0,
    body: 'The railing next to the mailboxes wobbles when you lean on it. Is that something you look after, or should I tell someone else?',
    name: 'Casey Morgan', email: 'casey.morgan@example.org',
  },
  {
    id: 'C-0001', kind: 'concern', title: 'Camper parked in a guest space', where: 'Guest spaces at the end of Maple Court', spot: 'commons:86,69.4', status: 'new', ago: 2,
    body: 'A camper has been in the guest spaces since last week. There is nowhere for visitors to park.',
  },
  {
    id: 'C-0002', kind: 'concern', title: 'No answer from the management company', where: '16 Maple Court', status: 'reviewing', ago: 4, boardOnly: true,
    body: 'I have called the management company three times this month about the light by the mailboxes and nobody has called back. I would like the board to know.',
    name: 'Alex Kim', email: 'alex.kim@example.org',
    events: [
      { ago: 3, by: 'board', kind: 'reply', text: 'Thank you for telling us. The board will bring this up with the company and write back here.' },
      { ago: 3, by: 'board', kind: 'status', text: 'reviewing' },
    ],
  },
  {
    id: 'X-0001', kind: 'other', title: 'First page of search results in 30 days', where: 'Online', status: 'closed', ago: 3, spamAgo: 2,
    body: 'Dear business owner, your website is missing thousands of visitors. Our team can put it on the first page in 30 days. Reply for a price list.',
    name: 'Growth Team', email: 'growth.team@example.org',
    events: [{ ago: 2, by: 'staff', kind: 'note', text: 'Marked as spam. The sender got no email about it.' }],
  },
];

/** What the AI suggested for one request, as if staff had asked this morning. */
const SAMPLE_SUGGESTION = {
  id: 'Q-0002', kind: 'maintenance' satisfies Kind, urgency: 'soon' satisfies Urgency,
  why: 'A loose railing needs a repair, and someone could lean on it.',
  reply: 'Hello,\n\nThank you for telling us about the loose railing by the mailboxes. The mailbox kiosks are part of the common area, so this is ours to look after and you don\'t need to tell anyone else. [1]\n\nPlease don\'t lean on it for now. [fill in: who will look at it, and when]\n\nDoes the whole railing move, or only one end?',
  sources: [{ label: 'Declaration of Covenants, page 1', href: '/library/declaration/1' }],
};

const DAY = 86_400_000;

/** The private link of a sample request. Fixed, so the demo can show the resident's side of each one. */
export function sampleToken(id: string): string {
  return `sample-link-for-request-${id}`;
}

function startOfDay(timeZone: string, now: Date): number {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(now);
  const [h, m, s] = clock.split(':').map(Number);
  return Math.floor(now.getTime() / 1000) * 1000 - (h * 3600 + m * 60 + s) * 1000;
}

/** Fills an empty sandbox with the made-up people and requests. */
export async function loadSamples(db: Database, pack: Pack, staff: string, manager: string, now = new Date(), weather?: DemoWeather): Promise<void> {
  // Counted from the start of the community's day, so every copy made that day holds the same
  // times: a form someone opened in the shared copy still fits the copy their first save makes.
  const start = startOfDay(timeZoneOf(pack), now);
  const at = (ago: number, minutes = 0) => stamp(new Date(start - ago * DAY + minutes * 60_000));
  const day = (ago: number) => at(ago).slice(0, 10);
  const run: Statement[] = [];
  const add = (sql: string, ...values: unknown[]) => run.push(db.prepare(sql).bind(...values));

  for (const p of PEOPLE) {
    add('INSERT INTO people (id, email, display_name, phone, created_at) VALUES (?, ?, ?, ?, ?)', p.id, p.email, p.name, p.phone ?? null, at(p.joined));
    if (!p.home) continue;
    add('INSERT INTO homes (id, label, home_type, paint_group, created_at) VALUES (?, ?, ?, ?, ?)', p.home.id, p.home.label, p.home.type, p.home.paint ?? null, at(p.joined));
    add("INSERT INTO memberships (person_id, home_id, role, verified_at) VALUES (?, ?, 'owner', ?)", p.id, p.home.id, at(p.joined - 1));
  }

  const changes = ACCOUNTS.flatMap((a) => [{ ago: a.added, action: 'access:add', target: `${a.email}: ${a.roleName}` }, ...(a.ended ? [{ ago: a.ended, action: 'access:end', target: a.email }] : [])]);
  for (const c of changes.sort((a, b) => b.ago - a.ago)) add('INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, ?, ?)', at(c.ago), staff, c.action, c.target);
  for (const a of ACCOUNTS) {
    add('INSERT INTO staff_accounts (email, name, role, notices, added_at, added_by, seen_on, ended_at, ended_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      a.email, a.name, a.role, a.notices ? 1 : 0, at(a.added), staff, a.seen === undefined ? null : day(a.seen), a.ended ? at(a.ended) : null, a.ended ? staff : null);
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
    const def = r.form && pack.forms?.find((f) => f.id === r.form!.id);
    const sent = def ? requestFrom(def, readAnswers(def, r.form!.typed, pack).answers, {}) : { title: r.title, body: r.body, ...generalSpot(pack, r.spot || '') };
    add(
      `INSERT INTO requests (id, kind, tracking_hash, home_id, opened_by, where_text, part_id, title, body, urgency, contact_name, contact_email, contact_phone, status, created_at, updated_at, closed_at, board_only, spam_at, spam_was)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r.id, r.kind, await hashToken(token), home, r.person ?? null, r.where, r.part ?? null, sent.title, sent.body, r.urgency ?? 'routine',
      r.name ?? null, r.email ?? null, r.phone ?? null, r.status, at(r.ago), updated, r.status === 'closed' ? updated : null, r.boardOnly ? 'sender' : null,
      r.spamAgo === undefined ? null : at(r.spamAgo, 1), r.spamAgo === undefined ? null : 'new',
    );
    if (sent.form) add('INSERT INTO request_answers (request_id, form_id, answers) VALUES (?, ?, ?)', r.id, sent.form.id, sent.form.answers);
    if (sent.spot) add("INSERT INTO map_places (request_id, lon, lat, source, at, actor) VALUES (?, ?, ?, 'map', ?, 'requester')", r.id, sent.spot.lon, sent.spot.lat, at(r.ago));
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
      event(r.id, at(r.completeAgo), manager, 'clock', `Application marked complete. Decision due by ${showDate(due)}.`);
    }
    events.forEach((ev, i) => event(r.id, at(ev.ago, i + 1), ev.by === 'staff' ? manager : ev.by === 'board' ? staff : 'requester', ev.kind, ev.text));
  }
  const s = SAMPLE_SUGGESTION;
  add(
    `INSERT INTO request_suggestions (request_id, kind, urgency, why, reply, sources, model, at, actor, read_to)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, max(id) FROM request_events WHERE request_id = ?`,
    s.id, s.kind, s.urgency, s.why, s.reply, JSON.stringify(s.sources), DEFAULT_MODEL, at(0, 5), manager, s.id,
  );
  for (const [prefix, value] of counters) add('INSERT INTO counters (prefix, value) VALUES (?, ?)', prefix, value);
  if (pack.reviews) reviewSamples(add, at, day, pack, staff);
  if (pack.map) mapSamples(add, at, pack.map.manifest.areas[0], staff);
  if (pack.forms) formSamples(add, at, day, pack, staff);
  if (pack.board) boardSamples(add, at, day, staff);
  if (pack.board) contractSamples(add, at, day, staff);
  if (pack.board?.reports) reportSamples(add, at, day, staff, manager, pack.board.reports.known || []);
  if (pack.board?.reports) moneySamples(add, at, day, staff);
  if (pack.property?.sales) salesSamples(add, at, day, staff, pack.property.accounts);
  if (pack.board?.records) recordsSamples(add, at, day, staff, pack);
  newsSamples(add, at, day, staff, Boolean(pack.board));
  if (pack.community.neighbors) neighborSamples(add, at, day, staff);
  if (pack.community.mail) mailSamples(add, at, staff);
  if (pack.weather && weather) weatherSamples(add, at, day, staff, weather);
  if (pack.community.visits) visitSamples(add, day, staff, manager);
  await db.batch(run);
  if (pack.faq) await answerSamples(db, at, day, pack, staff);
}

// What residents see on the home page, their calendar and the map: two announcements showing, one still a
// draft, the next two board meetings and a potluck.

function newsSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string, board: boolean): void {
  const announce = (ago: number, title: string, body: string, days: number, draft: boolean, spots: string[] = [], pin = '') =>
    add('INSERT INTO announcements (title, body, show_from, show_until, spots, pin, draft, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', title, body, day(ago), day(ago - days), JSON.stringify(spots), pin, draft ? 1 : 0, at(ago), staff, at(ago), staff);
  announce(2, 'Water off on Tuesday morning', 'A plumber is fixing the shared valve on Orchard Lane. **Water is off from 9 AM to noon on Tuesday** at 2 to 8 Orchard Lane. Fill a pitcher the night before.\n\nQuestions? [Send us a request](/request).', 12, false, ['home-4-orchard-lane'], 'work');
  announce(0, 'Guest parking is plowed', 'All six spots on Orchard Lane are clear. Please move cars out of the lane so the plow can finish.', 2, false, ['guest-parking'], 'snow');
  announce(0, 'Leaf pickup in the last week of the month', 'Rake leaves to the curb. The crew comes by once.', 30, true);
  const date = (title: string, on: number, time: string, place: string, note: string, from: string | null, spots: string[] = []) =>
    add('INSERT INTO public_dates (title, on_date, time, place, note, spots, pin, board_date, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', title, day(on), time, place, note, JSON.stringify(spots), spots.length ? 'event' : '', board ? from : null, at(6), staff, at(6), staff);
  date('Board meeting', NEXT_MEETING, '6 to 7:30 PM', 'Online', 'Owners are welcome. Ask Sam for the link.', 'D-2');
  date('Potluck on the green', -10, 'noon to 2 PM', 'The green', 'Bring a dish if you can.', null, ['the-green']);
}

// Architectural reviews: one ready to decide, one with pieces missing, one decided, and a few from old papers.

const PRIYA = 'priya.shah@example.org';
const SAM = 'sam.ortiz@example.org';

const SAMPLE_CHECKS: Array<[request: string, item: string, answer: 'yes' | 'no' | 'na', note: string | null, who: string, ago: number]> = [
  ['A-0001', 'described', 'yes', null, PRIYA, 31],
  ['A-0001', 'drawing', 'yes', null, PRIYA, 31],
  ['A-0001', 'neighbor', 'yes', 'Signed letter from 18 Maple Court', PRIYA, 31],
  ['A-0001', 'fence-height', 'yes', 'Five feet on the drawing', PRIYA, 12],
  ['A-0001', 'fence-style', 'yes', null, PRIYA, 12],
  ['A-0001', 'fence-front', 'yes', null, SAM, 12],
  ['A-0002', 'described', 'yes', null, SAM, 3],
  ['A-0002', 'roof-layout', 'no', null, SAM, 3],
  ['A-0002', 'attachment', 'no', null, SAM, 3],
  ['A-0003', 'described', 'yes', null, PRIYA, 48],
  ['A-0003', 'drawing', 'yes', 'Photos of both windows', PRIYA, 48],
  ['A-0003', 'fits-in', 'yes', 'The same as the pair next door', SAM, 29],
];

const SAMPLE_VIEWS: Array<[request: string, who: string, view: string, comment: string | null, ago: number]> = [
  ['A-0001', PRIYA, 'approve', 'Same height and style as the fence at 12 Maple Court.', 11],
  ['A-0001', SAM, 'conditions', 'The gate would swing out over the shared path. It should open into the yard.', 10],
  ['A-0003', PRIYA, 'approve', null, 30],
  ['A-0003', SAM, 'approve', null, 29],
];

type SampleDecision = Omit<NewDecision, 'decided_on' | 'finish_by'> & { ago: number };
const NOTHING_ELSE = { how: null, vote: null, conditions: null, reasons: null, variance: null, source: null };

/** The decision on A-0003. Its letter is written from it, the way the review screen writes one. */
const SAMPLE_DECISION: SampleDecision = {
  ...NOTHING_ELSE, outcome: 'conditions', changes: ['Windows or doors'], about: 'Two new front windows', place: '7 Orchard Lane', ago: 21, how: 'at the committee\'s monthly meeting', vote: '3 to 0',
  conditions: 'The frames are white, with no bare metal showing.\nThe trim is painted to match within 30 days.',
};

const EARLIER_DECISIONS: SampleDecision[] = [
  { ...NOTHING_ELSE, outcome: 'approved', changes: ['Fence or gate'], about: 'Five-foot cedar fence around the back yard', place: '12 Maple Court', ago: 420, how: 'by email, all three members', vote: '3 to 0', source: 'Approval letter in the committee\'s folder' },
  { ...NOTHING_ELSE, outcome: 'denied', changes: ['Fence or gate'], about: 'Three-foot picket fence in the front yard', place: '9 Maple Court', ago: 760, reasons: 'Front yard fences are not allowed (Declaration 3.3).', source: 'Committee minutes' },
  { ...NOTHING_ELSE, outcome: 'conditions', changes: ['Solar panels'], about: 'Ten solar panels on the back slope of the roof', place: '8 Orchard Lane', ago: 230, how: 'at a committee meeting', vote: '2 to 1',
    conditions: 'The owner pays to take the panels off and put them back when the association replaces the shingles.\nNo conduit shows on the front of the building.', source: 'Approval letter in the committee\'s folder' },
];

function reviewSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, pack: Pack, staff: string): void {
  add('INSERT INTO reviews (request_id, changes) VALUES (?, ?)', 'A-0001', JSON.stringify(['Fence or gate']));
  add('INSERT INTO reviews (request_id, changes, home_type) VALUES (?, ?, ?)', 'A-0003', JSON.stringify(['Windows or doors']), 'rowhome');
  for (const [request, item, answer, note, who, ago] of SAMPLE_CHECKS) add('INSERT INTO review_checks (request_id, item_id, answer, note, at, actor) VALUES (?, ?, ?, ?, ?, ?)', request, item, answer, note, at(ago, 5), who);
  for (const [request, who, view, comment, ago] of SAMPLE_VIEWS) add('INSERT INTO review_views (request_id, who, view, comment, at) VALUES (?, ?, ?, ?, ?)', request, who, view, comment, at(ago));
  const decision = (request: string | null, { ago, ...d }: SampleDecision, extra: { finish_by?: string; letter?: string; sent_at?: string }, entered: string) =>
    add(`INSERT INTO review_decisions (request_id, outcome, changes, about, place, decided_on, how, vote, conditions, reasons, variance, source, finish_by, letter, sent_at, sent_by, created_at, created_by, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      request, d.outcome, JSON.stringify(d.changes), d.about, d.place, day(ago), d.how, d.vote, d.conditions, d.reasons, d.variance, d.source, extra.finish_by ?? null, extra.letter ?? null, extra.sent_at ?? null, extra.sent_at ? staff : null, entered, staff, extra.sent_at ?? entered, staff);

  const finish_by = day(-70);
  const letter = draftLetter(pack, { id: 'A-0003', contact_name: 'Morgan Patel' }, { ...SAMPLE_DECISION, decided_on: day(SAMPLE_DECISION.ago), finish_by }, day(20));
  decision('A-0003', SAMPLE_DECISION, { finish_by, letter, sent_at: at(20) }, at(SAMPLE_DECISION.ago, 30));
  add("INSERT INTO request_events (request_id, at, actor, kind, public, detail) VALUES ('A-0003', ?, ?, 'reply', 1, ?)", at(20), staff, letter);
  add("INSERT INTO request_events (request_id, at, actor, kind, public, detail) VALUES ('A-0003', ?, ?, 'clock', 0, 'Architectural decision clock stopped.')", at(20), staff);
  add("UPDATE clocks SET stopped_on = ? WHERE request_id = 'A-0003'", day(20));
  add("INSERT INTO email_log (at, request_id, kind, ok) VALUES (?, 'A-0003', 'update', 1)", at(20));
  add("UPDATE review_decisions SET emailed = 1 WHERE request_id = 'A-0003'");
  EARLIER_DECISIONS.forEach((d, i) => decision(null, d, {}, at(15, i)));
}

// The questions and answers: the pack's, brought in two months ago, then what's happened to them since.

async function answerSamples(db: Database, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, pack: Pack, staff: string): Promise<void> {
  const by = (ago: number) => ({ actor: staff, at: at(ago), today: day(ago) });
  const { answers } = packAnswers(pack);
  // One is always due for another look.
  const items = answers.map((a) => ({ ...a, seen: 0, checkOn: a.id === 'solar-panels' ? day(2) : a.checkOn }));
  await saveVersions(db, items, { ...by(60), publish: true, how: 'file', keepChecked: true });

  const bins = answers.find((a) => a.tags.includes('trash'));
  if (bins) {
    await saveVersions(db, [{ ...bins, body: `${bins.body}\n\nWhen pickup day is a holiday, pickup moves to the next day, and so do these times.`, seen: 1 }], { ...by(1), publish: false, how: 'typed' });
  }
  await addAnswer(db, {
    question: 'Can I charge an electric car at home?', topic: 'Changes to your home', tags: ['approval', 'energy'], words: ['EV', 'charger', 'outlet', 'garage'], homes: [], sources: ['Declaration 3.1, page 3'],
    body: 'In your own garage, yes. A charger on an outside wall changes how the home looks, so it needs approval first.',
  }, { ...by(3), publish: false, how: 'helper' });
  await addNote(db, answers.find((a) => a.tags.includes('winter'))?.id ?? null, 'Does this include the steps down to the mailbox kiosk? They were icy last week.', at(2));
  await addNote(db, null, 'Is there a limit on how many cars one home can park outside?', at(4));
}

// Forms the made-up board started, and what came in. Days ago; negative is ahead.

interface SampleAnswer {
  person?: string;
  name?: string;
  place?: string;
  email?: string;
  /** Typed in by staff, from paper or a call. */
  byStaff?: boolean;
  ago: number;
  typed: Typed;
}

const SAMPLE_FORMS: Array<{ template: string; slug: string; title: string; details: string; closes: number; ago: number; question?: { label: string; options: string[] }; answers: SampleAnswer[] }> = [
  {
    template: 'rsvp', slug: 'potluck-on-the-green', title: 'Potluck on the green', closes: -10, ago: 6,
    details: 'Saturday at noon, two weeks from now, on the green. The association brings plates, drinks and a tent. Bring a dish if you can.',
    answers: [
      { name: 'Alex Kim', person: 'p_sample-alex', email: 'alex.kim@example.org', ago: 5, typed: { 'f-coming': ['Yes'], 'f-adults': ['2'], 'f-children': ['3'], 'f-bring': ['Pasta salad'] } },
      { name: 'Casey Morgan', email: 'casey.morgan@example.org', ago: 4, typed: { 'f-coming': ['Yes'], 'f-adults': ['1'], 'f-bring': ['Folding chairs'] } },
      { name: 'Robin Diaz', byStaff: true, ago: 2, typed: { 'f-coming': ['Maybe'], 'f-adults': ['2'], 'f-children': ['1'] } },
      { name: 'Morgan Patel', email: 'morgan.patel@example.org', ago: 1, typed: { 'f-coming': ['No, sorry'] } },
    ],
  },
  {
    template: 'poll', slug: 'new-mailbox-kiosks', title: 'New mailbox kiosks', closes: -14, ago: 3,
    details: 'The mailbox kiosks are due for replacement. Before the board asks for prices, which look do you like?',
    question: { label: 'Which color would you pick for the new kiosks?', options: ['Dark green', 'Black', 'Same as now', 'No opinion'] },
    answers: [
      { person: 'p_sample-alex', place: '16 Maple Court', ago: 2, typed: { 'f-question': ['Dark green'], 'f-comment': ['Please add a shelf for packages.'] } },
      { place: '7 Orchard Lane', byStaff: true, ago: 2, typed: { 'f-question': ['Same as now'] } },
      { place: '12 Maple Court', byStaff: true, ago: 1, typed: { 'f-question': ['Dark green'] } },
    ],
  },
];
const SAMPLE_VOTE: Typed = {
  'f-vote': ['The yearly budget'],
  'f-how': ['Show of hands at a meeting'],
  'f-homes': ['10'],
  'f-quorum': ['Yes'],
  'f-count': ['To veto the budget: 2\nNot to veto it: 8'],
  'f-result': ['Owners did not veto the budget, so it stands.'],
  'f-counted-by': ['Two owners who are not on the board'],
  'f-kept': ['No ballots. The count is in the minutes.'],
};

function formSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, pack: Pack, staff: string): void {
  const answer = (key: string, def: FormDef, a: SampleAnswer) => {
    const home = whoFor(def) === 'owners' ? PEOPLE.find((p) => p.id === a.person)?.home?.id : undefined;
    add('INSERT INTO form_answers (form_key, person_id, home_id, added_by, name, place, email, answers, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      key, a.person ?? null, home ?? null, a.byStaff ? staff : null, a.name ?? null, a.place ?? null, a.email ?? null, JSON.stringify(readAnswers(def, a.typed).answers), at(a.ago), at(a.ago));
  };
  for (const s of SAMPLE_FORMS) {
    const template = pack.forms!.find((f) => f.id === s.template);
    if (!template) continue;
    const def: FormDef = { ...structuredClone(template), title: s.title };
    if (s.question) Object.assign(def.sections[0].fields[0], s.question);
    const key = `${s.template}/${s.slug}`;
    add('INSERT INTO form_starts (key, template_id, title, details, form, closes_on, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      key, s.template, s.title, s.details, JSON.stringify(def), day(s.closes), at(s.ago), staff);
    for (const a of s.answers) answer(key, def, a);
  }
  const votes = pack.forms!.find((f) => f.id === 'owner-votes');
  if (votes) answer(votes.id, votes, { byStaff: true, ago: 78, typed: { ...SAMPLE_VOTE, 'f-date': [day(79)] } });
}

// The board room's sample projects, dates, decisions and feedback. Days are counted from today
// (negative is ahead), so a meeting is always coming up. Made-up first names and vendors only.

interface SampleItem {
  id: string;
  title: string;
  status?: string;
  owner?: string;
  /** Days from today the project is due (negative is ahead); 'meeting' for the next meeting. */
  due?: number | 'meeting' | 'later';
  fields: Record<string, string>;
  /** Days ago it was added, and the changes since, newest last. */
  added: number;
  changed?: Array<{ ago: number; field: string; old: string; new: string }>;
}

const NEXT_MEETING = -12;
const SAMPLE_PROJECTS: SampleItem[] = [
  { id: 'G-1', title: 'Replace the pond fountain pump', status: 'Waiting on bids', owner: 'Casey', due: 'meeting', added: 40,
    fields: { category: 'Grounds', vendor: 'Pondside Pumps (sample)', amount: '$2,400', next: 'Two of three bids are in. The third is promised this week; then compare them on the bid sheet.' },
    changed: [{ ago: 3, field: 'status', old: 'Not started', new: 'Waiting on bids' }] },
  { id: 'E-1', title: 'Repaint the Orchard Lane fences', status: 'In progress', owner: 'Riley', due: 'meeting', added: 60,
    fields: { category: 'Exterior', vendor: 'Brushwork Painting (sample)', amount: '$8,750', next: 'Half the fence is done. Ask the vendor to finish before the spring watering starts.' } },
  { id: 'R-1', title: 'Update the parking rules', status: 'Draft ready', owner: 'Morgan', due: 'meeting', added: 30,
    fields: { category: 'Rules', next: 'The draft is ready for the board to read. Owners get 30 days to comment before a vote.' },
    changed: [{ ago: 2, field: 'next', old: 'Write a draft.', new: 'The draft is ready for the board to read. Owners get 30 days to comment before a vote.' }] },
  { id: 'G-2', title: 'Winter tree pruning', status: 'Approved', owner: 'Casey', due: -8, added: 90,
    fields: { category: 'Grounds', vendor: 'Example Tree Care (sample)', amount: '$5,100', next: 'Pick a dry week with the vendor and tell owners on the affected lanes.' } },
  { id: 'C-1', title: 'A website for residents', status: 'In progress', owner: 'Riley', due: 3, added: 50,
    fields: { category: 'Communications', next: 'Finish the welcome page and the request form, then ask two owners to try it.', links: 'Draft pages: https://example.org/draft\nNotes: https://example.org/notes' } },
  { id: 'A-1', title: 'Fix the garden gate latch', status: 'On hold', owner: 'Morgan', due: 'later', added: 70,
    fields: { category: 'Amenities', next: 'The latch is on order. Fit it before the garden opens in spring.' } },
  { id: 'F-1', title: 'Renew the snow removal contract', status: 'Done', owner: 'Casey', added: 120,
    fields: { category: 'Finance', vendor: 'Plow Partners (sample)', amount: '$3,900', next: 'Signed for this winter.' } },
];

const SAMPLE_DATES: Array<{ id: string; title: string; ago: number; time?: string; category: string; owner?: string; note: string; source: string }> = [
  { id: 'D-1', title: 'Quarterly board meeting', ago: 79, time: '6 to 7:30 PM', category: 'Meeting', owner: 'Riley', note: 'Online. Agenda goes out a week ahead.', source: 'Bylaws' },
  { id: 'D-2', title: 'Quarterly board meeting', ago: NEXT_MEETING, time: '6 to 7:30 PM', category: 'Meeting', owner: 'Riley', note: 'Online. Send the agenda and packet a week ahead.', source: 'Bylaws' },
  { id: 'D-3', title: 'Send insurance certificates to the lender list', ago: -5, category: 'Insurance', owner: 'Casey', note: 'Ask the agent for this year\'s certificates and send them to anyone who asked.', source: 'Insurance policy' },
  { id: 'D-4', title: 'Mail the budget summary to owners', ago: -20, category: 'Finance', owner: 'Casey', note: 'Owners get the budget summary at least 14 days before the meeting that ratifies it.', source: 'State law' },
  { id: 'D-5', title: 'Reserve study update due', ago: -60, category: 'Finance', owner: 'Morgan', note: 'Ask two firms for a price on an update with a site visit.', source: 'Reserve policy' },
  { id: 'D-6', title: 'Quarterly board meeting', ago: NEXT_MEETING - 91, time: '6 to 7:30 PM', category: 'Meeting', owner: 'Riley', note: 'Online.', source: 'Bylaws' },
];

function moneySamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string): void {
  const year = Number(day(0).slice(0, 4));
  let minutes = 0;
  const keep = (table: string, row: Record<string, unknown>, when: string) => {
    const columns = { ...row, created_at: when, created_by: staff, updated_at: when, updated_by: staff };
    const names = Object.keys(columns);
    add(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, ...Object.values(columns));
  };
  const save = (kind: string, table: string, id: number, row: Record<string, unknown>) => {
    const when = at(35, minutes++);
    keep(table, row, when);
    add("INSERT INTO board_changes (kind, item_id, at, actor, what) VALUES (?, ?, ?, ?, 'added')", kind, String(id), when, staff);
  };
  let works = 0;
  SAMPLE_FUNDS.forEach(({ fund, studyAgo, work }, i) => {
    save('fund', 'money_funds', i + 1, { ...fund, study_on: `${year - studyAgo}-05-14`, ...(fund.plan_cents ? { plan_year: year + 1 } : {}) });
    for (const { next, priced = studyAgo, ...w } of work) {
      save('work', 'money_work', ++works, { fund_id: i + 1, ...w, ...(w.cost_cents ? { cost_year: year - priced } : {}), ...(next === undefined ? {} : { next_year: year + next }) });
    }
  });
  SAMPLE_COVER.forEach((c, i) => save('cover', 'money_cover', i + 1, c));
  SAMPLE_ACCOUNTS.forEach((a, i) => save('account', 'money_accounts', i + 1, a));
  SAMPLE_HOMES.forEach((h, i) => save('homes', 'money_homes', i + 1, h));
  SAMPLE_GROUPS.forEach((g, i) => save('group', 'money_groups', i + 1, g));
  // For the year after the one in the latest sample report.
  save('plan', 'money_plans', 1, { year: Number(addMonths(day(0), -2).slice(0, 4)) + 1, ...SAMPLE_PLAN });
  for (const l of SAMPLE_LINES) keep('money_lines', { plan_id: 1, ...l }, at(35, minutes));
  add("INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new) VALUES ('work', '4', ?, ?, 'changed', 'note', NULL, 'Put off last year.')", at(4), staff);
}

/** Deeds as the made-up county recorded them. The first is the sale whose fee the sample reports show. */
function salesSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string, accounts: Record<string, string>): void {
  const sale = (home: string, on: string, deed: string, cents: number | null, looked?: { ago: number; note: string }) =>
    add('INSERT INTO property_sales (account, paper, day, deed, price_cents, added_at, checked_on, checked_by, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', accounts[home], `EX-${on.replaceAll('-', '')}`, on, deed, cents, at(12), looked ? day(looked.ago) : null, looked ? staff : null, looked?.note ?? '');
  sale('14 Maple Court', `${addMonths(day(0), -6)}-12`, 'WD', SAMPLE_SALE.cents, { ago: 100, note: 'The manager has the new owner. Welcome basket dropped off.' });
  sale('6 Orchard Lane', day(48), 'QC', null, { ago: 40, note: 'A move into a trust. The same people live there.' });
  sale('4 Orchard Lane', day(33), 'WD', 39_500_000);
  sale('3 Orchard Lane', day(26), 'QC', null);
  add("INSERT INTO property_reads (id, at) VALUES ('sales', ?)", at(12));
}

type Add = (sql: string, ...values: unknown[]) => void;

/** The made-up vendor contracts. A date is days from today, or the last day of a month counted from the next meeting's, as the sample reports write it. */
type SampleDay = number | { month: number; next?: boolean };
const SAMPLE_CONTRACTS: Array<{ service: string; vendor: string; from?: SampleDay; to?: SampleDay; yearsAgo?: number; columns: Record<string, string | number> }> = [
  { service: 'Management', vendor: 'Juniper Property Services (sample)', from: { month: -14, next: true }, to: { month: -2 },
    columns: { at_end: 'ends', notice_days: 60, notice: 'In writing, by certified mail.', cost_cents: 90000, cost_per: 'month', budget_line: '5000', paper: 'signed', links: 'Signed contract: https://example.org/files/management', note: 'The renewal was talked about at the last meeting. No new agreement has come yet.' } },
  { service: 'Landscaping', vendor: 'Green Row Grounds (sample)', from: { month: -16, next: true }, to: { month: -4 },
    columns: { at_end: 'renews', notice_days: 30, cost_cents: 135000, cost_per: 'month', budget_line: '6000', paper: 'signed', links: 'Signed contract: https://example.org/files/landscaping-last-year' } },
  { service: 'Landscaping', vendor: 'Green Row Grounds (sample)', from: { month: -4, next: true }, to: { month: 8 },
    columns: { at_end: 'renews', notice_days: 30, notice: 'In writing, by either side, for any reason.', cost_cents: 140000, cost_per: 'month', cost_note: 'Sprinkler repairs are billed by the hour.', budget_line: '6000', paper: 'signed', links: 'Signed contract: https://example.org/files/landscaping' } },
  { service: 'Snow removal', vendor: 'Plow Partners (sample)', from: 105, to: -75,
    columns: { at_end: 'renews', notice_days: 30, notice: 'In writing.', cost_cents: 390000, cost_per: 'term', cost_note: 'Storms over 12 inches are billed by the hour.', budget_line: '6200', paper: 'signed', links: 'Signed contract: https://example.org/files/snow' } },
  { service: 'Insurance', vendor: 'Prairie Mutual (sample)', from: 324, to: -40,
    columns: { at_end: 'ends', cost_cents: 2220000, cost_per: 'year', budget_line: '5500', paper: 'signed', links: 'Policy: https://example.org/files/policy' } },
  { service: 'Insurance', vendor: 'Prairie Mutual (sample)', from: -41, to: -405,
    columns: { at_end: 'ends', cost_cents: 2340000, cost_per: 'year', budget_line: '5500', paper: 'unsigned', links: 'Proposal: https://example.org/files/proposal', note: 'The agent sent this price. The board has not voted on it.' } },
  { service: 'Tree care', vendor: 'Example Tree Care (sample)', from: 400,
    columns: { at_end: 'open', notice_days: 10, cost_per: 'varies', cost_note: 'By the hour, with a price for each job first.', budget_line: '6100', paper: 'unsigned' } },
  { service: 'Pond care', vendor: 'Stillwater Pond Care (sample)', from: 210,
    columns: { cost_cents: 9500, cost_per: 'month', budget_line: '6300', paper: 'none', note: 'The price is from the invoices. The manager is looking for the contract.' } },
  { service: 'Gutter cleaning', vendor: 'Dry Eaves Gutters (sample)', columns: { budget_line: '6500', paper: 'none' } },
  // Earlier ones, for the price history. The first has only its year.
  { service: 'Landscaping', vendor: 'Meadow Crew (sample)', yearsAgo: 6, columns: { cost_cents: 1190000, cost_per: 'year', cost_note: 'From the minutes. Pruning was extra.', paper: 'none' } },
  { service: 'Landscaping', vendor: 'Meadow Crew (sample)', from: { month: -40, next: true }, to: { month: -28 }, columns: { paper: 'none', note: 'Nobody has found the price.' } },
  { service: 'Landscaping', vendor: 'Green Row Grounds (sample)', from: { month: -28, next: true }, to: { month: -16 },
    columns: { at_end: 'renews', notice_days: 30, cost_cents: 128000, cost_per: 'month', paper: 'signed', links: 'Signed contract: https://example.org/files/landscaping-first-year' } },
  { service: 'Management', vendor: 'Juniper Property Services (sample)', from: { month: -26, next: true }, to: { month: -14 },
    columns: { at_end: 'ends', notice_days: 60, cost_cents: 90000, cost_per: 'month', paper: 'signed', links: 'Signed contract: https://example.org/files/management-first-year' } },
  { service: 'Snow removal', vendor: 'Plow Partners (sample)', from: 470, to: 290,
    columns: { at_end: 'renews', notice_days: 30, cost_cents: 415000, cost_per: 'term', cost_note: 'Storms over 10 inches were billed by the hour.', paper: 'signed', links: 'Signed contract: https://example.org/files/snow-last-year' } },
  { service: 'Insurance', vendor: 'Prairie Mutual (sample)', from: 689, to: 325,
    columns: { at_end: 'ends', cost_cents: 1865000, cost_per: 'year', paper: 'signed', links: 'Policy: https://example.org/files/policy-last-year' } },
];

function contractSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string): void {
  const meeting = day(NEXT_MEETING);
  const on = (d?: SampleDay) => {
    if (d === undefined) return null;
    if (typeof d === 'number') return day(d);
    // The last day of that month, or the first of the one after it.
    const after = `${addMonths(meeting, d.month + 1)}-01`;
    return d.next ? after : new Date(Date.parse(after) - DAY).toISOString().slice(0, 10);
  };
  SAMPLE_CONTRACTS.forEach((c, i) => {
    const columns = { service: c.service, vendor: c.vendor, starts_on: on(c.from), ends_on: on(c.to), price_year: c.yearsAgo ? Number(day(0).slice(0, 4)) - c.yearsAgo : null, ...c.columns, created_at: at(40, i), created_by: staff, updated_at: at(40, i), updated_by: staff };
    const names = Object.keys(columns);
    add(`INSERT INTO board_contracts (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, ...Object.values(columns));
    add("INSERT INTO board_changes (kind, item_id, at, actor, what) VALUES ('contract', ?, ?, ?, 'added')", String(i + 1), at(40, i), staff);
  });
  const pond = String(SAMPLE_CONTRACTS.findIndex((c) => c.service === 'Pond care') + 1);
  add("INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new) VALUES ('contract', ?, ?, ?, 'changed', 'cost', NULL, '$95')", pond, at(3), staff);
  add("INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new) VALUES ('contract', ?, ?, ?, 'changed', 'cost_per', NULL, 'A month')", pond, at(3), staff);
}

// What the made-up board added to the made-up map. Spots are in the area's own meters.

const SAMPLE_PINS: Array<{ kind: PinKind; title: string; note?: string; spot: [number, number]; ago: number }> = [
  { kind: 'problem', title: 'Lamp post leaning by the guest spaces', note: 'It moves when you push it. Ask the electrician to look before the next wind.', spot: [97, 71], ago: 4 },
  { kind: 'proposal', title: 'A bench facing the pond', note: 'An owner offered to pay for half.', spot: [33, 19], ago: 12 },
  { kind: 'box', title: 'Sprinkler control box', note: 'Behind the shrub. The key is in the shed.', spot: [66, 57], ago: 30 },
];
const SAMPLE_PLACES: Array<{ id: string; spot: [number, number]; source: 'map' | 'address' }> = [
  { id: 'M-0003', spot: [97.5, 36], source: 'map' },
];

function mapSamples(add: Add, at: (ago: number, minutes?: number) => string, area: MapArea, staff: string): void {
  for (const p of SAMPLE_PINS) {
    add('INSERT INTO map_pins (lon, lat, kind, title, note, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', ...lonlat(area, p.spot), p.kind, p.title, p.note ?? null, at(p.ago), staff, at(p.ago), staff);
  }
  for (const p of SAMPLE_PLACES) add('INSERT INTO map_places (request_id, lon, lat, source, at, actor) VALUES (?, ?, ?, ?, ?, ?)', p.id, ...lonlat(area, p.spot), p.source, at(0), staff);
  add('INSERT INTO map_flags (layer_id, section_id, section_title, state, note, at, actor) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'fence-condition', 'F2', 'West rail fence, part 2 of 2', 'Watch', 'The top rail is loose at the north end.', at(2), staff);
}

function boardSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string): void {
  const written = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
  const meeting = day(NEXT_MEETING);
  const later = day(NEXT_MEETING - 91);
  SAMPLE_PROJECTS.forEach((p, i) => {
    const on = p.due === 'meeting' ? meeting : p.due === 'later' ? later : typeof p.due === 'number' ? day(-p.due) : null;
    const dueText = on ? `${written(on)}${p.due === 'meeting' || p.due === 'later' ? ' meeting' : ''}` : null;
    const updated = at(Math.min(p.added, ...(p.changed || []).map((c) => c.ago)));
    add('INSERT INTO board_items (kind, id, title, status, owner, due_text, on_date, fields, sort, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      'project', p.id, p.title, p.status ?? null, p.owner ?? null, dueText, on, JSON.stringify(p.fields), i + 1, at(p.added), updated, staff);
    add("INSERT INTO board_changes (kind, item_id, at, actor, what, via) VALUES ('project', ?, ?, ?, 'added', 'import')", p.id, at(p.added), staff);
    for (const c of p.changed || []) {
      add("INSERT INTO board_changes (kind, item_id, at, actor, what, field, old, new) VALUES ('project', ?, ?, ?, 'changed', ?, ?, ?)", p.id, at(c.ago), staff, c.field, c.old, c.new);
    }
  });
  SAMPLE_DATES.forEach((d, i) => {
    add('INSERT INTO board_items (kind, id, title, owner, on_date, fields, sort, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      'date', d.id, d.title, d.owner ?? null, day(d.ago), JSON.stringify({ ...(d.time ? { time: d.time } : {}), category: d.category, note: d.note, source: d.source }), i + 1, at(100), at(100), staff);
  });
  add("INSERT INTO counters (prefix, value) VALUES ('board-D', ?)", SAMPLE_DATES.length);
  add('INSERT INTO board_decisions (decided_on, text, result, vote, project_id, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    day(79), 'Approved the winter tree pruning proposal for $5,100.', 'Passed', '3 to 0', 'G-2', 'Minutes of the meeting', at(78), staff);
  add('INSERT INTO board_decisions (decided_on, text, result, vote, project_id, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    day(79), 'Asked for a third bid on the fountain pump before deciding.', 'By consensus', null, 'G-1', 'Minutes of the meeting', at(78, 5), staff);
  add('INSERT INTO feedback (page, about, text, actor, created_at) VALUES (?, ?, ?, ?, ?)',
    '/desk', null, 'Could the meeting page also show what we decided last time?', staff, at(1));

  // The visitor's own inbox, what's been filed, and the last meeting's minutes, waiting to be checked.
  const inbox = 'INSERT INTO intake_items (owner, kind, title, sender, forwarder, sent_on, text, attachments, via, trusted, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  add(inbox, staff, 'recording', SAMPLE_WALK_TITLE, null, null, day(1), SAMPLE_WALK, '[]', 'added', null, at(1, 20));
  add(inbox, staff, 'email', 'Fountain pump bid', 'Harbor Aquatics (sample) <bids@example.org>', 'casey@example.org', day(0), SAMPLE_EMAIL, JSON.stringify(['pump-bid.pdf']), 'email', 1, at(0));
  const filed = 'INSERT INTO board_filed (kind, title, sender, sent_on, text, about_kind, about_id, filed_at, filed_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';
  add(filed, 'recording', 'Board meeting recording', null, day(79), SAMPLE_TRANSCRIPT, 'date', 'D-1', at(77), staff);
  add(filed, 'email', 'Fountain pump: repair or replace', 'Pondside Pumps (sample)', day(82), SAMPLE_FILED_EMAIL, 'project', 'G-1', at(81), staff);
  const next = `${written(meeting)}, 6 PM`;
  add("INSERT INTO board_minutes (meeting_id, details, text, drafted_by, status, created_at, created_by, updated_at, updated_by) VALUES ('D-1', ?, ?, 'ai', 'draft', ?, ?, ?, ?)",
    JSON.stringify({ ...SAMPLE_DETAILS, next }), SAMPLE_MINUTES, at(4), staff, at(4), staff);

  // What people's own AI agents read, and the parts someone opened to them (docs/agents.md).
  for (const part of ['money', 'forms']) add('INSERT INTO agent_parts (part, on_since, on_by) VALUES (?, ?, ?)', part, at(5), staff);
  // The visitor hasn't connected one, so the pages show them how. Two other people have.
  const priya = 'priya.shah@example.org';
  const lee = 'lee.novak@example.org';
  for (const [ago, minutes, who, client, tool, about, times] of [
    [1, 22, lee, 'ChatGPT', 'list_projects', '', 1],
    [1, 21, lee, 'ChatGPT', 'connect', '', 1],
    [1, 10, priya, 'Claude', 'get_meeting', 'next', 2],
    [1, 8, priya, 'Claude', 'get_project', 'G-1', 1],
    [1, 7, priya, 'Claude', 'fill_in_project', 'G-1', 1],
    [2, 0, priya, 'Claude', 'get_budget', '', 1],
    [3, 2, priya, 'Claude', 'read_document', 'declaration page 2', 1],
    [3, 1, priya, 'Claude', 'board_overview', '', 1],
    [3, 0, priya, 'Claude', 'connect', '', 1],
    [12, 6, priya, 'ChatGPT', 'list_decisions', '', 1],
    [12, 5, priya, 'ChatGPT', 'get_project', 'G-1', 3],
    [12, 4, priya, 'ChatGPT', 'search_documents', '', 2],
    [12, 0, priya, 'ChatGPT', 'connect', '', 1],
    [40, 3, priya, 'ChatGPT', 'list_calendar', '', 1],
    [40, 2, priya, 'ChatGPT', 'board_overview', '', 2],
  ] as const) {
    add('INSERT INTO agent_reads (day, who, client, tool, about, times, last_at) VALUES (?, ?, ?, ?, ?, ?, ?)', day(ago), who, client, tool, about, times, at(ago, minutes));
  }
}

/** How many days of made-up visits there are, up to yesterday. Today's are whatever people do in the demo. */
const VISIT_DAYS = 56;
/** What visitors open, as shares of a hundred, and how often in a hundred visits they do something. */
const SAMPLE_OPENED: Array<[string, number]> = [
  ['home', 27], ['faq', 11], ['faq/can-i-put-up-a-fence-and-how-tall-can-it-be', 4], ['faq/who-shovels-the-snow', 2], ['calendar', 7], ['library', 6], ['library/rules', 5], ['forms', 5], ['forms/exterior-change', 3], ['forms/repair', 4], ['request', 6], ['explorer', 5], ['map', 4], ['me', 4], ['paint', 3], ['ask', 3], ['signin', 2], ['r', 2], ['p/our-story', 2], ['emergency', 1], ['neighbors', 1],
];
const SAMPLE_DID: Array<[Deed, number]> = [['search', 14], ['ask', 7], ['request', 4], ['form', 3], ['signin', 3], ['message', 2], ['date', 2], ['neighbor', 1]];
/** Who came in on the staff side: how likely on a weekday and at a weekend, and how many pages they open. */
const SAMPLE_STAFF: Array<{ email?: string; who: 'board' | 'manager'; weekday: number; weekend: number; pages: number; opened: string[] }> = [
  { who: 'board', weekday: 0.5, weekend: 0.3, pages: 9, opened: ['desk', 'desk/requests', 'desk/board/projects', 'desk/board/money', 'desk/news', 'desk/board/minutes', 'home'] },
  { email: 'priya.shah@example.org', who: 'board', weekday: 0.3, weekend: 0.4, pages: 7, opened: ['desk', 'desk/board/projects', 'desk/board/meetings', 'desk/board/calendar', 'faq'] },
  { email: 'ellis.grant@example.org', who: 'board', weekday: 0.12, weekend: 0.1, pages: 5, opened: ['desk', 'desk/reviews', 'library/rules'] },
  { email: 'pat.olsen@example.org', who: 'board', weekday: 0.2, weekend: 0.1, pages: 4, opened: ['desk', 'desk/board/projects'] },
  { who: 'manager', weekday: 0.55, weekend: 0, pages: 8, opened: ['desk', 'desk/requests', 'faq'] },
  { email: 'jamie.cole@example.org', who: 'manager', weekday: 0.7, weekend: 0.05, pages: 10, opened: ['desk', 'desk/requests', 'desk/board/reports', 'desk/answers', 'home'] },
];

function visitSamples(add: Add, day: (ago: number) => string, staff: string, manager: string): void {
  // Made up, but the same every time, so a picture of the page changes only when the page does.
  const chance = (ago: number, n: number) => {
    const x = Math.sin(ago * 12.9898 + n * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  const days: unknown[][] = [];
  const came: unknown[][] = [];
  const close = (ago: number, who: string, people: number, visits: number, onePage: number, counts: Record<string, number>) => {
    const lengths = [0, 0, 0, 0];
    for (let n = 0; n < visits - onePage; n++) lengths[[0.3, 0.68, 0.88, 1].findIndex((most) => chance(ago, 100 + n + who.length) < most)] += 1;
    const [under1, under5, under15, longer] = lengths;
    days.push([day(ago), who, people, visits, under1 * 35 + under5 * 150 + under15 * 480 + longer * 1100, onePage, under1, under5, under15, longer, JSON.stringify(counts)]);
  };
  for (let ago = VISIT_DAYS; ago > 0; ago--) {
    const weekend = [0, 6].includes(new Date(`${day(ago)}T00:00:00Z`).getUTCDay());
    // An announcement goes out now and then, and more people look.
    const people = Math.round((weekend ? 5 : 8) + 6 * chance(ago, 1) + (ago % 17 === 4 ? 15 : 0));
    const visits = people + Math.round(people * 0.3 * chance(ago, 2));
    const counts: Record<string, number> = {};
    const some = (key: string, n: number) => {
      if (Math.floor(n) > 0) counts[key] = Math.floor(n);
    };
    SAMPLE_OPENED.forEach(([page, share], i) => some(`page:${page}`, (visits * 3 * share) / 100 + chance(ago, 10 + i)));
    SAMPLE_DID.forEach(([deed, share], i) => some(`did:${deed}`, (visits * share) / 100 + chance(ago, 40 + i)));
    close(ago, 'visitor', people, visits, Math.round(visits * (0.3 + 0.15 * chance(ago, 3))), counts);

    for (const who of ['board', 'manager'] as const) {
      const opened: Record<string, number> = {};
      let here = 0;
      SAMPLE_STAFF.forEach((p, i) => {
        const account = ACCOUNTS.find((a) => a.email === p.email);
        const could = !account || (ago <= account.added && ago >= Math.max(account.seen ?? 1, account.ended ?? 1));
        if (p.who !== who || !could || (chance(ago, 60 + i) >= (weekend ? p.weekend : p.weekday) && ago !== account?.seen)) return;
        here += 1;
        const pages = Math.max(1, Math.round(p.pages * (0.5 + chance(ago, 70 + i))));
        const saves = Math.floor(pages * 0.45 * chance(ago, 80 + i));
        for (let n = 0; n < pages; n++) opened[`page:${p.opened[n % p.opened.length]}`] = (opened[`page:${p.opened[n % p.opened.length]}`] ?? 0) + 1;
        if (saves) opened['did:change'] = (opened['did:change'] ?? 0) + saves;
        came.push([day(ago), p.email ?? (who === 'board' ? staff : manager), who, pages, saves]);
      });
      if (here) close(ago, who, here, here + (chance(ago, 90) > 0.7 ? 1 : 0), 0, opened);
    }
  }
  const from = (names: string[], rows: unknown[][], table: string) =>
    add(`INSERT INTO ${table} (${names.join(', ')}) SELECT ${names.map((_, i) => `json_extract(value, '$[${i}]')`).join(', ')} FROM json_each(?)`, JSON.stringify(rows));
  from(['day', 'who', 'people', 'visits', 'seconds', 'one_page', 'under_1', 'under_5', 'under_15', 'longer', 'counts'], days, 'visit_days');
  from(['day', 'email', 'who', 'pages', 'changes'], came, 'staff_days');
}

/** The made-up weather up to yesterday, and what was billed for two of the snow days. */
function weatherSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string, weather: DemoWeather): void {
  const known = weather.days.filter((d) => d.day <= day(1));
  add("INSERT INTO weather_days (day, kind, amount, detail) SELECT json_extract(value, '$.day'), json_extract(value, '$.kind'), json_extract(value, '$.amount'), json_extract(value, '$.detail') FROM json_each(?)", JSON.stringify(known));
  for (const f of weather.facts) {
    add('INSERT INTO weather_facts (id, value, through, updated_at) VALUES (?, ?, ?, ?)', f.id, JSON.stringify(f.value), f.id === 'gauges' ? day(1) : f.through, at(0));
  }
  const deep = known.filter((d) => d.kind === 'snow' && d.amount >= 2).sort((a, b) => a.day.localeCompare(b.day));
  for (const [back, number, bill, over] of [[1, 318, 640, 0], [2, 311, 910, 2]]) {
    const d = deep[deep.length - back];
    if (d) add('INSERT INTO weather_notes (day, text, at, actor) VALUES (?, ?, ?, ?)', d.day, `Invoice ${number} for $${bill} says ${Math.ceil(d.amount) + over} inches.`, at(1, back), staff);
  }
}

/** Questions the board already has, beside the ones the sample reports raise. Ages in days. */
const SAMPLE_QUESTIONS: Array<{ text: string; status: 'kept' | 'asked' | 'answered'; added: number; asked?: number; changed: number; answer?: string; reply?: { ago: number; text: string } }> = [
  { text: 'Is the west side gutter cleaning finished, or is it waiting on the weather?', status: 'answered', added: 60, asked: 58, changed: 50, answer: 'Finished. The crew is sending photos of each building.' },
  { text: 'Can the watering bill be split by meter, so we can see which beds use the most?', status: 'asked', added: 26, asked: 23, changed: 23 },
  { text: 'Which buildings did the crew check after the last windstorm, and did they find any damage?', status: 'asked', added: 26, asked: 23, changed: 23, reply: { ago: 1, text: 'Buildings 2 and 5. Two loose shingles on building 5 were nailed down the same day.' } },
  { text: 'What does the pond contract cover while the fountain pump is off?', status: 'asked', added: 12, asked: 9, changed: 9 },
  { text: 'Please list the day each open item was first reported, so we can see how long it has waited.', status: 'kept', added: 4, changed: 4 },
];

/** Six months of figures with one month missing, a management report for each meeting, and two packets. */
function reportSamples(add: Add, at: (ago: number, minutes?: number) => string, day: (ago: number) => string, staff: string, manager: string, known: string[]): void {
  const report = (kind: 'financial' | 'management', asOf: string, data: unknown, ago: number) =>
    add('INSERT INTO board_reports (kind, period, as_of, data, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)', kind, asOf.slice(0, 7), asOf, JSON.stringify(data), 'https://example.org/files', at(ago), staff);
  const daysSince = (date: string) => Math.round((Date.parse(day(0)) - Date.parse(date)) / DAY);
  // The last one is always in, because it was due a month ago. The one before that never came.
  const first = addMonths(day(0), -7);
  for (const step of [0, 1, 2, 3, 5]) {
    const period = addMonths(first, step);
    const { data } = readFinancials(sortPages(splitPages(sampleFinancials(period, step)), 'financial').kept);
    if (data) report('financial', data.asOf, data, daysSince(`${addMonths(period, 1)}-14`));
  }
  [NEXT_MEETING + 182, NEXT_MEETING + 91, NEXT_MEETING].forEach((ago, n) => {
    const { data } = readManagement(sortPages(splitPages(sampleManagement(day(ago), n)), 'management').kept, known);
    if (data) report('management', data.date, data, Math.max(1, ago + 1));
  });
  SAMPLE_QUESTIONS.forEach((q, i) => {
    add('INSERT INTO board_questions (key, text, status, answer, asked_on, created_at, created_by, updated_at, updated_by, reply, reply_at, reply_by, reply_done) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      `own:sample-${i + 1}`, q.text, q.status, q.answer ?? null, q.asked === undefined ? null : day(q.asked), at(q.added), staff, at(q.changed), staff, q.reply?.text ?? null, q.reply ? at(q.reply.ago) : null, q.reply ? manager : null, q.reply ? 1 : 0);
  });
  const packet = 'INSERT INTO board_packets (meeting_id, summary, docs, source, drafted_by, status, created_at, created_by, updated_at, updated_by, checked_at, checked_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  add(packet, 'D-1', SAMPLE_CHECKED, JSON.stringify(SAMPLE_CHECKED_DOCS), 'https://example.org/files', 'ai', 'checked', at(81), staff, at(80), staff, at(80), staff);
  add(packet, 'D-2', SAMPLE_SUMMARY, JSON.stringify(SAMPLE_PACKET_DOCS), 'https://example.org/files', 'ai', 'draft', at(1, 30), staff, at(1, 30), staff, null, null);
}
