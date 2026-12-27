// The staff pages for who gets in and what they can do (docs/accounts.md): everyone with access, one
// person, and one role.

import type { BoardMail, MailOffice, Pack } from './types.ts';
import type { ListState } from './signin-list.ts';
import { ACCOUNT_MAX, type AccessChange, type AccountRow, type AccountText, type Role, type RoleText } from './accounts.ts';
import { dayOf, showDate } from './clocks.ts';
import { addressOf, HOLDER_NAME_MAX, type MailHolder } from './mail.ts';
import { escapeHtml as e } from './markdown.ts';
import { deskHead } from './pages-forms.ts';
import { problemsBox } from './pages-requests.ts';
import { seeAs } from './preview.ts';
import { layout, SOURCE_URL } from './render.ts';
import { timeZoneOf } from './requests.ts';
import { accessWords, ADMIN, AREA_IDS, AREAS, BOARD_AREAS, ROLE_AREAS, YES_NO, type Area, type DeskUser, type Level } from './roles.ts';

export const ACCOUNTS = '/desk/accounts';
export const officeHref = (office: string): string => `${ACCOUNTS}/mail/${office}`;
const GUIDE = `${SOURCE_URL}/blob/main/docs/accounts.md#letting-the-site-keep-the-sign-in-list`;
const UP: Array<[string, string]> = [[ACCOUNTS, 'Accounts and roles']];

const STYLE = `
.seeas{margin:10px 0 20px}.items .seeas{margin:10px 0 0}
.items{list-style:none;margin:0 0 16px;padding:0}
.items>li{display:flex;flex-wrap:wrap;gap:4px 16px;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)}
.items>li>div{flex:1 1 320px;min-width:0;overflow-wrap:anywhere}.items small{display:block;color:var(--muted)}
.items a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
.items .tags{flex:0 0 auto;display:flex;flex-wrap:wrap;gap:8px}
.accounts>section,.cols>div>section{margin-top:40px}
.accounts .meta{color:var(--muted);font-size:15px}
.version a{display:inline-flex;align-items:center;min-height:44px}
.pick{display:grid;gap:4px}form.stack .pick .radio{align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--line)}.pick .radio input{margin-top:2px}.pick small{display:block;color:var(--muted);font-size:15px}
.areas{display:grid;margin:0}.areas>div{display:grid;grid-template-columns:minmax(0,1fr) 210px;gap:4px 24px;align-items:center;padding:12px 0;border-bottom:1px solid var(--line)}
form.stack .areas label{margin:0}.areas dt{font-weight:700}.areas dd{margin:0}
@media (max-width:560px){.areas>div{grid-template-columns:minmax(0,1fr)}}
.tell{white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 16px;padding:14px 16px;background:var(--tint);border-radius:6px}
.press{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
`;

export interface AccountsContext {
  pack: Pack;
  user: DeskUser;
  notice: string;
  /** The site's own address, for what to tell someone new. */
  site: string;
}

/** The parts of the desk this site uses, so nobody is asked about one it doesn't have. */
function areasOn(pack: Pack): Area[] {
  const off: Partial<Record<Area, boolean>> = { reviews: !pack.reviews, people: !pack.community.signIn, forms: !pack.forms, map: !pack.map, neighbors: !(pack.community.neighbors || pack.community.neighborsTrial), mail: !pack.community.mail };
  if (!pack.board) for (const a of BOARD_AREAS) off[a] = true;
  if (!pack.board?.reports) off.reports = off.money = true;
  return AREA_IDS.filter((a) => !off[a]);
}

const page = (ctx: AccountsContext, title: string, inner: string, up: Array<[string, string]> = UP) =>
  layout(ctx.pack, `${title} · Staff desk`, '/desk', `<main id="content"><div class="wrap"><div class="accounts">${deskHead(title, up)}
${ctx.notice ? `<p role="status" class="callout">${e(ctx.notice)}</p>` : ''}${inner}</div></div></main>`, undefined, STYLE);

const button = (href: string, action: string, label: string, look = 'outline', more = '') =>
  `<form method="post" action="${href}">${more}<button class="btn ${look}" type="submit" name="action" value="${action}">${label}</button></form>`;
const dayText = (ctx: AccountsContext, at: string) => showDate(dayOf(timeZoneOf(ctx.pack), at)).replace(/^\w+, /, '');
const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);
const nameOf = (a: Pick<AccountRow, 'name' | 'email'>) => a.name || a.email;

const onList = (list: ListState | null, email: string) => Boolean(list && 'emails' in list && list.emails.includes(email));

/** Whether Cloudflare lets this address sign in, or null when that isn't known. */
function canSignIn(list: ListState | null, email: string): boolean | null {
  if (!list || 'problem' in list) return null;
  if (list.out.includes(email)) return false;
  if (list.emails.includes(email)) return list.stricter ? null : true;
  return list.wider ? null : false;
}

const STRICTER = "The list also asks for more than an address, or keeps some people out by a rule. This page doesn't check those: look at them in Cloudflare.";
const BY_HAND = 'In Cloudflare, open Zero Trust, then Access controls, then Policies. Open the policy that lets staff in';

const CHANGES: Record<string, string> = {
  'access:add': 'Gave access to',
  'access:change': 'Changed',
  'access:end': 'Took access away from',
  'access:list': 'Put on the sign-in list:',
  'access:unlist': 'Took off the sign-in list:',
  'access:role': 'Changed the role',
  'access:role-add': 'Added the role',
  'access:role-remove': 'Deleted the role',
  'access:mail-give': 'Gave an address to',
  'access:mail-take': 'Took an address back from',
  'access:agents-on': 'Opened to AI agents:',
  'access:agents-off': 'Closed to AI agents:',
};

function changeList(ctx: AccountsContext, changes: AccessChange[]): string {
  if (!changes.length) return '<p>Nothing yet.</p>';
  return `<ul class="items">${changes.map((c) => `<li><div>${e(CHANGES[c.action] || c.action)} ${e(c.target)}<small>${e(dayText(ctx, c.at))} · ${e(c.actor)}</small></div></li>`).join('')}</ul>`;
}

export interface AccountsView {
  /** The people the site's settings name. */
  listed: DeskUser[];
  accounts: AccountRow[];
  roles: Role[];
  changes: AccessChange[];
  /** Cloudflare's sign-in list, or null when the site has no key for it. */
  list: ListState | null;
  /** Who holds the board's shared addresses now. */
  holders: MailHolder[];
}

/** The board's shared addresses, each with who has it. */
function mailList(ctx: AccountsContext, holders: MailHolder[]): string {
  const mail = ctx.pack.community.mail;
  if (!mail) return '';
  const row = (o: MailOffice) => {
    const has = holders.filter((h) => h.office === o.id);
    return `<li><div><a href="${officeHref(o.id)}">${e(addressOf(mail, o.id))}</a><small>${has.length ? e(has.map((h) => h.name).join(', ')) : 'Nobody has it. Its email waits under Mail.'}</small></div><span class="tags">${has.length ? `<span class="badge">${people(has.length)}</span>` : '<span class="badge owner">Nobody</span>'}</span></li>`;
  };
  return `<section aria-labelledby="h-mail"><h2 id="h-mail">Shared addresses</h2><p>These belong to the board, not to a person. Whoever has one gets its email in their own mailbox and answers from there. When someone new takes over, change it here, and the old email stays under <a href="/desk/mail?show=all">Mail</a>.</p>
<ul class="items">${mail.offices.map(row).join('')}</ul></section>`;
}

export interface OfficeView {
  mail: BoardMail;
  office: MailOffice;
  /** Everyone who has or had it, the present ones first. */
  holders: MailHolder[];
  /** Everyone who can open the staff desk now, by email. */
  people: string[];
  names: Map<string, string>;
  typed: { email: string; name: string };
  problems: string[];
}

/** One shared address: who has it, who had it, and giving it to someone. */
export function officePage(ctx: AccountsContext, v: OfficeView): string {
  const { canAct, who } = ctx.user;
  const own = addressOf(v.mail, v.office.id);
  const here = officeHref(v.office.id);
  const now = v.holders.filter((h) => !h.ended_at);
  const past = v.holders.filter((h) => h.ended_at);
  const free = v.people.filter((email) => !now.some((h) => h.email === email));
  const holder = (h: MailHolder) => `<li><div><strong>${e(h.name)}${h.email === who ? ' (you)' : ''}</strong><small>${e(h.email)} · since ${e(dayText(ctx, h.started_at))}</small>${v.people.includes(h.email) ? '' : '<small>They can\'t open the staff desk now, so nothing is sent to them.</small>'}</div>${canAct ? button(here, 'take', `Take it back<span class="sr"> from ${e(h.name)}</span>`, 'outline', `<input type="hidden" name="holder" value="${h.id}">`) : ''}</li>`;
  const label = (email: string) => (v.names.get(email) ? `${v.names.get(email)} (${email})` : email);
  // People named in the settings have no name here, and an email address is no name to send outside.
  const named = free.filter((email) => v.names.get(email)).length;
  const nameHint = !named ? 'People outside see it.' : `People outside see it. Leave it empty to use their name from Accounts and roles.${named < free.length ? ' If the list above shows only an email address, type their name here.' : ''}`;
  const give = !canAct ? '' : `<section aria-labelledby="h-give"><h2 id="h-give">Give it to someone</h2>${free.length
    ? `<form class="stack" method="post" action="${here}"><div><label for="email">Person <span class="hint">Anyone who can open the staff desk. <a href="${ACCOUNTS}/new">Add someone</a> first if they aren't here.</span></label><select id="email" name="email" required><option value="">Choose</option>${free.map((email) => `<option value="${e(email)}"${email === v.typed.email ? ' selected' : ''}>${e(label(email))}</option>`).join('')}</select></div>
<div><label for="name">Name on what they send <span class="hint">${nameHint}</span></label><input id="name" name="name" type="text"${named ? '' : ' required'} maxlength="${HOLDER_NAME_MAX}" autocomplete="off" value="${e(v.typed.name)}"></div>
<div><button class="btn" type="submit" name="action" value="give">Give it to them</button></div></form>`
    : `<p>Everyone who can open the staff desk has it. <a href="${ACCOUNTS}/new">Add someone</a> first to give it to them.</p>`}</section>`;
  const tell = `You now have ${own}.

Email to it comes to your own mailbox. Press Reply to answer. Your answer goes out from ${own}, and nobody outside sees your own address.

To write to someone new, send an email to ${own} with this on the first line:
To: name@example.org

Everything is kept with the board's records, so you can delete your copies.`;
  return page(ctx, own, `<p>Email to this address is kept with the board's records, and a copy goes to everyone below.</p>${problemsBox(v.problems)}
<section aria-labelledby="h-now"><h2 id="h-now">Who has it</h2>${now.length ? `<ul class="items">${now.map(holder).join('')}</ul>` : `<p class="callout">Nobody has it right now. Its email is kept under <a href="/desk/mail?office=${e(v.office.id)}">Mail</a>, and whoever reads the board's mail gets a note about each one.</p>`}</section>
${give}
<section class="card" aria-labelledby="h-tell"><h2 id="h-tell" style="font-size:21px">What to tell them</h2><p>The site doesn't write to them. Send this yourself.</p><p class="tell">${e(tell)}</p></section>
${past.length ? `<details><summary>Had it before (${past.length})</summary><ul class="items">${past.map((h) => `<li><div><strong>${e(h.name)}</strong><small>${e(h.email)} · ${e(dayText(ctx, h.started_at))} to ${e(dayText(ctx, h.ended_at!))}</small></div></li>`).join('')}</ul></details>` : ''}`);
}

/** Which commit of Porchlight the site runs. It's here because only administrators open this page. */
function versionSection(ctx: AccountsContext): string {
  const { commit } = ctx.pack;
  return `<section aria-labelledby="h-version"><h2 id="h-version">The version this site runs</h2>${commit
    ? `<p class="version">Porchlight commit <a href="${SOURCE_URL}/commit/${e(commit.id)}">${e(commit.id.slice(0, 7))}</a>, from <span>${e(dayText(ctx, commit.at))}</span>.</p>`
    : "<p>This site wasn't built from a Git checkout of Porchlight, so it can't tell which version it is.</p>"}</section>`;
}

export function accountsPage(ctx: AccountsContext, v: AccountsView): string {
  const { canAct, who } = ctx.user;
  const on = areasOn(ctx.pack);
  const role = new Map(v.roles.map((r) => [r.id, r]));
  const named = new Set(v.listed.map((u) => u.who));
  const you = (email: string) => (email === who ? ' (you)' : '');
  const cant = (email: string) => (canSignIn(v.list, email) === false ? '<span class="badge owner">Can\'t sign in yet</span>' : '');
  const now = v.accounts.filter((a) => !a.ended_at);
  const past = v.accounts.filter((a) => a.ended_at);
  const person = (a: AccountRow) => `<li><div><a href="${ACCOUNTS}/${a.id}">${e(nameOf(a))}${you(a.email)}</a><small>${e([a.name ? a.email : '', a.seen_on ? `last here ${showDate(a.seen_on)}` : 'not here yet'].filter(Boolean).join(' · '))}</small></div>
<span class="tags">${named.has(a.email) ? '<span class="badge owner">Named in the settings</span>' : cant(a.email)}<span class="badge">${e(role.get(a.role)?.name || 'No role')}</span></span></li>`;
  const keeper = (u: DeskUser) => `<li><div><strong>${e(u.who)}${you(u.who)}</strong><small>Named in the site's settings</small></div><span class="tags">${cant(u.who)}<span class="badge">${u.requestsOnly ? 'Requests only' : 'Everything'}</span></span></li>`;

  const known = v.list && 'emails' in v.list ? v.list : null;
  const strangers = known ? known.emails.filter((email) => !known.out.includes(email) && !named.has(email) && !now.some((a) => a.email === email)) : [];
  const list = !v.list
    ? `<p>Adding someone here takes one more step: they also have to be on Cloudflare's sign-in list. ${BY_HAND}, and add their address there. Each person's page says what's left to do.</p>
<p>The site can do that step itself, with a key that opens that one list. <a href="${GUIDE}">The guide says how.</a></p>`
    : 'problem' in v.list
      ? `<p class="callout"><strong>The list couldn't be read.</strong> ${e(v.list.problem)}</p><p>Roles still work. Until the list answers, this page can't say who is able to sign in.</p>`
      : `<p>Cloudflare checks who someone is before the site opens. This page keeps that list in step: it adds people when you add them here, and takes off the ones it added when you take their access away.</p>
${strangers.length ? `<p>These addresses can sign in and have no role, so the staff desk is closed to them: ${strangers.map((s) => `<strong>${e(s)}</strong>`).join(', ')}. Give them a role, or take them off the list in Cloudflare.</p>` : ''}${v.list.wider ? '<p>The list also has rules that aren\'t single addresses, such as a whole domain. Change those in Cloudflare.</p>' : ''}${v.list.stricter ? `<p>${STRICTER}</p>` : ''}`;

  const inner = `<p>Who gets onto the staff desk, and what each person can do there. Residents have their own sign-in and aren't on this page.</p>
<section aria-labelledby="h-people"><div class="titlebar"><h2 id="h-people">People</h2>${canAct ? `<p><a class="btn" href="${ACCOUNTS}/new">Add someone</a></p>` : ''}</div>
<ul class="items">${v.listed.map(keeper).join('')}${now.map(person).join('')}</ul>
<p class="meta">The people named in the site's settings can't be changed here, so nobody can lock them out. To change one, edit the site's settings in Cloudflare.</p>
${past.length ? `<details><summary>No longer have access (${past.length})</summary><ul class="items">${past.map((a) => `<li><div><a href="${ACCOUNTS}/${a.id}">${e(nameOf(a))}</a><small>${e([a.name ? a.email : '', `until ${dayText(ctx, a.ended_at!)}`].filter(Boolean).join(' · '))}</small></div><span class="tags">${onList(v.list, a.email) && a.listed ? '<span class="badge owner">Still on the sign-in list</span>' : ''}</span></li>`).join('')}</ul></details>` : ''}</section>
<section aria-labelledby="h-roles"><div class="titlebar"><h2 id="h-roles">Roles</h2>${canAct ? `<p><a class="btn outline" href="${ACCOUNTS}/roles/new">Add a role</a></p>` : ''}</div>
<p>A role says what someone opens. Change a role, and it changes for everyone who has it.${canAct ? ' To check that it opens what they need, see the desk as they do.' : ''}</p>
<ul class="items">${v.roles.map((r) => `<li><div><a href="${ACCOUNTS}/roles/${e(r.id)}">${e(r.name)}</a><p style="margin:0">${e(accessWords(r.access, on))}</p>${r.about ? `<small>${e(r.about)}</small>` : ''}${canAct ? seeAs(r) : ''}</div><span class="tags"><span class="badge${r.people ? '' : ' ask'}">${r.people ? people(r.people) : 'Nobody'}</span></span></li>`).join('')}</ul></section>
${mailList(ctx, v.holders)}
<section aria-labelledby="h-list"><h2 id="h-list">The sign-in list</h2>${list}</section>
<section aria-labelledby="h-log"><h2 id="h-log">What changed lately</h2>${changeList(ctx, v.changes)}</section>
${versionSection(ctx)}`;
  return page(ctx, 'Accounts and roles', inner, []);
}

/** The part of the form that a new person and one who has access share. */
function personFields(ctx: AccountsContext, roles: Role[], t: AccountText): string {
  const on = areasOn(ctx.pack);
  return `<div><label for="name">Name <span class="hint">Optional. Only administrators see it.</span></label><input id="name" name="name" type="text" maxlength="${ACCOUNT_MAX.name}" autocomplete="off" value="${e(t.name)}"></div>
<fieldset><legend>Role</legend><div class="pick">${roles
    .map((r) => `<label class="radio"><input type="radio" name="role" value="${e(r.id)}" required${r.id === t.role ? ' checked' : ''}> <span><strong>${e(r.name)}</strong> <small>${e(accessWords(r.access, on))}</small></span></label>`)
    .join('')}</div></fieldset>
<label class="radio"><input type="checkbox" name="notices" value="1"${t.notices ? ' checked' : ''}> <span>Email them about new requests and messages${on.includes('neighbors') ? ', and what neighbors report' : ''}, if their role opens them</span></label>`;
}

export function addPage(ctx: AccountsContext, roles: Role[], t: AccountText, problems: string[]): string {
  if (!ctx.user.canAct) return page(ctx, 'Add someone', '<p>This sign-in can look at accounts but not add one.</p>');
  return page(ctx, 'Add someone', `<p>They can open the staff desk once they sign in with this address. Nothing is sent to them: the next page gives you something to send.</p>${problemsBox(problems)}
<form class="stack" method="post" action="${ACCOUNTS}/new"><div><label for="email">Email address <span class="hint">The one they'll sign in with. Use a personal one, not one that several people share.</span></label><input id="email" name="email" type="email" maxlength="${ACCOUNT_MAX.email}" autocomplete="off" required value="${e(t.email)}"></div>
${personFields(ctx, roles, t)}
<div><button class="btn" type="submit">Give them access</button></div></form>`);
}

export interface AccountView {
  account: AccountRow;
  roles: Role[];
  /** What someone typed that couldn't be saved. */
  typed: AccountText | null;
  problems: string[];
  /** Set when the site's settings name this address too, which decides what they open. */
  named: DeskUser | null;
  list: ListState | null;
  /** How many of their calendar links still work. */
  links: number;
  /** The board's shared addresses they have now. */
  offices: string[];
  changes: AccessChange[];
}

/** Whether they can sign in, and what to do about it. */
function signInCard(ctx: AccountsContext, v: AccountView): string {
  const { account: a, list } = v;
  const { canAct } = ctx.user;
  const here = `${ACCOUNTS}/${a.id}`;
  const can = canSignIn(list, a.email);
  let inner: string;
  if (!list) {
    inner = a.ended_at
      ? `<p>The staff desk is closed to them. They may still be able to sign in to the site. ${BY_HAND}, and take <strong>${e(a.email)}</strong> off it.</p>`
      : `<p><strong>One more step, if you haven't done it.</strong> ${BY_HAND}, and add <strong>${e(a.email)}</strong> under Include. Until then, Cloudflare won't let them sign in.</p>`;
  } else if ('problem' in list) {
    inner = `<p><strong>Cloudflare's sign-in list couldn't be read.</strong> ${e(list.problem)}</p>${canAct ? (a.ended_at ? button(here, 'unlist', 'Try to take them off it') : button(here, 'list', 'Try to put them on it')) : ''}`;
  } else if (a.ended_at) {
    inner = list.emails.includes(a.email)
      ? `<p><strong>Still on Cloudflare's sign-in list.</strong> ${a.listed ? "It couldn't be changed when their access was taken away." : 'They were on it before they were added here, so it was left as it was.'} The staff desk is closed to them either way.</p>${canAct && !v.named ? button(here, 'unlist', 'Take them off the list') : ''}`
      : "<p>They aren't on Cloudflare's sign-in list.</p>";
  } else if (list.out.includes(a.email)) {
    inner = `<p><strong>They can't sign in.</strong> Cloudflare's list has this address under "Exclude", which keeps it out. ${BY_HAND}, and take it off there.</p>`;
  } else if (onList(list, a.email)) inner = `<p>They're on Cloudflare's sign-in list${list.stricter ? `. ${STRICTER}` : ', so they can sign in.'}</p>`;
  else inner = `<p><strong>${can === null ? 'Not on Cloudflare\'s sign-in list by name.' : 'They can\'t sign in yet.'}</strong> ${can === null ? 'The list has wider rules that may let them in, such as a whole domain.' : "They aren't on Cloudflare's sign-in list."}</p>${canAct ? button(here, 'list', 'Put them on the list', can === null ? 'outline' : '') : ''}`;
  return `<section class="card" aria-labelledby="h-signin"><h2 id="h-signin" style="font-size:21px">Signing in</h2>${inner}</section>`;
}

/** Words to send to someone new. A person sends them. */
function tellCard(ctx: AccountsContext, a: AccountRow, role: Role | undefined): string {
  const site = ctx.pack.community.shortName;
  const text = `You can now use the ${site} staff desk.

1. Go to ${ctx.site}/desk
2. Sign in with this email address: ${a.email}

What it opens for you: ${role ? accessWords(role.access, areasOn(ctx.pack)) : ''}
${ctx.pack.community.visits ? '\nThe site keeps count of the days staff sign in and how often they save something, and administrators can see it by name.\n' : ''}
If the sign-in page doesn't let you in, reply to this email.`;
  const mail = `mailto:${encodeURIComponent(a.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(`Your access to the ${site} staff desk`)}&body=${encodeURIComponent(text)}`;
  return `<section class="card" aria-labelledby="h-tell"><h2 id="h-tell" style="font-size:21px">What to tell them</h2><p>The site doesn't write to them. Send this yourself.</p><p class="tell">${e(text)}</p><a class="btn outline" href="${e(mail)}">Open it in your email</a></section>`;
}

export function accountPage(ctx: AccountsContext, v: AccountView): string {
  const { account: a } = v;
  const here = `${ACCOUNTS}/${a.id}`;
  const role = v.roles.find((r) => r.id === a.role);
  const { canAct, who } = ctx.user;
  const self = a.email === who;
  const log = `<section aria-labelledby="h-log"><h2 id="h-log">What changed</h2>${changeList(ctx, v.changes)}</section>`;
  const top = `${a.name ? `<p>${e(a.email)}</p>` : ''}${problemsBox(v.problems)}`;
  if (a.ended_at) {
    return page(ctx, nameOf(a), `${top}<p>Their access was taken away on ${e(dayText(ctx, a.ended_at))} by ${e(a.ended_by || 'someone')}. What they wrote is still here.</p>
${canAct ? `<p><a class="btn outline" href="${ACCOUNTS}/new?again=${a.id}">Give them access again</a></p>` : ''}
${signInCard(ctx, v)}${log}`);
  }
  const namedNote = v.named ? `<p class="callout"><strong>The site's settings name this address too.</strong> The settings come first, so they open ${v.named.requestsOnly ? 'requests only' : 'everything'}, whatever the role here says.</p>` : '';
  const mail = ctx.pack.community.mail;
  const shared = mail && v.offices.length ? `<p>Has ${v.offices.map((o) => `<a href="${officeHref(o)}">${e(addressOf(mail, o))}</a>`).join(' and ')}.</p>` : '';
  const facts = `<p><strong>${e(role?.name || 'No role')}.</strong> ${role ? e(accessWords(role.access, areasOn(ctx.pack))) : ''}</p><p class="meta">Added ${e(dayText(ctx, a.added_at))} by ${e(a.added_by)}. ${a.seen_on ? `Last here ${e(showDate(a.seen_on))}.` : 'Not here yet.'}</p>${shared}${role && canAct && !self && !v.named ? seeAs(role) : ''}`;
  const t: AccountText = v.typed ?? { email: a.email, name: a.name, role: a.role, notices: a.notices === 1 };
  const form = self
    ? '<p class="card">This is your own access. Another administrator can change it.</p>'
    : !canAct
      ? ''
      : `<section aria-labelledby="h-change"><h2 id="h-change">Change it</h2><form class="stack" method="post" action="${here}"><input type="hidden" name="seen" value="${a.rev}">${personFields(ctx, v.roles, t)}
<div><button class="btn" type="submit" name="action" value="save">Save</button></div></form></section>`;
  const stops = [v.links ? `${v.links === 1 ? 'The calendar link they made stops' : `The ${v.links} calendar links they made stop`} working.` : '', mail && v.offices.length ? `${v.offices.map((o) => addressOf(mail, o)).join(' and ')} ${v.offices.length === 1 ? 'is' : 'are'} taken back too.` : '', 'What they wrote stays.'].filter(Boolean).join(' ');
  const end = self || !canAct ? '' : `<section aria-labelledby="h-end"><h2 id="h-end">Take their access away</h2><details><summary>Take access away from ${e(nameOf(a))}</summary><p>The staff desk closes to them right away, even if they're signed in. ${stops} You can give it back later.</p>${button(here, 'end', 'Take their access away', '')}</details></section>`;
  return page(ctx, nameOf(a), `${top}${namedNote}<div class="cols" style="margin-top:16px"><div>${facts}${form}${end}</div><aside>${signInCard(ctx, v)}${self ? '' : tellCard(ctx, a, role)}</aside></div>${log}`);
}

const LEVEL_NAMES: Record<Level, string> = { none: 'Closed', look: 'Look', change: 'Look and change' };
const levelName = (a: Area, level: Level) => (YES_NO.includes(a) ? (level === 'none' ? 'Closed' : 'Open') : LEVEL_NAMES[level]);

/** One role. `role` is null for a new one; `t` is null when what someone typed was turned away as out of date. */
export function rolePage(ctx: AccountsContext, role: Role | null, t: RoleText | null, problems: string[]): string {
  const on = ROLE_AREAS.filter((a) => areasOn(ctx.pack).includes(a));
  const shown: RoleText = t ?? role!;
  const title = role ? role.name : 'Add a role';
  const locked = role?.id === ADMIN || !ctx.user.canAct;
  const held = role?.people ? `<p>${people(role.people)} ${role.people === 1 ? 'has' : 'have'} this role.${locked ? '' : ' What you save changes for them right away.'}</p>` : role ? '<p>Nobody has this role.</p>' : '';
  if (locked) {
    if (!role) return page(ctx, title, '<p>This sign-in can look at roles but not add one.</p>');
    const why = role.id === ADMIN ? '<p>It opens every part of the desk, new ones included, and it can\'t be changed.</p>' : '';
    return page(ctx, title, `<p>${e(role.about)}</p>${why}${held}<dl class="areas">${on.map((a) => `<div><dt>${e(AREAS[a].name)}</dt><dd>${levelName(a, role.access[a])}</dd></div>`).join('')}</dl>`);
  }
  const area = (a: Area) => {
    const levels: Level[] = YES_NO.includes(a) ? ['none', 'change'] : ['none', 'look', 'change'];
    return `<div><label for="area-${a}">${e(AREAS[a].name)} <span class="hint">${e(AREAS[a].about)}</span></label><select id="area-${a}" name="area-${a}">${levels.map((l) => `<option value="${l}"${shown.access[a] === l ? ' selected' : ''}>${levelName(a, l)}</option>`).join('')}</select></div>`;
  };
  const here = `${ACCOUNTS}/roles/${role ? e(role.id) : 'new'}`;
  const after = role
    ? `<div class="press"><a class="btn outline" href="${ACCOUNTS}/roles/new?from=${e(role.id)}">Start a new role from this one</a>${role.people ? '' : button(here, 'delete', 'Delete this role')}</div>`
    : '';
  return page(ctx, title, `${held}${role ? seeAs(role) : ''}${problemsBox(problems)}
<form class="stack" method="post" action="${here}">${role ? `<input type="hidden" name="seen" value="${role.rev}">` : ''}
<div><label for="name">Name</label><input id="name" name="name" type="text" maxlength="${ACCOUNT_MAX.role}" autocomplete="off" required value="${e(shown.name)}"></div>
<div><label for="about">What it's for <span class="hint">Optional. One line.</span></label><input id="about" name="about" type="text" maxlength="${ACCOUNT_MAX.about}" autocomplete="off" value="${e(shown.about)}"></div>
<fieldset><legend>What it opens</legend><div class="areas">${on.map(area).join('')}</div></fieldset>
<p class="meta" style="margin:0">Accounts and roles come only with the Administrator role.</p>
<div><button class="btn" type="submit" name="action" value="save">${role ? 'Save' : 'Add the role'}</button></div></form>${after}`);
}
