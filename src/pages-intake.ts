// The board room's inbox pages: a person's own inbox, looking an item over before filing it, and
// what was filed. See docs/minutes.md.

import type { Pack } from './types.ts';
import { dayOf, showDate } from './clocks.ts';
import { isMeeting, meetingHref, type BoardItem } from './board.ts';
import {
  intakeAddress, KIND_WORDS, TITLE_MAX, type Cleaned, type FiledRow, type IntakeAddress, type IntakeItem, type IntakeKind, type IntakeSummary,
} from './intake.ts';
import { escapeHtml as e } from './markdown.ts';
import { newMinutesHref } from './pages-minutes.ts';
import { clip, problemsBox, projectHref, shell, type BoardContext } from './pages-board.ts';
import { stampText } from './pages-requests.ts';
import { soundsPrivate } from './private-text.ts';
import { timeZoneOf } from './requests.ts';
import { secondsOf, STAMPED } from './transcript.ts';

export const INBOX = '/desk/board/inbox';
export const itemHref = (id: number) => `${INBOX}/${id}`;
export const filedHref = (id: number) => `/desk/board/filed/${id}`;

const STYLE = `
.inbox{list-style:none;margin:0 0 28px;padding:0}
.inbox li{border-bottom:1px solid var(--line);padding:12px 0}
.inbox li>a{display:inline-flex;align-items:center;min-height:44px;font-weight:700;overflow-wrap:anywhere}
.inbox p{margin:0;overflow-wrap:anywhere}
.address{font:700 17px/1.5 ui-monospace,Menlo,Consolas,monospace;overflow-wrap:anywhere;user-select:all;background:var(--tint);border-radius:6px;padding:12px 16px}
.message{white-space:pre-line;overflow-wrap:anywhere;margin:0}
.message :target{background:var(--warm);outline:2px solid var(--highlight);scroll-margin-top:24px}
input[type=file]{min-height:48px;width:100%;font:17px/1.4 var(--body)}
`;

const from = (x: { sender: string | null; sent_on: string | null }) => [x.sender ? `From ${e(x.sender)}` : '', x.sent_on ? e(showDate(x.sent_on)) : ''].filter(Boolean).join(', ');

function addressCard(pack: Pack, base: string | undefined, address: IntakeAddress | null): string {
  if (!base) {
    return `<section class="card" aria-labelledby="h-address"><h2 id="h-address">Forward email here</h2><p style="margin-bottom:0">Forwarding isn't turned on for this site yet. Until it is, paste an email or add a transcript below.</p></section>`;
  }
  const form = (action: string, label: string, primary = false) => `<form method="post" action="${INBOX}"><input type="hidden" name="form-action" value="${action}"><button class="btn${primary ? '' : ' outline'}" type="submit">${label}</button></form>`;
  if (!address) {
    return `<section class="card" aria-labelledby="h-address"><h2 id="h-address">Forward email here</h2><p>Make a private address, then forward an email to it from your own mail app. It lands on this page, and only you see it.</p>${form('address', 'Make my address', true)}</section>`;
  }
  return `<section class="card" aria-labelledby="h-address"><h2 id="h-address">Forward email here</h2>
<p>Forward an email to this address and it lands on this page. Save it as a contact, with a name such as "Board room".</p>
<p class="address">${e(intakeAddress(base, address.token))}</p>
<p class="meta">Made ${e(stampText(pack, address.created_at))}. ${address.last_used_at ? `Last used ${e(stampText(pack, address.last_used_at))}.` : 'Not used yet.'} The address is yours alone. Anyone who has it can send to your inbox, but nobody can read the inbox with it.</p>
<details><summary>Send recordings from Plaud on their own</summary><p>In the Plaud app, make an AutoFlow with the "Send email" step, give it this address, and choose the transcript. Or open a recording, export its transcript as a text file, and add the file below.</p></details>
<details><summary>Change or turn off this address</summary><p>Do this if the address got out and mail you don't want is coming in. The old one stops working right away. What's in your inbox stays.</p><div class="actions">${form('address', 'Make a new address')}${form('off', 'Turn it off')}</div></details></section>`;
}

export interface AddValues {
  title?: string;
  text?: string;
}

export function inboxPage(pack: Pack, ctx: BoardContext, o: { base?: string; address: IntakeAddress | null; items: IntakeSummary[] }, problems: string[] = [], values: AddValues = {}, notice = ''): string {
  const list = o.items.length
    ? `<ul class="inbox">${o.items
        .map((x) => `<li><a href="${itemHref(x.id)}">${e(x.title)}</a> <span class="badge cat">${KIND_WORDS[x.kind]}</span><p class="meta">${[from(x), `came in ${e(stampText(pack, x.received_at))}`].filter(Boolean).join(' · ')}</p><p>${e(clip(x.text.replace(/\s+/g, ' '), 160))}</p></li>`)
        .join('')}</ul>`
    : '<p>Nothing is waiting.</p>';
  const add = `<section aria-labelledby="h-add"><h2 id="h-add">Add something yourself</h2>${problemsBox(problems)}
<form method="post" action="${INBOX}" enctype="multipart/form-data" class="stack"><input type="hidden" name="form-action" value="add">
<div><label for="n-title">What is it?<span class="hint">Such as "December meeting recording" or "Email from the tree company".</span></label><input id="n-title" name="title" type="text" maxlength="${TITLE_MAX}" value="${e(values.title || '')}"></div>
<div><label for="n-file">A text file<span class="hint">A transcript from Plaud, Zoom or another recorder (.txt, .srt or .vtt), or notes (.txt or .md).</span></label><input id="n-file" name="file" type="file" accept=".txt,.srt,.vtt,.md,text/plain"></div>
<div><label for="n-text">Or paste it here</label><textarea id="n-text" name="text" style="min-height:160px">\n${e(values.text || '')}</textarea></div>
<div><button class="btn" type="submit">Add to my inbox</button></div></form></section>`;
  const inner = `<h1>Your inbox</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<p><strong>Only you can see this page.</strong> Forwarded email and recording transcripts wait here until you file each one with a project or a meeting, or delete it. Filing puts a copy in the board room for the rest of the staff, with owners' names taken out.</p>
${ctx.canAct ? `${list}${addressCard(pack, o.base, o.address)}${add}` : '<p class="callout">This sign-in can look around but has no inbox.</p>'}`;
  return shell(pack, ctx, INBOX, 'Your inbox', inner, STYLE);
}

/** The projects and meetings something can be filed with, as one list to choose from. */
export function placeSelect(pack: Pack, ctx: Pick<BoardContext, 'today'>, id: string, projects: BoardItem[], dates: BoardItem[], chosen: string): string {
  const option = (value: string, label: string) => `<option value="${e(value)}"${value === chosen ? ' selected' : ''}>${e(label)}</option>`;
  const day = (d: BoardItem) => showDate(d.on_date!).replace(/^\w+, /, '');
  // The meetings people file things with are the ones closest to today.
  const meetings = dates.filter((d) => d.on_date && isMeeting(pack, d));
  const past = meetings.filter((d) => d.on_date! <= ctx.today).reverse();
  const ahead = meetings.filter((d) => d.on_date! > ctx.today);
  const group = (label: string, options: string[]) => (options.length ? `<optgroup label="${label}">${options.join('')}</optgroup>` : '');
  return `<select id="${id}" name="about" required><option value="">Choose one</option>${group('Projects', projects.map((p) => option(`project:${p.id}`, `${p.id}: ${clip(p.title, 60)}`)))}${group('Past meetings', past.map((d) => option(`date:${d.id}`, `${day(d)}: ${clip(d.title, 50)}`)))}${group('Meetings ahead', ahead.map((d) => option(`date:${d.id}`, `${day(d)}: ${clip(d.title, 50)}`)))}</select>`;
}

export interface FilingValues extends Cleaned {
  kind: IntakeKind;
  /** "project:G-1" or "date:D-4", or empty. */
  about: string;
}

/** How far to trust who an email says it's from. A forwarded message can name anyone as its first writer. */
function senderNote(x: IntakeItem): string {
  if (x.trusted === 0) return x.forwarder ? `It came from ${x.forwarder}. Neither that address nor who wrote it first could be confirmed, so check with them before you rely on this.` : "The sender's address couldn't be confirmed, so check with them before you rely on this.";
  if (!x.forwarder) return '';
  return x.forwarder.toLowerCase() === x.owner ? "You forwarded this. Who it's from is what the message says, and nothing confirms it." : `${x.forwarder} forwarded this. Who it's from is only what the message says, so check with them before you rely on it.`;
}

export function itemPage(pack: Pack, ctx: BoardContext, x: IntakeItem, f: FilingValues, mayNameSomeone: boolean, projects: BoardItem[], dates: BoardItem[], problems: string[] = []): string {
  const kinds = (Object.keys(KIND_WORDS) as IntakeKind[]).map((k) => `<option value="${k}"${k === f.kind ? ' selected' : ''}>${KIND_WORDS[k]}</option>`).join('');
  const notes = [
    senderNote(x),
    x.attachments.length ? `These files came with it and weren't kept: ${x.attachments.join(', ')}. They're still in your own email.` : '',
    x.cut ? 'It was too long to keep whole, so the end is missing.' : '',
  ].filter(Boolean);
  const taken = [
    f.removed ? `${f.removed} name${f.removed === 1 ? '' : 's'}, address${f.removed === 1 ? '' : 'es'} or contact detail${f.removed === 1 ? ' was' : 's were'} taken out.` : 'No names or contact details were found to take out.',
    f.held ? `${f.held} line${f.held === 1 ? " about an owner's account was" : "s about an owner's account were"} left out.` : '',
  ].filter(Boolean).join(' ');
  const inner = `<p class="label"><a href="${INBOX}">Your inbox</a></p><h1>${e(x.title)}</h1>
<p class="meta">${[from(x), `came in ${e(stampText(pack, x.received_at))}`, 'only you can see it'].filter(Boolean).join(' · ')}</p>
${notes.map((n) => `<p class="callout">${e(n)}</p>`).join('')}
<section aria-labelledby="h-file"><h2 id="h-file">File it</h2>${problemsBox(problems)}
<p>This is the copy the rest of the staff will see. ${taken} The rules can miss a name, so read it through and change what you like.</p>
${soundsPrivate(f.text) ? '<p class="callout"><strong>Some of it sounds private.</strong> Take out anything from a closed session or about one owner\'s account before you file it.</p>' : ''}${mayNameSomeone ? '<p class="callout"><strong>It may still name someone.</strong> Look for first names on their own, and for owners the app took for a company.</p>' : ''}
<form method="post" action="${itemHref(x.id)}" enctype="multipart/form-data" class="stack"><input type="hidden" name="form-action" value="file">
<div><label for="f-about">File it with</label>${placeSelect(pack, ctx, 'f-about', projects, dates, f.about)}</div>
<div><label for="f-kind">What it is</label><select id="f-kind" name="kind">${kinds}</select></div>
<div><label for="f-title">Title</label><input id="f-title" name="title" type="text" maxlength="${TITLE_MAX}" value="${e(f.title)}" required></div>
<div><label for="f-sender">Who it's from<span class="hint">Optional.</span></label><input id="f-sender" name="sender" type="text" maxlength="200" value="${e(f.sender)}"></div>
<div><label for="f-text">Text</label><textarea id="f-text" name="text" required style="min-height:360px">\n${e(f.text)}</textarea></div>
<p style="margin:0">Filing moves it out of your inbox. The original here is deleted, and any copy in your own email or recorder isn't touched.</p>
<div><button class="btn" type="submit">File it</button></div></form></section>
<details><summary>See the original</summary><p class="message">${e(x.text)}</p></details>
<details><summary>Delete it</summary><form method="post" action="${itemHref(x.id)}"><input type="hidden" name="form-action" value="delete"><p>It's deleted from here for good. Any copy in your own email or recorder isn't touched.</p><button class="btn outline" type="submit">Delete it</button></form></details>`;
  return shell(pack, ctx, INBOX, x.title, inner, STYLE);
}

const placeLink = (about: BoardItem | null) => (about ? `<a href="${about.kind === 'project' ? projectHref(about.id) : meetingHref(about)}">${e(about.kind === 'project' ? `${about.id}: ${about.title}` : `${about.title}, ${showDate(about.on_date!)}`)}</a>` : '');

/** A transcript's lines, each with a name to link to: #t-341 for the one at 5:41. */
function withPlaces(text: string): string {
  const seen = new Set<number>();
  return text.split('\n').map((l) => {
    const stamp = STAMPED.exec(l);
    const at = stamp ? secondsOf(stamp[1]) : -1;
    if (at < 0 || seen.has(at)) return e(l);
    seen.add(at);
    return `<span id="t-${at}">${e(l)}</span>`;
  }).join('\n');
}

export function filedPage(pack: Pack, ctx: BoardContext, x: FiledRow, about: BoardItem | null, projects: BoardItem[], dates: BoardItem[], notice = '', problems: string[] = []): string {
  const draft = ctx.canAct && about?.kind === 'date' && isMeeting(pack, about) && x.kind !== 'email'
    ? `<div class="actions"><a class="btn" href="${e(newMinutesHref(about, { from: x.id }))}">Draft minutes from this</a></div>`
    : '';
  const change = ctx.canAct
    ? `<details${problems.length ? ' open' : ''}><summary>File it somewhere else</summary>${problemsBox(problems)}<form method="post" action="${filedHref(x.id)}" class="stack"><input type="hidden" name="form-action" value="move"><div><label for="f-about">File it with</label>${placeSelect(pack, ctx, 'f-about', projects, dates, `${x.about_kind}:${x.about_id}`)}</div><div><button class="btn outline" type="submit">Move it</button></div></form></details>
<details><summary>Take it off the board room</summary><form method="post" action="${filedHref(x.id)}"><input type="hidden" name="form-action" value="remove"><p>Its text is deleted for good.</p><button class="btn outline" type="submit">Take it off</button></form></details>`
    : '';
  const inner = `<p class="label">${placeLink(about)}</p><h1>${e(x.title)}</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<p class="meta"><span class="badge cat">${KIND_WORDS[x.kind]}</span> ${[from(x), `filed ${e(stampText(pack, x.filed_at))} by ${e(x.filed_by)}`].filter(Boolean).join(' · ')}</p>
${draft}<section class="card" aria-label="Text"><p class="message">${x.kind === 'recording' ? withPlaces(x.text) : e(x.text)}</p></section>${change}`;
  return shell(pack, ctx, x.about_kind === 'project' ? '/desk/board/projects' : '/desk/board/calendar', x.title, inner, STYLE);
}

/** What's filed with a project or meeting, for its page. */
export function filedSection(pack: Pack, ctx: BoardContext, filed: FiledRow[]): string {
  if (!filed.length && !ctx.canAct) return '';
  const list = filed.length
    ? `<ul class="dates">${filed.map((x) => ({ ...x, day: x.sent_on || dayOf(timeZoneOf(pack), x.filed_at) })).map((x) => `<li><time datetime="${e(x.day)}">${e(showDate(x.day).replace(/^\w+, /, ''))}</time><div><a href="${filedHref(x.id)}">${e(x.title)}</a> <span class="badge cat">${KIND_WORDS[x.kind]}</span>${x.sender ? `<small>From ${e(x.sender)}</small>` : ''}</div></li>`).join('')}</ul>`
    : '';
  return `<section aria-labelledby="h-filed"><h2 id="h-filed">Email and recordings</h2>${list || '<p>None filed yet.</p>'}${ctx.canAct ? `<p><a href="${INBOX}">Add one from your inbox</a></p>` : ''}</section>`;
}
