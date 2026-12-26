// Light and dark. A pack with theme.dark has both: a page follows the visitor's phone or computer
// until they press the button in the header or the menu, and a cookie remembers what they chose.
// It takes no script, so the button is a form that comes back to the same page.

import { escapeHtml as e } from './markdown.ts';
import { icon } from './icons.ts';
import { cookie } from './signin.ts';
import type { Pack } from './types.ts';

export type Look = 'light' | 'dark';

export const LOOK_PATH = '/look';
const LOOK_COOKIE = '__Host-look';
const CHOICE = new RegExp(`(?:^|;)\\s*${LOOK_COOKIE}=(light|dark)\\s*(?:;|$)`);
const YEAR = 365 * 86_400;

/** The bands that keep their light colors in the dark, because their pictures are drawn for them. */
const BANDS = 'header.site,.hero,.pagehead,footer.site,.tour';

type Colors = Pack['theme']['colors'];

/** A set of colors as the custom properties every page's styles use. */
export function colorVars(c: Colors): string {
  return `--brand:${c.brand};--on-brand:${c.onBrand};--surface:${c.surface};--raised:${c.raised};--ink:${c.ink};--muted:${c.inkMuted};--accent:${c.accent};--line:${c.line};--tint:${c.tint};--warm:${c.warmTint};--header:${c.header || c.brand};--highlight:${c.highlight || c.accent}`;
}

// Someone who chose sees that, whatever their device is set to. Paper is always light.
const inDark = (rules: string) => `@media screen and (prefers-color-scheme:dark){${rules.replaceAll(':root', ':root:not([data-look=light])')}}
@media screen{${rules.replaceAll(':root', ':root[data-look=dark]')}}`;
const inLight = (rules: string) => `@media (prefers-color-scheme:light){${rules.replaceAll(':root', ':root:not([data-look=dark])')}}
${rules.replaceAll(':root', ':root[data-look=light]')}
@media print{${rules}}`;

/** What a page's styles need for the dark, or '' for a pack without it. */
export function lookStyle(pack: Pack): string {
  const dark = pack.theme.dark;
  if (!dark) return '';
  const { colors } = pack.theme;
  return `:root,${BANDS}{color-scheme:light}
${inDark(`:root{color-scheme:dark;accent-color:${dark.colors.brand};${colorVars({ ...dark.colors, header: colors.header || colors.brand })}}`)}
${BANDS}{${colorVars(colors)}}
${inDark(':root :is(.by-day,.to-dark){display:none!important}')}
${inLight(':root :is(.by-night,.to-light){display:none!important}')}
@media (prefers-color-scheme:dark){.on-light{display:none!important}}
@media (prefers-color-scheme:light){.on-dark{display:none!important}}
.lightswitch{position:relative;order:2}
.lightswitch button,details.lightswitch>summary{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0;border:0;background:none;color:inherit;font:700 15px var(--body);cursor:pointer}
.lightswitch span{display:inline-flex;align-items:center;gap:8px}
.lightswitch button:hover,.lightswitch>summary:hover{text-decoration:underline;text-underline-offset:6px}
.lightswitch>summary::before{display:none}
.lightswitch>div{position:absolute;right:0;top:100%;z-index:6;width:290px;padding:12px 16px 6px;border:1px solid rgba(255,255,255,.3);border-radius:6px;background:var(--header);font-size:15px;box-shadow:0 8px 20px rgba(0,0,0,.3)}
.lightswitch>div p{margin:0;color:inherit}.lightswitch>div button{text-decoration:underline}
.foot details.lightswitch{flex-basis:100%}
.foot .lightswitch>div{position:static;width:auto;margin-bottom:8px;box-shadow:none}
nav.side .lightswitch button,nav.side .lightswitch>summary{min-height:32px;padding:0 12px}
nav.side .lightswitch>div{margin:0 12px 8px;padding:8px 0 0;border:0;background:none}nav.side .lightswitch>div p,nav.side .lightswitch>div button{padding:0}
@media (min-width:1000px) and (any-pointer:coarse){nav.side .lightswitch button,nav.side .lightswitch>summary{min-height:44px}}`;
}

/**
 * The buttons. Which two a page needs depends on the device's setting, which only its styles can see, so
 * all four are there and one shows. Choosing what the device is already set to goes back to following it.
 */
function buttons(words: (to: Look) => string): string {
  const pick = (device: Look) =>
    `<span class="on-${device}">${(['dark', 'light'] as const).map((to) => `<button class="to-${to}" type="submit" name="look" value="${to === device ? 'device' : to}">${words(to)}</button>`).join('')}</span>`;
  return `<form method="post" action="${LOOK_PATH}">${pick('light')}${pick('dark')}</form>`;
}

const named = (to: Look) => `${icon(to === 'dark' ? 'moon' : 'sun', 20)}${to === 'dark' ? 'Dark mode' : 'Light mode'}`;

// Something to fill in, which loading the page again would empty. A search box doesn't count: it is on
// most pages, and a few words are quick to type again.
const TYPING = /<textarea|class="stack| data-editor="|<input(?![^>]* readonly)[^>]* type="(?:text|email|tel|number)"/;

/** The switch between light and dark, for the header or a menu. `page` is the page it goes on. */
export function lookSwitch(pack: Pack, page: string): string {
  if (!pack.theme.dark) return '';
  if (!TYPING.test(page)) return `<div class="lightswitch">${buttons(named)}</div>`;
  const summary = (['dark', 'light'] as const).map((to) => `<span class="to-${to}">${named(to)}</span>`).join('');
  return `<details class="lightswitch"><summary>${summary}</summary><div><p>This loads the page again. Anything you typed here and haven’t sent or saved will be lost.</p>${buttons((to) => `Switch to ${to}`)}</div></details>`;
}

/** The attribute that says what this visitor chose, or '' to follow the device. */
export const lookAttr = (pack: Pack): string => (pack.look ? ` data-look="${e(pack.look)}"` : '');

// One copy of a pack for each choice, so that what is worked out once for a pack stays worked out.
const chosen = new WeakMap<Pack, Partial<Record<Look, Pack>>>();

/** The pack as this visitor wants to see it. */
export function packFor(request: Request, pack: Pack): Pack {
  const look = pack.theme.dark ? (CHOICE.exec(request.headers.get('cookie') || '')?.[1] as Look | undefined) : undefined;
  if (!look) return pack;
  const copies = chosen.get(pack) ?? {};
  chosen.set(pack, copies);
  return (copies[look] ??= { ...pack, look });
}

/** The cookie for a choice, or null when it isn't one. */
export function lookCookie(choice: unknown): string | null {
  if (choice === 'light' || choice === 'dark') return cookie(LOOK_COOKIE, choice, YEAR);
  return choice === 'device' ? cookie(LOOK_COOKIE, '', 0) : null;
}

/** The page to go back to: the one the button was on, when it was on this site. */
export function pageBefore(request: Request, url: URL): string {
  try {
    const from = new URL(request.headers.get('referer') || '');
    // In full, because a path that starts with two slashes would lead to another site.
    if (from.origin === url.origin && from.pathname !== LOOK_PATH) return url.origin + from.pathname + from.search;
  } catch {
    // Some browsers don't say.
  }
  return `${url.origin}/`;
}
