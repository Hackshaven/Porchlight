// Staff desk pages for people who have signed in, and linking them to homes.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { layout } from './render.ts';
import { KINDS, type DeskRow } from './requests.ts';
import { spamBadge, stampText, statusBadge } from './pages-requests.ts';
import { HOME_ROLES, paintStreets, type HomeRow, type PersonRow } from './homes.ts';

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;

/** `withRequests` is off for someone who can't open requests, so the page doesn't count them. */
export function peopleList(pack: Pack, rows: PersonRow[], q: string, withRequests = true): string {
  const table = rows.length
    ? `<div class="table-wrap"><table><thead><tr><th scope="col">Email</th><th scope="col">Name</th><th scope="col">Homes</th>${withRequests ? '<th scope="col">Requests</th>' : ''}<th scope="col">First signed in</th></tr></thead><tbody>${rows
        .map(
          (p) =>
            `<tr><th scope="row"><a href="/desk/people/${e(p.id)}">${e(p.email)}</a></th><td>${e(p.display_name || '')}</td><td>${p.homes ? e(p.homes) : '<span class="badge owner">Not linked</span>'}</td>${withRequests ? `<td>${p.requests}</td>` : ''}<td>${e(stampText(pack, p.created_at))}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : `<p>${q ? 'Nobody matches that search.' : 'Nobody has signed in yet.'}</p>`;
  const body = main(`<h1>People</h1>
<p style="max-width:780px">Everyone who has signed in with their email. Link a person to a home once you've checked the owner list or the lease on file. Until then they see only their own requests.</p>
<form method="get" action="/desk/people" class="inline-form" role="search" style="margin:16px 0"><label for="pq" class="sr">Find by email or name</label><input id="pq" name="q" type="text" maxlength="100" value="${e(q)}" style="max-width:24em" placeholder="Email or name"><button class="btn outline" type="submit">Find</button></form>
${table}`);
  return layout(pack, 'People · Staff desk', '/desk', body);
}

function homeLine(pack: Pack, h: HomeRow): string {
  const type = pack.community.homeTypes.find((t) => t.id === h.home_type)?.label || h.home_type;
  const group = h.paint_group ? pack.paint?.groups.find((g) => g.id === h.paint_group) : undefined;
  const paint = group ? e(group.label || group.id) : pack.paint?.typeNotes?.[h.home_type] ? 'none for this kind of home' : 'not set';
  return `<strong>${e(h.label)}</strong> · ${e(HOME_ROLES[h.role])} · ${e(type)}${pack.paint ? ` · paint ${paint}` : ''}`;
}

export function personPage(
  pack: Pack,
  staff: string,
  person: PersonRow,
  homes: HomeRow[],
  /** Null for someone who can't open requests. */
  requests: DeskRow[] | null,
  labels: string[],
  canAct: boolean,
  /** How many browsers they are signed in on now. */
  signedInOn: number,
  problems: string[] = [],
  values: Record<string, string> = {},
  notice: '' | 'linked' | 'no-paint' | 'signed-out' = '',
): string {
  const v = (k: string) => e(values[k] || '');
  const streets = paintStreets(pack);
  const noticeHtml =
    notice === 'linked'
      ? '<p role="status" class="callout">Linked.</p>'
      : notice === 'signed-out'
        ? '<p role="status" class="callout">Signed out on every phone and computer.</p>'
      : notice === 'no-paint'
        ? `<div role="status" class="callout"><p style="margin-top:0"><strong>Linked, but no paint group lists that address</strong>, so its paint is not set.${streets.length ? ` The paint sheet's address lists cover ${e(streets.join(', '))}.` : ''}</p><p style="margin:0">If the home has a paint group, link it again with the same address and choose the group.</p></div>`
        : '';
  const homeList = homes.length
    ? `<ul class="hits">${homes
        .map(
          (h) =>
            `<li class="card"><p style="margin:0 0 8px">${homeLine(pack, h)}</p>${
              canAct
                ? `<form method="post" action="/desk/people/${e(person.id)}"><input type="hidden" name="action" value="unlink"><input type="hidden" name="home" value="${e(h.id)}"><input type="hidden" name="role" value="${e(h.role)}"><button class="btn outline" type="submit">Unlink ${e(h.label)}</button></form>`
                : ''
            }</li>`,
        )
        .join('')}</ul>`
    : '<p>Not linked to a home yet.</p>';
  const typeOptions = pack.community.homeTypes.map((t) => `<option value="${e(t.id)}"${values.home_type === t.id ? ' selected' : ''}>${e(t.label)}</option>`).join('');
  const paintOptions = pack.paint
    ? `<div><label for="paint_group">Paint group <span class="hint">Looked up from the paint sheet's address lists when it can be.</span></label><select id="paint_group" name="paint_group"><option value="auto">Look it up from the address</option><option value=""${values.paint_group === '' ? ' selected' : ''}>Not set</option>${pack.paint.groups
        .map((g) => `<option value="${e(g.id)}"${values.paint_group === g.id ? ' selected' : ''}>${e(g.label || g.id)}</option>`)
        .join('')}</select></div>`
    : '';
  const roles = (Object.keys(HOME_ROLES) as Array<keyof typeof HOME_ROLES>)
    .map((r) => `<label class="radio"><input type="radio" name="role" value="${r}"${(values.role || 'owner') === r ? ' checked' : ''}> ${e(HOME_ROLES[r])}</label>`)
    .join('');
  const linkForm = canAct
    ? `<section aria-labelledby="h-link" style="margin-top:32px"><h2 id="h-link" style="font-size:21px">Link to a home</h2>
${problems.length ? `<div class="problems" role="alert"><ul style="margin:0">${problems.map((p) => `<li>${e(p)}</li>`).join('')}</ul></div>` : ''}
<form class="stack" method="post" action="/desk/people/${e(person.id)}">
<input type="hidden" name="action" value="link">
<div><label for="label">Address <span class="hint">Street address only, spelled like the owner list. City, state and ZIP are dropped. An address already on file is reused.</span></label><input id="label" name="label" type="text" maxlength="120" required list="home-labels" value="${v('label')}" autocomplete="off"><datalist id="home-labels">${labels.map((l) => `<option value="${e(l)}"></option>`).join('')}</datalist></div>
<div><label for="home_type">Kind of home</label><select id="home_type" name="home_type" required>${typeOptions}</select></div>
${paintOptions}
<fieldset><legend>This person is the</legend>${roles}</fieldset>
<p style="margin:0"><small>Only link after checking the manager's owner list or a lease on file. The link is logged with your name.</small></p>
<div><button class="btn" type="submit">Link to this home</button></div>
</form></section>`
    : '<p class="card"><strong>Read-only view.</strong> This sign-in can look at people but not link or unlink homes.</p>';
  const reqList = requests?.length
    ? `<ul>${requests.map((r) => `<li><a href="/desk/r/${e(r.id)}">${e(r.id)}</a> ${e(r.title)} <small>${e(KINDS[r.kind].label)}</small> ${r.spam_at ? spamBadge : statusBadge(r.status)}</li>`).join('')}</ul>`
    : '<p>No requests on their page.</p>';
  const body = main(`<p class="label"><a href="/desk/people">People</a></p>
<h1 style="overflow-wrap:anywhere">${e(person.email)}</h1>
${noticeHtml}
<div class="cols" style="margin-top:16px"><div>
<section aria-labelledby="h-homes"><h2 id="h-homes" style="font-size:21px">Homes</h2>${homeList}</section>
${linkForm}
</div><aside>
<section class="card" aria-labelledby="h-person"><h2 id="h-person" style="font-size:21px">Details</h2><dl class="facts">
<dt>Name</dt><dd>${person.display_name ? e(person.display_name) : '<small>Not given</small>'}</dd>
<dt>Phone</dt><dd>${person.phone ? e(person.phone) : '<small>Not given</small>'}</dd>
<dt>First signed in</dt><dd>${e(stampText(pack, person.created_at))}</dd></dl></section>
<section class="card" aria-labelledby="h-signedin"><h2 id="h-signedin" style="font-size:21px">Signed in now</h2>
<p${canAct ? '' : ' style="margin:0"'}>${signedInOn ? `On ${signedInOn} ${signedInOn === 1 ? 'browser' : 'browsers'}.` : 'Not signed in anywhere.'}${canAct ? " Use this if they lost a phone or sold their home. It also stops any sign-in email they haven't used yet. They can sign in again with a new code." : ''}</p>
${canAct ? `<form method="post" action="/desk/people/${e(person.id)}"><input type="hidden" name="action" value="signout-everywhere"><button class="btn outline" type="submit">Sign them out everywhere</button></form>` : ''}</section>
${requests ? `<section class="card" aria-labelledby="h-preq"><h2 id="h-preq" style="font-size:21px">Requests</h2>${reqList}</section>` : ''}
<p><small>Signed in as ${e(staff)}.</small></p>
</aside></div>`);
  return layout(pack, `${person.email} · Staff desk`, '/desk', body);
}
