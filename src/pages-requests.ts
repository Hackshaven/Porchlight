// Pages for requests: the form, the private tracking page, and the staff desk.
// All text from people is escaped; descriptions keep their line breaks. Replies and notes from
// staff can have bold, links and lists (docs/editor.md).

import type { Pack } from './types.ts';
import { escapeHtml as e, inline, messageHtml, phoneLinks } from './markdown.ts';
import { layout, privacyLink } from './render.ts';
import { dayOf, daysBetween, showDate, today } from './clocks.ts';
import {
  KINDS,
  recordsDue,
  STATUSES,
  URGENCIES,
  timeZoneOf,
  type ClockRow,
  type DeskList,
  type DeskRow,
  type EventRow,
  type Kind,
  type RequestRow,
} from './requests.ts';
import type { BuiltMap } from './map.ts';
import { addressChoice, addressChoices, nearWords, spotOn, type PlaceRow } from './map-notes.ts';
import type { EmailLogRow, NoticeKind } from './notices.ts';
import { FILE_ACCEPT, FILE_LIMITS, type FileRow } from './files.ts';
import { answerText, formForKind, GENERAL_FORM, parseAnswers, type Answer } from './forms.ts';
import { renderAnswer } from './ask.ts';
import { modelName } from './drafting.ts';
import { gapIn, markGaps } from './gaps.ts';
import { mayRead, promisesIn, type SuggestionRow } from './request-ai.ts';
import { SPOT_STYLE, spotField, spotPicture, spotScript } from './pages-spot.ts';
import { AREAS, opens, opensSome, type Area, type DeskUser, type Level } from './roles.ts';
import { listWords } from './findings.ts';

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;

export function problemsBox(problems: string[]): string {
  if (!problems.length) return '';
  return `<div class="problems" role="alert"><p style="margin-top:0"><strong>Please fix ${problems.length === 1 ? 'this' : 'these'}:</strong></p><ul>${problems.map((p) => `<li>${e(p)}</li>`).join('')}</ul></div>`;
}

/** Above any form that someone might reach for in an emergency. */
export function emergencyNote(pack: Pack): string {
  return `<div class="callout"><p class="label">Emergency</p><p style="margin:0"><strong>Fire, gas or injury? Call 911 first.</strong> ${phoneLinks(pack.community.contacts.emergency)} This form is not watched around the clock.</p></div>`;
}

/** On every form that sends a request, when the site has an AI that staff can ask about one. */
export const AI_HELPS = "The board and the manager can ask this site's AI to suggest how to sort a request and to draft a reply. The site first takes out the names, addresses and contact details it finds, and a person decides what to send.";

export function notSetUp(pack: Pack): string {
  const m = pack.community.contacts.manager;
  const contact = m?.email ? ` For now, email <a href="mailto:${e(m.email)}">${e(m.name || m.email)}</a>.` : '';
  return layout(pack, 'Requests', '/request', main(`<h1>Requests</h1><p>Requests aren't turned on for this site yet.${contact}</p>`));
}

/**
 * Where someone picks files to send: on the request form, the "add details" form and the pack's request forms.
 * `hint` may hold Markdown links, so it must come from code or the pack. `off` says why the box is switched off, if it is.
 */
export function fileField(label = 'Photos or PDFs', hint = 'Optional.', off = ''): string {
  return `<div><label for="files">${e(label)} <span class="hint">${inline(hint)} <span class="noprint">Up to ${FILE_LIMITS.perSend} files, ${FILE_LIMITS.eachBytes / 1_000_000} MB each: photos (JPEG, PNG or WebP) or PDFs. Phones add hidden details to a photo, such as the camera and the place. We take them out before we save it. If the photo says where it was taken, the board and manager can see that, to help find the spot.</span></span></label><input class="noprint" id="files" name="files" type="file" multiple accept="${FILE_ACCEPT}"${off ? ' disabled aria-describedby="files-off"' : ''}>${off ? `<p class="noprint" id="files-off" style="margin:6px 0 0"><strong>${e(off)}</strong></p>` : ''}</div>`;
}

export function requestForm(pack: Pack, values: Record<string, string>, problems: string[] = [], signedInAs = '', emailsSender = false, check = '', uploads = false, offerBoardOnly = false, aiHelps = false, filesOff = ''): string {
  const v = (k: string) => e(values[k] || '');
  const kindChoice = (values.kind || '') as Kind | '';
  // A kind with a form of its own is asked about there. A link that filled this page in may still pick it.
  const own = (Object.keys(KINDS) as Kind[]).flatMap((k) => formForKind(pack, k) ?? []);
  const kinds = (Object.keys(KINDS) as Kind[])
    .filter((k) => k === kindChoice || !own.some((f) => f.kind === k))
    .map((k) => `<label class="radio"><input type="radio" name="kind" value="${k}"${k === kindChoice ? ' checked' : ''} required> ${e(KINDS[k].label)}</label>`)
    .join('');
  const parts = pack.maintenance?.parts || [];
  const partOptions = parts.length
    ? `<div><label for="part">Part of the house <span class="hint">Optional. Helps the manager see who looks after it.</span></label>
<select id="part" name="part"><option value="">Not sure, or not about the house</option>${parts
        .map((p) => `<option value="${e(p.id)}"${values.part === p.id ? ' selected' : ''}>${e(p.label)}</option>`)
        .join('')}</select></div>`
    : '';
  const spot = spotField(pack, { name: 'spot', value: v('spot'), cls: '', legend: 'Mark the spot on a photo <span class="hint">Optional. Helps when the place has no address.</span>', note: '' });
  const urg = (Object.keys(URGENCIES) as Array<keyof typeof URGENCIES>)
    .map((u) => `<label class="radio"><input type="radio" name="urgency" value="${u}"${(Object.hasOwn(URGENCIES, values.urgency || '') ? values.urgency : 'routine') === u ? ' checked' : ''}> ${e(URGENCIES[u])}</label>`)
    .join('');
  const to = values.to === 'board' ? 'board' : 'all';
  const who = offerBoardOnly
    ? `<fieldset><legend>Who should see it?</legend>
<label class="radio"><input type="radio" name="to" value="all"${to === 'all' ? ' checked' : ''} required> The board and the manager</label>
<label class="radio"><input type="radio" name="to" value="board"${to === 'board' ? ' checked' : ''} aria-describedby="to-hint"> Only the board</label>
<p class="hint" id="to-hint" style="margin:4px 0 0">For a concern about the manager or the management company. The manager won't see the request or get an email about it.</p></fieldset>`
    : '';
  const seen = offerBoardOnly ? 'Only the people your request goes to see it.' : 'Only the board and manager see it.';
  const forms = own.map((f) => `<p class="card"><a href="/forms/${e(f.id)}"><strong>${e(f.title)}</strong></a> has a form of its own. ${e(f.summary)}</p>`).join('');
  const days = own.some((f) => f.kind === 'architectural') ? undefined : pack.community.clocks?.architecturalDecisionDays;
  const archNote = days
    ? `<p>For an exterior change, the board has ${days} days to decide once the application is complete. Describe the change, the materials and colors, and where on the home it goes. ${uploads ? 'Add drawings, photos or a PDF below.' : 'The manager will tell you where to send drawings or photos.'}</p>`
    : '';
  const body = main(`${signedInAs ? `<p class="card">You're signed in as <strong>${e(signedInAs)}</strong>. This request will also be on <a href="/me">your home page</a>.</p>` : ''}
${emergencyNote(pack)}
${problemsBox(problems)}
${forms}
${forms && kinds ? '<h2>For anything else</h2>' : ''}
${kinds ? `<form class="stack" method="post" action="/request"${uploads ? ' enctype="multipart/form-data"' : ''}>
<fieldset><legend>What is it about?</legend>${kinds}</fieldset>
${who}
${archNote}
<div><label for="title">Short title</label><input id="title" name="title" type="text" maxlength="140" required value="${v('title')}"></div>
<div><label for="body">What do you need? <span class="hint">Say what, where and since when. Please don't include anyone else's private details.</span></label><textarea id="body" name="body" maxlength="5000" required>${v('body')}</textarea></div>
<div><label for="where">Address or place <span class="hint">Your address, or where in the neighborhood.</span></label><input id="where" name="where" type="text" maxlength="200" value="${v('where')}" autocomplete="street-address"></div>
${spot}
${partOptions}
${uploads || filesOff ? fileField(undefined, undefined, filesOff) : ''}
<fieldset><legend>How soon?</legend>${urg}</fieldset>
<div><label for="name">Your name <span class="hint">Optional, but ${offerBoardOnly ? 'we' : 'the manager'} may need it to help.</span></label><input id="name" name="name" type="text" maxlength="120" value="${v('name')}" autocomplete="name"></div>
<div><label for="email">Email <span class="hint">${emailsSender ? `Optional. We'll email you the private link and any updates. ${seen}` : `Optional. ${seen}`}</span></label><input id="email" name="email" type="email" maxlength="200" value="${v('email')}" autocomplete="email"></div>
<div><label for="phone">Phone <span class="hint">Optional. ${seen}</span></label><input id="phone" name="phone" type="tel" maxlength="40" value="${v('phone')}" autocomplete="tel"></div>
<div class="trap" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
${check}
${aiHelps ? `<p class="noprint" style="margin:0"><small>${AI_HELPS}${offerBoardOnly ? ' It never gets a request that only the board sees.' : ''}</small></p>` : ''}
<div><button class="btn" type="submit">Send the request</button></div>
</form>${spot && spotScript(pack)}` : ''}`);
  return layout(pack, 'Send a request', '/request', body, {
    title: 'Send a request',
    intro: `Your request goes to the board and the manager${offerBoardOnly ? ', or only to the board if you choose that' : ''}. You'll get a private link to follow it and add details. Keep that link: anyone who has it can read the request.${privacyLink(pack)}`,
  }, spot && SPOT_STYLE);
}

/** Where a request stands, in the words its sender reads. In a list for staff, "you" would be the wrong person. */
export function statusBadge(status: keyof typeof STATUSES, forStaff = false): string {
  return `<span class="badge${status === 'waiting' ? ' owner' : ''}">${e(forStaff && status === 'waiting' ? 'Waiting on the sender' : STATUSES[status])}</span>`;
}

/** Marks a request the manager doesn't see. */
export const boardOnlyBadge = '<span class="badge owner">Only the board</span>';

/** Marks a request that someone on staff marked as spam. Its sender never sees this one. */
export const spamBadge = '<span class="badge owner">Spam</span>';

/** The day something happened, in the community's time zone. */
export function stampText(pack: Pack, at: string): string {
  return showDate(dayOf(timeZoneOf(pack), at));
}

export function dueText(pack: Pack, due: string): string {
  const left = daysBetween(today(timeZoneOf(pack)), due);
  const when = left > 1 ? `${left} days left` : left === 1 ? '1 day left' : left === 0 ? 'due today' : `${-left} day${left === -1 ? '' : 's'} late`;
  return `<span class="due${left < 0 ? ' late' : ''}">${e(showDate(due))}</span> (${when})`;
}

function eventText(ev: EventRow, forStaff: boolean): string {
  switch (ev.kind) {
    case 'opened':
      return 'Request received.';
    case 'status':
      return `Status changed to <strong>${e(STATUSES[ev.detail as keyof typeof STATUSES] || ev.detail || '')}</strong>.`;
    case 'reply':
      return `<div class="said">${messageHtml(ev.detail || '')}</div>`;
    case 'message':
      return ev.detail ? `<div class="pre">${e(ev.detail)}</div>` : '';
    case 'note':
      return forStaff ? `<div class="said">${messageHtml(ev.detail || '')}</div>` : '';
    case 'clock':
      return e(ev.detail || '');
  }
}

/** `boardOnly`: the manager never saw this request, so every answer on it came from the board. */
function eventWho(ev: EventRow, forStaff: boolean, boardOnly: boolean): string {
  if (ev.actor === 'requester') return forStaff ? 'Requester' : 'You';
  const role = ev.kind === 'note' ? 'Internal note' : boardOnly ? 'Board' : 'Board or manager';
  return forStaff ? `${e(ev.actor)}${ev.kind === 'note' ? ' · internal note' : ev.public ? '' : ' · staff only'}` : role;
}

function eventList(pack: Pack, events: EventRow[], forStaff: boolean, attached: (ev: EventRow) => string = () => '', boardOnly = false): string {
  return `<ol class="events">${events
    .map((ev) => `<li class="${ev.kind === 'note' ? 'note' : ''}"><p class="meta">${e(stampText(pack, ev.at))} · ${eventWho(ev, forStaff, boardOnly)}</p>${eventText(ev, forStaff)}${attached(ev)}</li>`)
    .join('')}</ol>`;
}

export function sizeText(bytes: number): string {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/**
 * Files grouped by the history entry they came with, numbered in the order they came in
 * (Photo 1, Photo 2, PDF 1). Files sent with the form are under the "opened" entry.
 * `base` is where a file opens: the private link, the signed-in page or the desk.
 */
export function fileGroups(pack: Pack, files: FileRow[], events: EventRow[], base: string, staff: { requestId: string; canAct: boolean } | null = null) {
  const opened = events.find((ev) => ev.kind === 'opened')?.id ?? null;
  const count = { photo: 0, pdf: 0 };
  const names = new Map(files.map((f) => [f.id, f.kind === 'pdf' ? `PDF ${++count.pdf}` : `Photo ${++count.photo}`]));
  const item = (f: FileRow) => {
    const name = names.get(f.id)!;
    if (f.removed_at) return `<li class="removed"><small>${e(name)} was removed${staff ? ` by ${e(f.removed_by || 'staff')}` : ''} on ${e(stampText(pack, f.removed_at))}.</small></li>`;
    const href = e(`${base}${f.id}`);
    const facts: string[] = [];
    if (staff) {
      if (f.added_by !== 'requester') facts.push(`Added by ${e(f.added_by)}`);
      if (f.taken_at) facts.push(`Taken ${e(showDate(f.taken_at.slice(0, 10)))}, ${e(f.taken_at.slice(11, 16))} (camera clock)`);
      if (f.lat !== null && f.lon !== null) {
        const [lat, lon] = [Number(f.lat).toFixed(5), Number(f.lon).toFixed(5)];
        facts.push(`Location in the photo: ${lat}, ${lon} (<a href="https://www.openstreetmap.org/?mlat=${lat}&amp;mlon=${lon}#map=19/${lat}/${lon}">map</a>)`);
      }
    }
    const meta = facts.length ? `<br><small>${facts.join('<br>')}</small>` : '';
    const remove = staff?.canAct
      ? `<form method="post" action="/desk/r/${e(staff.requestId)}"><input type="hidden" name="action" value="remove-file"><input type="hidden" name="file" value="${e(f.id)}"><button class="btn outline" type="submit">Remove ${e(name.replace(/^Photo/, 'photo'))}</button></form>`
      : '';
    if (f.kind === 'pdf') return `<li class="pdf"><a href="${href}" download>${e(name)}</a> <small>(${sizeText(f.bytes)}, opens as a download)</small>${meta}${remove}</li>`;
    const size = f.width && f.height ? ` width="${f.width}" height="${f.height}"` : '';
    return `<li><a href="${href}"><img src="${href}" alt="${e(name)}, open full size"${size} loading="lazy"></a><small>${e(name)} · ${sizeText(f.bytes)}</small>${meta}${remove}</li>`;
  };
  const list = (group: FileRow[]) => (group.length ? `<ul class="files">${group.map(item).join('')}</ul>` : '');
  return {
    sent: list(files.filter((f) => f.event_id === null || f.event_id === opened)),
    forEvent: (ev: EventRow) => (ev.kind === 'opened' ? '' : list(files.filter((f) => f.event_id === ev.id))),
  };
}

/** Files on the sender's pages: the add-details form takes files, and these are already attached. */
export interface Attachments {
  files: FileRow[];
  base: string;
  uploads: boolean;
  /** Without uploads, shows the box for files switched off, with this note. */
  filesOff?: string;
  problems?: string[];
}

function clockList(pack: Pack, clocks: ClockRow[]): string {
  if (!clocks.length) return '';
  return `<ul>${clocks
    .map((c) => `<li><strong>${e(c.label)}</strong>${c.citation ? ` (${e(c.citation)})` : ''}: ${c.stopped_on ? `stopped ${e(showDate(c.stopped_on))}` : `due ${dueText(pack, c.due_on)}`}</li>`)
    .join('')}</ul>`;
}

/** What someone answered on a form, question by question. */
export function answerList(pack: Pack, answers: Answer[]): string {
  const said = answers.filter((a) => a.type !== 'agree');
  const agreed = answers.filter((a) => a.type === 'agree');
  return `<dl class="qa">${said.map((a) => `<div${answerText(a).length > 60 || answerText(a).includes('\n') ? ' class="long"' : ''}><dt>${inline(a.label)}</dt><dd class="pre">${e(answerText(a))}</dd>${a.type === 'spot' ? spotPicture(pack, a.pick) : ''}</div>`).join('')}${agreed.length ? `<div class="long"><dt>Agreed to</dt><dd><ul>${agreed.map((a) => `<li>${inline(a.label)}</li>`).join('')}</ul></dd></div>` : ''}</dl>`;
}

/** The request itself: the answers when it came in on one of the pack's forms, otherwise what the person wrote and the spot they marked. */
function requestBody(pack: Pack, req: RequestRow): string {
  const answers = parseAnswers(req.answers);
  const words = !answers || req.form_id === GENERAL_FORM ? `<div class="card pre">${e(req.body)}</div>` : '';
  return words + (answers ? `<div class="card"${words ? ' style="margin-top:12px"' : ''}>${answerList(pack, answers)}</div>` : '');
}

/**
 * One request as its sender sees it. `action` is where the "add details" form posts: the
 * private link (/r/<token>) or the signed-in page (/me/r/<id>). `extra` is safe HTML shown
 * under the notice.
 */
export function trackingPage(pack: Pack, action: string, req: RequestRow, events: EventRow[], clocks: ClockRow[], notice = '', extra = '', attach: Attachments = { files: [], base: '', uploads: false }): string {
  const running = clocks.filter((c) => !c.stopped_on);
  // The sender sees files that came with what they can see, and never removed ones. Files that came with spam don't open for them.
  const files = fileGroups(pack, attach.files.filter((f) => !f.removed_at && f.public === 1 && !req.spam_at), events, attach.base);
  const up = attach.uploads;
  const body = main(`<p class="label">Request ${e(req.id)} · ${e(KINDS[req.kind].label)}</p>
<h1>${e(req.title)}</h1>
<p>${statusBadge(req.status)}${req.board_only ? ` ${boardOnlyBadge}` : ''} · Sent ${e(stampText(pack, req.created_at))}</p>
${req.board_only === 'sender' ? "<p>As you asked, only the board sees this request. The manager can't.</p>" : ''}
${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
${req.spam_at ? `<p class="callout">This request was closed because it looked like spam. If that's a mistake, <a href="/request">send a new request</a> and mention ${e(req.id)}.</p>` : ''}
${extra}
${running.length ? `<section aria-labelledby="h-dl"><h2 id="h-dl" style="font-size:21px">Deadlines</h2>${clockList(pack, running)}</section>` : ''}
<section aria-labelledby="h-what"><h2 id="h-what" style="font-size:21px">What you sent</h2>${requestBody(pack, req)}${files.sent}</section>
<section aria-labelledby="h-hist"><h2 id="h-hist" style="font-size:21px">History</h2>${eventList(pack, events, false, files.forEvent, req.board_only === 'sender')}</section>
${req.spam_at ? '' : req.status === 'closed' ? '<p>This request is closed. To follow up, send a new request.</p>' : `<section aria-labelledby="h-add"><h2 id="h-add" style="font-size:21px">Add details</h2>
${problemsBox(attach.problems || [])}
<form class="stack" method="post" action="${e(action)}"${up ? ' enctype="multipart/form-data"' : ''}><div><label for="msg">Message to the board${req.board_only ? '' : ' and manager'}${up ? ' <span class="hint">Optional when you add files.</span>' : ''}</label><textarea id="msg" name="message" maxlength="5000"${up ? '' : ' required'}></textarea></div>${up || attach.filesOff ? fileField(undefined, undefined, attach.filesOff) : ''}<div><button class="btn" type="submit">Add to my request</button></div></form></section>`}
<p style="margin-top:32px"><small>${action.startsWith('/me/') ? 'Only you can see this page while signed in. Anyone with the request\'s private link can see it too.' : 'This page is private to whoever has its link.'}</small></p>`);
  return layout(pack, `Request ${req.id}`, '', body);
}

export function trackingMissing(pack: Pack): string {
  return layout(pack, 'Request not found', '', main(`<h1>We couldn't find that request</h1><p>Check that the whole link was copied. If it still doesn't work, <a href="/request">send a new request</a> and mention the old one.</p>`));
}

export function staffOnly(pack: Pack): string {
  return layout(pack, 'Staff only', '', main(`<h1>This page is for the board and the manager</h1><p>Sign in with an email on the staff list. If you should have access, ask the site's administrator.</p><p><a class="btn outline" href="/desk/sign-out">Sign in with another email</a></p>`));
}

/** The parts of the desk this person's role opens. The board room's own parts are listed only for someone who can't open the board room itself. */
export function deskParts(pack: Pack, user: DeskUser): Array<[href: string, name: string, area: Area]> {
  const inside = !opens(user, 'board') && pack.board;
  const parts: Array<[string, string, Area, unknown]> = [
    ['/desk/requests', AREAS.requests.name, 'requests', true],
    ['/desk/reviews', 'Architectural reviews', 'reviews', pack.reviews],
    // Its front page is the desk's own.
    ['/desk', 'Board room', 'board', pack.board],
    ['/desk/board/meetings', AREAS.meetings.name, 'meetings', inside],
    ['/desk/board/reports', AREAS.reports.name, 'reports', inside && inside.reports],
    ['/desk/board/money', AREAS.money.name, 'money', inside && inside.reports],
    ['/desk/board/contracts', AREAS.contracts.name, 'contracts', inside],
    ['/desk/news', 'News and dates', 'news', true],
    ['/desk/answers', 'Questions and answers', 'answers', true],
    ['/desk/forms', 'Forms', 'forms', pack.forms],
    ['/desk/people', 'People and homes', 'people', pack.community.signIn],
    ['/desk/mail', AREAS.mail.name, 'mail', pack.community.mail],
    ['/desk/map', 'Map', 'map', pack.map],
    ['/desk/neighbors', 'Cards to check', 'neighbors', pack.community.neighbors],
    ['/desk/accounts', 'Accounts and roles', 'accounts', true],
  ];
  return parts.filter(([, , area, on]) => on && opensSome(user, area)).map(([href, name, area]) => [href, name, area]);
}

/** Where someone starts on the desk: its front page, or the one part their role opens. The board room's front page is the desk's own. */
export function deskLanding(pack: Pack, user: DeskUser): string {
  const parts = deskParts(pack, user);
  return parts.length === 1 ? parts[0][0] : '/desk';
}

/** For someone at a page their role doesn't open. It says what does open. */
export function closedPage(pack: Pack, user: DeskUser): string {
  const parts = deskParts(pack, user);
  const requests = parts.length === 1 && parts[0][2] === 'requests';
  const [title, text] = requests
    ? ['Your sign-in opens requests only', "This page isn't part of it."]
    : ["Your sign-in doesn't open this page", `It opens ${listWords(parts.map(([, name]) => name))}.`];
  return layout(pack, title, '', main(`<h1>${title}</h1><p>${e(text)} If you need it, ask the site's administrator.</p><p><a class="btn" href="/desk">${requests ? 'Go to the requests' : 'Go to the staff desk'}</a></p><p><a class="btn outline" href="/desk/sign-out">Sign in with another email</a></p>`));
}

/** `marked`: the request this person just marked as spam, for a line with a way back. */
export function desk(pack: Pack, rows: DeskRow[], show: DeskList, marked = ''): string {
  const tab = (list: DeskList, href: string, name: string) => `<li><a href="${href}"${show === list ? ' aria-current="true"' : ''}>${name}</a></li>`;
  const tabs = `<ul class="seg" style="margin-bottom:16px">${tab('open', '/desk/requests', 'Open')}${tab('closed', '/desk/requests?show=closed', 'Closed')}${tab('spam', '/desk/requests?show=spam', 'Spam')}</ul>`;
  const spam = show === 'spam';
  const undo = marked ? `<div class="callout" role="status"><p style="margin-top:0"><strong>${e(marked)} is marked as spam.</strong> Its sender got no email about it.</p>${notSpam(marked)}</div>` : '';
  const about = spam ? "<p>Requests someone marked as spam. The other lists, the counts and the deadlines leave them out. Nothing is deleted: open one to put it back.</p>" : '';
  const table = rows.length
    ? `<div class="table-wrap"><table><thead><tr><th scope="col">Request</th><th scope="col">Title</th><th scope="col">Status</th><th scope="col">Urgency</th><th scope="col">Sent</th><th scope="col">${spam ? "Deadline if it's real" : 'Next deadline'}</th></tr></thead><tbody>${rows
        .map(
          (r) =>
            `<tr><th scope="row"><a href="/desk/r/${e(r.id)}">${e(r.id)}</a></th><td>${e(r.title)}<br><small>${e(KINDS[r.kind].label)}</small></td><td>${r.spam_at ? `${spamBadge}<br><small>Marked ${e(stampText(pack, r.spam_at))}</small>` : statusBadge(r.status, true)}${r.board_only ? `<br>${boardOnlyBadge}` : ''}</td><td>${e(URGENCIES[r.urgency])}</td><td>${e(stampText(pack, r.created_at))}</td><td>${r.next_due ? dueText(pack, r.next_due) : '<small>None</small>'}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : `<p>${spam ? 'No request is marked as spam.' : `No ${show} requests.`}</p>`;
  const body = main(`<h1>Requests</h1>${undo}${tabs}${about}${table}`);
  return layout(pack, 'Requests · Staff desk', '/desk', body);
}

export interface Requester {
  id: string;
  email: string;
  homes: string[];
}

const EMAIL_KINDS: Record<NoticeKind, string> = {
  'staff-new': 'New-request email to staff',
  'staff-message': 'New-message email to staff',
  receipt: 'Receipt with the private link, to the requester',
  update: 'Update email to the requester',
};

const EMAIL_ERRORS: Record<string, string> = {
  E_RECIPIENT_PLAN_RESTRICTED: "the address isn't on the account's allowed list",
  'hourly-limit': "the site's hourly email limit was reached",
};

function emailList(pack: Pack, rows: EmailLogRow[]): string {
  if (!rows.length) return '';
  const items = rows
    .map((r) => `<li>${e(stampText(pack, r.at))}: ${e(EMAIL_KINDS[r.kind] || r.kind)}. ${r.ok ? 'Sent.' : `<strong>Not sent</strong>: ${e(EMAIL_ERRORS[r.error || ''] || r.error || 'unknown problem')}.`}</li>`)
    .join('');
  return `<section class="card" aria-labelledby="h-emails"><h2 id="h-emails" style="font-size:21px">Emails</h2><ul style="margin:0;padding-left:20px">${items}</ul></section>`;
}

/** The 3D map, for a request's page on the desk, and where the request is on it. */
export interface OnMap {
  map: BuiltMap;
  place: PlaceRow | null;
}

const PLACED: Record<PlaceRow['source'], string> = { map: 'Placed on the map', address: 'Placed at an address', photo: 'Placed where a photo was taken' };

/** Where a request is, for someone who can't open the board's map. */
function spotCard({ map, place }: OnMap): string {
  if (!place) return '';
  const near = nearWords(map, place.lon, place.lat);
  return `<section class="card" aria-labelledby="h-map"><h2 id="h-map" style="font-size:21px">The spot</h2>
<p>${place.actor === 'requester' ? 'Marked by the person who sent this' : 'Marked by staff'}${near ? `, near ${e(near)}` : ''}.</p>
<p style="margin-bottom:0"><a class="btn outline" href="https://www.google.com/maps/search/?api=1&amp;query=${place.lat}%2C${place.lon}">Open it in Google Maps</a></p></section>`;
}

/** Where a request is. Works without a script, for anyone who would rather not use the 3D map. */
function mapCard(pack: Pack, req: RequestRow, { map, place }: OnMap, files: FileRow[], homes: string[], canAct: boolean): string {
  if (!place && (req.status === 'closed' || !canAct)) return '';
  const near = place ? nearWords(map, place.lon, place.lat) : undefined;
  const form = (action: string, inner: string) => `<form method="post" action="/desk/r/${e(req.id)}" class="inline-form" style="margin-top:12px"><input type="hidden" name="action" value="${action}">${inner}</form>`;
  const picked = addressChoice(map, req.where_text, ...homes.map((h) => h.replace(/ \([^)]*\)$/, ''))); // without "(owner)"
  const photos = files.filter((f) => !f.removed_at && f.lat !== null && f.lon !== null && spotOn(map, f.lon, f.lat));
  const open = req.status !== 'closed';
  const pick = `/desk/map?place=${e(req.id)}`;
  const elsewhere = `${form('map-address', `<label for="map-address" class="sr">Address</label><select id="map-address" name="address" required><option value="">Choose an address</option>${addressChoices(map).map((c) => `<option value="${e(c.value)}"${c.value === picked ? ' selected' : ''}>${e(c.name)}</option>`).join('')}</select><button class="btn outline" type="submit">Put it there</button>`)}
${photos.map((f) => form('map-photo', `<input type="hidden" name="file" value="${e(f.id)}"><button class="btn outline" type="submit">Use where photo ${files.filter((q) => q.kind === 'photo').indexOf(f) + 1} was taken</button>`)).join('')}`;
  const body = place
    ? `<p>${place.actor === 'requester' ? 'Marked by the person who sent this' : PLACED[place.source]}${near ? `, near ${e(near)}` : ''}${place.actor === 'requester' ? '' : `, by ${e(place.actor)}`}, ${e(stampText(pack, place.at))}.</p>
${open ? `<p><a class="btn" href="/desk/map?request=${e(req.id)}">See it on the map</a></p>` : ''}
${canAct ? `<details><summary>Move it or take it off</summary>${open ? `<p><a href="${pick}">Pick another spot on the map</a></p>${elsewhere}` : ''}${form('map-remove', '<button class="btn outline" type="submit">Take it off the map</button>')}</details>` : ''}`
    : `<p>This request isn't on the map yet. Only staff see where it is.</p>
<p><a class="btn" href="${pick}">Pick the spot on the map</a></p>
<p style="margin-bottom:0"><strong>Or use an address${photos.length ? ' or a photo' : ''}</strong></p>${elsewhere}`;
  return `<section class="card" aria-labelledby="h-map"><h2 id="h-map" style="font-size:21px">On the map</h2>
${body}</section>`;
}

/** Who sees a request, and the button that changes it. Someone whose role leaves out the board's own never gets here for one of them. */
function audienceCard(req: RequestRow, canAct: boolean, access: DeskAccess): string {
  if (!can(access, 'private') || (!req.board_only && !access.sharedNotes)) return '';
  const button = (action: string, label: string) => (canAct ? `<form method="post" action="/desk/r/${e(req.id)}"><input type="hidden" name="action" value="${action}"><button class="btn outline" type="submit">${label}</button></form>` : '');
  const inner =
    req.board_only === 'sender'
      ? '<p style="margin-bottom:0"><strong>Only the board.</strong> The person who sent this asked for that, so it can\'t be shared from here. Don\'t forward it to the manager without asking them.</p>'
      : req.board_only
        ? `<p><strong>Only the board.</strong> Anyone whose role leaves these requests out doesn't see it, such as a manager with requests only. If you share it, they can read everything on this page, internal notes included.</p>${button('share', 'Share it with the manager')}`
        : `<p>Everyone who opens requests, including the manager. If you keep it to the board, they may already have read it or its email.</p>${button('board-only', 'Keep it to the board')}`;
  return `<section class="card" aria-labelledby="h-who"><h2 id="h-who" style="font-size:21px">Who sees this</h2>${inner}</section>`;
}

/** The button that takes the mark off again. */
const notSpam = (id: string) => `<form method="post" action="/desk/r/${e(id)}"><input type="hidden" name="action" value="not-spam"><button class="btn outline" type="submit">Not spam: put it back</button></form>`;

/** The button for junk. It's left out where the mark would be refused: on spam, on a request with a decision, and on one in the records log. */
function spamCard(req: RequestRow, clocks: ClockRow[], access: DeskAccess): string {
  const due = clocks.find((c) => c.rule_id === 'records-request' && !c.stopped_on)?.due_on;
  if (!access.maySpam) return '';
  return `<section class="card" aria-labelledby="h-spam"><h2 id="h-spam" style="font-size:21px">Junk?</h2>
<p>Marking it as spam takes it off the lists, the counts and the deadlines. The sender gets no email, and you can put it back.</p>
${due ? `<p><strong>If it could be a real records request, answer it instead.</strong> The deadline, ${e(showDate(due))}, counts from the day it came in, whatever it's marked as.</p>` : ''}
<form method="post" action="/desk/r/${e(req.id)}"><input type="hidden" name="action" value="spam"><button class="btn outline" type="submit">Mark as spam</button></form></section>`;
}

/** At the top of a request that's marked as spam. */
function spamNote(pack: Pack, req: RequestRow, clocks: ClockRow[], canAct: boolean): string {
  if (!req.spam_at) return '';
  const due = clocks.filter((c) => !c.stopped_on).map((c) => c.due_on).sort()[0];
  return `<div class="callout"><p style="margin-top:0"><strong>Marked as spam on ${e(stampText(pack, req.spam_at))}.</strong> The lists, the counts and the deadlines leave it out. The sender got no email about it, and files that came with it open only here.</p>
${due ? `<p><strong>If it's real, it still has a deadline:</strong> ${dueText(pack, due)}. Marking it didn't stop that.</p>` : ''}
${canAct ? notSpam(req.id) : ''}</div>`;
}

/** What this person's sign-in changes on a request's page. */
export interface DeskAccess {
  /** Who is looking. Without it, someone who opens everything. */
  user?: DeskUser;
  /** Someone on the desk can't open the board's own requests, so an internal note reaches further than the board. */
  sharedNotes?: boolean;
  /** A decision stands and its letter went out, so the clock can't start again until someone takes the request up again. */
  told?: boolean;
  /** It can be marked as spam (maySpam in requests.ts). */
  maySpam?: boolean;
}

const can = (access: DeskAccess, area: Area, level?: Level) => !access.user || opens(access.user, area, level);

/** The AI's part of a request's page, and what is in the reply box. */
export interface DeskHelp {
  /** Whether there's an AI to ask. */
  ai?: boolean;
  suggestion?: SuggestionRow | null;
  /** What's in the box: words that came back with a problem, or the AI's draft. */
  text?: string;
  drafted?: boolean;
}

/** What it's about, how soon and which part, to change and save. `id` keeps two of these on one page apart. */
function sortForm(pack: Pack, req: RequestRow, pick: { kind: string; urgency: string; part: string }, id: string): string {
  const select = (name: string, label: string, options: Array<[string, string]>, picked: string) =>
    `<div><label for="${id}-${name}">${label}</label><select id="${id}-${name}" name="${name}">${options.map(([value, text]) => `<option value="${e(value)}"${value === picked ? ' selected' : ''}>${e(text)}</option>`).join('')}</select></div>`;
  const parts = (pack.maintenance?.parts || []).map((p): [string, string] => [p.id, p.label]);
  // A part that left the pack since stays on the list, so saving something else doesn't drop it.
  if (pick.part && !parts.some(([p]) => p === pick.part)) parts.push([pick.part, pick.part]);
  return `<form class="stack" method="post" action="/desk/r/${e(req.id)}"><input type="hidden" name="action" value="sort">
<div style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));align-items:end">${select('kind', "What it's about", Object.entries(KINDS).map(([k, { label }]) => [k, label]), pick.kind)}
${select('urgency', 'How soon', Object.entries(URGENCIES), pick.urgency)}
${parts.length ? select('part', 'Part of the house', [['', 'None'], ...parts], pick.part) : ''}</div>
<div><button class="btn outline" type="submit">Save the sorting</button></div></form>`;
}

/** The button that asks the AI, or what it suggested. It never reads a request only the board sees. */
function aiCard(pack: Pack, req: RequestRow, events: EventRow[], { ai, suggestion: s }: DeskHelp, canAct: boolean): string {
  if (!mayRead(req)) return '';
  const button = (action: string, label: string) => `<form method="post" action="/desk/r/${e(req.id)}"><input type="hidden" name="action" value="${action}"><button class="btn outline" type="submit">${label}</button></form>`;
  if (!s) {
    return ai && canAct
      ? `<section class="card" aria-labelledby="h-ai" style="margin-top:24px"><h2 id="h-ai" style="font-size:21px">Ask an AI for a first draft</h2><p>It suggests how to sort this request and drafts a reply. Nothing changes and nothing is sent until you press a button for it.</p><p>It reads the request and what was said since, after the site takes out the names, addresses and contact details it finds. It doesn't get internal notes, photos or files. It takes up to a minute.</p>${button('suggest', 'Suggest and draft')}</section>`
      : '';
  }
  let sources: Array<{ label: string; href: string }> = [];
  try {
    sources = JSON.parse(s.sources);
  } catch {
    // Shown without its sources.
  }
  const reply = s.reply || '';
  const html = markGaps(renderAnswer(reply, sources.length).html);
  const since = events.some((ev) => ev.public && ev.id > s.read_to && (ev.kind === 'message' || ev.kind === 'reply'));
  const same = s.kind === req.kind && s.urgency === req.urgency && (s.part_id || '') === (req.part_id || '');
  const due = s.kind === 'records' && req.kind !== 'records' ? recordsDue(pack, req.created_at) : null;
  const promises = promisesIn(reply);
  return `<section class="card" aria-labelledby="h-ai" style="margin-top:24px"><h2 id="h-ai" style="font-size:21px">What the AI suggests</h2>
<p class="meta">Written by ${e(modelName(s.model))} on ${e(stampText(pack, s.at))}, for ${e(s.actor)}. It can be wrong. It didn't get photos, files or internal notes.</p>
${since ? '<p><strong>More has been said since, so ask again before you use this.</strong></p>' : ''}
${s.danger ? '<p class="callout"><strong>This may be a danger right now.</strong> If it is, call instead of writing back.</p>' : ''}
<h3 style="margin-top:20px">How to sort it</h3>
${s.why ? `<p>${e(s.why)}</p>` : ''}
${same ? '<p>It would sort it the way it is now.</p>' : canAct ? `${due ? `<p>As a records request it gets a deadline, counted from the day it came in: ${e(showDate(due.due))} (${e(due.rule.citation)}).</p>` : ''}${sortForm(pack, req, { kind: s.kind, urgency: s.urgency, part: s.part_id || '' }, 'ai')}` : `<p>${e([KINDS[s.kind].label, URGENCIES[s.urgency]].join('. '))}.</p>`}
<h3 style="margin-top:24px">A draft reply</h3>
${s.language ? `<p>The request is in ${e(s.language)}. The draft is in English, so you can check it first.</p>` : ''}
${reply ? `<div class="said" style="border-left:4px solid var(--line);padding-left:16px">${html}</div>` : "<p>The AI didn't write one this time. Ask again, or write your own below.</p>"}
${gapIn(reply) ? '<p>The marked parts are for you to fill in. A reply with one left in it can\'t be posted.</p>' : ''}
${promises.length ? `<p><strong>Check what it says someone will do:</strong> ${promises.map((p) => `"${e(p)}"`).join(' ')}</p>` : ''}
${reply && sources.length ? `<details><summary>What it read (${sources.length})</summary><ol>${sources.map((x, i) => `<li id="source-${i + 1}"><a href="${e(x.href)}">${e(x.label)}</a></li>`).join('')}</ol></details>` : ''}
${canAct ? `<div class="inline-form" style="margin-top:12px">${reply ? `<a class="btn" href="/desk/r/${e(req.id)}?draft=1#h-reply">Put it in the reply box</a>` : ''}${ai ? button('suggest', 'Ask again') : ''}${button('clear-suggestion', 'Clear this')}</div>` : ''}</section>`;
}

/** Whether this person works on the request on the review screen (docs/reviews.md) instead of its own page. */
export const reviewedElsewhere = (pack: Pack, req: Pick<RequestRow, 'kind'>, access: DeskAccess) => Boolean(pack.reviews) && req.kind === 'architectural' && can(access, 'reviews');

export function deskRequest(pack: Pack, staff: string, req: RequestRow, events: EventRow[], clocks: ClockRow[], problem = '', canAct = true, requester: Requester | null = null, emails: EmailLogRow[] = [], fileRows: FileRow[] = [], onMap: OnMap | null = null, access: DeskAccess = {}, help: DeskHelp = {}): string {
  const files = fileGroups(pack, fileRows, events, `/desk/r/${req.id}/f/`, { requestId: req.id, canAct });
  // Files can still be removed from spam. Everything else waits until someone takes the mark off.
  const mayMark = canAct;
  if (req.spam_at) canAct = false;
  const part = req.part_id ? pack.maintenance?.parts.find((p) => p.id === req.part_id) : undefined;
  // Each piece is already safe HTML: the name escaped, the links built from escaped values.
  const contact = [
    req.contact_name ? e(req.contact_name) : '',
    req.contact_email ? `<a href="mailto:${e(req.contact_email)}">${e(req.contact_email)}</a>` : '',
    req.contact_phone ? `<a href="tel:${e(req.contact_phone.replace(/[^0-9+]/g, ''))}">${e(req.contact_phone)}</a>` : '',
  ]
    .filter(Boolean)
    .join('<br>');
  const statusOptions = (Object.keys(STATUSES) as Array<keyof typeof STATUSES>)
    .map((s) => `<option value="${s}"${s === req.status ? ' selected' : ''}>${e(STATUSES[s])}</option>`)
    .join('');
  // The review screen asks what's missing and when the last piece came in before the clock starts. It has an AI first read of its own.
  const reviewed = reviewedElsewhere(pack, req, access);
  const canStart = !reviewed && !access.told && canAct && req.kind === 'architectural' && pack.community.clocks?.architecturalDecisionDays && !clocks.some((c) => c.rule_id === 'architectural-decision' && !c.stopped_on);
  const stopButtons = clocks
    .filter((c) => canAct && !c.stopped_on)
    .map((c) => `<form method="post" action="/desk/r/${e(req.id)}" class="inline-form"><input type="hidden" name="action" value="stop-clock"><input type="hidden" name="clock" value="${c.id}"><button class="btn outline" type="submit">Stop the ${e(c.label.toLowerCase())} clock</button></form>`)
    .join('');
  const body = main(`<p class="label"><a href="/desk/requests">Requests</a> · ${e(req.id)} · ${e(KINDS[req.kind].label)}</p>
<h1>${e(req.title)}</h1>
${problem ? `<div class="problems" role="alert">${e(problem)}</div>` : ''}
${spamNote(pack, req, clocks, mayMark)}
<div class="cols" style="margin-top:16px"><div>
<section aria-labelledby="h-req"><h2 id="h-req" style="font-size:21px">Request</h2>${requestBody(pack, req)}${files.sent}</section>
<section aria-labelledby="h-hist"><h2 id="h-hist" style="font-size:21px">History</h2>${eventList(pack, events, true, files.forEvent)}</section>
${reviewed ? '' : aiCard(pack, req, events, help, canAct)}
${canAct ? `<section aria-labelledby="h-reply"><h2 id="h-reply" style="font-size:21px">Reply or note</h2>
${help.drafted ? '<p class="callout">This is the AI\'s draft. Check each line, fill in what\'s in [square brackets], and change anything that isn\'t right. The sender sees only what you post.</p>' : ''}
<form class="stack" method="post" action="/desk/r/${e(req.id)}"><div><label for="text">Message <span class="hint">A reply shows on the requester's tracking page. A note stays with staff${access.sharedNotes && can(access, 'private') && !req.board_only ? ', including the manager and anyone else who opens requests' : ''}.</span></label><textarea id="text" name="text" maxlength="5000" required data-editor="message">${e(help.text || '')}</textarea></div>
<div class="inline-form"><button class="btn" type="submit" name="action" value="reply">Post reply to requester</button><button class="btn outline" type="submit" name="action" value="note">Save internal note</button></div></form></section>` : mayMark ? '' : '<p class="card"><strong>Read-only view.</strong> This sign-in can look at requests but not reply, add notes or change anything.</p>'}
</div><aside>
${reviewed ? `<section class="card" aria-labelledby="h-review"><h2 id="h-review" style="font-size:21px">Review</h2><p>Check that it's complete, read the rules and past decisions, then record the decision and send the letter.</p><a class="btn" href="/desk/reviews/${e(req.id)}">Open the review</a></section>` : ''}
<section class="card" aria-labelledby="h-facts"><h2 id="h-facts" style="font-size:21px">Details</h2><dl class="facts">
<dt>Status</dt><dd>${req.spam_at ? spamBadge : statusBadge(req.status)}</dd>
<dt>Urgency</dt><dd>${e(URGENCIES[req.urgency])}</dd>
<dt>Sent</dt><dd>${e(stampText(pack, req.created_at))}</dd>
${req.where_text ? `<dt>Where</dt><dd>${e(req.where_text)}</dd>` : ''}
${part ? `<dt>Part</dt><dd><a href="/explorer?part=${e(part.id)}">${e(part.label)}</a></dd>` : ''}
<dt>Contact</dt><dd>${contact || '<small>None given</small>'}</dd>
${requester ? `<dt>Signed in</dt><dd>${can(access, 'people') ? `<a href="/desk/people/${e(requester.id)}">${e(requester.email)}</a>` : e(requester.email)}<br><small>${requester.homes.length ? requester.homes.map(e).join('<br>') : 'Not linked to a home'}</small></dd>` : ''}</dl>
${canAct ? `<form method="post" action="/desk/r/${e(req.id)}" class="inline-form" style="margin-top:16px"><input type="hidden" name="action" value="status"><label for="status" class="sr">Status</label><select id="status" name="status">${statusOptions}</select><button class="btn outline" type="submit">Set status</button></form>` : ''}
${canAct && req.status !== 'closed' ? `<details><summary>Change how it's sorted</summary><p class="hint">The sender sees what it's about on their page. The number stays the same.</p>${sortForm(pack, req, { kind: req.kind, urgency: req.urgency, part: req.part_id || '' }, 'sort')}</details>` : ''}
</section>
${canAct ? spamCard(req, clocks, access) : ''}
${req.spam_at && !req.board_only ? '' : audienceCard(req, canAct, access)}
<section class="card" aria-labelledby="h-clocks"><h2 id="h-clocks" style="font-size:21px">Deadlines</h2>${clockList(pack, clocks) || '<p>No deadlines running.</p>'}
${canStart ? `<form method="post" action="/desk/r/${e(req.id)}"><input type="hidden" name="action" value="start-clock"><p>When the application has everything the guidelines ask for, mark it complete. That starts the ${pack.community.clocks!.architecturalDecisionDays}-day decision clock.</p><button class="btn" type="submit">Application is complete</button></form>` : ''}
${stopButtons}</section>
${onMap && !can(access, 'map') ? spotCard(onMap) : onMap ? mapCard(pack, req, onMap, fileRows, requester?.homes || [], canAct && can(access, 'map', 'change')) : ''}
${emailList(pack, emails)}
<p><small>Signed in as ${e(staff)}.${mayMark ? ' Every action is logged.' : ''}</small></p>
</aside></div>`);
  return layout(pack, `${req.id} · Staff desk`, '/desk', body);
}
