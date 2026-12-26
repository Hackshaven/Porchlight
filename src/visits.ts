// Counting visits without following anyone (docs/visits.md). The server counts the pages it sends, so
// there is no script, no cookie and nobody else's service. A resident is only ever a number: today's
// browsers are told apart by a code that means nothing tomorrow, and pages are counted by their kind,
// because some addresses are private links. Staff are counted by name, and the desk tells them so.

import type { Database, Statement } from './db.ts';
import type { Pack } from './types.ts';
import { isQuestion } from './ask.ts';
import { dueDate, today } from './clocks.ts';
import { visitorKey } from './guard.ts';
import { base64url, timeZoneOf } from './requests.ts';
import { answersBoard, deskPlace, type DeskUser } from './roles.ts';

/** Residents and anyone else who comes by, the board with its committees, and the management company. */
export const WHO = ['visitor', 'board', 'manager'] as const;
export type Who = (typeof WHO)[number];

/** Most pages counted in a day. Each writes three or four rows, and Cloudflare's free plan stops the whole database at 100,000. */
export const DAILY_MOST = 5000;
/** Someone who comes back after this many seconds starts another visit. */
const AWAY = 30 * 60;
/** How long the days staff came in are kept. */
const STAFF_DAYS_KEPT = 731;

/** The pages people open, by the first part of their address. */
const PAGES = ['faq', 'request', 'forms', 'r', 'me', 'signin', 'neighbors', 'calendar', 'ask', 'library', 'map', 'emergency', 'explorer', 'help', 'privacy', 'paint', 'p', 'demo'];
/** Where the next part of the address is public and worth telling apart: which answer, document, form or page. */
const EACH = /^\/(faq|library|forms|p)\/([a-z0-9][a-z0-9-]{0,63})(\/.*)?$/;

/** What someone can do that is counted, and what the page calls it. */
export const DEEDS = {
  search: 'Searched the questions or documents',
  ask: 'Asked the AI helper',
  request: 'Sent a request',
  message: 'Added to a request',
  form: 'Filled in another form',
  note: 'Told us about an answer',
  signin: 'Signed in',
  neighbor: 'Shared a card, posted or wrote to a neighbor',
  date: 'Saved a date to a calendar',
  helper: 'Downloaded the AI helper',
  change: 'Saved something on the staff desk',
} as const;
export type Deed = keyof typeof DEEDS;

/** Programs that say what they are. */
const PROGRAM = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|scan|http|curl|wget|python/i;

/** Where the site's own scripts send something: the staff map saves, and the Ask page asks the helper. Everything else is a form that opens the next page. */
const MAP_SAVE = '/desk/map/save';
const ASK = '/ask';

/** How a person did this in a browser: by opening a page, or through one of the site's scripts. Null for anything else. A browser says which, and programs that fetch pages seldom do. */
function byPerson(request: Request, path: string): 'page' | 'script' | null {
  const said = (name: string) => request.headers.get(name) || '';
  if (!said('user-agent') || PROGRAM.test(said('user-agent'))) return null;
  if (said('sec-fetch-mode') === 'navigate') return said('sec-fetch-dest') === 'document' && !/prefetch|prerender/.test(`${said('sec-purpose')} ${said('purpose')}`) ? 'page' : null;
  return request.method === 'POST' && (path === MAP_SAVE || path === ASK) && said('sec-fetch-site') === 'same-origin' ? 'script' : null;
}

/** The kind of page at an address, such as "faq/fences" or "desk/requests". A private link is only "r". */
export function pageKind(path: string, pack: Pack): string {
  if (path === '/') return 'home';
  const desk = deskPlace(path);
  if (desk) return desk;
  const each = EACH.exec(path);
  // A form that staff started is a question to neighbors, so which one it was stays with the form.
  if (each && (each[1] !== 'forms' || (!each[3] && pack.forms?.some((f) => f.id === each[2] && !f.template)))) return `${each[1]}/${each[2]}`;
  const first = path.split('/')[1];
  return PAGES.includes(first) ? first : 'other';
}

/** Where the desk sends someone when there was nothing to save, or when someone else had saved first. */
const UNSAVED = /[?&](?:did=(?:stale|same|already|gone|empty)|recording=(?!added|removed|cleared)\w+)\b|^\/desk\/answers$/;

/** What someone did, going by what they sent and how the site answered. Never what it was about. */
function deedOf(path: string, url: URL, posted: boolean, res: Response): Deed | '' {
  if (res.status === 200) {
    if (posted) return path === ASK ? 'ask' : path === MAP_SAVE ? 'change' : '';
    const words = url.searchParams.get('q')?.trim();
    // The Ask page searches for a word or two. A question counts when it's sent to the helper.
    if (words && (path === '/faq' || path === '/library' || (path === ASK && !isQuestion(words) && !url.searchParams.has('ask')))) return 'search';
    if (/^\/calendar\/\d+\.ics$/.test(path)) return 'date';
    return /^\/ask\/helper\./.test(path) ? 'helper' : '';
  }
  const to = res.headers.get('location');
  if (!posted || res.status !== 303 || !to) return '';
  // Leaving a form with nothing saved leads somewhere too, so each of these looks at where.
  if (path.startsWith('/desk')) return UNSAVED.test(to) || path === '/desk/board/agents/hide' ? '' : 'change';
  if (/^\/r\/[^?]+\?new=1/.test(to)) return 'request';
  if (/^\/(me\/)?r\/[^?]+\?added=1/.test(to)) return 'message';
  if (/^\/forms\/[^?]+\?sent=1/.test(to)) return 'form';
  if (/^\/faq\/suggest\?sent=1/.test(to)) return 'note';
  if (/^\/signin\//.test(path) && to === '/me') return 'signin';
  return /^\/neighbors\b.*[?&]did=(shared|posted|sent)\b/.test(to) ? 'neighbor' : '';
}

/** Which group someone on the desk is counted with. */
export function groupOf(user: DeskUser, pack: Pack): Exclude<Who, 'visitor'> {
  const manager = pack.community.contacts.manager?.email?.trim().toLowerCase();
  return user.requestsOnly || user.who === manager || answersBoard(user) ? 'manager' : 'board';
}

/** A visitor's address, or the front half of a long one: phones change the rest of theirs through the day. */
function addressOf(request: Request): string {
  const address = visitorKey(request);
  if (!address.includes(':')) return address;
  const [front, back] = address.split('::');
  const [first, last] = [front, back || ''].map((half) => half.split(':').filter(Boolean));
  // The double colon stands for as many zeros as it takes to make eight parts.
  const zeros = Array.from({ length: Math.max(0, 8 - first.length - last.length) }, () => '0');
  return [...first, ...zeros, ...last].slice(0, 4).join(':');
}

async function codeFor(salt: string, browser: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt} ${browser}`));
  return base64url(new Uint8Array(digest).slice(0, 12));
}

/**
 * Today's salt, or null once the day's share is used up. The first visit of a day closes the days before
 * it, and a page from just before midnight that gets here after that doesn't open its day again.
 */
async function open(db: Database, day: string): Promise<string | null> {
  const row = await db
    .prepare(`INSERT INTO visit_salts (day, salt, counted) SELECT ?1, ?2, 1 WHERE NOT EXISTS (SELECT 1 FROM visit_salts WHERE day > ?1)
      ON CONFLICT (day) DO UPDATE SET counted = counted + 1 WHERE counted < ?3 RETURNING salt, counted`)
    .bind(day, base64url(crypto.getRandomValues(new Uint8Array(16))), DAILY_MOST)
    .first<{ salt: string; counted: number }>();
  if (row?.counted === 1) await closeDays(db, day);
  return row?.salt ?? null;
}

/** What a day's visits add up to. */
export const SUMS = ['people', 'visits', 'seconds', 'one_page', 'under_1', 'under_5', 'under_15', 'longer'] as const;
const LENGTH = 'last_at - first_at';
export const ADDED = `COUNT(DISTINCT code) AS people, COUNT(*) AS visits, SUM(${LENGTH}) AS seconds, SUM(pages = 1) AS one_page, SUM(pages > 1 AND ${LENGTH} < 60) AS under_1,
  SUM(pages > 1 AND ${LENGTH} >= 60 AND ${LENGTH} < 300) AS under_5, SUM(pages > 1 AND ${LENGTH} >= 300 AND ${LENGTH} < 900) AS under_15, SUM(pages > 1 AND ${LENGTH} >= 900) AS longer`;

/** Adds up the days before this one and forgets who was who. */
export async function closeDays(db: Database, day: string): Promise<void> {
  await db.batch([
    db.prepare(`INSERT INTO visit_days (day, who, ${SUMS.join(', ')}) SELECT day, who, ${ADDED} FROM visits_today WHERE day < ? GROUP BY day, who
      ON CONFLICT (day, who) DO UPDATE SET ${SUMS.map((c) => `${c} = ${c} + excluded.${c}`).join(', ')}`).bind(day),
    db.prepare('DELETE FROM visits_today WHERE day < ?').bind(day),
    db.prepare('DELETE FROM visit_salts WHERE day < ?').bind(day),
    db.prepare('DELETE FROM staff_days WHERE day < ?').bind(dueDate(day, -STAFF_DAYS_KEPT, 'calendar')),
  ]);
}

/** A page someone opened or a thing they did, ready to count. */
export interface Seen {
  /** The kind of page, or nothing if this only did something. */
  page: string;
  deed: Deed | '';
  /** Tells this browser from another until the day is over. Never kept: only a code made from it is. */
  browser: string;
}

/** What to count about an answer that was just sent, or null when it was a picture, a program or a page that wasn't there. */
export function seen(pack: Pack, request: Request, res: Response): Seen | null {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const how = byPerson(request, path);
  if (!how) return null;
  // Someone may be trying these out before the community has them. That isn't for the board's page to give away.
  if (!pack.community.neighbors && /^\/(desk\/)?neighbors(\/|$)/.test(path)) return null;
  // What a script gets is part of the page someone has open, and that one is counted already.
  const opened = how === 'page' && res.status === 200 && Boolean(res.headers.get('content-type')?.startsWith('text/html')) && !res.headers.has('content-disposition');
  const page = opened ? pageKind(path, pack) : '';
  const deed = deedOf(path, url, request.method === 'POST', res);
  return page || deed ? { page, deed, browser: `${addressOf(request)} ${request.headers.get('user-agent')}` } : null;
}

/** Counts it, under `user` if someone is signed in to the desk. A sign-in that can only look is a service checking the site. */
export async function countVisit(db: Database, pack: Pack, { page, deed, browser }: Seen, user: DeskUser | null, now = new Date()): Promise<void> {
  if (user && !user.canAct) return;
  const day = today(timeZoneOf(pack), now);
  const salt = await open(db, day);
  if (!salt) return;
  const who: Who = user ? groupOf(user, pack) : 'visitor';
  const count = (what: string) => {
    const at = `$."${what}"`;
    return db
      .prepare('INSERT INTO visit_days (day, who, counts) VALUES (?, ?, json_object(?, 1)) ON CONFLICT (day, who) DO UPDATE SET counts = json_set(counts, ?, COALESCE(json_extract(counts, ?), 0) + 1)')
      .bind(day, who, what, at, at);
  };
  const work: Statement[] = [];
  if (page) {
    const code = await codeFor(salt, user ? user.who : browser);
    const at = Math.floor(now.getTime() / 1000);
    // Pages can get here out of order. One whose day was closed while it was on its way adds no visit,
    // because that day's visits are added up already.
    work.push(
      db.prepare(`INSERT INTO visits_today (day, code, nth, who, pages, first_at, last_at)
        SELECT ?1, ?2, COALESCE(MAX(nth) + (MAX(last_at) <= ?4 - ${AWAY}), 1), ?3, 1, ?4, ?4 FROM visits_today WHERE day = ?1 AND code = ?2
        HAVING EXISTS (SELECT 1 FROM visit_salts WHERE day = ?1)
        ON CONFLICT (day, code, nth) DO UPDATE SET pages = pages + 1, first_at = MIN(first_at, excluded.first_at), last_at = MAX(last_at, excluded.last_at)`).bind(day, code, who, at),
      count(`page:${page}`),
    );
  }
  if (deed) work.push(count(`did:${deed}`));
  if (user) {
    work.push(
      db.prepare('INSERT INTO staff_days (day, email, who, pages, changes) VALUES (?, ?, ?, ?, ?) ON CONFLICT (day, email) DO UPDATE SET pages = pages + excluded.pages, changes = changes + excluded.changes')
        .bind(day, user.who, who, page ? 1 : 0, deed === 'change' ? 1 : 0),
    );
  }
  await db.batch(work);
}

// ---- Reading them back

export type Sums = Record<(typeof SUMS)[number], number>;
export interface VisitDay extends Sums {
  day: string;
  who: Who;
  /** How often each kind of page was opened and each thing was done, such as "page:faq" and "did:request". */
  counts: Record<string, number>;
}

/** Each day from `from` to today with anything in it, today's so far included. */
export async function visitDays(db: Database, from: string, day: string): Promise<VisitDay[]> {
  await closeDays(db, day);
  const [kept, now] = await db.batch([
    db.prepare(`SELECT day, who, ${SUMS.join(', ')}, counts FROM visit_days WHERE day >= ? ORDER BY day`).bind(from),
    db.prepare(`SELECT who, ${ADDED} FROM visits_today WHERE day = ? GROUP BY who`).bind(day),
  ]);
  const live = new Map((now.results as unknown as Array<Sums & { who: Who }>).map((r) => [r.who, r]));
  return (kept.results as unknown as Array<Omit<VisitDay, 'counts'> & { counts: string }>).map((r) => ({
    ...r,
    ...(r.day === day ? live.get(r.who) : undefined),
    counts: JSON.parse(r.counts) as Record<string, number>,
  }));
}

/** The first day anything was counted, or null. */
export async function countedSince(db: Database): Promise<string | null> {
  return (await db.prepare('SELECT MIN(day) AS day FROM visit_days').first<{ day: string | null }>())?.day ?? null;
}

export interface StaffDays {
  email: string;
  /** The group they were last counted with. */
  who: Exclude<Who, 'visitor'>;
  days: number;
  last: string;
  pages: number;
  changes: number;
}

/** How often each person on the desk came in since `from`. */
export async function staffDays(db: Database, from: string): Promise<StaffDays[]> {
  return (await db.prepare('SELECT email, who, COUNT(*) AS days, MAX(day) AS last, SUM(pages) AS pages, SUM(changes) AS changes FROM staff_days WHERE day >= ? GROUP BY email').bind(from).all<StaffDays>()).results;
}
