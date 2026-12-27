// The staff menu: every page of the staff desk that a person's role opens, in one list. The board room's
// pages are in it by name, so there's no second menu to find once someone is there.

import { countItems } from './intake.ts';
import { openFeedbackCount } from './board.ts';
import { mailWaiting } from './mail.ts';
import { casesWaiting } from './neighbors.ts';
import { mayOpenDesk, opens, type DeskUser } from './roles.ts';
import type { MenuGroup } from './render.ts';
import type { Database } from './db.ts';
import type { Pack } from './types.ts';

/** What the menu says beside a page, and whether people's own AI agents can read the board room. */
export interface MenuFacts {
  inbox?: number;
  feedback?: number;
  /** What neighbors reported and nobody has looked at. */
  reported?: number;
  /** Emails nobody has answered yet, at the addresses this person holds. */
  mail?: number;
  agents?: boolean;
}

export async function menuFacts(db: Database | undefined, pack: Pack, user: DeskUser, agents: boolean): Promise<MenuFacts> {
  const [reported, mail] = await Promise.all([db && pack.community.neighbors && opens(user, 'neighbors') ? casesWaiting(db) : 0, db && pack.community.mail ? mailWaiting(db, user) : 0]);
  if (!db || !pack.board || !opens(user, 'board')) return { reported, mail, agents };
  const [inbox, feedback] = await Promise.all([opens(user, 'board', 'change') ? countItems(db, user.who) : 0, openFeedbackCount(db)]);
  return { inbox, feedback, reported, mail, agents };
}

/** An address, its name, whether this site has it, and what waits there as a number and a word. */
type Page = [href: string, name: string, on?: unknown, count?: number, waiting?: string];

const groups = (pack: Pack, user: DeskUser, facts: MenuFacts): Array<[name: string, pages: Page[]]> => [
  ['Owners', [
    ['/desk/requests', 'Requests', true],
    ['/desk/reviews', 'Reviews', pack.reviews],
    ['/desk/people', 'People', pack.community.signIn],
    ['/desk/mail', 'Mail', pack.community.mail, facts.mail, 'waiting'],
  ]],
  ['Board room', [
    ['/desk/board/projects', 'Projects', pack.board],
    ['/desk/board/calendar', 'Calendar', pack.board],
    // The calendar lists the meetings too, so only someone without it needs them by themselves.
    ['/desk/board/meetings', 'Meetings', pack.board && !opens(user, 'board')],
    ['/desk/board/decisions', 'Decisions', pack.board],
    ['/desk/board/minutes', 'Minutes', pack.board],
    ['/desk/board/records', 'Records', pack.board?.records],
    ['/desk/board/inbox', 'Your inbox', pack.board, facts.inbox, 'waiting'],
  ]],
  ['Money', [
    ['/desk/board/money', 'Budget and reserves', pack.board?.reports],
    ['/desk/board/reports', 'Reports', pack.board?.reports],
    ['/desk/board/contracts', 'Contracts', pack.board],
  ]],
  ['Website', [
    ['/desk/news', 'News', true],
    ['/desk/answers', 'Questions', true],
    ['/desk/forms', 'Forms', pack.forms],
    ['/desk/visits', 'Visits', pack.community.visits],
  ]],
  ['Neighborhood', [
    ['/desk/map', 'Map', pack.map],
    ['/desk/neighbors', 'Cards to check', pack.community.neighbors, facts.reported, 'reported'],
    ['/desk/board/climate', 'Climate', pack.board && pack.weather],
  ]],
  ['Settings', [
    ['/desk/accounts', 'Accounts', true],
    ['/desk/board/agents', 'AI agents', pack.board && facts.agents],
    ['/desk/board/feedback', 'Feedback', pack.board, facts.feedback, 'not done'],
  ]],
];

/** Whether a page is at this address or belongs under it. A request's own page has a shorter address than the list. */
const holds = (href: string, here: string): boolean => here === href || here.startsWith(href === '/desk/requests' ? '/desk/r/' : `${href}/`);

/** The menu for someone at `path`. `under` is the page of the menu it belongs to, when its address doesn't say. */
export function staffMenu(pack: Pack, user: DeskUser, path: string, under = path, facts: MenuFacts = {}): MenuGroup[] {
  const open = groups(pack, user, facts)
    .map(([name, pages]) => ({
      name,
      pages: pages
        .filter(([href, , on]) => on && mayOpenDesk(user, href))
        .map(([href, label, , count, waiting]) => ({ href, label, here: href === path ? ('page' as const) : holds(href, under) ? ('true' as const) : undefined, count, waiting })),
    }))
    .filter((g) => g.pages.length);
  const help = { href: '/desk/help', label: 'Help', here: path === '/desk/help' ? ('page' as const) : undefined };
  // Someone with one page goes straight to it, so they have no front page to go back to.
  const one = open.length === 1 && open[0].pages.length === 1;
  return one ? [...open, { name: '', pages: [help] }] : [{ name: '', pages: [{ href: '/desk', label: 'Home', here: path === '/desk' ? 'page' : undefined }, help] }, ...open];
}
