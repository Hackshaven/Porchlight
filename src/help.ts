// The walkthroughs, and the welcome that offers one on a first visit. A tour runs on the site's real
// pages: its stop is in the address (?tour=site.fixes), and the server adds a panel that says what the
// page is for and puts a ring around the thing it's about. It takes no script. A cookie remembers the stop
// for a while, so doing what a stop says doesn't lose the tour. docs/help.md explains it.

import { escapeHtml as e, inline } from './markdown.ts';
import { picture } from './render.ts';
import { cookie } from './signin.ts';
import { TOURS, type Says, type Stop, type TourId } from './help-words.ts';
import type { Pack } from './types.ts';

/** Where "Not now" on the welcome is sent. */
export const WELCOME_PATH = '/help/welcome';

const SEEN_COOKIE = '__Host-toured';
const SEEN = new RegExp(`(?:^|;)\\s*${SEEN_COOKIE}=([a-z.]{1,40})\\s*(?:;|$)`);
const YEAR = 365 * 86_400;
/** The stop someone is at, such as "site.fixes". */
const AT_COOKIE = '__Host-tour';
const AT = new RegExp(`(?:^|;)\\s*${AT_COOKIE}=([a-z]{1,20}\\.[a-z]{1,20})\\s*(?:;|$)`);
/** How long a tour waits for someone who went to look at something. */
const WAITS = 30 * 60;
/** In the address in place of a stop, it ends the tour. */
const OFF = 'off';
/** The id of the thing a stop is about, when it has none of its own. */
const HERE = 'tour-here';

/** The tours this browser has started or turned down. */
export function toursSeen(request: Request): TourId[] {
  const seen = SEEN.exec(request.headers.get('cookie') || '')?.[1].split('.') ?? [];
  return TOURS.filter((t) => seen.includes(t));
}

/** The cookie that keeps a tour's welcome from coming back, or null for a name that isn't a tour. It holds the tours' names and nothing about the person. */
export function seenCookie(request: Request, tour: unknown): string | null {
  if (!TOURS.includes(tour as TourId)) return null;
  const before = toursSeen(request);
  return cookie(SEEN_COOKIE, TOURS.filter((t) => t === tour || before.includes(t)).join('.'), YEAR);
}

const tourOf = (at: string | null | undefined) => at?.split('.')[0];
const idOf = (at: string | null | undefined) => at?.split('.')[1];
/** Where the address says this visitor's tour is, and where it was the last time they were at a stop. */
const asked = (request: Request) => new URL(request.url).searchParams.get('tour');
const kept = (request: Request) => AT.exec(request.headers.get('cookie') || '')?.[1];

const pathOf = (at: string) => at.replace(/\?.*$/, '');
/** The page an address is for, with slashes tidied. */
const pageAt = (url: URL) => url.pathname.replace(/\/+$/, '').replace(/^\/+/, '/') || '/';

/**
 * Which of these tours a visitor is on: the one the address asks for, when that's a stop on this page, or else
 * the one they were on last. A stop that doesn't exist counts for nothing, so it can't end the tour that's going.
 */
export function onTour<T extends TourId>(request: Request, tours: Record<T, () => Stop[]>): T | undefined {
  const stopIn = (tour: T, at: string | null | undefined) => (tourOf(at) === tour ? tours[tour]().find((s) => s.id === idOf(at)) : undefined);
  const going = Object.keys(tours) as T[];
  const page = pageAt(new URL(request.url));
  return going.find((t) => pathOf(stopIn(t, asked(request))?.at ?? '') === page) ?? going.find((t) => stopIn(t, kept(request)));
}

export const stopHref = (tour: TourId, stop: Stop): string => `${stop.at}${stop.at.includes('?') ? '&' : '?'}tour=${tour}.${stop.id}${stop.ring ? `#${stop.hash ?? HERE}` : ''}`;
export const tourStart = (tour: TourId, stops: Stop[]): string => stopHref(tour, stops[0]);

/** How long a tour is: "7 stops, about 2 minutes". */
export function tourLength(stops: Stop[]): string {
  const minutes = Math.max(1, Math.round(stops.length / 4));
  return `${stops.length} stops, about ${minutes === 1 ? 'a minute' : `${minutes} minutes`}`;
}

/** The helper's picture, or the site's logo without one. */
export function guidePicture(pack: Pack, cls = 'tour-guide'): string {
  const file = pack.community.assistant?.avatar;
  return picture(pack, file, '', `class="${cls}"`) || (pack.assets?.logo ? `<img src="/logo.svg" alt="" width="72" height="72" class="${cls}">` : '');
}

/** The page with a ring around what a stop is about, or null when that isn't on it. */
function ringed(page: string, says: Says): string | null {
  const first = says.ring?.find((r) => r.test(page));
  if (!first) return null;
  const id = says.hash ?? HERE;
  const mark = (main: boolean) => (found: string) =>
    found.replace(/>$/, () => ` data-tour${main && !/\sid="/.test(found) && !page.includes(` id="${id}"`) ? ` id="${id}"` : ''}${/\saria-describedby="/.test(found) ? '' : ' aria-describedby="tour-says"'}>`);
  const page1 = page.replace(first, mark(true));
  return says.also ? page1.replace(says.also, mark(false)) : page1;
}

/** How far along a tour is, drawn like the pack's divider: a fence with a post for each stop, or a row of trees. The words beside it say the same. */
const trail = (pack: Pack, n: number, of: number): string =>
  `<span class="tour-trail ${pack.theme.divider ?? 'space'}" aria-hidden="true">${Array.from({ length: of }, (_, i) => `<i${i < n ? ' class="t-past"' : i === n ? ' class="t-now"' : ''}></i>`).join('')}</span>`;

// In front of the page and after it at once: read first, and shown along the bottom of the window. A very
// short window has it above the page, where it covers nothing.
const TOUR_STYLE = `
html{scroll-padding:24px 0 240px}
.page{display:flex;flex-direction:column}.page>*{width:100%;min-width:0}
.tour{order:9;position:sticky;bottom:0;z-index:4;background:var(--header);color:var(--on-brand);border-top:5px solid var(--highlight);box-shadow:0 -8px 24px rgba(0,0,0,.28)}
.tour .wrap{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 20px;align-items:center;padding-top:14px;padding-bottom:14px}
.tour-guide{display:block;width:72px;height:72px;border-radius:50%;object-fit:contain}
.tour h2{margin:0 0 2px;font-size:21px;color:var(--on-brand)}.tour p{margin:0;max-width:680px}.tour .tour-say a{color:var(--on-brand)}
.tour .tour-step{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;margin-bottom:4px;font-size:14px;color:var(--tint)}
.tour .tour-go{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:0 16px;max-width:300px}
.tour .tour-go a:not(.btn){display:inline-flex;align-items:center;min-height:44px;color:var(--on-brand);font-weight:700}
.tour-trail{display:inline-flex;align-items:center;gap:5px;height:20px}
.tour-trail i{width:16px;height:4px;border-radius:2px;background:var(--tint);opacity:.45}.tour-trail .t-past,.tour-trail .t-now{background:var(--highlight);opacity:1}.tour-trail .t-now{height:10px}
.tour-trail.rails{align-items:flex-end;gap:13px;padding:0 5px;background:linear-gradient(var(--line) 0 0) 0 7px/100% 2px no-repeat,linear-gradient(var(--line) 0 0) 0 14px/100% 2px no-repeat}
.tour-trail.rails i,.tour-trail.rails .t-now{width:5px;height:17px;border-radius:2px 2px 0 0;background:var(--line);opacity:1}.tour-trail.rails .t-past{background:var(--highlight)}.tour-trail.rails .t-now{height:20px;background:var(--highlight);outline:2px solid var(--on-brand)}
.tour-trail.row i,.tour-trail.row .t-now{width:13px;height:13px;border-radius:50%;background:var(--line);opacity:1}.tour-trail.row .t-past{background:var(--highlight)}.tour-trail.row .t-now{background:var(--accent);outline:2px solid var(--on-brand)}
:where([data-tour]){border-radius:6px}:where(a[data-tour]){display:inline-block}
[data-tour]{outline:4px solid var(--highlight);outline-offset:8px;box-shadow:0 0 0 8px var(--surface),0 0 0 14px var(--header);scroll-margin-top:96px}
:where(.pill,.btn,.card)[data-tour]{outline-offset:4px;box-shadow:0 0 0 4px var(--surface),0 0 0 10px var(--header)}
nav.side[data-tour]{outline-offset:-8px;box-shadow:inset 0 0 0 2px var(--header)}
[data-tour] .stage-wrap{margin:0}
#finder[data-tour]{scroll-margin-top:24px}
:target{scroll-margin-top:96px}
@media (min-width:1000px){.desk .page .tour .wrap{padding:14px 32px}}
.tour.waits .tour-guide{width:48px;height:48px}
@media (max-width:1100px){.tour .wrap{grid-template-columns:auto minmax(0,1fr)}.tour .tour-go{grid-column:2;justify-content:flex-start;max-width:none}}
@media (max-width:820px){.tour .wrap,.desk .tour .wrap{padding:10px 20px}.tour .tour-guide{width:48px;height:48px;align-self:start}.tour h2{font-size:19px}.tour p{font-size:16px;line-height:1.4}.tour .tour-go{grid-column:1/-1}.tour .btn{min-height:44px}}
@media (max-width:820px) and (min-height:521px){.page:has(.tour) #stage{height:calc(100svh - 385px)}}
@media (max-height:520px){.tour{order:0;position:static}html{scroll-padding:0}}
@media print{.tour{display:none}[data-tour]{outline:0;box-shadow:none}}`;

const WELCOME_STYLE = `
.welcome{background:var(--warm);color:var(--ink);border-bottom:4px solid var(--highlight)}
.welcome .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:10px 20px;padding-top:14px;padding-bottom:14px}
.tour-guide{display:block;width:72px;height:72px;flex:none;border-radius:50%;object-fit:contain}
.welcome .tour-say{flex:1 1 300px}.welcome h2{margin:0 0 2px;font-size:22px}.welcome p{margin:0}
.welcome .tour-go{display:flex;flex-wrap:wrap;gap:8px}
@media (max-width:820px){.welcome .tour-guide{width:52px;height:52px;align-self:start}.welcome .tour-say{flex:1 1 0}.welcome h2{font-size:20px}.welcome .tour-go{flex-basis:100%}}
@media (min-width:1000px){.desk .page .welcome .wrap{padding:14px 32px}}
@media print{.welcome{display:none}}`;

const PAGE = '<div class="page">';
const put = (page: string, style: string, html: string): string => page.replace('</style>', () => `${style}</style>`).replace(PAGE, () => PAGE + html);

/** Next, Back and the way out. `here` is the page's address without the tour, where the way out leads. */
function ways(tour: TourId, stops: Stop[], back: Stop | undefined, next: Stop | undefined, here: string): string {
  const end = `${here}${here.includes('?') ? '&' : '?'}tour=${OFF}`;
  return `<div class="tour-go">${next ? `<a class="btn light" href="${e(stopHref(tour, next))}">Next<span class="sr">: ${e(next.title)}</span></a>` : `<a class="btn light" href="${e(here)}">Done</a>`}${back ? `<a href="${e(stopHref(tour, back))}">Back<span class="sr">: ${e(back.title)}</span></a>` : ''}${next ? `<a href="${e(end)}">End the tour</a>` : ''}</div>`;
}

const stepOf = (pack: Pack, stops: Stop[], n: number): string => `<p class="tour-step"><span>Step ${n + 1} of ${stops.length}</span>${trail(pack, n, stops.length)}</p>`;

/** Another page, for someone who left stop `n` to do what it said: a slim panel that leads on, or back to the stop. */
export function withWaiting(page: string, pack: Pack, tour: TourId, stops: Stop[], n: number, here: string): string {
  return put(page, TOUR_STYLE, `<section class="tour waits" aria-label="The tour"><div class="wrap">${guidePicture(pack)}
<div class="tour-say">${stepOf(pack, stops, n)}<p>${inline('Look around as long as you like. Press **Next** to go on with the tour.')}</p></div>
${ways(tour, stops, stops[n], stops[n + 1], here)}
</div></section>`);
}

/** A page with a stop's panel on it. */
export function withStop(page: string, pack: Pack, tour: TourId, stops: Stop[], n: number, here: string): string {
  const stop = stops[n];
  let says: Says = stop;
  let shown = ringed(page, stop);
  if (!shown && stop.otherwise) {
    says = stop.otherwise;
    shown = ringed(page, says);
  }
  const at = `Step ${n + 1} of ${stops.length}`;
  const panel = `<section class="tour" aria-labelledby="h-tour"><div class="wrap">${guidePicture(pack)}
<div class="tour-say">${stepOf(pack, stops, n)}<h2 id="h-tour">${e(says.title)}</h2><p id="tour-says">${inline(says.text)}</p></div>
${ways(tour, stops, stops[n - 1], stops[n + 1], here)}
</div></section>`;
  return put((shown ?? page).replace('<title>', () => `<title>${at}: ${e(says.title)} · `), TOUR_STYLE, panel);
}

function welcomeWords(pack: Pack, tour: TourId, stops: Stop[]): [title: string, text: string] {
  const c = pack.community;
  const long = tourLength(stops);
  if (tour === 'home') return ['Welcome! This page is yours.', `See what you can do here. It’s ${long}.`];
  if (tour === 'desk') return ['Welcome to the staff desk.', `See what you can open and where to start. It’s ${long}.`];
  return [c.assistant && pack.library ? `New here? ${c.assistant.name} can show you around.` : 'New here? Take a look around.', `See what this site can do for you. It’s ${long}.`];
}

/** A page with the welcome on it, for someone who hasn't been offered this tour yet. */
export function withWelcome(page: string, pack: Pack, tour: TourId, stops: Stop[]): string {
  const [title, text] = welcomeWords(pack, tour, stops);
  return put(page, WELCOME_STYLE, `<section class="welcome" aria-labelledby="h-welcome"><div class="wrap">${guidePicture(pack)}
<div class="tour-say"><h2 id="h-welcome">${e(title)}</h2><p>${e(text)}</p></div>
<div class="tour-go"><a class="btn" href="${e(tourStart(tour, stops))}">Show me around</a><form method="post" action="${WELCOME_PATH}"><input type="hidden" name="tour" value="${tour}"><button class="btn outline" type="submit">Not now</button></form></div>
</div></section>`);
}

/**
 * An answer with this visitor's stop or welcome on it, when it has one. `landing` is the page that offers
 * the tour. A stop that isn't on this person's tour, or is on another page, is ignored. Someone who went
 * from a stop to look at something keeps the tour: on the stop's own page it's as it was, such as after
 * picking a part of the picture, and on any other page a slim panel leads on.
 */
export async function guided(request: Request, res: Response, pack: Pack, tour: TourId, stops: () => Stop[], landing: string): Promise<Response> {
  const reading = request.method === 'GET';
  const url = new URL(request.url);
  const at = reading ? asked(request) : null;
  url.searchParams.delete('tour');
  if (at === OFF) return new Response(null, { status: 303, headers: { location: url.href, 'cache-control': 'no-store', 'set-cookie': cookie(AT_COOKIE, '', 0) } });
  if ((!reading && request.method !== 'POST') || res.headers.has('content-disposition') || !res.headers.get('content-type')?.startsWith('text/html')) return res;
  const path = pageAt(url);
  const list = tourOf(at) === tour || tourOf(kept(request)) === tour || path === landing ? stops() : [];
  const find = (stop: string | null | undefined) => (tourOf(stop) === tour ? list.findIndex((s) => s.id === idOf(stop)) : -1);
  const here = (n: number) => n >= 0 && pathOf(list[n].at) === path;
  const asks = find(at);
  const arrived = here(asks);
  const n = arrived ? asks : find(kept(request));
  const last = n === list.length - 1;
  // A page that says something is switched off can still have the stop that is about it, and so can a form
  // with something left to fix. Someone's own page and the staff desk have to be there.
  if (n >= 0 && (here(n) || !last) && (res.status === 200 || tour === 'site' || (!reading && res.status !== 403))) {
    const show = here(n) ? withStop : withWaiting;
    const out = new Response(show(await res.text(), pack, tour, list, n, path + url.search), res);
    out.headers.set('cache-control', 'no-store');
    out.headers.set('x-robots-tag', 'noindex');
    if (arrived) {
      out.headers.append('set-cookie', seenCookie(request, tour)!);
      out.headers.append('set-cookie', last ? cookie(AT_COOKIE, '', 0) : cookie(AT_COOKIE, `${tour}.${list[n].id}`, WAITS));
    }
    return out;
  }
  const seen = toursSeen(request);
  // Someone who has seen their own page or the staff desk isn't new to the site.
  if (!reading || path !== landing || res.status !== 200 || !list.length || seen.includes(tour) || (tour === 'site' && seen.length)) return res;
  return new Response(withWelcome(await res.text(), pack, tour, list), res);
}
