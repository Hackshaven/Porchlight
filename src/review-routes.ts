// The addresses of the architectural review screen: /desk/reviews. index.ts has checked the staff
// sign-in and that this person's role opens reviews before any of this runs.

import { sharedOnly, type DeskUser } from './roles.ts';
import type { AiBinding } from './ask.ts';
import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { dayOf, isDay, today } from './clocks.ts';
import { toCsv } from './csv.ts';
import { filesFor } from './files.ts';
import { gapIn } from './gaps.ts';
import { noticeUpdate, requesterAddress, type Notices } from './notices.ts';
import { applyStaffAction, clocksFor, eventsFor, findById, timeZoneOf } from './requests.ts';
import { firstRead, NOT_FOR_AI } from './review-ai.ts';
import {
  BEFORE_LETTER, changedChecks, changeOptions, checksOf, decisionsOf, decisionTable, draftLetter, earlierDecision, factsOf, itemsFor, lastFromSender, limitsFor, noteEmailed, othersAt, pastDecisions, readDecision, readyForClock, removeEarlier, reopenDecision,
  REVIEW_MAX, reviewOf, reviewQueue, saveChecks, saveDecision, saveEarlier, saveFirstRead, saveLetter, saveView, searchDecisions, sendLetter, setFacts, setFinished, viewsOf, VIEWS, type ReviewRow, type View,
} from './reviews.ts';
import { DECISIONS, decisionsPage, DONE, earlierPage, letterPage, reviewHref, reviewPage, REVIEWS, reviewsPage, type DoneKey, type FirstReadView, type ReviewView, type StepId } from './pages-reviews.ts';

export interface ReviewHttp {
  page(body: string, status?: number): Response;
  redirect(location: string): Response;
  refused(status: number, text: string): Response;
  readForm(request: Request): Promise<FormData | null>;
  notFound(): Response;
  download(body: string, filename: string, type: string): Response;
}

export interface ReviewTools {
  ai?: AiBinding;
  model?: string;
  notices: Notices | null;
  /** Work that may finish after the page is sent. */
  later(work: Promise<unknown>): Promise<void>;
  log(data: Record<string, unknown>): void;
}

export const isReviewPath = (path: string) => path === REVIEWS || path === `${DECISIONS}.csv` || path.startsWith(`${REVIEWS}/`);

const STALE = 'Someone else changed this while you had it open, so nothing was saved or sent. The page now shows the latest. Check it, then try again.';
const EARLIER_NOTICES: Record<string, string> = { saved: 'Saved.', removed: 'Taken off the list.' };

export async function reviewRoutes(request: Request, url: URL, path: string, db: Database, pack: Pack, user: DeskUser, http: ReviewHttp, tools: ReviewTools, now = new Date()): Promise<Response> {
  const isPost = request.method === 'POST';
  const day = today(timeZoneOf(pack), now);
  // Someone whose role leaves out requests sent to only the board gets nothing about them here either.
  const shared = sharedOnly(user);
  if (path === REVIEWS) return isPost ? http.refused(405, 'Nothing to send here.') : http.page(reviewsPage(pack, user.who, await reviewQueue(db, shared)));

  if (path === DECISIONS || path === `${DECISIONS}.csv`) {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const all = await pastDecisions(db, shared);
    if (path !== DECISIONS) return http.download(toCsv(decisionTable(all)), `architectural-decisions-${day}.csv`, 'text/csv; charset=utf-8');
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    const change = (url.searchParams.get('change') || '').slice(0, 120);
    return http.page(decisionsPage(pack, user.who, user.canAct, all, searchDecisions(all, q, change), q, change, EARLIER_NOTICES[url.searchParams.get('done') || '']));
  }

  if (path.startsWith(`${DECISIONS}/`)) {
    const key = path.slice(DECISIONS.length + 1);
    const decision = /^[1-9]\d{0,9}$/.test(key) ? await earlierDecision(db, Number(key)) : null;
    if (!decision && key !== 'new') return http.notFound();
    if (!isPost) return http.page(earlierPage(pack, user.who, user.canAct, decision, null, [], EARLIER_NOTICES[url.searchParams.get('done') || '']));
    const form = await http.readForm(request);
    if (!form) return http.refused(400, 'That form could not be read.');
    if (decision && form.get('action') === 'remove') {
      await removeEarlier(db, decision.id, user.who, now);
      return http.redirect(`${DECISIONS}?done=removed`);
    }
    const { values, row, problems } = readDecision(form, changeOptions(pack), day);
    const seen = Number(form.get('seen'));
    if (!row) return http.page(earlierPage(pack, user.who, user.canAct, decision, values, problems, '', seen), 422);
    const id = await saveEarlier(db, row, decision ? { id: decision.id, seen } : null, user.who, now);
    if (id === null) return http.page(earlierPage(pack, user.who, user.canAct, await earlierDecision(db, Number(key)), values, [STALE]), 409);
    return http.redirect(`${DECISIONS}/${id}?done=saved`);
  }

  const m = /^\/desk\/reviews\/([A-Z]-\d{4,})(\/letter)?$/.exec(path);
  const req = m ? await findById(db, m[1], shared) : null;
  if (!req || req.kind !== 'architectural') return http.notFound();
  const { id } = req;
  if (m![2]) {
    const [decision] = await decisionsOf(db, id);
    return isPost || !decision?.sent_at || decision.replaced_at || (shared && !(await findById(db, id, true))) ? http.notFound() : http.page(letterPage(pack, req, decision));
  }

  const show = async (more: Pick<ReviewView, 'done' | 'problems' | 'typed' | 'seen'> = {}, status = 200) => {
    const fresh = await findById(db, id, shared);
    if (!fresh) return http.notFound();
    const review = await reviewOf(db, id);
    const events = await eventsFor(db, id, false);
    const decisions = await decisionsOf(db, id);
    const to = tools.notices?.requester ? await requesterAddress(db, fresh) : null;
    const page = reviewPage(pack, {
      staff: user.who, canAct: user.canAct, req: fresh, events, clocks: await clocksFor(db, id), files: await filesFor(db, id), facts: factsOf(pack, fresh, review), review,
      checks: await checksOf(db, id), views: await viewsOf(db, id), decisions, past: await pastDecisions(db, shared), others: await othersAt(db, fresh, shared), lastPiece: lastFromSender(pack, fresh, events),
      mail: to ? { to } : { none: tools.notices?.requester ? 'no-address' : 'off' }, read: readOf(review), ai: Boolean(tools.ai), ...more,
    });
    // Asked last: the board may have kept the request to itself meanwhile.
    return shared && !(await findById(db, id, true)) ? http.notFound() : http.page(page, status);
  };
  if (!isPost) {
    const done = url.searchParams.get('done') || '';
    return show(Object.hasOwn(DONE, done) ? { done: done as DoneKey } : {});
  }

  const form = await http.readForm(request);
  if (!form) return http.refused(400, 'That form could not be read.');
  // A form can take a while to arrive, and the board may have kept the request to itself since.
  if (shared && !(await findById(db, id, true))) return http.notFound();
  const action = String(form.get('action') || '');
  const text = (k: string) => String(form.get(k) ?? '').replace(/\r\n?/g, '\n').trim();
  const seen = Number(form.get('seen'));
  const saved = (done: DoneKey) => http.redirect(`${reviewHref(id)}?done=${done}#${DONE[done][0]}`);
  /** The page again, with what's wrong. A form sent back to be corrected (422) is still about the decision this person saw, so a newer one stays safe from it. */
  const wrong = (at: StepId, list: string[], typed: ReviewView['typed'] = {}, status = 422) => show({ problems: { at, list }, typed, ...(status === 422 && form.has('seen') ? { seen } : {}) }, status);

  /** The letter went out, or the request closed, after this person opened the page. What they typed is shown again to copy. */
  const late = (words = '') => wrong('letter', [BEFORE_LETTER.otherwise], words ? { lost: words } : {}, 409);

  if (action === 'finish') {
    const on = text('day');
    if (on && (!isDay(on) || on > day)) return wrong('letter', ["Give the day the work was finished. It can't be in the future."]);
    return (await setFinished(db, id, on || null, seen, user.who, now, shared)) ? saved('finished') : wrong('letter', [STALE], {}, 409);
  }
  if (req.status === 'closed') return wrong('about', ['This request is closed, so nothing was saved. Open it again on its request page first.'], {}, 409);
  const facts = factsOf(pack, req, await reviewOf(db, id));
  const [standing] = (await decisionsOf(db, id)).filter((d) => !d.replaced_at);
  if (action === 'reopen') {
    const why = text('why').slice(0, REVIEW_MAX.why);
    if (!why) return wrong('decision', ['Say why, for whoever reads this later.']);
    if (!(await reopenDecision(db, id, why, seen, user.who, now, shared))) return wrong('decision', [STALE], {}, 409);
    if (req.status !== 'reviewing' && tools.notices?.requester) await tools.later(noticeUpdate(db, tools.notices, id, { kind: 'status', status: 'reviewing' }));
    return saved('reopened');
  }
  // What was checked and said before a letter went out is part of the record of that decision.
  if (standing?.sent_at) return wrong('letter', ['The letter has gone out, so nothing was changed. To change the decision, take the request up again under "The decision".'], {}, 409);

  switch (action) {
    case 'facts': {
      const picked = form.getAll('changes');
      const type = text('home_type');
      if (type && !pack.community.homeTypes.some((t) => t.id === type)) return wrong('about', ['Pick a kind of home from the list.']);
      return (await setFacts(db, id, changeOptions(pack).filter((o) => picked.includes(o)), type || null, user.who, now, shared)) ? saved('facts') : late();
    }
    case 'checks': {
      const which = form.get('list') === 'complete' ? 'complete' : 'rules';
      const { checks, problems, lines } = changedChecks(form, itemsFor(pack.reviews![which], facts));
      // The good lines are saved either way, so one slip doesn't lose the rest.
      if (!(await saveChecks(db, id, checks, user.who, now, shared))) return late(checks.map((c) => c.note).filter(Boolean).join('\n'));
      return problems.length ? wrong(which, problems, { lines }) : saved(which);
    }
    case 'ask': {
      const words = text('text');
      const problem = await applyStaffAction(db, pack, id, user.who, { action: 'reply', text: words, status: 'waiting' }, now, shared, BEFORE_LETTER);
      if (problem === BEFORE_LETTER.otherwise) return late(words);
      if (problem) return wrong('complete', [problem], { text: words });
      if (tools.notices?.requester) await tools.later(noticeUpdate(db, tools.notices, id, { kind: 'reply', text: words }));
      return saved('asked');
    }
    case 'complete': {
      const on = text('on');
      const { missing, only } = await readyForClock(db, pack, req);
      if (missing.length) return wrong('complete', [`${missing.length === 1 ? 'One line is' : `${missing.length} lines are`} marked missing. Ask for ${missing.length === 1 ? 'it' : 'them'}, or change the line if it doesn't apply.`], { on });
      const problem = await applyStaffAction(db, pack, id, user.who, { action: 'start-clock', on }, now, shared, only);
      if (problem === only.otherwise) return wrong('complete', [problem], { on }, 409);
      if (problem) return wrong('complete', [problem], { on });
      if (tools.notices?.requester) await tools.later(noticeUpdate(db, tools.notices, id, { kind: 'clock' }));
      return saved('clock');
    }
    case 'read': {
      if (!tools.ai) return wrong('rules', ["The AI isn't turned on for this site."], {}, 503);
      if (req.board_only) return wrong('rules', [NOT_FOR_AI]);
      const items = [...itemsFor(pack.reviews!.rules, facts), ...itemsFor(pack.reviews!.complete, facts)];
      const later = (await eventsFor(db, id, false)).filter((ev) => ev.actor === 'requester' && ev.kind === 'message').map((ev) => ev.detail || '');
      const read = await firstRead({ db, ai: tools.ai, model: tools.model, pack }, { req, facts, later, items, limits: limitsFor(pack, facts.changes) });
      // Counts only: never the request or what came back.
      tools.log({ event: 'review-read', status: read.status, sources: read.sources.length, neurons: Math.round(read.neurons * 10) / 10 });
      if (read.status === 'board-only') return wrong('rules', [NOT_FOR_AI]);
      if (read.status === 'no-rules') return wrong('rules', ['No rules were found for it to read. Say what kind of change it is, or check that the documents are loaded.']);
      if (read.status === 'unavailable') return wrong('rules', ["The AI didn't answer. Try again in a minute, or go on without it."], {}, 503);
      return (await saveFirstRead(db, id, read, user.who, now, shared)) ? saved('read') : late();
    }
    case 'view': {
      const view = text('view');
      const comment = text('comment');
      if (!Object.hasOwn(VIEWS, view)) return wrong('views', ['Pick what you think.'], { view, comment });
      if (comment.length > REVIEW_MAX.comment) return wrong('views', [`Keep it under ${REVIEW_MAX.comment.toLocaleString('en-US')} characters.`], { view, comment });
      return (await saveView(db, id, user.who, view as View, comment || null, now, shared)) ? saved('view') : late(comment);
    }
    case 'decision': {
      const { values, row, problems } = readDecision(form, [], day, dayOf(timeZoneOf(pack), req.created_at));
      const typed = { decision: { ...values, changes: facts.changes } };
      if (!row) return wrong('decision', problems, typed);
      if (!(await saveDecision(db, id, { ...row, source: null, changes: facts.changes }, seen, user.who, now, shared))) return wrong('decision', [STALE], typed, 409);
      return saved('decision');
    }
    case 'rewrite':
      return (await saveLetter(db, id, null, seen, user.who, now, shared)) ? saved('letter') : wrong('letter', [STALE], {}, 409);
    case 'send': {
      const words = text('text');
      if (!standing) return wrong('letter', ['Record the decision first.'], {}, 409);
      if (!words) return wrong('letter', ['The letter is empty.'], { text: draftLetter(pack, req, standing, day) });
      if (words.length > REVIEW_MAX.letter) return wrong('letter', [`Keep the letter under ${REVIEW_MAX.letter.toLocaleString('en-US')} characters.`], { text: words });
      if (form.get('step') === 'save') return (await saveLetter(db, id, words, seen, user.who, now, shared)) ? saved('letter') : wrong('letter', [STALE], { lost: words }, 409);
      const gap = gapIn(words);
      if (gap) return wrong('letter', [`The letter still has ${gap} in it. Fill that in or take it out, then send it.`], { text: words });
      const told = await sendLetter(db, pack, id, words, seen, user.who, now, shared);
      if (told === null) return wrong('letter', [STALE], { lost: words }, 409);
      // Waited for, so the page can say whether the owner has it by email or needs it on paper.
      const emailed = tools.notices?.requester ? await noticeUpdate(db, tools.notices, id, { kind: 'decision', text: words }) : null;
      if (emailed !== null) await noteEmailed(db, told, emailed);
      return saved('sent');
    }
    default:
      return wrong('about', ['Unknown action.']);
  }
}

function readOf(review: ReviewRow | null): FirstReadView | null {
  if (!review?.ai_text) return null;
  let sources: FirstReadView['sources'] = [];
  try {
    sources = JSON.parse(review.ai_sources || '[]');
  } catch {
    // Shown without its sources.
  }
  return { text: review.ai_text, sources, model: review.ai_model || '', at: review.ai_at || '', by: review.ai_by || '' };
}
