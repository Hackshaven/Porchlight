// The board room's addresses, all under /desk/board behind Cloudflare Access. index.ts checks the
// sign-in (and that it may change things, for a form) before anything here runs.

import type { Database } from './db.ts';
import { opens, type DeskUser } from './roles.ts';
import type { FileKind, FileStore } from './files.ts';
import type { Pack } from './types.ts';
import { dayOf, showDate, today } from './clocks.ts';
import { timeZoneOf } from './requests.ts';
import {
  addDecision, addFeedback, addItem, applyImport, boxLimit, changesFor, checkValues, columnLabel, editableColumns, formValues, getItem, itemsCsv, listDecisions, listFeedback, listItems, meetingOn,
  planImport, readCsv, readDecision, removeDecision, setArchived, setFeedbackDone, STALE_EDIT, statusGroup, updateItem,
  calendarEntries, calendarEvents, isMeeting, valueOf, type BoardItem, type ItemKind,
} from './board.ts';
import { boardFiles, chooseAgain, saveWithFiles } from './board-files.ts';
import { fileRoutes, takesFiles } from './board-file-routes.ts';
import { calendarFile } from './ics.ts';
import { sharedFrom } from './news.ts';
import { boardDateNote } from './pages-news.ts';
import { questionsTooBig, reportRoutes, suggestedNext, takesAnswers, TEXT_LIMIT, type PacketAi } from './report-routes.ts';
import { packetsFor, packetStates } from './packets.ts';
import { PACKET_STYLE, packetSection } from './pages-packets.ts';
import { filedFor } from './intake.ts';
import { intakeRoutes } from './intake-routes.ts';
import { listMinutes, outcomeOf } from './minutes.ts';
import { fromMinutes, minutesRoutes } from './minutes-routes.ts';
import { dayMarks } from './pages-weather.ts';
import { notesIn, weatherBetween } from './weather.ts';
import { weatherRoutes } from './weather-routes.ts';
import { contractRoutes } from './contract-routes.ts';
import { REVIEW_LIMIT, SHEET_LIMIT } from './dues-import.ts';
import { isSheetPath } from './dues-routes.ts';
import { moneyRoutes } from './money-routes.ts';
import { recordsRoutes } from './records-routes.ts';
import { filedSection, INBOX } from './pages-intake.ts';
import { threadsAbout } from './mail.ts';
import { mailSection } from './pages-mail.ts';
import { RECORDING_STYLE, recordingSection } from './pages-recordings.ts';
import { recordingRoutes } from './recording-routes.ts';
import { recordingLeft, recordingOf, type RecordingRow } from './recordings.ts';
import { capital, MINUTES, minutesHref, minutesSection } from './pages-minutes.ts';
import { AGENT_PARTS, openParts, partsFor, partsOf, setPart } from './agent-parts.ts';
import { lastVisits, listReads, readsChoices } from './agents.ts';
import { filledBy, filledNote, fullNote, nextWith } from './fill-in.ts';
import { AGENT_READS, agentReadsPage, agentsPage, LATEST_READS, readsAsked } from './pages-agents.ts';
import { createFeed, feedPath, listFeeds, turnOffFeed } from './feeds.ts';
import {
  AGENTS, calendarPage, datePage, DECISION_BOXES, decisionsPage, feedbackPage, feedsPage, forPart, has, importPage, meetingPage, meetingsPage, newItemPage, newMeetingPage, projectPage, projectsPage,
  filesTooBigPage,
  type BoardContext, type MeetingParts, type ProjectFilter,
} from './pages-board.ts';

/** Where people's own AI agents connect, when this site takes them. */
export interface AgentsOn {
  address: string;
  /** Everyone who opens the staff desk. */
  staff(): Promise<DeskUser[]>;
}

export interface BoardHttp {
  /** `reader` lets the page run the site's own script that reads a PDF in the browser. */
  page(body: string, status?: number, reader?: boolean): Response;
  redirect(location: string, cookies?: string[]): Response;
  refused(status: number, text: string): Response;
  readForm(request: Request, limit?: number): Promise<FormData | null>;
  /** Reads a form that brings files. `tooBig` says it was over the limit, so nothing of it was read. */
  readUpload(request: Request): Promise<{ form: FormData | null; tooBig: boolean }>;
  /** Where files are kept. Without it the forms take none. */
  files?: FileStore;
  /** The note beside a box for files that is switched off, as in the demo. '' where there is no box. */
  filesOff?: string;
  log(data: Record<string, unknown>): void;
  /** The name in calendar events' ids, when it isn't the address's own (address.ts). */
  eventHost?: string;
  /** The address forwarded email comes in at. Each person's own address is made from it. Without it they can only add things by hand. */
  intake?: string;
  /** Sends a meeting's recording, or the stretch of it that a player asks for. */
  play(recording: RecordingRow, range: string | null): Promise<Response>;
  sendFile(key: string, file: { kind: FileKind; content_type: string }, name: string): Promise<Response>;
  notFound(): Response;
  /** `inline` lets a phone open the file in its own app (a calendar file in Calendar) rather than save it. */
  download(body: string | Uint8Array<ArrayBuffer>, filename: string, type: string, inline?: boolean): Response;
}

export const ICS_TYPE = 'text/calendar; charset=utf-8';

/** The board calendar as a calendar file: every date and open project due on a day with no meeting, or the meetings only. */
export async function boardCalendarFile(db: Database, pack: Pack, origin: string, meetingsOnly: boolean, now = new Date(), refresh?: string, eventHost?: string): Promise<string> {
  let entries = calendarEntries(pack, await listItems(db, 'date'), await listItems(db, 'project'));
  if (meetingsOnly) entries = entries.filter((x) => x.meeting);
  const name = `${pack.community.name}: ${meetingsOnly ? 'board meetings' : 'board calendar'}`;
  return calendarFile(name, calendarEvents(pack, entries, origin, eventHost), now, refresh, timeZoneOf(pack));
}
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** An address to come back to after feedback: a page of the board room, or the desk's front page. */
function boardPath(value: unknown): string {
  const s = String(value || '');
  return s.length <= 200 && /^\/desk\/board(\/[A-Za-z0-9._~%-]+)+$/.test(s) ? s : '/desk';
}

const IMPORT_LIMIT = 400_000;

function distinct(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.map((v) => (v || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** The projects a decision can be about: those on the list, then archived ones. */
async function decisionProjects(db: Database, live: BoardItem[]): Promise<BoardItem[]> {
  return [...live, ...(await listItems(db, 'project', true))];
}

/** What each box suggests: a menu's own choices first, in their order, then other values already in use. */
function lists(pack: Pack, kind: ItemKind, projects: BoardItem[], dates: BoardItem[]): Record<string, string[]> {
  const items = kind === 'project' ? projects : dates;
  const out: Record<string, string[]> = {};
  for (const c of editableColumns(pack, kind)) {
    if (!c.choices && !['owner', 'status', 'category'].includes(c.key)) continue;
    const used = distinct(c.key === 'owner' ? [...projects, ...dates].map((i) => i.owner) : items.map((i) => valueOf(i, c.key)));
    const own = (c.choices || []).map((x) => (typeof x === 'string' ? x : x.value));
    out[c.key] = [...own, ...used.filter((u) => !own.some((o) => o.toLowerCase() === u.toLowerCase()))];
  }
  return out;
}

/** The short form for a meeting works only when the calendar has a category to set. */
const meetingForm = (pack: Pack) => editableColumns(pack, 'date').some((c) => c.key === 'category');

/** The board's email filed with a project or meeting, for someone who may read it. */
async function mailAbout(db: Database, pack: Pack, ctx: BoardContext, kind: ItemKind, id: string): Promise<string> {
  if (!pack.community.mail || !ctx.user) return '';
  return mailSection(await threadsAbout(db, ctx.user, kind, id), (at) => showDate(dayOf(timeZoneOf(pack), at)).replace(/^\w+, /, ''));
}

/** The meeting page's parts about its packet, its minutes, and what's filed with it. */
async function meetingParts(db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, url: URL, meeting: BoardItem): Promise<MeetingParts> {
  const top = has(ctx, 'meetings') ? packetSection(pack, forPart(ctx, 'meetings'), meeting, await packetsFor(db, meeting.id)) : '';
  const style = PACKET_STYLE + RECORDING_STYLE;
  // The minutes, the recording and filed email are the board's own.
  if (!has(ctx, 'board')) return { top, end: '', style };
  const board = forPart(ctx, 'board');
  const recording = http.files && isMeeting(pack, meeting) ? recordingSection(pack, board, meeting, await recordingOf(db, meeting.id), await recordingLeft(db, meeting.id), url.searchParams.get('recording') || '') : '';
  return {
    top: top + minutesSection(pack, board, meeting, await listMinutes(db, meeting.id)),
    end: recording + filedSection(pack, board, await filedFor(db, 'date', meeting.id)) + (await mailAbout(db, pack, ctx, 'date', meeting.id)),
    style,
  };
}

/** What a link filled in on a project's or a date's form, for the columns this community has. */
function fromLink(pack: Pack, kind: ItemKind, query: URLSearchParams): Record<string, string> | null {
  const has = new Set(editableColumns(pack, kind).map((c) => c.key));
  const found = Object.entries(filledBy(query, kind) || {}).filter(([k]) => has.has(k));
  return found.length ? Object.fromEntries(found) : null;
}

export async function boardRoutes(request: Request, url: URL, path: string, db: Database, pack: Pack, user: DeskUser, http: BoardHttp, now = new Date(), feeds = false, ai: PacketAi = { log: () => {} }, agents: AgentsOn | null = null): Promise<Response> {
  const isPost = request.method === 'POST';
  const staff = user.who;
  const ctx: BoardContext = {
    staff,
    user,
    canAct: user.canAct,
    path,
    thanks: url.searchParams.has('thanks'),
    today: today(timeZoneOf(pack), now),
    feeds,
    uploads: Boolean(http.files),
    filesOff: http.filesOff,
  };
  const recording = await recordingRoutes(request, url, path, db, pack, ctx, http, now);
  if (recording) return recording;
  const longText = path === '/desk/board/reports/add' || path === '/desk/board/packets/new' || path.startsWith(INBOX) || path.startsWith(MINUTES);
  const upload = isPost && http.files && (takesAnswers(path) || takesFiles(path)) ? await http.readUpload(request) : null;
  if (upload?.tooBig) return takesAnswers(path) ? questionsTooBig(path, db, pack, ctx, http) : http.page(filesTooBigPage(pack, ctx, path), 413);
  const sheet = isSheetPath(path);
  const form = upload ? upload.form : isPost ? await http.readForm(request, longText ? TEXT_LIMIT : sheet ? REVIEW_LIMIT : path === '/desk/board/import' ? IMPORT_LIMIT : undefined) : null;
  if (isPost && !form) return http.refused(400, sheet ? `That file couldn't be read. It may be bigger than ${SHEET_LIMIT / 1_000_000} MB, which is the most this takes. Go back and try a smaller one.` : longText ? "That's more text than this can take at once. Go back and add fewer pages." : 'That form could not be read.');
  const field = (k: string) => (form ? form.get(k) : null);
  const action = String(field('action') || '');

  // What needs the board is on the desk's front page, so the board room has none of its own.
  if (path === '/desk/board') return isPost ? http.refused(405, 'Nothing to send here.') : http.redirect('/desk');

  const report = await reportRoutes(form, url, path, db, pack, ctx, http, ai, now);
  if (report) return report;
  const file = await fileRoutes(form, path, db, pack, ctx, http, now);
  if (file) return file;
  const own = (await intakeRoutes(form, url, path, db, pack, ctx, http, now)) || (await minutesRoutes(form, url, path, db, pack, ctx, http, ai, now)) || (await weatherRoutes(form, url, path, db, pack, ctx, http, now)) || (await contractRoutes(form, url, path, db, pack, ctx, http, now)) || (await moneyRoutes(form, url, path, db, pack, ctx, http, now)) || (await recordsRoutes(form, url, path, db, pack, ctx, http, now));
  if (own) return own;

  if (path === AGENTS) {
    if (!agents) return http.notFound();
    // Who may let people in may also say what their agents get. Everyone else sees what's on.
    const keeper = user.canAct && opens(user, 'accounts', 'change');
    if (isPost) {
      const part = partsOf(pack).find((p) => p === field('part'));
      if (!keeper) return http.refused(403, 'Only an administrator can open a part of the board room to AI agents.');
      if (!part || (action !== 'on' && action !== 'off')) return http.refused(400, 'That form could not be read.');
      await setPart(db, part, action === 'on', staff, now);
      return http.redirect(`${AGENTS}?${action}=${part}#h-parts`);
    }
    const did = (['on', 'off'] as const).flatMap((d) => partsOf(pack).filter((p) => url.searchParams.get(d) === p).map((p) => `${AGENT_PARTS[p].name}: ${d === 'on' ? 'agents can use this now.' : "agents can't use this any more."}`))[0] || '';
    const latest = await listReads(db, pack, now, {}, LATEST_READS);
    const visits = await lastVisits(db, ctx.today);
    const readers = keeper ? (await agents.staff()).filter((u) => opens(u, 'board')).map((u) => ({ who: u.who, visit: visits.get(u.who) })) : null;
    return http.page(agentsPage(pack, ctx, { address: agents.address, latest, parts: { open: await openParts(db, pack), yours: await partsFor(db, pack, user), keeper, did }, visit: visits.get(staff), readers }));
  }
  if (path === AGENT_READS) {
    if (!agents) return http.notFound();
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const asked = readsAsked(url.searchParams);
    return http.page(agentReadsPage(pack, ctx, { asked, found: await listReads(db, pack, now, asked), choices: await readsChoices(db) }));
  }

  if (path === '/desk/board/feedback') {
    if (isPost) {
      if (action === 'done' || action === 'reopen') {
        await setFeedbackDone(db, Number(field('id')), action === 'done', staff, now);
        return http.redirect('/desk/board/feedback');
      }
      const text = String(field('text') || '').replace(/\r\n?/g, '\n').trim().slice(0, 2000);
      const page = boardPath(field('page'));
      const about = String(field('about') || '').trim().slice(0, 40) || null;
      if (text.length < 2) return http.redirect(`${page}?did=empty`);
      await addFeedback(db, page, about, text, staff, now);
      return http.redirect(`${page}?thanks=1`);
    }
    const about = String(url.searchParams.get('about') || '').slice(0, 40);
    return http.page(feedbackPage(pack, ctx, await listFeedback(db), about, ctx.thanks ? 'Thank you. Your note is saved.' : ''));
  }

  if (path === '/desk/board/projects.csv' || path === '/desk/board/calendar.csv') {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const kind: ItemKind = path.includes('projects') ? 'project' : 'date';
    const items = await listItems(db, kind);
    return http.download(itemsCsv(pack, kind, items), `${kind === 'project' ? 'projects' : 'calendar'}-${ctx.today}.csv`, 'text/csv; charset=utf-8');
  }

  if (path === '/desk/board/projects') {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const showParam = url.searchParams.get('show') || 'open';
    const show = (['open', 'active', 'waiting', 'done', 'archived'].includes(showParam) ? showParam : 'open') as ProjectFilter['show'];
    const owner = (url.searchParams.get('owner') || '').slice(0, 100);
    const all = await listItems(db, 'project', show === 'archived');
    const shown = all.filter((p) => {
      if (owner && (p.owner || '') !== owner) return false;
      if (show === 'archived') return true;
      const g = statusGroup(pack, p.status);
      return show === 'open' ? g !== 'done' : g === show;
    });
    const imported = /^(\d+)-(\d+)$/.exec(url.searchParams.get('imported') || '');
    const notice = imported ? `Brought in from the spreadsheet: ${imported[1]} added, ${imported[2]} changed.` : '';
    const owners = (await listItems(db, 'project')).map((p) => p.owner);
    return http.page(projectsPage(pack, ctx, shown, [...new Set(owners.filter(Boolean) as string[])].sort(), { owner, show }, notice));
  }

  if (path === '/desk/board/projects/new' || path === '/desk/board/calendar/new') {
    const kind: ItemKind = path.includes('projects') ? 'project' : 'date';
    const l = lists(pack, kind, await listItems(db, 'project'), await listItems(db, 'date'));
    const short = kind === 'date' && url.searchParams.get('kind') === 'meeting' && meetingForm(pack);
    const forMinutes = short && url.searchParams.get('then') === 'minutes';
    if (short) {
      if (!isPost) return http.page(newMeetingPage(pack, ctx, forMinutes, [], { title: 'Board meeting' }));
      const read = formValues(pack, kind, field, l);
      const values = { ...read.values, category: pack.board?.calendar?.meetings?.[0] || 'Meeting' };
      const problems = [...read.problems, ...checkValues('date', values, true)];
      const added = problems.length ? { problems } : await addItem(db, 'date', values, staff, now);
      if (!('id' in added) || !added.id) return http.page(newMeetingPage(pack, ctx, forMinutes, added.problems, values), 422);
      return http.redirect(forMinutes ? `${MINUTES}/new?meeting=${encodeURIComponent(added.id)}` : `/desk/board/calendar/${encodeURIComponent(added.id)}?saved=1`);
    }
    if (!isPost) {
      // From the minutes: an action item as a new project, for a person to edit and add.
      const from = kind === 'project' ? await fromMinutes(db, url.searchParams.get('minutes')) : null;
      const filled = from || !user.canAct ? null : fromLink(pack, kind, url.searchParams);
      if (filled) return http.page(newItemPage(pack, ctx, kind, l, [], filled, filledNote(Object.keys(filled).map((k) => columnLabel(pack, kind, k)), kind === 'project' ? 'Add the project' : 'Add the date')));
      return http.page(newItemPage(pack, ctx, kind, l, [], from ? { title: capital(from.line.text).replace(/\.$/, '').slice(0, 200), owner: from.line.who || '', next: capital(from.line.text) } : {}));
    }
    const { values, problems } = formValues(pack, kind, field, l);
    if (problems.length) return http.page(newItemPage(pack, ctx, kind, l, [...problems, ...checkValues(kind, values, true), ...chooseAgain(http, form!)], values), 422);
    const result = await saveWithFiles(db, http, form!, kind, null, staff, now, (files) => addItem(db, kind, values, staff, now, files));
    if (result.id) return http.redirect(`/desk/board/${kind === 'project' ? 'projects' : 'calendar'}/${encodeURIComponent(result.id)}?saved=1`);
    return http.page(newItemPage(pack, ctx, kind, l, result.problems, values), result.status);
  }

  // Calendar files. Matched before the item pages below, whose pattern would take "D-5.ics" as an ID.
  if (path === '/desk/board/calendar.ics') {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const meetingsOnly = url.searchParams.get('only') === 'meetings';
    return http.download(await boardCalendarFile(db, pack, url.origin, meetingsOnly, now, undefined, http.eventHost), `${meetingsOnly ? 'board-meetings' : 'board-calendar'}-${ctx.today}.ics`, ICS_TYPE, true);
  }
  // Live calendar links. Also before the item pages, whose pattern would take "links" as an ID.
  if (path === '/desk/board/calendar/links') {
    if (!feeds) return http.notFound();
    if (!isPost) return http.page(feedsPage(pack, ctx, await listFeeds(db), undefined, '', url.searchParams.has('off') ? 'The link is turned off. Calendar apps that follow it stop getting changes.' : ''));
    const step = String(field('form-action') || '');
    if (step === 'off') {
      const id = Number(field('id'));
      if (Number.isInteger(id) && id > 0) await turnOffFeed(db, id, staff, now);
      return http.redirect('/desk/board/calendar/links?off=1');
    }
    if (step !== 'make') return http.refused(400, 'That form could not be read.');
    const onlyMeetings = field('only') === 'meetings';
    const label = String(field('label') || '');
    const made = await createFeed(db, label, onlyMeetings, staff, now);
    if ('problem' in made) return http.page(feedsPage(pack, ctx, await listFeeds(db), undefined, made.problem), 422);
    const shown = { label: label.trim().replace(/\s+/g, ' '), url: `${url.origin}${feedPath(made.token)}`, onlyMeetings };
    return http.page(feedsPage(pack, ctx, await listFeeds(db), shown));
  }
  const ics = /^\/desk\/board\/calendar\/([^/]+)\.ics$/.exec(path);
  if (ics) {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    let id: string;
    try {
      id = decodeURIComponent(ics[1]);
    } catch {
      return http.notFound();
    }
    const item = await getItem(db, 'date', id);
    if (!item || !item.on_date || item.archived) return http.notFound();
    const entry = calendarEntries(pack, [item], await listItems(db, 'project')).find((x) => x.kind === 'date')!;
    return http.download(calendarFile(`${pack.community.name}: ${item.title}`, calendarEvents(pack, [entry], url.origin, http.eventHost), now, undefined, timeZoneOf(pack)), `${id}.ics`, ICS_TYPE, true);
  }

  const one = /^\/desk\/board\/(projects|calendar)\/([^/]+)$/.exec(path);
  if (one) {
    const kind: ItemKind = one[1] === 'projects' ? 'project' : 'date';
    let id: string;
    try {
      id = decodeURIComponent(one[2]);
    } catch {
      return http.notFound();
    }
    const item = await getItem(db, kind, id);
    if (!item) return http.notFound();
    const here = `/desk/board/${one[1]}/${encodeURIComponent(id)}`;
    let problems: string[] = [];
    let status = 200;
    let values: Record<string, string> = {};
    if (isPost) {
      // The item forms name their hidden fields with a dash, so no column key can clash.
      const itemAction = String(field('form-action') || '');
      if (itemAction === 'archive' || itemAction === 'restore') {
        await setArchived(db, kind, id, itemAction === 'archive', staff, now);
        return http.redirect(here);
      }
      const read = formValues(pack, kind, field, lists(pack, kind, await listItems(db, 'project'), await listItems(db, 'date')), item);
      values = read.values;
      const seen = field('form-seen');
      // A form opened before someone else's save is said first: the page that comes back carries the
      // latest version's time, so the next save would go over their changes without a word.
      const stale = seen !== null && String(seen) !== item.updated_at;
      if (stale || read.problems.length) {
        problems = [...(stale ? [STALE_EDIT] : []), ...read.problems, ...chooseAgain(http, form!)];
        status = stale ? 409 : 422;
      } else {
        const saved = await saveWithFiles(db, http, form!, kind, id, staff, now, async (files) => {
          const wrong = await updateItem(db, kind, id, values, staff, now, seen === null ? undefined : String(seen), files);
          return wrong.length ? { problems: wrong } : { id };
        });
        if (saved.id) return http.redirect(`${here}?saved=1`);
        ({ problems, status } = saved);
      }
    }
    const fresh = await getItem(db, kind, id);
    if (!fresh) return http.notFound();
    const l = lists(pack, kind, await listItems(db, 'project'), await listItems(db, 'date'));
    const saved = url.searchParams.has('saved');
    const whole = url.searchParams.get('history') === 'all';
    const changes = await changesFor(db, kind, id, whole ? 0 : undefined);
    const files = await boardFiles(db, kind, [id]);
    if (kind === 'project') {
      // From a report's page: the next step with what the report said added, for a person to edit and save.
      const ref = isPost || !pack.board?.reports || !user.canAct || !opens(user, 'reports') ? null : url.searchParams.get('suggest');
      const suggested = ref && editableColumns(pack, 'project').some((c) => c.key === 'next') ? await suggestedNext(db, ref, fresh.fields.next || '') : null;
      if (suggested) values = { next: suggested.next };
      const task = !suggested && !isPost && user.canAct ? await fromMinutes(db, url.searchParams.get('minutes')) : null;
      if (task) {
        const next = `${task.day ? `${showDate(task.day).replace(/^\w+, /, '')} minutes: ` : ''}${task.line.who ? `${task.line.who}: ` : ''}${task.line.text}`;
        const current = fresh.fields.next || '';
        values = { next: (current.includes(next) ? current : [current, next].filter(Boolean).join('\n')).slice(0, 4000) };
      }
      let full = '';
      const filled = suggested || task || isPost || !user.canAct || fresh.archived ? null : fromLink(pack, 'project', url.searchParams);
      if (filled) {
        // A link never renames a project, and what it says about the next step goes under what's there.
        delete filled.title;
        const box = editableColumns(pack, 'project').find((c) => c.key === 'next');
        const next = box && filled.next && nextWith(fresh.fields.next || '', filled.next, boxLimit(box));
        if (next) filled.next = next;
        else if (filled.next) {
          full = fullNote(columnLabel(pack, 'project', 'next'), filled.next);
          delete filled.next;
        }
        values = filled;
      }
      const source = suggested ? `what the ${suggested.from} management report said` : task ? 'the task from the minutes' : '';
      const note = source ? `"${columnLabel(pack, 'project', 'next')}" now ends with ${source}. Change it as you like. Nothing is saved until you press "Save changes".`
        : [filled && Object.keys(filled).length ? filledNote(Object.keys(filled).map((k) => columnLabel(pack, 'project', k)), 'Save changes') : '', full].filter(Boolean).join(' ');
      return http.page(projectPage(pack, ctx, fresh, changes, await listDecisions(db, { project: id }), l, problems, values, saved, whole, note, filedSection(pack, ctx, await filedFor(db, 'project', id)) + (await mailAbout(db, pack, ctx, 'project', id)), files), status);
    }
    const offer = isMeeting(pack, fresh) && !fresh.archived && Boolean(fresh.on_date && fresh.on_date >= ctx.today);
    const residents = pack.community.calendar ? boardDateNote(await sharedFrom(db, fresh.id), fresh, offer, user.canAct) : '';
    return http.page(datePage(pack, ctx, fresh, changes, l, problems, values, saved, whole, residents, files), status);
  }

  if (path === '/desk/board/calendar') {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const imported = /^(\d+)-(\d+)$/.exec(url.searchParams.get('imported') || '');
    const notice = imported ? `Brought in from the spreadsheet: ${imported[1]} added, ${imported[2]} changed.` : '';
    if (url.searchParams.get('show') === 'archived') return http.page(calendarPage(pack, ctx, [], '', await listItems(db, 'date', true)));
    const dates = await listItems(db, 'date');
    if (url.searchParams.get('view') === 'list') return http.page(calendarPage(pack, ctx, dates, notice));
    const asked = url.searchParams.get('month') || '';
    const month = MONTH.test(asked) ? asked : ctx.today.slice(0, 7);
    const entries = calendarEntries(pack, dates, await listItems(db, 'project'));
    const weather = pack.weather ? dayMarks(pack, await weatherBetween(db, `${month}-01`, `${month}-31`), await notesIn(db, month)) : undefined;
    return http.page(calendarPage(pack, ctx, dates, notice, undefined, { month, entries, weather }));
  }

  if (path === '/desk/board/meetings') {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const meetings = (await listItems(db, 'date')).filter((d) => d.on_date && isMeeting(pack, d));
    return http.page(meetingsPage(pack, ctx, meetings, await packetStates(db)));
  }

  const meeting = /^\/desk\/board\/meeting\/(\d{4}-\d{2}-\d{2}|next)(?:\/([^/]+))?$/.exec(path);
  if (meeting) {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    // Without the board room, a meeting is its date and its packet.
    const board = has(ctx, 'board');
    const projects = board ? await listItems(db, 'project') : [];
    const dates = (await listItems(db, 'date')).filter((d) => board || isMeeting(pack, d));
    const next = meeting[1] === 'next';
    let id: string | undefined;
    try {
      id = meeting[2] === undefined || next ? undefined : decodeURIComponent(meeting[2]);
    } catch {
      return http.notFound();
    }
    const m = meetingOn(pack, projects, dates, next ? ctx.today : meeting[1], !next, id);
    if (!m) return http.notFound();
    const choices = board ? await decisionProjects(db, projects) : [];
    return http.page(meetingPage(pack, ctx, m, board ? await listDecisions(db, { on: m.item.on_date! }) : [], choices, dates.filter((d) => isMeeting(pack, d)), [], {}, await meetingParts(db, pack, ctx, http, url, m.item)));
  }

  if (path === '/desk/board/decisions') {
    const live = await listItems(db, 'project');
    const projects = await decisionProjects(db, live);
    if (isPost) {
      if (action === 'remove') {
        await removeDecision(db, Number(field('id')), staff, now);
        return http.redirect('/desk/board/decisions?removed=1');
      }
      const back = boardPath(field('back'));
      const { decision, problems } = readDecision(form!);
      if (decision) {
        await addDecision(db, decision, staff, now);
        return http.redirect(back === '/desk/board/decisions' ? '/desk/board/decisions?recorded=1' : back);
      }
      const values = Object.fromEntries(['decided_on', 'text', 'result', 'vote', 'project_id', 'source'].map((k) => [k, String(field(k) || '')]));
      const m = /^\/desk\/board\/meeting\/(\d{4}-\d{2}-\d{2})(?:\/([A-Za-z0-9._~-]+))?$/.exec(back);
      if (m) {
        const dates = await listItems(db, 'date');
        const found = meetingOn(pack, live, dates, m[1], true, m[2]);
        if (found) return http.page(meetingPage(pack, ctx, found, await listDecisions(db, { on: m[1] }), projects, dates.filter((d) => isMeeting(pack, d)), problems, values, await meetingParts(db, pack, ctx, http, url, found.item)), 422);
      }
      return http.page(decisionsPage(pack, ctx, await listDecisions(db), projects, problems, values, '', back), 422);
    }
    const notice = url.searchParams.has('recorded') ? 'Recorded.' : url.searchParams.has('removed') ? 'Removed from the log.' : '';
    const project = (url.searchParams.get('project') || '').slice(0, 20);
    // From the minutes: a motion as a decision, for a person to check and record.
    const from = await fromMinutes(db, url.searchParams.get('minutes'));
    if (from) {
      const values = { decided_on: from.day, text: from.line.text, ...outcomeOf(from.line.text), project_id: from.projectId, source: from.day ? `${showDate(from.day).replace(/^\w+, /, '')} meeting minutes` : 'Meeting minutes' };
      return http.page(decisionsPage(pack, ctx, await listDecisions(db), projects, [], values, '', minutesHref(from.minutes.id)));
    }
    const filled = user.canAct ? filledBy(url.searchParams, 'decision') : null;
    if (filled) return http.page(decisionsPage(pack, ctx, await listDecisions(db), projects, [], filled, '', undefined, filledNote(Object.keys(filled).map((k) => DECISION_BOXES[k]), 'Record the decision')));
    return http.page(decisionsPage(pack, ctx, await listDecisions(db), projects, [], project ? { project_id: project } : {}, notice));
  }

  if (path === '/desk/board/import') {
    const kind: ItemKind = url.searchParams.get('kind') === 'date' ? 'date' : 'project';
    if (!isPost) return http.page(importPage(pack, ctx, kind));
    let text = '';
    const file = field('file');
    if (file && typeof file === 'object' && 'text' in file && (file as File).size > 0) text = await (file as File).text();
    if (!text) text = String(field('csv') || field('text') || '');
    if (!text.trim()) return http.page(importPage(pack, ctx, kind, { rows: [], problems: ['Choose a file or paste the spreadsheet text.'], ignored: [] }), 422);
    const parsed = readCsv(pack, kind, text);
    let notice = '';
    if (String(field('step')) === 'apply' && parsed.rows.length) {
      const version = field('version');
      const done = await applyImport(db, kind, parsed.rows, staff, now, version === null ? undefined : String(version));
      if (!done.stale) return http.redirect(`/desk/board/${kind === 'project' ? 'projects' : 'calendar'}?imported=${done.added}-${done.changed}`);
      notice = `Someone changed the ${kind === 'project' ? 'projects' : 'calendar'} after you looked, so nothing was brought in. Here is what the file would change now. Check it and press the button again.`;
    }
    const plan = parsed.rows.length ? await planImport(db, kind, parsed.rows) : undefined;
    return http.page(importPage(pack, ctx, kind, parsed, plan, text, notice), notice ? 409 : parsed.rows.length ? 200 : 422);
  }

  return http.notFound();
}
