// Looking at the staff desk as another role (docs/accounts.md, "Seeing the desk as a role"). An
// administrator picks a role, and every page of the desk is the one its people get, until they stop.
//
// It's for looking only. While someone looks, nothing on the desk can be sent. A page drawn that way also
// marks its own forms, so one left open in another tab can't save anything after they have stopped.

import { getRole } from './accounts.ts';
import type { Database } from './db.ts';
import { escapeHtml as e } from './markdown.ts';
import { layout } from './render.ts';
import { ADMIN, opens, readAccess, type DeskUser } from './roles.ts';
import type { Pack } from './types.ts';

/** Where the button sends the role to look as, and nothing to stop. */
export const PREVIEW = '/desk/accounts/preview';
const COOKIE = '__Host-as';
const MARK = 'preview';
const ROLE = /^[a-z0-9-]{1,40}$/;

// It ends with the browser and not at a set time: if it ran out by itself, the next press would count.
const setCookie = (value: string, more = '') => `${COOKIE}=${value}; Path=/;${more} HttpOnly; Secure; SameSite=Lax`;
export const startLooking = (role: string): string => setCookie(role);
export const stopLooking = (): string => setCookie('', ' Max-Age=0;');

/** Whether someone may look as another role: only administrators, whose own role opens all that any other does. */
export const mayPreview = (user: DeskUser): boolean => opens(user, 'accounts', 'change');

/** The role with this id, when there is one to look as. An administrator sees what Administrator opens already. */
export const roleToSee = async (db: Database, id: unknown) => (typeof id === 'string' && ROLE.test(id) && id !== ADMIN ? getRole(db, id) : null);

/**
 * The person as the role they're looking as, or as they are. Their name stays theirs, and so does an inbox
 * the role opens. The board's shared addresses go with a person and not a role, so those are left out.
 * If someone deletes the role meanwhile, it opens nothing, and looking still ends only when they go back:
 * otherwise a press they took for harmless would start to count.
 */
export async function lookingAs(request: Request, db: Database | undefined, user: DeskUser): Promise<DeskUser> {
  if (!db || !mayPreview(user)) return user;
  const id = (request.headers.get('cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!id || !ROLE.test(id) || id === ADMIN) return user;
  const role = await getRole(db, id);
  return { who: user.who, canAct: true, access: role?.access ?? readAccess(id, '{}'), preview: { id, name: role?.name ?? null } };
}

type Looking = NonNullable<DeskUser['preview']>;

/** Whether a form came from a page drawn for another role. */
export const isMarked = (url: URL): boolean => url.searchParams.has(MARK);

const button = (role: string, label: string, look: string): string =>
  `<form class="seeas" method="post" action="${PREVIEW}"><input type="hidden" name="role" value="${e(role)}"><button class="btn ${look}" type="submit">${label}</button></form>`;

/** The way in, for a role that isn't Administrator. */
export const seeAs = (role: { id: string; name: string }, label = 'See the desk as this role'): string =>
  role.id === ADMIN ? '' : button(role.id, `${label}<span class="sr">: ${e(role.name)}</span>`, 'outline');

/** A page of the desk drawn for another role: a bar at the top that says so and leads back, and its forms marked. */
export function asPreview(html: string, role: Looking): string {
  const what = role.name === null ? 'The role you were looking as was deleted.' : `You're seeing the desk as <strong>${e(role.name)}</strong>.`;
  const bar = `<div class="looking" role="region" aria-label="Looking as another role"><p>${what} Nothing you press here is saved.</p>${button('', 'Back to your own view', '')}</div>`;
  return html
    .replace(/(<form\b[^>]*\bmethod="post"[^>]*\baction="\/desk[^"?#]*)(\?[^"#]*)?/g, (_, before: string, query = '') => `${before}${query ? `${query}&amp;` : '?'}${MARK}=1`)
    .replace('<header class="site">', () => `${bar}<header class="site">`);
}

/** What a press gets in place of being saved. */
export function notSavedPage(pack: Pack, looking: Looking | undefined): string {
  const inner = looking
    ? `<p>${looking.name === null ? 'You were seeing the desk as a role that has been deleted.' : `You're seeing the desk as <strong>${e(looking.name)}</strong>, which is only for looking. Someone with that role can press this.`}</p><p>To do it yourself, press <strong>Back to your own view</strong> first.</p>`
    : "<p>That page was from when you were seeing the desk as another role, which is only for looking. Open it again to do this yourself.</p>";
  return layout(pack, 'Nothing was saved · Staff desk', '/desk', `<main id="content"><div class="wrap"><h1>Nothing was saved</h1>${inner}<p><a class="btn outline" href="/desk">Go to Home</a></p></div></main>`);
}
