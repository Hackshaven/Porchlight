// Pages for resident sign-in and the signed-in "Your home" page.
// Everything here is private: it's served with no-store and never cached.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { hasFixes, layout, staffDoor, swatch, WHO_LABEL } from './render.ts';
import { KINDS, type DeskRow } from './requests.ts';
import { boardOnlyBadge, dueText, stampText, statusBadge } from './pages-requests.ts';
import { HOME_ROLES, type HomeRow } from './homes.ts';
import { CODE_MINUTES, PER_EMAIL, type Person } from './signin.ts';

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;
const h2 = (id: string, text: string) => `<h2 id="${id}" style="font-size:24px">${e(text)}</h2>`;

export const SIGNIN_PROBLEMS = {
  email: 'Check the email address.',
  limited: `We've already sent ${PER_EMAIL} codes to that address in the last ${CODE_MINUTES} minutes. Use the newest email, or try again in ${CODE_MINUTES} minutes.`,
  many: "We've sent a lot of codes to that address today. Open the link in the newest email, or try again in an hour.",
  linkOnly: "There were too many wrong codes for this address today, so codes are off until tomorrow. Open the link in the email instead. It signs you in on the phone or computer you open it on.",
  'known-only': "Sign-in is busy right now. If you've signed in here before, look for an email from us and open the link in it. If none comes, or you're new here, please try again in an hour. You can still send a request without signing in.",
  failed: "We couldn't send the email just now. Please try again later.",
} as const;

export const SIGNIN_NOTICES = {
  out: "You're signed out.",
  everywhere: "You're signed out on every phone and computer.",
  expired: 'That code or link has expired or was already used. Ask for a new one.',
  needed: 'Sign in to see your home page.',
  neighbors: 'Sign in to see neighbor cards and your messages.',
} as const;

function problemBox(text: string): string {
  return text ? `<div class="problems" role="alert"><p style="margin:0">${e(text)}</p></div>` : '';
}

function noticeBox(text: string): string {
  return text ? `<p role="status" class="callout">${e(text)}</p>` : '';
}

export function signinOff(pack: Pack): string {
  return layout(
    pack,
    'Sign in',
    '/me',
    main(`<h1>Sign in</h1><p>Signing in isn't turned on for this site yet. You can still <a href="/request">send a request</a> and follow it with its private link.</p>`),
  );
}

export function signinPage(pack: Pack, options: { email?: string; problem?: string; notice?: string; check?: string } = {}): string {
  const intro = pack.community.signIn?.intro || `Owners and residents of ${pack.community.shortName} can sign in to follow their requests and see their home's details.`;
  const body = main(`<h1>Sign in</h1>
<p style="max-width:720px">${e(intro)}</p>
${noticeBox(options.notice || '')}
${problemBox(options.problem || '')}
<form class="stack" method="post" action="/signin">
<div><label for="email">Your email</label><input id="email" name="email" type="email" maxlength="200" required autocomplete="email" value="${e(options.email || '')}"></div>
<div class="trap" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
${options.check || ''}
<div><button class="btn" type="submit">Email me a code</button></div>
</form>
<p style="max-width:720px;margin-top:24px"><small>No password. We email you a six-digit code and a link, and either one signs you in. You don't need to sign in to read this site or to send a request.${pack.community.privacy ? ' <a href="/privacy">What we keep when you sign in</a>.' : ''}</small></p>
<p style="max-width:720px"><small>${staffDoor(pack)}: <a href="/desk">the staff desk has its own sign-in</a>.</small></p>`);
  return layout(pack, 'Sign in', '/me', body);
}

export function codePage(pack: Pack, email: string, problem = ''): string {
  const body = main(`<p class="label">Almost there</p>
<h1>Check your email</h1>
<p style="max-width:720px">We sent a six-digit code to <strong>${e(email)}</strong>. Type it here, or open the link in the email. Both work for ${CODE_MINUTES} minutes.</p>
${problemBox(problem)}
<form class="stack" method="post" action="/signin/code">
<div><label for="code">Sign-in code</label><input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="12" required style="max-width:12em;font-size:24px;letter-spacing:4px"></div>
<div><button class="btn" type="submit">Sign in</button></div>
</form>
<p style="margin-top:24px">No email after a few minutes? Check your spam folder, or <a href="/signin">start again</a>.</p>`);
  return layout(pack, 'Check your email', '/me', body);
}

/** The page an emailed link opens. It needs a button press, so mail scanners can't use the link up. */
export function linkPage(pack: Pack, token: string, email: string | null): string {
  const body = email
    ? main(`<h1>Sign in to ${e(pack.community.shortName)}</h1>
<p>You're signing in as <strong>${e(email)}</strong>.</p>
<form method="post" action="/signin/link"><input type="hidden" name="t" value="${e(token)}"><button class="btn" type="submit">Sign in</button></form>
<p style="margin-top:24px"><small>This extra step keeps email security scanners from using your link before you do.</small></p>`)
    : main(`<h1>This sign-in link has expired</h1>
<p>Links work once, for ${CODE_MINUTES} minutes.</p>
<p><a class="btn" href="/signin">Get a new code</a></p>`);
  return layout(pack, 'Sign in', '/me', body);
}

function paintLine(pack: Pack, groupId: string | null, homeType: string): string {
  const group = groupId ? pack.paint?.groups.find((g) => g.id === groupId) : undefined;
  if (!group) {
    const note = pack.paint?.typeNotes?.[homeType];
    return note ? `${e(note)}<br><a href="/paint">All paint colors</a>` : '<small>Not set. Ask the manager, or see <a href="/paint">all paint colors</a>.</small>';
  }
  const colors = new Map(pack.paint!.colors.map((c) => [c.name, c]));
  const parts = Object.entries(group.parts)
    .map(([part, name]) => {
      const color = colors.get(name);
      return `<li>${e(part)}: ${swatch(color?.hex)}<strong>${e(name)}</strong>${color ? ` <small style="white-space:nowrap">${e(color.code)}</small>` : ''}</li>`;
    })
    .join('');
  return `${e(group.label || group.id)}<ul style="margin:4px 0 0;padding-left:20px">${parts}</ul>${group.note ? `<small>${e(group.note)}</small><br>` : ''}<a href="/paint">All paint colors</a>`;
}

function whoTable(pack: Pack, homeType: string): string {
  const parts = (pack.maintenance?.parts || []).filter((p) => p.byHomeType[homeType]);
  if (!parts.length) return '';
  const rows = parts
    .map((p) => {
      const rule = p.byHomeType[homeType];
      return `<tr><th scope="row"><a href="/explorer?type=${e(homeType)}&amp;part=${e(p.id)}">${e(p.label)}</a></th><td><span class="badge ${rule.who}">${e(WHO_LABEL[rule.who])}</span></td></tr>`;
    })
    .join('');
  return `<details><summary>Who looks after each part (${parts.length})</summary><div class="table-wrap"><table><thead><tr><th scope="col">Part</th><th scope="col">Who looks after it</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

function homeCard(pack: Pack, home: HomeRow, i: number): string {
  const type = pack.community.homeTypes.find((t) => t.id === home.home_type);
  return `<section class="card" aria-labelledby="h-home-${i}">
<p class="label">${e(HOME_ROLES[home.role])}</p>
${h2(`h-home-${i}`, home.label)}
<dl class="facts">
<dt>Kind of home</dt><dd>${e(type?.label || home.home_type)}</dd>
${pack.paint ? `<dt>Paint scheme</dt><dd>${paintLine(pack, home.paint_group, home.home_type)}</dd>` : ''}
</dl>
${hasFixes(pack) ? `<p style="margin:16px 0 0"><a href="/explorer?type=${e(home.home_type)}">See your kind of home in Who fixes this?</a></p>${whoTable(pack, home.home_type)}` : ''}
</section>`;
}

function notLinked(): string {
  const href = `/request?kind=question&title=${encodeURIComponent('Please link my sign-in to my home')}&body=${encodeURIComponent('My address: \nI am the owner / a resident (say which): ')}`;
  return `<section class="callout" aria-labelledby="h-nohome">${h2('h-nohome', 'Your home isn\'t linked yet')}
<p>The manager links your sign-in to your home after checking the owner list or the lease on file. Then this page shows your home's paint scheme and who looks after each part.</p>
<p style="margin:0"><a class="btn" href="${e(href)}">Ask to link my home</a></p></section>`;
}

function requestList(pack: Pack, rows: DeskRow[]): string {
  if (!rows.length) {
    return `<p>No requests here yet. Requests you send while signed in show up here. To add one you sent before, open its private link while signed in and choose <strong>Add to my home page</strong>.</p>`;
  }
  return `<ul class="hits">${rows
    .map(
      (r) =>
        `<li class="card"><p class="meta">${e(r.id)} · ${e(KINDS[r.kind].label)}</p><h3 style="margin:0 0 8px"><a href="/me/r/${e(r.id)}">${e(r.title)}</a></h3><p style="margin:0">${statusBadge(r.status)}${r.board_only ? ` ${boardOnlyBadge}` : ''} · Sent ${e(stampText(pack, r.created_at))}${r.next_due && r.status !== 'closed' ? ` · Next deadline ${dueText(pack, r.next_due)}` : ''}</p></li>`,
    )
    .join('')}</ul>`;
}

export function homePage(pack: Pack, person: Person, homes: HomeRow[], requests: DeskRow[], notice = '', waiting = '', staff = false, signedInOn = 1, neighbors = ''): string {
  const portal = pack.community.contacts.portal;
  const body = main(`<div class="titlebar"><div><p class="label">Signed in as ${e(person.email)}</p><h1>Your home</h1></div>
<form method="post" action="/signout"><button class="btn outline" type="submit">Sign out</button></form></div>
${noticeBox(notice)}
<div class="cols" style="margin-top:16px"><div>
${waiting}
${homes.length ? homes.map((h, i) => homeCard(pack, h, i)).join('') : notLinked()}
<section aria-labelledby="h-reqs" style="margin-top:32px">${h2('h-reqs', 'Your requests')}
${requestList(pack, requests)}
<p><a class="btn" href="/request">Send a request</a></p></section>
</div><aside>
${staff ? `<section class="card" aria-labelledby="h-staff">${h2('h-staff', 'Staff desk')}<p>Your email also opens the pages for the ${pack.community.contacts.manager ? 'board and the manager' : 'board'}. They have their own sign-in.</p><p style="margin:0"><a class="btn" href="/desk">Open the staff desk</a></p></section>\n` : ''}${neighbors}<section class="card" aria-labelledby="h-details">${h2('h-details', 'Your details')}
<p><small>Used to fill in your requests. Only the board and the manager see them.</small></p>
<form class="stack" method="post" action="/me">
<input type="hidden" name="action" value="details">
<div><label for="name">Name</label><input id="name" name="name" type="text" maxlength="120" autocomplete="name" value="${e(person.display_name || '')}"></div>
<div><label for="phone">Phone</label><input id="phone" name="phone" type="tel" maxlength="40" autocomplete="tel" value="${e(person.phone || '')}"></div>
<div><button class="btn outline" type="submit">Save details</button></div>
</form></section>
<section class="card" aria-labelledby="h-devices">${h2('h-devices', 'Where you\'re signed in')}
<p>${signedInOn > 1 ? `You're signed in on ${signedInOn} browsers, this one included.` : "You're signed in on this browser only."} Lost a phone, or used a shared computer? This signs you out on all of them.</p>
<form method="post" action="/me"><input type="hidden" name="action" value="signout-everywhere"><button class="btn outline" type="submit">Sign out everywhere</button></form></section>
${pack.map && pack.map.manifest.audience !== 'board' && homes.length ? `<section class="card" aria-labelledby="h-map">${h2('h-map', 'Neighborhood map')}<p style="margin:0"><a href="/map">Open the 3D map</a></p></section>` : ''}
${portal?.url ? `<section class="card" aria-labelledby="h-portal">${h2('h-portal', 'Dues and statements')}<p>${e(portal.note || 'Dues, statements and official notices are on the owner portal.')}</p><p style="margin:0"><a href="${e(portal.url)}">${e(portal.name || 'Owner portal')}</a></p></section>` : ''}
</aside></div>`);
  return layout(pack, 'Your home', '/me', body);
}
