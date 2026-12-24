// The addresses for who gets in and what they can do: /desk/accounts, a page for each person and one
// for each role (docs/accounts.md). index.ts checks the staff sign-in first, and only administrators
// get here. What's saved here counts at once. Cloudflare's sign-in list is changed after, so when that
// fails the page says so and offers to try again.

import type { AccessSettings } from './access.ts';
import type { AnswerHttp } from './answer-routes.ts';
import type { Database } from './db.ts';
import type { ListState, SignInList } from './signin-list.ts';
import type { Pack } from './types.ts';
import { listedUser, requestsList, staffList } from './access.ts';
import {
  accessChanges, accountFor, accountProblems, addAccount, addRole, breaksPromise, calendarLinks, changeAccount, deleteRole, endAccount, getAccount, getRole, inTurn, listAccounts, listRoles, noteListed, readAccount, readRole,
  roleOf, roleProblems, saveRole, STALE_ACCOUNT, type AccountRow, type AccountText, type Role, type RoleText,
} from './accounts.ts';
import { today } from './clocks.ts';
import { ACCOUNTS, accountPage, accountsPage, addPage, rolePage } from './pages-accounts.ts';
import { timeZoneOf } from './requests.ts';
import { ADMIN, readAccess, type DeskUser } from './roles.ts';
import { normalizeEmail } from './signin.ts';

const PERSON = /^\/desk\/accounts\/(\d{1,9})$/;
const ROLE = /^\/desk\/accounts\/roles\/(new|[a-z0-9-]{1,40})$/;

export const isAccountsPath = (path: string): boolean => path === ACCOUNTS || path.startsWith(`${ACCOUNTS}/`);

const NOTICES: Record<string, string> = {
  added: 'Added. They can open the desk as soon as they can sign in.',
  'added-not-listed': "They have a role now, but Cloudflare's sign-in list didn't change. See below.",
  already: 'This person has access already. Change their role here.',
  saved: 'Saved. It counts from their next click.',
  listed: "They're on the sign-in list.",
  unlisted: "They're off the sign-in list.",
  ended: 'Their access is taken away. The desk is closed to them now.',
  'ended-still-listed': "The desk is closed to them now, but Cloudflare's sign-in list didn't change. See below.",
  'role-added': 'The role is ready. Give it to someone from their page, or when you add them.',
  'role-saved': 'Saved. It counts from the next click of everyone with this role.',
  'role-deleted': 'The role is deleted.',
};

export async function staffAccountRoutes(
  request: Request, url: URL, path: string, db: Database, pack: Pack, user: DeskUser, http: AnswerHttp, settings: AccessSettings, list: SignInList | null, now = new Date(),
): Promise<Response> {
  const isPost = request.method === 'POST';
  const form = isPost ? await http.readForm(request) : null;
  if (isPost && !form) return http.refused(400, 'That form could not be read.');
  // A form can take a while to arrive, and this person's own access may have gone since.
  if (isPost && user.access && (await roleOf(db, user.who, today(timeZoneOf(pack), now)))?.accounts !== 'change') return http.refused(403, 'Your access has changed. Open the desk again.');
  const action = String(form?.get('action') || '');
  const did = url.searchParams.get('did') || '';
  const notice = !isPost && Object.hasOwn(NOTICES, did) ? NOTICES[did] : '';
  const ctx = { pack, user, notice, site: url.origin };
  const manager = pack.community.contacts.manager?.email;
  const read = async (): Promise<ListState | null> => (list ? list.read() : null);

  if (path === ACCOUNTS) {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const [accounts, roles, changes, onList] = await Promise.all([listAccounts(db), listRoles(db), accessChanges(db), read()]);
    return http.page(accountsPage(ctx, { listed: [...staffList(settings), ...requestsList(settings)].map((email) => listedUser(settings, email)!), accounts, roles, changes, list: onList }));
  }

  if (path === `${ACCOUNTS}/new`) {
    const roles = await listRoles(db);
    const again = Number(url.searchParams.get('again')) || 0;
    const before = !isPost && again ? await getAccount(db, again) : null;
    const typed: AccountText = form ? readAccount(form) : { email: before?.email || '', name: before?.name || '', role: roles.some((r) => r.id === before?.role) ? before!.role : '', notices: before?.notices === 1 };
    if (!isPost) return http.page(addPage(ctx, roles, typed, []));
    const problems = accountProblems(typed, roles);
    if (problems.length) return http.page(addPage(ctx, roles, typed, problems), 422);
    const email = normalizeEmail(typed.email)!;
    const role = roles.find((r) => r.id === typed.role)!;
    const named = listedUser(settings, email);
    if (named) problems.push(`${email} has access already: it's named in the site's settings in Cloudflare and opens ${named.requestsOnly ? 'requests' : 'everything'}. Change it there.`);
    else problems.push(...[await breaksPromise(db, manager, email, role.access)].filter((x) => x !== null));
    if (problems.length) return http.page(addPage(ctx, roles, typed, problems), 422);
    const id = await addAccount(db, typed, role, user.who, manager, now);
    if (id === null) {
      const has = await accountFor(db, email);
      if (has) return http.redirect(`${ACCOUNTS}/${has.id}?did=already`);
      return http.page(addPage(ctx, await listRoles(db), typed, [(await breaksPromise(db, manager, email, role.access)) || STALE_ACCOUNT]), 409);
    }
    return http.redirect(`${ACCOUNTS}/${id}?did=${list && (await putOn(db, list, { id, email }, user.who, now)) ? 'added-not-listed' : 'added'}`);
  }

  const one = PERSON.exec(path);
  if (one) {
    const a = await getAccount(db, Number(one[1]));
    if (!a) return http.notFound();
    const here = `${ACCOUNTS}/${a.id}`;
    const roles = await listRoles(db);
    const named = listedUser(settings, a.email);
    const page = async (problems: string[], typed: AccountText | null = null, status = 200) =>
      http.page(accountPage(ctx, { account: a, roles, typed, problems, named, list: await read(), links: await calendarLinks(db, a.email), changes: await accessChanges(db, a.email) }), status);
    if (!isPost) return page([]);
    if (action === 'list' || action === 'unlist') {
      if (!list) return page(["The site has no key for Cloudflare's sign-in list, so change it there."], null, 422);
      // Someone with a role stays on the list: taking the role away is what closes the desk.
      if ((action === 'list') === Boolean(a.ended_at) || (action === 'unlist' && named)) return page([STALE_ACCOUNT], null, 409);
      const problem = action === 'list' ? await putOn(db, list, a, user.who, now) : await takeOff(db, list, a, user.who, now);
      return problem ? page([problem], null, 502) : http.redirect(`${here}?did=${action}ed`);
    }
    if (a.email === user.who) return http.refused(403, "You can't change your own access. Ask another administrator.");
    if (a.ended_at) return page([STALE_ACCOUNT], null, 409);
    if (action === 'end') {
      await endAccount(db, a, user.who, now);
      // Someone the settings name still needs to sign in, and someone who was on the list before the app
      // put them there may be there for another reason.
      const problem = list && !named ? await takeOff(db, list, a, user.who, now, true) : null;
      return http.redirect(`${here}?did=${problem ? 'ended-still-listed' : 'ended'}`);
    }
    if (action !== 'save') return http.refused(400, 'Unknown action.');
    const typed: AccountText = { ...readAccount(form!), email: a.email };
    const problems = accountProblems(typed, roles);
    const role = roles.find((r) => r.id === typed.role);
    if (role) problems.push(...[await breaksPromise(db, manager, a.email, role.access)].filter((x) => x !== null));
    if (problems.length) return page(problems, typed, 422);
    if (await changeAccount(db, a, typed, role!, Number(form!.get('seen')), user.who, manager, now)) return http.redirect(`${here}?did=saved`);
    return page([(await breaksPromise(db, manager, a.email, role!.access)) || STALE_ACCOUNT], null, 409);
  }

  const which = ROLE.exec(path)?.[1];
  const role = which && which !== 'new' ? await getRole(db, which) : null;
  if (!which || (which !== 'new' && !role)) return http.notFound();
  const from = !role && !isPost ? await getRole(db, String(url.searchParams.get('from') || '')) : null;
  const start = { name: '', about: '', access: from?.access ?? readAccess('', '{}') };
  if (!isPost) return http.page(rolePage(ctx, role, role ?? start, []));
  if (role?.id === ADMIN) return http.refused(403, "The Administrator role opens everything and can't be changed.");
  if (role && action === 'delete') {
    return (await deleteRole(db, role, user.who, now)) ? http.redirect(`${ACCOUNTS}?did=role-deleted`) : http.page(rolePage(ctx, role, role, ['Someone has this role. Give them another one first.']), 409);
  }
  /** What's wrong when the manager holds this role and it would open what senders were promised they can't read. */
  const promised = async (r: Role, t: RoleText) => (manager && (await holds(db, manager, r)) ? breaksPromise(db, manager, manager.trim().toLowerCase(), t.access) : null);
  const typed = readRole(form!, role?.access);
  const problems = roleProblems(typed, (await listRoles(db)).filter((r) => r.id !== role?.id));
  if (role) problems.push(...[await promised(role, typed)].filter((x) => x !== null));
  if (problems.length) return http.page(rolePage(ctx, role, typed, problems), 422);
  if (!role) return http.redirect(`${ACCOUNTS}/roles/${await addRole(db, typed, user.who, now)}?did=role-added`);
  if (await saveRole(db, role, typed, Number(form!.get('seen')), user.who, manager, now)) return http.redirect(`${ACCOUNTS}/roles/${role.id}?did=role-saved`);
  return http.page(rolePage(ctx, (await getRole(db, role.id)) ?? role, null, [(await promised(role, typed)) || STALE_ACCOUNT]), 409);
}

const holds = async (db: Database, email: string, role: Role) => (await accountFor(db, email.trim().toLowerCase()))?.role === role.id;

/** Puts someone on the sign-in list. Returns what went wrong, or null. */
async function putOn(db: Database, list: SignInList, a: Pick<AccountRow, 'id' | 'email'>, actor: string, now: Date): Promise<string | null> {
  const done = await inTurn(db, async () => {
    // Someone may have taken their access away while this waited for its turn.
    if ((await getAccount(db, a.id))?.ended_at) return null;
    const added = await list.add(a.email);
    if (added === 'done') await noteListed(db, a.id, true, a.email, actor, now);
    return added;
  });
  return done && typeof done === 'object' ? done.problem : null;
}

/** Takes someone off the sign-in list, or only if the app put them there. Returns what went wrong, or null. */
async function takeOff(db: Database, list: SignInList, a: Pick<AccountRow, 'id' | 'email'>, actor: string, now: Date, onlyOurs = false): Promise<string | null> {
  const done = await inTurn(db, async () => {
    // As it is now: someone may have been put on the list, or given their access back, while this waited for its turn.
    const fresh = await getAccount(db, a.id);
    if (!fresh?.ended_at || (onlyOurs && !fresh.listed)) return null;
    const removed = await list.remove(a.email);
    if (typeof removed !== 'object') await noteListed(db, a.id, false, removed === 'done' ? a.email : '', actor, now);
    return removed;
  });
  return done && typeof done === 'object' ? done.problem : null;
}
