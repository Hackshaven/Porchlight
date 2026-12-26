// What a person's own AI agent can read in the board room (docs/agents.md). Every tool here only
// reads, and each names the few records it reads: nothing here opens an inbox, a filed email, a
// transcript, a recording, a draft, a request, a resident's details, a vendor
// contract or the manager's reports. A new kind of record stays closed to agents until someone adds
// it here. The guide to board work is the one thing here that isn't a record.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { ANSWER_ID, plainBody, publishedAnswers, searchAnswers } from './answers.ts';
import { calendarEntries, changesFor, columnLabel, columnsFor, FILE_CHANGE, getItem, isMeeting, listDecisions, listItems, meetingHref, meetingOn, statusGroup, valueOf, type BoardItem, type DecisionRow, type ItemKind } from './board.ts';
import { dayOf, daysBetween, dueDate, today } from './clocks.ts';
import { getDocument, pageText, searchLibrary } from './library.ts';
import { ToolProblem, type Tool } from './mcp.ts';
import { countDrafts, getMinutes, listMinutes, meetingFor, type MinutesRow } from './minutes.ts';
import { packetsFor } from './packets.ts';
import { soundsPrivate, withoutContacts } from './private-text.ts';
import { timeZoneOf } from './requests.ts';
import type { BoardGuide, SkillFile } from './skill.ts';

export interface AgentContext {
  db: Database;
  pack: Pack;
  now: Date;
  /** The site's own address, for links a person can open. Links are left out without it. */
  site: string | null;
}

/** What stands where the board's words sound like a closed session's. */
export const LEFT_OUT = '[left out: this may be about a legal or collections matter. A director can read it in the board room.]';

/**
 * More words that keep a box from agents. Leaving out too much costs little, since a director can still
 * read it. "Collection" alone is as often about trash or leaves.
 */
const PRIVATE_TOO = /\b(?:attorneys|lawsuits|litigat\w*|legal (?:actions?|claims?|counsels?|disputes?|matters?|opinions?)|(?:executive|closed) sessions|payment plans|collections|collection (?:accounts?|actions?|agency|agencies|cases?|letters?|matters?|notices?|process)|lawyers?|legal advice|sued|suing|hardship|garnish\w*|arrears)\b/i;

/** The board's own words, as an agent may read them. */
function shown<T extends string | null>(text: T): T | string {
  return text && (soundsPrivate(text) || PRIVATE_TOO.test(text) ? LEFT_OUT : withoutContacts(text));
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
function dayIn(args: Args, key: string): string | null {
  const v = args[key];
  if (v === undefined) return null;
  if (!DAY.test(String(v))) throw new ToolProblem(`"${key}" must be a date such as 2027-02-01.`);
  return String(v);
}

type Args = Record<string, string | number | boolean>;
type Out = Record<string, unknown>;

const link = (c: AgentContext, path: string): Out => (c.site ? { page: `${c.site}${path}` } : {});
const projectPath = (id: string) => `/desk/board/projects/${encodeURIComponent(id)}`;
const minutesPath = (id: number) => `/desk/board/minutes/${id}`;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** An item's filled-in columns, by the names the community gives them. */
function columnsOf(c: AgentContext, kind: ItemKind, item: BoardItem): Out {
  const out: Out = {};
  for (const col of columnsFor(c.pack, kind)) {
    if (col.skip || ['id', 'title', 'date'].includes(col.key)) continue;
    const v = valueOf(item, col.key, timeZoneOf(c.pack)).trim();
    if (v) out[col.label] = shown(v);
  }
  return out;
}

const projectLine = (c: AgentContext, p: BoardItem): Out => ({
  id: p.id,
  title: shown(p.title),
  status: shown(p.status),
  standing: statusGroup(c.pack, p.status),
  lead: shown(p.owner),
  due: shown(p.due_text),
  due_on: p.on_date,
  next_step: p.fields.next ? clip(shown(p.fields.next), 500) : null,
  updated: valueOf(p, 'updated', timeZoneOf(c.pack)),
  ...link(c, projectPath(p.id)),
});

const decisionLine = (d: DecisionRow): Out => ({ id: d.id, decided_on: d.decided_on, text: shown(d.text), result: shown(d.result), vote: shown(d.vote), project: d.project_id, recorded_in: shown(d.source) });

const dateLine = (c: AgentContext, d: BoardItem): Out => ({
  id: d.id,
  date: d.on_date,
  title: shown(d.title),
  meeting: isMeeting(c.pack, d),
  ...columnsOf(c, 'date', d),
  ...link(c, isMeeting(c.pack, d) && d.on_date ? meetingHref(d) : `/desk/board/calendar/${encodeURIComponent(d.id)}`),
});

const MINUTES_STATE = { checked: 'Checked by a person. NOT approved by the board yet.', approved: 'Approved by the board.' } as const;
type Open = MinutesRow & { status: 'checked' | 'approved' };
/** Drafts stay with the people checking them: an AI may have misheard who said what. */
const mayRead = (m: MinutesRow): m is Open => m.status === 'checked' || m.status === 'approved';

/** Which meeting they're from. Approved minutes keep its name and day. Others lose them once it's off the calendar. */
function minutesLine(c: AgentContext, m: Open, dates: BoardItem[]): Out {
  const meeting = meetingFor(m, dates.find((d) => d.id === m.meeting_id) || null);
  return { id: m.id, meeting: meeting?.title ? shown(meeting.title) : null, date: meeting?.on_date ?? null, state: MINUTES_STATE[m.status], approved_on: m.approved_on, ...link(c, minutesPath(m.id)) };
}

/** The guide to board work, for apps that can't load it as a skill. */
export const GUIDE_TOOL = 'board_guide';

/** The guide's files with this site's address in them. Without one the pages are given by path. */
export const guideFiles = (guide: BoardGuide, site: string | null): SkillFile[] => guide.files.map((f) => ({ path: f.path, text: f.text.replaceAll('{{site}}', site ?? '') }));

/** What a file of the guide is called when an agent asks for it: "meetings" for references/meetings.md, and "start" for SKILL.md. */
export const partOf = (path: string): string => (path.split('/').at(-1) || '').replace(/\.md$/, '').replace(/^SKILL$/, 'start');

const SHOW = ['open', 'active', 'waiting', 'done', 'all'];
const CALENDAR_DAYS = 120;
const MOST_DATES = 150;
const MOST_DECISIONS = 100;
/** One page of a long document can still be long. */
const MOST_TEXT = 60_000;

/** Every tool, in the order agents see them. */
export const AGENT_TOOLS: Tool<AgentContext>[] = [
  {
    name: GUIDE_TOOL,
    title: 'Read the guide to board work',
    description: 'How to help with board work here: what to rely on, what stays with the board, and the steps for meetings, looking things up, projects and drafting. Read it before you prepare a meeting, draft something or say what the board may do, unless you have loaded it as this connection\'s skill. Without a part it is the start, which names the others.',
    input: { part: { type: 'string', maxLength: 60, description: 'One of the guides the start names, such as "meetings".' } },
    async run(args, c) {
      const files = c.pack.boardGuide ? guideFiles(c.pack.boardGuide, c.site) : [];
      // A file's whole name works too, since that's how the start writes them.
      const part = partOf(String(args.part || 'start'));
      const file = files.find((f) => partOf(f.path) === part);
      if (!file) throw new ToolProblem(files.length ? `The guide has no part called that. It has: ${files.map((f) => partOf(f.path)).join(', ')}.` : 'This site has no guide.');
      return file.text;
    },
  },
  {
    name: 'board_overview',
    title: 'What needs the board',
    description: 'Start here. Today\'s date, the next board meeting, open projects that are late or due within 30 days, calendar dates in the next 45 days, and which minutes wait for approval.',
    async run(_, c) {
      const day = today(timeZoneOf(c.pack), c.now);
      const projects = await listItems(c.db, 'project');
      const dates = await listItems(c.db, 'date');
      const open = projects.filter((p) => statusGroup(c.pack, p.status) !== 'done');
      const next = meetingOn(c.pack, projects, dates, day);
      const soon = dueDate(day, 30, 'calendar');
      const horizon = dueDate(day, 45, 'calendar');
      return {
        community: c.pack.community.name,
        today: day,
        next_meeting: next && { ...dateLine(c, next.item), days_away: daysBetween(day, next.item.on_date!), projects: next.projects.map((p) => p.id) },
        open_projects: open.length,
        late: open.filter((p) => p.on_date && p.on_date < day).map((p) => projectLine(c, p)),
        due_within_30_days: open.filter((p) => p.on_date && p.on_date >= day && p.on_date <= soon).map((p) => projectLine(c, p)),
        coming_dates: dates.filter((d) => d.on_date && d.on_date >= day && d.on_date <= horizon).map((d) => dateLine(c, d)),
        minutes_waiting_for_approval: (await listMinutes(c.db, undefined, ['checked'])).map((m) => m.id),
        draft_minutes_being_checked: await countDrafts(c.db),
      };
    },
  },
  {
    name: 'list_projects',
    title: 'List projects',
    description: 'The projects the board is tracking, with status, lead, due date and next step. A long next step is cut short here; get_project has all of it.',
    input: {
      show: { type: 'string', enum: SHOW, description: 'Which projects. "open" (the default) is active and waiting ones together.' },
      lead: { type: 'string', description: 'Only projects led by this person, as written in the project list.' },
    },
    async run(args, c) {
      const show = String(args.show || 'open');
      const lead = String(args.lead || '').trim().toLowerCase();
      const projects = (await listItems(c.db, 'project')).filter((p) => {
        // Only what an agent can see: a search must not find out what was taken out.
        if (lead && !(shown(p.owner) || '').toLowerCase().includes(lead)) return false;
        const group = statusGroup(c.pack, p.status);
        return show === 'all' || (show === 'open' ? group !== 'done' : group === show);
      });
      return { count: projects.length, projects: projects.map((p) => projectLine(c, p)) };
    },
  },
  {
    name: 'get_project',
    title: 'Read a project',
    description: 'Everything on one project: every column, the decisions that name it, and when each part last changed.',
    input: { id: { type: 'string', maxLength: 20, description: 'The project\'s ID, from list_projects.' } },
    required: ['id'],
    async run(args, c) {
      const item = await getItem(c.db, 'project', String(args.id));
      if (!item || item.archived) throw new ToolProblem('There is no project on the list with that ID. list_projects has them all.');
      const changes = await changesFor(c.db, 'project', item.id, 60);
      return {
        id: item.id,
        title: shown(item.title),
        standing: statusGroup(c.pack, item.status),
        due_on: item.on_date,
        ...columnsOf(c, 'project', item),
        decisions: (await listDecisions(c.db, { project: item.id })).map(decisionLine),
        // What a part said before stays out: someone may have taken it out on purpose.
        changes: changes.map((x) => ({ on: dayOf(timeZoneOf(c.pack), x.at), what: x.field === FILE_CHANGE ? 'Files changed' : x.field ? `${columnLabel(c.pack, 'project', x.field)} changed` : x.what })),
        ...link(c, projectPath(item.id)),
      };
    },
  },
  {
    name: 'list_calendar',
    title: 'Read the calendar',
    description: `The board's meetings and deadlines, with projects due on days that have no meeting. Without dates it covers today and the next ${CALENDAR_DAYS} days.`,
    input: {
      from: { type: 'string', maxLength: 10, description: 'First day, such as 2027-02-01.' },
      to: { type: 'string', maxLength: 10, description: 'Last day, such as 2027-03-31.' },
      meetings_only: { type: 'boolean', description: 'True for board meetings only.' },
    },
    async run(args, c) {
      const from = dayIn(args, 'from') || today(timeZoneOf(c.pack), c.now);
      const to = dayIn(args, 'to') || dueDate(from, CALENDAR_DAYS, 'calendar');
      const found = calendarEntries(c.pack, await listItems(c.db, 'date'), await listItems(c.db, 'project'))
        .filter((x) => x.date >= from && x.date <= to && (x.meeting || args.meetings_only !== true));
      return {
        from,
        to,
        count: found.length,
        ...(found.length > MOST_DATES ? { note: `Only the first ${MOST_DATES} are here. Ask for fewer days.` } : {}),
        entries: found.slice(0, MOST_DATES).map((x) => (x.kind === 'project' ? { date: x.date, project_due: x.item.id, title: shown(x.item.title), ...link(c, projectPath(x.item.id)) } : { ...dateLine(c, x.item), ...(x.meeting ? { projects_due: x.projects } : {}) })),
      };
    },
  },
  {
    name: 'get_meeting',
    title: 'Read a meeting',
    description: 'One board meeting: its details, the projects that come to it, other dates that day, the decisions recorded, the summary of its packet if a person has checked one, and whether its minutes are ready. Without a date it is the next meeting.',
    input: {
      date: { type: 'string', maxLength: 10, description: 'The meeting\'s day, such as 2027-02-01.' },
      id: { type: 'string', maxLength: 20, description: 'The meeting\'s ID from list_calendar, for a day with more than one.' },
    },
    async run(args, c) {
      const date = dayIn(args, 'date');
      if (args.id !== undefined && !date) throw new ToolProblem('Give the meeting\'s date along with its ID.');
      const m = meetingOn(c.pack, await listItems(c.db, 'project'), await listItems(c.db, 'date'), date || today(timeZoneOf(c.pack), c.now), Boolean(date), args.id === undefined ? undefined : String(args.id));
      if (!m) throw new ToolProblem(date ? 'There is no board meeting on that day. list_calendar has them all.' : 'No board meeting is on the calendar.');
      const packet = (await packetsFor(c.db, m.item.id)).find((p) => p.status === 'checked');
      const minutes = await listMinutes(c.db, m.item.id);
      return {
        ...dateLine(c, m.item),
        projects: m.projects.map((p) => projectLine(c, p)),
        same_day: m.sameDay.map((d) => dateLine(c, d)),
        decisions: (await listDecisions(c.db, { on: m.item.on_date! })).map(decisionLine),
        packet_summary: packet ? withoutContacts(packet.summary) : null,
        minutes: minutes.filter(mayRead).map((x) => ({ id: x.id, state: MINUTES_STATE[x.status] })),
        draft_minutes_being_checked: minutes.filter((x) => x.status === 'draft').length,
      };
    },
  },
  {
    name: 'list_decisions',
    title: 'List decisions',
    description: 'What the board decided, newest first, with the result and the vote. The approved minutes are the official record.',
    input: {
      from: { type: 'string', maxLength: 10, description: 'First day, such as 2026-01-01.' },
      to: { type: 'string', maxLength: 10, description: 'Last day.' },
      project: { type: 'string', maxLength: 20, description: 'Only decisions about this project ID.' },
    },
    async run(args, c) {
      const [from, to] = [dayIn(args, 'from'), dayIn(args, 'to')];
      const found = await listDecisions(c.db, { from: from || undefined, to: to || undefined, project: args.project === undefined ? undefined : String(args.project) });
      return { count: found.length, ...(found.length > MOST_DECISIONS ? { note: `Only the latest ${MOST_DECISIONS} are here. Ask for fewer days.` } : {}), decisions: found.slice(0, MOST_DECISIONS).map(decisionLine) };
    },
  },
  {
    name: 'list_minutes',
    title: 'List minutes',
    description: 'The minutes a person has checked or the board has approved, newest first. Drafts are only counted.',
    async run(_, c) {
      const minutes = await listMinutes(c.db, undefined, ['checked', 'approved']);
      const dates = await listItems(c.db, 'date');
      const lines = minutes.filter(mayRead).map((m) => minutesLine(c, m, dates));
      return { minutes: lines.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))), drafts_being_checked: await countDrafts(c.db) };
    },
  },
  {
    name: 'get_minutes',
    title: 'Read minutes',
    description: 'The whole text of one meeting\'s minutes. Its state says whether the board has approved them. Say so when you quote minutes that are not approved.',
    input: { id: { type: 'integer', description: 'The number from list_minutes.' } },
    required: ['id'],
    async run(args, c) {
      const m = await getMinutes(c.db, Number(args.id));
      if (!m) throw new ToolProblem('There are no minutes with that number. list_minutes has them all.');
      if (!mayRead(m)) throw new ToolProblem('Those minutes are still a draft someone is checking, so agents can\'t read them yet.');
      return { ...minutesLine(c, m, await listItems(c.db, 'date')), details: Object.fromEntries(Object.entries(m.details).filter(([, v]) => v).map(([k, v]) => [k, withoutContacts(v)])), text: withoutContacts(m.text) };
    },
  },
  {
    name: 'search_documents',
    title: 'Search answers and documents',
    description: 'Searches the community\'s published questions and answers and its public documents, such as the declaration, bylaws and rules. Each passage names its document and page. Cite them.',
    input: { query: { type: 'string', maxLength: 300, description: 'A few words, such as "fence height".' } },
    required: ['query'],
    async run(args, c) {
      const query = String(args.query);
      const answers = searchAnswers(await publishedAnswers(c.db, c.pack), query, 5);
      const library = await searchLibrary(c.db, query, { limit: 8 });
      return {
        ...(answers.mode === 'none' && library.mode === 'none' ? { note: 'Those words are too common to search for. Try a word that names the subject.' } : {}),
        answers: answers.hits.map(({ answer: a }) => ({ id: a.id, question: a.question, topic: a.topic, ...link(c, `/faq/${a.id}`) })),
        passages: library.hits.map((h) => ({ document: h.documentId, title: h.title, page_number: h.page, section: h.section, part: h.part, text: clip(h.text, 1500), ...link(c, `/library/${encodeURIComponent(h.documentId)}${h.page === null ? '' : `/${h.page}`}`) })),
      };
    },
  },
  {
    name: 'read_answer',
    title: 'Read an answer',
    description: 'One published answer in full, with its sources.',
    input: { id: { type: 'string', maxLength: 64, description: 'The answer\'s id, from search_documents.' } },
    required: ['id'],
    async run(args, c) {
      const id = String(args.id);
      const a = ANSWER_ID.test(id) ? (await publishedAnswers(c.db, c.pack)).find((x) => x.id === id) : undefined;
      if (!a) throw new ToolProblem('There is no published answer with that id. search_documents finds them.');
      return { id: a.id, question: a.question, topic: a.topic, answer: plainBody(a.body), sources: a.sources, last_checked: a.checkedOn, ...link(c, `/faq/${a.id}`) };
    },
  },
  {
    name: 'read_document',
    title: 'Read a document page',
    description: 'One page of a public document, word for word. A document with no pages comes whole.',
    input: {
      document: { type: 'string', maxLength: 80, description: 'The document\'s id, from search_documents.' },
      page: { type: 'integer', description: 'The page number.' },
    },
    required: ['document'],
    async run(args, c) {
      const doc = await getDocument(c.db, String(args.document));
      if (!doc) throw new ToolProblem('There is no document with that id. search_documents finds them.');
      if (doc.pages !== null && args.page === undefined) throw new ToolProblem(`Say which page: "${doc.title}" has ${doc.pages}.`);
      const page = doc.pages === null ? null : Number(args.page);
      const text = await pageText(c.db, doc.id, page);
      if (!text) throw new ToolProblem(doc.pages === null ? 'That document has no text.' : `There is no text on that page. "${doc.title}" has ${doc.pages} pages.`);
      return { document: doc.id, title: doc.title, page_number: page, pages: doc.pages, note: doc.note, text: clip(text, MOST_TEXT), ...link(c, `/library/${encodeURIComponent(doc.id)}${page === null ? '' : `/${page}`}`) };
    },
  },
];
