// The addresses for the manager's reports, the questions they raise and the meeting packets, all
// under /desk/board. board-routes.ts has read the form and checked who's asking before this runs.

import { draftFacts, USUAL_WROTE, whoReads, type BoardAi } from './drafting.ts';
import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { has, meetingsHome, type BoardContext } from './pages-board.ts';
import type { BoardHttp } from './board-routes.ts';
import { getItem, isMeeting, listItems, meetingHref } from './board.ts';
import { sortPages, splitPages, type ReportKind } from './report-text.ts';
import { readFinancials } from './financials.ts';
import { HELD_TEXT, readManagement } from './management.ts';
import {
  addQuestion, addReport, allFindings, decideQuestions, listQuestions, listReports, markAsked, removeReport, reportFindings, sentQuestions, settleReply, suggestedQuestions, updateQuestion,
  type FinancialReport, type ManagementReport, type Report, type Reports,
} from './reports.ts';
import { chosenFiles, FILE_LIMITS } from './files.ts';
import { errorCode } from './notices.ts';
import { answerQuestion, findQuestionFile, questionFileKey, questionFiles, removeQuestionFile, removeReplyFile } from './question-files.ts';
import {
  type AnswerProblem, addReportPage, ASKED, askedPage, financialPage, financialPreview, managementPage, managementPreview, moneyPage, QUESTIONS, questionsPage, reportHref, reportsHome,
} from './pages-reports.ts';
import { answersBoard } from './roles.ts';
import { listSales } from './property.ts';
import { addPacket, CHECK, docsOf, draftSummary, getPacket, PACKET_MAX, readPacket, removePacket, savePacket, summaryBlocks } from './packets.ts';
import { choosePagesPage, newPacketPage, packetHref, packetPage, type PageChoice } from './pages-packets.ts';

/** The most text a form may bring: a long packet, which grows by about half when a browser encodes it. */
export const TEXT_LIMIT = 600_000;

export interface PacketAi {
  ai?: BoardAi;
  log(data: Record<string, unknown>): void;
}

const REPORTS = '/desk/board/reports';
export const field = (form: FormData, k: string) => String(form.get(k) ?? '').replace(/\r\n?/g, '\n');

/** An https address, or a problem. Empty is fine. */
function readSource(form: FormData): { source: string | null; problem?: string } {
  const text = field(form, 'source').trim();
  if (!text) return { source: null };
  try {
    if (text.length <= 400 && new URL(text).protocol === 'https:') return { source: text };
  } catch {
    // Not an address at all.
  }
  return { source: null, problem: "The link to the original has to start with https://. Leave it empty if there isn't one." };
}

/** Names that stay in a text: the pack's list, the vendors on the board's projects and the companies in the last management report. */
export async function knownNames(db: Database, pack: Pack): Promise<string[]> {
  const vendors = (await listItems(db, 'project')).map((p) => p.fields.vendor || '');
  const listed = pack.board?.reports ? (await listReports(db)).management.pop()?.data.contracts.map((c) => c.vendor) || [] : [];
  return [...(pack.board?.reports?.known || []), ...vendors, ...listed].filter(Boolean);
}

async function addRoute(form: FormData | null, url: URL, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response> {
  const kind: ReportKind = url.searchParams.get('kind') === 'management' ? 'management' : 'financial';
  if (!form) return http.page(addReportPage(pack, ctx, kind), 200, true);
  const text = field(form, 'text');
  const { source, problem } = readSource(form);
  const again = (problems: string[]) => http.page(addReportPage(pack, ctx, kind, { text, source: field(form, 'source') }, problems), 422, true);
  if (problem) return again([problem]);
  const sorted = sortPages(splitPages(text), kind);
  if (!sorted.kept.length) {
    return again([sorted.left.some((l) => l.why === 'private')
      ? "Only pages with owners' or bank details were found, and those aren't kept."
      : kind === 'financial' ? 'No balance sheet or budget comparison was found.' : 'There is no text to read.']);
  }
  const save = field(form, 'step') === 'save';
  const reports = await listReports(db);
  if (kind === 'financial') {
    const { data, problems } = readFinancials(sorted.kept);
    if (!data) return again(problems);
    if (!save) return http.page(financialPreview(pack, ctx, data, sorted, source || '', reports.financials.find((r) => r.period === data.period)));
    return http.redirect(`${reportHref(await addReport(db, { kind, data }, source, ctx.staff, now))}?saved=1`);
  }
  const names = await knownNames(db, pack);
  const { data, problems, removed } = readManagement(sorted.kept, names);
  if (!data) return again(problems);
  if (!save) return http.page(managementPreview(pack, ctx, data, removed, names, sorted, source || '', reports.management.find((r) => r.as_of === data.date)));
  // What the person left in each item's box is what's kept.
  const items = data.items.flatMap((item, i) => {
    const typed = field(form, `item-${i}`).trim().slice(0, 4000);
    if (!typed) return [];
    const { held, ...rest } = item;
    return [{ ...rest, text: typed, ...(held && typed === HELD_TEXT ? { held } : {}) }];
  });
  if (!items.length) return again(['Every item was empty, so there was nothing to save.']);
  return http.redirect(`${reportHref(await addReport(db, { kind, data: { ...data, items } }, source, ctx.staff, now))}?saved=1`);
}

/** A report's page, with the ones before it for comparison. */
async function reportPage(db: Database, pack: Pack, ctx: BoardContext, reports: Reports, r: Report, notice: string): Promise<string> {
  const same = (x: Report) => x.kind === r.kind && (r.kind === 'financial' ? x.period === r.period : x.as_of === r.as_of);
  const versions = [...reports.earlier.filter(same), ...[...reports.financials, ...reports.management].filter(same)];
  const replaced = versions.find((x) => x.id > r.id);
  if (r.kind === 'financial') {
    const before = reports.financials.filter((x) => x.period < r.period).pop();
    const first = versions.filter((x): x is FinancialReport => x.id < r.id && x.kind === 'financial').pop();
    return financialPage(pack, ctx, r, before, first, replaced, notice);
  }
  const upTo: ManagementReport[] = [...reports.management.filter((x) => x.as_of < r.as_of), r];
  return managementPage(pack, ctx, r, upTo, has(ctx, 'board') ? await listItems(db, 'project') : [], replaced, notice);
}

const CHOOSE_AGAIN = 'Choose the files again too. Browsers let go of them when a form comes back with a problem.';

/** The recorded sales, for the check on their fees. Someone who can't open the money pages gets no question from them either. */
const salesFor = async (db: Database, pack: Pack, ctx: BoardContext) => (has(ctx, 'money') ? listSales(db, pack) : []);

async function questionsHome(db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, notice = '', problem?: AnswerProblem, status = 200): Promise<Response> {
  const found = allFindings(reportFindings(pack, await listReports(db), ctx.today, await salesFor(db, pack, ctx)));
  const questions = await listQuestions(db);
  const files = await questionFiles(db, questions.map((q) => q.id));
  return http.page(questionsPage(pack, ctx, await suggestedQuestions(db, found), questions, { files, uploads: Boolean(http.files), notice, problem }), status);
}

/** The manager's page of the questions the board sent. Of the files, it has only the ones the manager added. */
async function askedHome(db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, notice = '', problem?: AnswerProblem, status = 200): Promise<Response> {
  const questions = await sentQuestions(db);
  const files = (await questionFiles(db, questions.map((q) => q.id))).filter((f) => f.from_reply);
  return http.page(askedPage(pack, ctx, questions, { files, uploads: Boolean(http.files), notice, problem }), status);
}

/** The pages whose answers can bring files. */
export const takesAnswers = (path: string): boolean => path === QUESTIONS || path === ASKED;

/** The page after a form too big to read. What was typed is lost with it, so it says so. */
export function questionsTooBig(path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp): Promise<Response> {
  const text = `The files add up to more than ${FILE_LIMITS.totalBytes / 1_000_000} MB, so nothing was saved. Send fewer or smaller ones, and write the answer again.`;
  return (path === ASKED ? askedHome : questionsHome)(db, pack, ctx, http, '', { problems: [text] }, 413);
}

/** Saves an answer with its files, or takes one of the files away, from the board's page or the manager's. Null for any other form. */
async function answerForm(form: FormData, reply: boolean, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, ai: PacketAi, now: Date): Promise<Response | null> {
  const [here, home] = reply ? [ASKED, askedHome] : [QUESTIONS, questionsHome];
  const id = Number(field(form, 'id'));
  const about = reply ? 'reply' : 'question';
  if (field(form, 'form-action') === 'answer') {
    const text = field(form, 'answer');
    const files = http.files ? chosenFiles(form) : [];
    let problems: string[];
    try {
      problems = await answerQuestion(db, http.files, id, { text, files, waiting: form.has('waiting'), reply }, ctx.staff, now);
    } catch (err) {
      if (!files.length) throw err;
      ai.log({ event: 'files', step: 'save-failed', about, reason: errorCode(err) });
      return home(db, pack, ctx, http, '', { id, text, problems: ["The files couldn't be saved just now, so nothing was. Try again in a minute.", CHOOSE_AGAIN] }, 503);
    }
    if (files.length) ai.log({ event: 'files', step: problems.length ? 'refused' : 'saved', about, count: files.length });
    if (problems.length) return home(db, pack, ctx, http, '', { id, text, problems: files.length ? [...problems, CHOOSE_AGAIN] : problems }, 422);
    return http.redirect(`${here}?${reply ? 'sent' : 'saved'}=1`);
  }
  if (field(form, 'form-action') === 'remove-file') {
    try {
      if (http.files && !reply) await removeQuestionFile(db, http.files, id, field(form, 'file'), ctx.staff, now);
      else if (http.files && !(await removeReplyFile(db, http.files, id, field(form, 'file'), ctx.staff, now))) {
        return home(db, pack, ctx, http, '', { problems: ["The board isn't waiting for an answer to that one any more, so the file stays."] }, 422);
      }
    } catch (err) {
      ai.log({ event: 'files', step: 'remove-failed', about, reason: errorCode(err) });
      return home(db, pack, ctx, http, '', { problems: ["The file couldn't be removed just now. Try again in a minute."] }, 503);
    }
    return http.redirect(`${here}?saved=1`);
  }
  return null;
}

async function askedRoute(form: FormData | null, url: URL, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, ai: PacketAi, now: Date): Promise<Response> {
  // Anyone else can only look at the manager's page. The board writes answers down on its own.
  if (!ctx.user || !answersBoard(ctx.user)) return form ? http.refused(403, 'Only the manager answers here. The board writes answers down on its own page of questions.') : askedHome(db, pack, { ...ctx, canAct: false }, http);
  if (!form) return askedHome(db, pack, ctx, http, url.searchParams.has('sent') ? 'Sent to the board. Thank you.' : url.searchParams.has('saved') ? 'Saved.' : '');
  return (await answerForm(form, true, db, pack, ctx, http, ai, now)) || http.refused(400, 'That form could not be read.');
}

async function questionsRoute(form: FormData | null, url: URL, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, ai: PacketAi, now: Date): Promise<Response> {
  const here = QUESTIONS;
  if (!form) return questionsHome(db, pack, ctx, http, url.searchParams.has('saved') ? 'Saved.' : url.searchParams.has('asked') ? 'Marked as sent today.' : '');
  const id = Number(field(form, 'id'));
  switch (field(form, 'form-action')) {
    case 'decide': {
      // Only questions the checks raise now can be decided, so a made-up key is ignored.
      const now0 = await suggestedQuestions(db, allFindings(reportFindings(pack, await listReports(db), ctx.today, await salesFor(db, pack, ctx))));
      const chosen = now0.flatMap((f) => {
        const i = [...Array(100).keys()].find((n) => field(form, `key-${n}`) === f.key);
        return i === undefined ? [] : [{ key: f.key, text: field(form, `text-${i}`).trim() || f.question!, keep: form.has(`keep-${i}`) }];
      });
      await decideQuestions(db, chosen, ctx.staff, now);
      return http.redirect(`${here}?saved=1`);
    }
    case 'asked': {
      const ids = form.getAll('ids').map(Number).filter(Number.isInteger);
      if (!ids.length) return questionsHome(db, pack, ctx, http, '', { problems: ['Nothing was marked. Tick the ones you sent, then press "I sent these".'] }, 400);
      await markAsked(db, ids, ctx.today, ctx.staff, now);
      return http.redirect(`${here}?asked=1`);
    }
    case 'own':
      await addQuestion(db, field(form, 'text'), ctx.staff, now);
      return http.redirect(`${here}?saved=1`);
    case 'settle':
    case 'more':
      await settleReply(db, id, field(form, 'form-action') === 'settle', ctx.staff, now);
      return http.redirect(`${here}?saved=1`);
    case 'text':
      await updateQuestion(db, id, { text: field(form, 'text') }, ctx.staff, now);
      return http.redirect(`${here}?saved=1`);
    case 'drop':
    case 'keep':
      await updateQuestion(db, id, { status: field(form, 'form-action') === 'keep' ? 'kept' : 'dropped' }, ctx.staff, now);
      return http.redirect(`${here}?saved=1`);
  }
  return (await answerForm(form, false, db, pack, ctx, http, ai, now)) || http.refused(400, 'That form could not be read.');
}

async function newPacket(form: FormData | null, url: URL, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, ai: PacketAi, now: Date): Promise<Response> {
  const meeting = await getItem(db, 'date', (url.searchParams.get('meeting') || '').slice(0, 60));
  if (!meeting || !meeting.on_date || !isMeeting(pack, meeting)) return http.notFound();
  const byHand = url.searchParams.get('by') === 'hand';
  if (!form) return http.page(newPacketPage(pack, ctx, meeting, Boolean(ai.ai), byHand), 200, true);
  const { source, problem } = readSource(form);
  const step = field(form, 'step');
  const values = { text: field(form, 'text'), summary: field(form, 'summary'), source: field(form, 'source') };
  const again = (problems: string[], hand = byHand) => http.page(newPacketPage(pack, ctx, meeting, Boolean(ai.ai), hand, values, problems), 422, true);
  if (step === 'hand') {
    if (problem) return again([problem], true);
    if (!summaryBlocks(values.summary).some((b) => b.lines.length)) return again(['Write at least one point.'], true);
    const id = await addPacket(db, { meetingId: meeting.id, summary: values.summary.trim(), docs: [], source, by: 'person' }, ctx.staff, now);
    return http.redirect(packetHref(id));
  }
  if (!ai.ai) return http.refused(503, "The AI isn't turned on for this site.");
  if (step === 'draft') {
    const pages: PageChoice[] = [];
    for (let i = 0; form.has(`page-${i}`) && i < 500; i++) {
      const doc = field(form, `doc-${i}`).trim().slice(0, 120);
      pages.push({ page: Number(field(form, `page-${i}`)) || i + 1, ...(doc ? { doc } : {}), text: field(form, `text-${i}`), removed: 0, use: form.has(`use-${i}`) });
    }
    const chosen = pages.filter((p) => p.use && p.text.trim());
    const size = chosen.reduce((n, p) => n + p.text.length, 0);
    const back = async (text: string, status = 422) => http.page(choosePagesPage(pack, ctx, meeting, pages, [], [], await knownNames(db, pack), source || '', whoReads(ai.ai), [text]), status);
    if (!chosen.length) return back('Tick at least one page.');
    if (size > PACKET_MAX) return back(`That's more than the AI can read at once, by about ${Math.ceil(((size - PACKET_MAX) / size) * chosen.length)} pages. Untick the ones that matter least.`);
    const started = Date.now();
    const { text: summary, ...by } = await draftSummary(ai.ai, chosen);
    ai.log({ event: 'packet', step: summary ? 'drafted' : 'failed', pages: chosen.length, characters: size, ...draftFacts(by), ms: Date.now() - started });
    if (!summary) return back("The AI didn't answer this time. Try again in a minute, or write the summary yourself from the meeting's page.", 502);
    const id = await addPacket(db, { meetingId: meeting.id, summary, docs: docsOf(chosen), source, by: 'ai', model: by.model }, ctx.staff, now);
    return http.redirect(`${packetHref(id)}${by.turnedAway ? '?usual=1' : ''}`);
  }
  if (problem) return again([problem]);
  const names = await knownNames(db, pack);
  const read = readPacket(splitPages(values.text), names);
  if (!read.pages.length) {
    return again([read.left.some((l) => l.why === 'private')
      ? "Only pages with owners' or bank details were found, and those aren't used."
      : read.figures.length ? 'Only pages of figures were found. Add those under Reports.' : 'There is no text to read.']);
  }
  return http.page(choosePagesPage(pack, ctx, meeting, read.pages.map((p) => ({ ...p, use: !p.report })), read.figures, read.left, names, source || '', whoReads(ai.ai)));
}

async function onePacket(form: FormData | null, url: URL, id: number, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response> {
  const packet = await getPacket(db, id);
  if (!packet) return http.notFound();
  const meeting = await getItem(db, 'date', packet.meeting_id);
  const back = meeting?.on_date ? meetingHref(meeting) : meetingsHome(ctx)[0];
  if (!form) return http.page(packetPage(pack, ctx, meeting?.on_date ? meeting : null, packet, [], undefined, url.searchParams.has('saved') ? 'Saved as a draft.' : url.searchParams.has('usual') ? USUAL_WROTE : ''));
  const action = field(form, 'form-action');
  if (action === 'remove') {
    await removePacket(db, id, ctx.staff, now);
    return http.redirect(back);
  }
  if (action !== 'save' && action !== 'check') return http.refused(400, 'That form could not be read.');
  const summary = field(form, 'summary').trim();
  const again = (text: string, status: number) => http.page(packetPage(pack, ctx, meeting?.on_date ? meeting : null, packet, [text], summary), status);
  if (!summaryBlocks(summary).some((b) => b.lines.length)) return again('Write at least one point.', 422);
  const notes = summary.match(CHECK)?.length || 0;
  if (action === 'check' && notes) return again(`${notes} line${notes === 1 ? ' still has' : 's still have'} a [check: …] note. Look ${notes === 1 ? 'it' : 'each'} up in the packet, fix the line if it's wrong, and take the note out.`, 422);
  if (!(await savePacket(db, id, summary, action === 'check', Number(field(form, 'seen')), ctx.staff, now))) {
    return again('Someone else saved this summary while you were working. Your wording is still in the box below: compare it with theirs above, then save again.', 409);
  }
  return http.redirect(action === 'check' ? `${back}#h-packet` : `${packetHref(id)}?saved=1`);
}

/** Answers a report, question or packet address. Null when the path isn't one. */
export async function reportRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, ai: PacketAi, now: Date): Promise<Response | null> {
  if (path === '/desk/board/packets/new') return newPacket(form, url, db, pack, ctx, http, ai, now);
  const packet = /^\/desk\/board\/packets\/(\d{1,9})$/.exec(path);
  if (packet) return onePacket(form, url, Number(packet[1]), db, pack, ctx, http, now);

  if (!pack.board?.reports || (path !== REPORTS && !path.startsWith(`${REPORTS}/`))) return null;
  if (path === `${REPORTS}/add`) return addRoute(form, url, db, pack, ctx, http, now);
  if (path === QUESTIONS) return questionsRoute(form, url, db, pack, ctx, http, ai, now);
  if (path === ASKED) return askedRoute(form, url, db, pack, ctx, http, ai, now);
  const file = /^\/desk\/board\/reports\/(questions|asked)\/(\d{1,9})\/f\/([^/]+)$/.exec(path);
  if (file) {
    const found = form ? null : await findQuestionFile(db, Number(file[2]), file[3]);
    // The manager's page opens only what the manager sent.
    const row = file[1] === 'questions' || found?.from_reply ? found : null;
    return row ? http.sendFile(questionFileKey(row.question_id, row.id), row, row.name) : http.refused(404, 'File not found.');
  }
  const one = /^\/desk\/board\/reports\/(\d{1,9})$/.exec(path);
  if (one) {
    const reports = await listReports(db);
    const r = [...reports.financials, ...reports.management, ...reports.earlier].find((x) => x.id === Number(one[1]));
    if (!r) return http.notFound();
    if (form) {
      if (field(form, 'form-action') !== 'remove') return http.refused(400, 'That form could not be read.');
      // The board checks each month against the ones before, so only the board takes one away.
      if (!has(ctx, 'board', 'change')) return http.refused(403, 'Only someone who can change the board room can take a report off the list.');
      await removeReport(db, r.id, ctx.staff, now);
      return http.redirect(`${REPORTS}?removed=1`);
    }
    return http.page(await reportPage(db, pack, ctx, reports, r, url.searchParams.has('saved') ? 'Saved.' : ''));
  }
  if (path !== REPORTS && path !== `${REPORTS}/money`) return http.notFound();
  if (form) return http.refused(405, 'Nothing to send here.');
  const reports = await listReports(db);
  if (path === `${REPORTS}/money`) return http.page(moneyPage(pack, ctx, reports));
  const found = reportFindings(pack, reports, ctx.today, await salesFor(db, pack, ctx));
  const counts = !has(ctx, 'contracts') ? { suggested: 0, kept: 0 } : { suggested: (await suggestedQuestions(db, allFindings(found))).length, kept: (await listQuestions(db)).filter((q) => q.status === 'kept').length };
  return http.page(reportsHome(pack, ctx, reports, found, counts, url.searchParams.has('removed') ? 'Taken off the list.' : ''));
}

/** The text a suggested project update starts from: what's there now, and what a report said about it. */
export async function suggestedNext(db: Database, ref: string, current: string): Promise<{ next: string; from: string } | null> {
  const m = /^(\d{1,9})\.(\d{1,3})$/.exec(ref);
  if (!m) return null;
  const r = (await listReports(db)).management.find((x) => x.id === Number(m[1]));
  const item = r?.data.items[Number(m[2])];
  if (!r || !item || item.held) return null;
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${r.as_of}T00:00:00Z`));
  const said = `${day} management report: ${item.text}`;
  return { next: (current.includes(said) ? current : [current, said].filter(Boolean).join('\n')).slice(0, 4000), from: day };
}
