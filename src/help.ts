// The walkthroughs, and the welcome that offers one on a first visit. A tour runs on the site's real
// pages: its stop is in the address (?tour=site.fixes), and the server adds a panel that says what the
// page is for and puts a ring around the thing it's about. It takes no script. docs/help.md explains it.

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

const pathOf = (at: string) => at.replace(/\?.*$/, '');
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
:target{scroll-margin-top:96px}
@media (min-width:1000px){.desk .page .tour .wrap{padding:14px 32px}}
@media (max-width:1100px){.tour .wrap{grid-template-columns:auto minmax(0,1fr)}.tour .tour-go{grid-column:2;justify-content:flex-start;max-width:none}}
@media (max-width:820px){.tour .wrap,.desk .tour .wrap{padding:10px 20px}.tour .tour-guide{width:48px;height:48px;align-self:start}.tour h2{font-size:19px}.tour p{font-size:16px;line-height:1.4}.tour .tour-go{grid-column:1/-1}.tour .btn{min-height:44px}}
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

/** A page with a stop's panel on it. `here` is the page's address without the tour, where "End the tour" leads. */
export function withStop(page: string, pack: Pack, tour: TourId, stops: Stop[], n: number, here: string): string {
  const stop = stops[n];
  let says: Says = stop;
  let shown = ringed(page, stop);
  if (!shown && stop.otherwise) {
    says = stop.otherwise;
    shown = ringed(page, says);
  }
  const at = `Step ${n + 1} of ${stops.length}`;
  const next = stops[n + 1];
  const back = stops[n - 1];
  const panel = `<section class="tour" aria-labelledby="h-tour"><div class="wrap">${guidePicture(pack)}
<div class="tour-say"><p class="tour-step"><span>${at}</span>${trail(pack, n, stops.length)}</p><h2 id="h-tour">${e(says.title)}</h2><p id="tour-says">${inline(says.text)}</p></div>
<div class="tour-go">${next ? `<a class="btn light" href="${e(stopHref(tour, next))}">Next<span class="sr">: ${e(next.title)}</span></a>` : `<a class="btn light" href="${e(here)}">Done</a>`}${back ? `<a href="${e(stopHref(tour, back))}">Back</a>` : ''}${next ? `<a href="${e(here)}">End the tour</a>` : ''}</div>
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
 * the tour. A stop that isn't on this person's tour, or is on another page, is ignored.
 */
export async function guided(request: Request, res: Response, pack: Pack, tour: TourId, stops: () => Stop[], landing: string): Promise<Response> {
  if (request.method !== 'GET' || res.headers.has('content-disposition') || !res.headers.get('content-type')?.startsWith('text/html')) return res;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const [asked, id] = (url.searchParams.get('tour') || '').split('.');
  const list = asked === tour || path === landing ? stops() : [];
  const n = asked === tour ? list.findIndex((s) => s.id === id && pathOf(s.at) === path) : -1;
  // A page that says something is switched off can still have the stop that is about it. Someone's own page has to be there.
  if (n >= 0 && (res.status === 200 || tour === 'site')) {
    url.searchParams.delete('tour');
    const out = new Response(withStop(await res.text(), pack, tour, list, n, path + url.search), res);
    out.headers.set('cache-control', 'no-store');
    out.headers.set('x-robots-tag', 'noindex');
    out.headers.append('set-cookie', seenCookie(request, tour)!);
    return out;
  }
  const seen = toursSeen(request);
  // Someone who has seen their own page or the staff desk isn't new to the site.
  if (path !== landing || res.status !== 200 || !list.length || seen.includes(tour) || (tour === 'site' && seen.length)) return res;
  return new Response(withWelcome(await res.text(), pack, tour, list), res);
}
