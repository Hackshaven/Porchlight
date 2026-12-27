// The staff desk's front page, worked out from the records: what waits for the person who signed in, by
// what their role opens. The page itself is in src/pages-desk-home.ts, and docs/accounts.md describes it.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { lastVisits } from './agents.ts';
import { answersWaiting } from './answers.ts';
import { boardSummary, byUrgency, isFor, type BoardSummary, type Need } from './board.ts';
import { dueDate, showDate } from './clocks.ts';
import { unlinkedPeople } from './homes.ts';
import { addressOf, holdersOf, isMailAdmin, mailWaiting } from './mail.ts';
import { casesWaiting } from './neighbors.ts';
import { officeHref } from './pages-accounts.ts';
import { listSales, salesNeed } from './property.ts';
import { listForDesk, type DeskRow } from './requests.ts';
import { reviewHref } from './pages-reviews.ts';
import { sentQuestions, waitsOnManager, type SentQuestion } from './reports.ts';
import { reviewQueue, stageOf, STAGES, type QueueRow, type Stage } from './reviews.ts';
import { answersBoard, opens, sharedOnly, type DeskUser } from './roles.ts';

export interface DeskHome extends BoardSummary {
  /** Open requests, soonest deadline first, or null for someone who can't open them. */
  requests: DeskRow[] | null;
  /** What the board has asked and still waits to hear, longest waiting first. Only for someone who can answer: the board has its own list. */
  questions: SentQuestion[];
  /** Whether to say that they can connect their own AI agent: they open the board room, and none of theirs has been here. */
  connect: boolean;
}

/** The steps of a review that wait on the reviewers, not on the owner. */
const OUR_TURN: Stage[] = ['check', 'decide', 'record', 'letter'];

/** One card for the applications to work on. `carded` are the ones whose deadline a card already has. */
function reviewNeed(rows: QueueRow[], carded: Set<string>, day: string): Need | null {
  const ours = rows.map((r) => ({ r, stage: stageOf(r) })).filter(({ r, stage }) => OUR_TURN.includes(stage) && !carded.has(r.id));
  if (!ours.length) return null;
  const due = ours.map(({ r }) => r.due_on).filter((d): d is string => Boolean(d)).sort()[0];
  const [{ r, stage }] = ours;
  const one = ours.length === 1;
  return {
    tone: !due || due > dueDate(day, 14, 'calendar') ? 'info' : due < day ? 'late' : 'soon',
    label: due ? `${due < day ? 'Was due' : 'Decide by'} ${showDate(due)}` : one ? 'Architectural review' : 'Architectural reviews',
    title: one ? r.title : `${ours.length} applications to review`,
    text: one ? `${r.id}. ${STAGES[stage]}.` : `${ours.slice(0, 4).map((o) => `${o.r.id}: ${STAGES[o.stage].charAt(0).toLowerCase()}${STAGES[o.stage].slice(1)}`).join('. ')}.${ours.length > 4 ? ` ${ours.length - 4} more.` : ''}`,
    href: one ? reviewHref(r.id) : '/desk/reviews',
    action: one ? 'Open the review' : 'Open the reviews',
    when: due || day,
  };
}

const listOf = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0]);

/** What waits on the desk outside the board room and the requests. Nothing here has a deadline, so it comes after what's due this week. */
async function deskNeeds(db: Database, pack: Pack, day: string, user: DeskUser): Promise<Need[]> {
  const needs: Need[] = [];
  const when = dueDate(day, 7, 'calendar');
  if (opens(user, 'answers')) {
    const { notes, due } = await answersWaiting(db, day);
    const waiting = [notes && `${notes} note${notes === 1 ? '' : 's'} from readers`, due && `${due} answer${due === 1 ? '' : 's'} due for a check`].filter(Boolean);
    if (waiting.length) {
      needs.push({
        tone: 'info',
        label: 'Questions and answers',
        title: waiting.join(' and '),
        text: notes ? 'Readers can suggest a question, or say what is missing from an answer.' : 'Details can change. Someone chose this day to look again.',
        href: notes ? '/desk/answers#notes' : '/desk/answers?show=due#h-all',
        action: 'Open the answers',
        when,
      });
    }
  }
  if (pack.community.signIn && opens(user, 'people')) {
    const n = await unlinkedPeople(db);
    if (n) {
      needs.push({
        tone: 'info',
        label: 'People',
        title: `${n} ${n === 1 ? "person who signed in isn't" : "people who signed in aren't"} linked to a home`,
        text: 'Until someone links them, they see only their own requests.',
        href: '/desk/people',
        action: 'Open the list',
        when,
      });
    }
  }
  if (pack.community.neighbors && opens(user, 'neighbors')) {
    const n = await casesWaiting(db);
    if (n) {
      needs.push({
        tone: 'info',
        label: 'Neighbor cards',
        title: `Neighbors reported ${n} ${n === 1 ? 'thing' : 'things'}`,
        text: `${n === 1 ? "It's" : "They're"} hidden until someone has looked.`,
        href: '/desk/neighbors',
        action: 'Open Cards to check',
        when,
      });
    }
  }
  const mail = pack.community.mail;
  if (mail) {
    const n = await mailWaiting(db, user);
    if (n) {
      needs.push({
        tone: 'info',
        label: 'Mail',
        title: `${n} email${n === 1 ? ' waits' : 's wait'} for an answer`,
        text: `Sent to ${listOf(user.offices!.map((o) => addressOf(mail, o)))}. Answer from your own mailbox or here.`,
        href: '/desk/mail',
        action: 'Open Mail',
        when,
      });
    }
    if (isMailAdmin(user)) {
      const held = new Set((await holdersOf(db)).map((h) => h.office));
      const free = mail.offices.filter((o) => !held.has(o.id));
      if (free.length) {
        needs.push({
          tone: 'info',
          label: 'Shared addresses',
          title: `Nobody has ${free.length === 1 ? addressOf(mail, free[0].id) : free.length === mail.offices.length ? "the board's addresses" : `${free.length} of the board's addresses`}`,
          text: free.length === 1 ? 'Its email is kept, but it goes to nobody who can answer.' : `Email to ${listOf(free.map((o) => addressOf(mail, o.id)))} is kept, but it goes to nobody who can answer.`,
          href: free.length === 1 ? officeHref(free[0].id) : '/desk/accounts#h-mail',
          action: 'Give it to someone',
          when,
        });
      }
    }
  }
  if (pack.property?.sales && opens(user, 'money')) {
    const sales = salesNeed(await listSales(db, pack), day, when);
    if (sales) needs.push(sales);
  }
  return needs;
}

/** `agents` is whether this site takes people's own AI agents, and this person hasn't put the card about it away. */
export async function deskHomeFor(db: Database, pack: Pack, day: string, user: DeskUser, agents = false): Promise<DeskHome> {
  const shared = sharedOnly(user);
  const board = await boardSummary(db, pack, day, user);
  const carded = new Set(board.needs.flatMap((n) => n.requests || []));
  const review = pack.reviews && opens(user, 'reviews') ? reviewNeed(await reviewQueue(db, shared), carded, day) : null;
  const more = [...(review ? [review] : []), ...(await deskNeeds(db, pack, day, user))].filter((n) => isFor(user, n));
  // Without a board room its pages aren't there, even when its records still are.
  const there = (n: Need) => Boolean(pack.board) || !n.href.startsWith('/desk/board');
  return {
    ...board,
    meeting: pack.board ? board.meeting : null,
    needs: [...board.needs, ...more].filter(there).sort(byUrgency),
    requests: opens(user, 'requests') ? await listForDesk(db, 'open', shared) : null,
    questions: pack.board?.reports && answersBoard(user) ? (await sentQuestions(db)).filter(waitsOnManager) : [],
    // A service that checks the site signs in without an email, and has no agent of its own.
    connect: agents && opens(user, 'board') && user.who.includes('@') && !(await lastVisits(db, day, user.who)).size,
  };
}
