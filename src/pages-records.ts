// The board room's Records pages: what owners get each year and where each thing stands, and owners'
// requests to see records. Pages run no script, and nothing here is shown to owners. See docs/records.md.

import type { DisclosureItem, HoldReason, Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { copyable } from './render.ts';
import { daysBetween } from './clocks.ts';
import { dayLabel, listWords, money } from './findings.ts';
import { clip, historyList, linkList, problemsBox, shell, type BoardContext } from './pages-board.ts';
import { REPORT_STYLE } from './pages-reports.ts';
import { fact, tile, under } from './pages-money.ts';
import { minutesHref } from './pages-minutes.ts';
import type { BoardFile } from './board-files.ts';
import { documentsBox, fileList, filesFact, formType, OPENED_BY } from './pages-files.ts';
import type { ChangeRow } from './board.ts';
import type { LibraryDocument } from './library.ts';
import {
  canCarry, countItems, disclosureLabel, ITEM_STATES, LONG_LIMIT, noticeText, PLACE_LIMIT, wayLabel, yearLabel,
  type DisclosureList, type ItemRow, type ItemState, type ItemValues, type ItemView, type MeetingMinutes, type ShareValues, type YearView,
} from './disclosures.ts';
import {
  CAME, CAME_WORDS, claimFrom, clockWords, heldIds, holdReasons, OUTCOMES, recordsClock, recordsLabel, recordsLimit, recordsYear, shortReason, yearWords,
  type RecordsKey, type RecordsRow, type RecordsValues, type RecordsView,
} from './records.ts';

export const RECORDS = '/desk/board/records';
export const REQUESTS = `${RECORDS}/requests`;
export const yearHref = (year: number) => `${RECORDS}/${year}`;
export const itemHref = (year: number, id: string) => `${RECORDS}/${year}/${id}`;
export const requestHref = (id: number) => `${REQUESTS}/${id}`;
/** Where an item is in its year's list. */
export const itemAnchor = (id: string) => `i-${id}`;

const STYLE = `${REPORT_STYLE}
.give{list-style:none;margin:0 0 28px;padding:0;border-top:1px solid var(--line)}
.give>li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 16px;align-items:start;padding:10px 0;border-bottom:1px solid var(--line)}
.give>li:target{background:var(--tint);box-shadow:0 0 0 8px var(--tint)}
.give h3{margin:0;font-size:18px}
.give h3 a{display:inline-flex;align-items:center;min-height:44px}
.give .badge{white-space:nowrap}
.give .side{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px 12px;min-height:44px}
.give .side form{margin:0}
.give .side .btn{min-height:44px;font-size:15px;padding:0 14px}
.give .rest{grid-column:1/-1;font-size:15px}
.give .rest>*{margin:0 0 6px}
.give .rest .note{white-space:pre-line}
.give .rest a{display:inline-flex;align-items:center;min-height:44px}
.give .rest ul{list-style:disc}
.give .rest ul.filed{list-style:none}
@media (max-width:640px){.give>li{grid-template-columns:minmax(0,1fr)}.give .side{justify-content:flex-start}}
.board-main table td{vertical-align:baseline}
.board-main .facts{align-items:baseline}
.board-main .facts dd small{display:block;color:var(--muted)}
.board-main .facts dd .reasons small{display:inline}
.board-main table small{display:block;color:var(--muted);white-space:normal}
.board-main table td.text{white-space:normal;min-width:180px}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:16px;align-items:end}
.reasons li{margin:6px 0}
.unknown-value{color:var(--muted);font-style:italic}
form.stack .radio small{display:block;color:var(--muted)}
.facts dd a{display:inline-flex;align-items:center;min-height:44px}
`;

type Tab = 'owners' | 'requests';
const TABS: Array<[Tab, string, string]> = [['owners', RECORDS, 'For owners'], ['requests', REQUESTS, 'Records requests']];

function recordsShell(pack: Pack, ctx: BoardContext, tab: Tab, title: string, inner: string): string {
  const tabs = `<nav class="subnav" aria-label="Records"><ul class="seg">${TABS.map(([id, href, label]) => `<li><a href="${href}"${id === tab ? ' aria-current="page"' : ''}>${label}</a></li>`).join('')}</ul></nav>`;
  return shell(pack, ctx, RECORDS, title, tabs + inner, STYLE);
}

/** A rule's name, linked to its text where the law pack has an address for it. */
const rule = (citation: string, link: string | null | undefined) => (link ? `<a href="${e(link)}" rel="noreferrer">${e(citation)}</a>` : e(citation));

const daysAway = (n: number) => (n === 0 ? 'today' : n > 0 ? `in ${n} day${n === 1 ? '' : 's'}` : `${-n} day${n === -1 ? '' : 's'} ago`);

// What owners get each year.

const STATE_BADGE: Record<ItemState, string> = { ready: '', missing: ' waiting', none: ' cat' };
const stateBadge = (row: ItemRow | null) => (row ? `<span class="badge${STATE_BADGE[row.state]}">${ITEM_STATES[row.state]}</span>` : '<span class="badge done">Not looked at yet</span>');

/** An item's own documents on the site's Documents page. */
function onSite(item: DisclosureItem, docs: LibraryDocument[]): string {
  return docs.filter((d) => item.library?.includes(d.id)).map((d) => `<a href="/library/${encodeURIComponent(d.id)}">${e(d.title)}</a>`).join(', ');
}

function itemRow(pack: Pack, ctx: BoardContext, v: ItemView, year: number, docs: LibraryDocument[], files: BoardFile[], saved: boolean): string {
  const site = onSite(v.item, docs);
  const carry = ctx.canAct && canCarry(v)
    ? `<form method="post" action="${e(itemHref(year, v.item.id))}"><input type="hidden" name="form-action" value="same"><button class="btn outline" type="submit">${v.before ? "Same as last year's" : 'This is current'}<span class="sr">: ${e(v.label)}</span></button></form>`
    : '';
  const rest = [
    saved ? '<p role="status"><strong>Saved.</strong></p>' : '',
    // They're renamed and removed on the item's own page.
    fileList(pack, files, itemHref(year, v.item.id), false),
    v.row?.links ? linkList(v.row.links) : '',
    site ? `<p>On the Documents page: ${site}</p>` : '',
    v.row?.note ? `<p class="note">${e(v.row.note)}</p>` : '',
  ].join('');
  return `<li id="${itemAnchor(v.item.id)}"><h3><a href="${e(itemHref(year, v.item.id))}">${e(v.label)}</a></h3><div class="side">${stateBadge(v.row)}${carry}</div>${rest ? `<div class="rest">${rest}</div>` : ''}</li>`;
}

function shareForm(list: DisclosureList, year: number, values: ShareValues, revision: number): string {
  const day = (key: 'shared_on' | 'told_on', hint: string) => `<div><label for="s-${key}">${e(disclosureLabel(key))}${hint ? `<span class="hint">${e(hint)}</span>` : ''}</label><input id="s-${key}" name="${key}" type="date" value="${e(values[key])}"></div>`;
  const tells = list.ways.filter((w) => w.tell);
  const ways = list.ways.length
    ? `<fieldset><legend>${e(disclosureLabel('way'))}</legend>${list.ways.map((w) => `<label class="radio"><input type="radio" name="way" value="${e(w.id)}"${w.id === values.way ? ' checked' : ''}><span>${e(w.label)}${under(w.about || '')}</span></label>`).join('')}</fieldset>`
    : '';
  return `<form method="post" action="${yearHref(year)}" class="stack"><input type="hidden" name="form-seen" value="${revision}">
${day('shared_on', 'Leave it empty until it has happened.')}
${ways}
<div><label for="s-place">${e(disclosureLabel('place'))}<span class="hint">The web address, or the place.</span></label><input id="s-place" name="place" type="text" maxlength="${PLACE_LIMIT}" value="${e(values.place)}"></div>
${tells.length ? day('told_on', `For "${listWords(tells.map((w) => w.label))}".`) : ''}
<div><label for="s-note">${e(disclosureLabel('note'))}</label><textarea id="s-note" name="note" maxlength="${LONG_LIMIT}" style="min-height:90px">${e(values.note)}</textarea></div>
<div><button class="btn" type="submit">Save</button></div></form>`;
}

export interface YearOptions {
  /** Years to offer, the latest first. */
  years: number[];
  docs: LibraryDocument[];
  /** The files of every item that year. */
  files: BoardFile[];
  changes: ChangeRow[];
  /** The item that was just saved, or "given" for how they were given to owners. */
  saved?: string;
  problems?: string[];
  values?: ShareValues;
  wholeHistory?: boolean;
}

/** Links to other years, when there are any. */
function years(all: Array<number | string>, now: number | string, href: (year: string) => string, label: (year: string) => string = (y) => y): string {
  return all.length > 1 ? `<nav aria-label="Year" style="margin:0 0 16px"><ul class="seg">${all.map((y) => `<li><a href="${e(href(String(y)))}"${String(y) === String(now) ? ' aria-current="page"' : ''}>${e(label(String(y)))}</a></li>`).join('')}</ul></nav>` : '';
}

export function yearPage(pack: Pack, ctx: BoardContext, list: DisclosureList, v: YearView, o: YearOptions): string {
  const { done, missing, unseen } = countItems(v.items);
  const left = daysBetween(ctx.today, v.due);
  const s = v.shared;
  const given = s?.shared_on || '';
  const tiles = [
    tile('Ready', `${done} of ${v.items.length}`, 'With the ones that have nothing to give'),
    tile('Still needed', String(missing), ''),
    ...(unseen ? [tile('Not looked at yet', String(unseen), '')] : []),
    given ? tile('Given to owners', e(dayLabel(given)), given > v.due ? `${daysBetween(v.due, given)} days after the deadline` : `The deadline ${v.due < ctx.today ? 'was' : 'is'} ${dayLabel(v.due)}`) : tile(left < 0 ? 'Was due' : 'Due to owners', e(dayLabel(v.due)), daysAway(left)),
  ].join('');
  const last = yearLabel(list, v.year - 1);
  const needed = v.items.filter((x) => x.row?.state === 'missing');
  const groups = [...new Set(v.items.map((x) => x.item.group))];
  const way = list.ways.find((w) => w.id === s?.way);
  const untold = way?.tell && given && !s?.told_on ? `<p class="callout">${e(way.about || 'Owners have to be told where to look.')} The day that went out isn't written down yet.</p>` : '';
  const how = s && (given || s.place || s.note)
    ? `<dl class="facts">${fact(disclosureLabel('shared_on'), given ? e(dayLabel(given)) : '<span class="unknown-value">Not yet</span>')}${fact(disclosureLabel('way'), e(wayLabel(list, s.way)))}${fact(disclosureLabel('place'), /^https:\/\/\S+$/.test(s.place || '') ? `<a href="${e(s.place!)}" rel="noreferrer">${e(s.place!)}</a>` : e(s.place || ''))}${fact(disclosureLabel('told_on'), s.told_on ? e(dayLabel(s.told_on)) : '')}${fact(disclosureLabel('note'), e(s.note || ''))}</dl>`
    : `<p>Not yet. Once they have them, write down the day and how, so the board can show it was done.</p>`;
  const open = Boolean(o.problems?.length);
  const form = ctx.canAct
    ? `<details${open ? ' open' : ''}><summary>${s ? 'Change this' : 'Write down that owners have them'}</summary>${problemsBox(o.problems || [])}${shareForm(list, v.year, o.values || { shared_on: given, way: s?.way || '', place: s?.place || '', told_on: s?.told_on || '', note: s?.note || '' }, s?.revision || 0)}</details>`
    : '';
  const inner = `<div class="titlebar"><h1>${e(v.label)} disclosures</h1><div class="actions"><a class="btn outline" href="${yearHref(v.year)}.csv">Download as a spreadsheet</a></div></div>
${years(o.years, v.year, (y) => yearHref(Number(y)), (y) => yearLabel(list, Number(y)))}
<p>What every owner has to get within ${list.days} days after the ${e(last)} fiscal year ends${list.citation ? ` (${rule(list.citation, list.link)}${list.source ? `; ${e(list.source)}` : ''})` : list.source ? ` (${e(list.source)})` : ''}. ${e(list.about)} This page is the board's own list. Nothing on it is shown to owners.</p>
<ul class="figures">${tiles}</ul>
${needed.length ? `<section class="card" aria-labelledby="h-needed"><h2 id="h-needed">Still needed</h2><ul>${needed.map((x) => `<li><a href="#${itemAnchor(x.item.id)}">${e(x.label)}</a>${x.row!.note ? `: ${e(clip(x.row!.note.split('\n')[0], 140))}` : ''}</li>`).join('')}</ul></section>` : ''}
${groups.map((g, i) => `<section aria-labelledby="h-g${i}"><h2 id="h-g${i}">${e(g)}</h2><ul class="give">${v.items.filter((x) => x.item.group === g).map((x) => itemRow(pack, ctx, x, v.year, o.docs, o.files.filter((f) => f.record_id === `${v.year}/${x.item.id}`), o.saved === x.item.id)).join('')}</ul></section>`).join('\n')}
<section class="card" id="given" aria-labelledby="h-given"><h2 id="h-given">Giving them to owners</h2>${o.saved === 'given' ? '<p role="status"><strong>Saved.</strong></p>' : ''}${untold}${how}${form}
<details><summary>Words for a notice to owners</summary><p>Fill in the rest, check it and send it yourself. The app sends nothing. It lists what's marked ready.</p><label class="sr" for="notice">Notice to owners</label>${copyable(`<textarea id="notice" readonly style="min-height:320px">${e(noticeText(pack, v))}</textarea>`, 'notice', 'the notice')}</details></section>
${o.changes.length ? `<section aria-labelledby="h-hist"><h2 id="h-hist">What changed about giving them</h2>${historyList(pack, o.changes, o.wholeHistory ? null : `${yearHref(v.year)}?history=all#h-hist`, disclosureLabel)}</section>` : ''}
<p class="meta">Each thing's page has its own history.</p>`;
  return recordsShell(pack, ctx, 'owners', `${v.label} disclosures`, inner);
}

export interface ItemOptions {
  docs: LibraryDocument[];
  files: BoardFile[];
  /** The files it had the year before. */
  before: BoardFile[];
  saved?: boolean;
  changes: ChangeRow[];
  /** The year before's meetings, for an item that needs their minutes. */
  meetings?: MeetingMinutes[];
  problems?: string[];
  values: ItemValues;
  wholeHistory?: boolean;
}

/** What the rest of the board room already knows about an item. */
function helpFor(pack: Pack, item: DisclosureItem, meetings: MeetingMinutes[] | undefined, last: string): string {
  if (item.from === 'budget' && pack.board?.reports) return '<p>The <a href="/desk/board/money">Budget page</a> shows the budget in the manager\'s latest report.</p>';
  if (item.from === 'insurance') return `<p>The policies are on the <a href="/desk/board/contracts">Contracts page</a>${pack.board?.reports ? ', and what they cover is on the <a href="/desk/board/money/insurance">Insurance page</a>' : ''}.</p>`;
  if (item.from !== 'minutes' || !meetings) return '';
  if (!meetings.length) return `<p>The board calendar has no meetings in ${e(last)} yet.</p>`;
  const words = { draft: 'Draft', checked: 'Checked, not approved yet', approved: 'Approved' };
  const rows = meetings.map((m) => `<tr><td>${e(dayLabel(m.on))}</td><td class="text">${e(m.title)}</td><td>${m.minutes ? `<a href="${minutesHref(m.minutes.id)}">${words[m.minutes.status]}<span class="sr"> minutes of ${e(dayLabel(m.on))}</span></a>` : 'None here'}</td></tr>`).join('');
  const ok = meetings.filter((m) => m.minutes?.status === 'approved').length;
  return `<section aria-labelledby="h-meet"><h2 id="h-meet">Meetings in ${e(last)}</h2><p>The board room has approved minutes for ${ok} of ${meetings.length}. Others may be on file somewhere else.</p><div class="table-wrap"><table><caption class="sr">Meetings in ${e(last)} and their minutes</caption><thead><tr><th scope="col">Day</th><th scope="col">Meeting</th><th scope="col">Minutes</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

export function itemPage(pack: Pack, ctx: BoardContext, list: DisclosureList, year: number, v: ItemView, o: ItemOptions): string {
  const [label, last] = [yearLabel(list, year), yearLabel(list, year - 1)];
  const site = onSite(v.item, o.docs);
  const here = itemHref(year, v.item.id);
  const facts = [
    fact('The rule', v.item.citation ? rule(v.item.citation, v.item.link) : ''),
    fact('On the Documents page', site),
    filesFact(pack, o.files, here, ctx.canAct),
    ctx.canAct ? '' : fact(disclosureLabel('links'), v.row?.links ? linkList(v.row.links) : '') + fact(disclosureLabel('note'), e(v.row?.note || '')),
    v.before ? fact(`For ${last}`, `${e(ITEM_STATES[v.before.state])}${fileList(pack, o.before, itemHref(year - 1, v.item.id), false)}${v.before.links ? linkList(v.before.links) : ''}${under(v.before.note || '')}`) : '',
  ].join('');
  const form = ctx.canAct
    ? `<form method="post" action="${e(here)}" class="stack"${formType(ctx)}><input type="hidden" name="form-action" value="save"><input type="hidden" name="form-seen" value="${v.row?.revision || 0}">
<fieldset><legend>${e(disclosureLabel('state'))}</legend>${(Object.keys(ITEM_STATES) as ItemState[]).map((s) => `<label class="radio"><input type="radio" name="state" value="${s}" required${s === o.values.state ? ' checked' : ''}><span>${ITEM_STATES[s]}</span></label>`).join('')}</fieldset>
${documentsBox(ctx, { id: 'd-links', label: disclosureLabel('links'), value: o.values.links, hint: `One on each line, with its name first, such as "${label} budget: https://…".`, limit: LONG_LIMIT, who: `${OPENED_BY}. Owners can't, so they still need their copy. Leave out pages about any one owner.` })}
<div><label for="d-note">${e(disclosureLabel('note'))}<span class="hint">What is missing and who is on it, or why there is nothing to give.</span></label><textarea id="d-note" name="note" maxlength="${LONG_LIMIT}" style="min-height:110px">${e(o.values.note)}</textarea></div>
<div class="actions"><button class="btn" type="submit">Save</button><button class="btn outline" type="submit" name="then" value="next">Save and open the next one</button></div></form>`
    : '';
  const inner = `<p class="label"><a href="${yearHref(year)}#${itemAnchor(v.item.id)}">${e(label)} disclosures</a></p><h1>${e(v.label)}</h1>
<p>${stateBadge(v.row)}</p>${o.saved ? '<p role="status" class="callout">Saved.</p>' : ''}${v.item.about ? `<p>${e(v.item.about)}</p>` : ''}
${facts ? `<dl class="facts">${facts}</dl>` : ''}
${helpFor(pack, v.item, o.meetings, last)}
${problemsBox(o.problems || [])}${form}
<section aria-labelledby="h-hist"><h2 id="h-hist">History</h2>${historyList(pack, o.changes, o.wholeHistory ? null : `${here}?history=all#h-hist`, disclosureLabel)}</section>`;
  return recordsShell(pack, ctx, 'owners', v.label, inner);
}

/** The first tab when the pack has no list to keep. */
export function noListPage(pack: Pack, ctx: BoardContext): string {
  return recordsShell(pack, ctx, 'owners', 'For owners', '<h1>What owners get each year</h1><p>There is no list yet. Pick a law pack that has one, or add the community\'s own list to the settings (docs/records.md).</p>');
}

// Requests to see records.

const outcomeBadge = (v: RecordsView) =>
  (v.outcome === 'open' ? `<span class="badge waiting">${v.late ? 'Late' : 'Not answered yet'}</span>` : v.outcome === 'closed' ? '<span class="badge waiting">No answer written down</span>' : `<span class="badge${v.outcome === 'given' ? '' : ' cat'}">${{ given: 'Got it all', partly: 'Got part of it', withheld: 'Held back', nothing: 'No such record', withdrawn: 'Withdrawn' }[v.outcome]}</span>`);

/** "in 4 business days", counted as the deadline is. */
const tookWords = (pack: Pack, n: number) => (n === 0 ? 'the same day' : `in ${clockWords({ ...(recordsClock(pack) || { dayKind: 'calendar' }), days: n } as Parameters<typeof clockWords>[0])}`);

function requestList(pack: Pack, ctx: BoardContext, views: RecordsView[]): string {
  const rows = views.map((v) => {
    const number = v.request?.id || '';
    const what = e(clip(v.row?.what || v.request?.title || '', 160));
    const who = v.row ? v.row.who : v.request?.contact_name;
    const came = v.row ? v.row.came : 'site';
    const link = v.row ? `<a href="${requestHref(v.row.id)}">${what}</a>` : `<a href="/desk/r/${e(number)}">${what}</a>`;
    const write = v.row || !ctx.canAct ? '' : `<a class="btn outline" href="${REQUESTS}/new?from=${encodeURIComponent(number)}">Write down the answer<span class="sr"> to ${e(number)}</span></a>`;
    const when = v.outcome === 'open'
      ? v.due ? `Answer due ${dayLabel(v.due)}, ${daysAway(daysBetween(ctx.today, v.due))}` : ''
      : v.took !== null ? `Answered ${dayLabel(v.answered!)}, ${tookWords(pack, v.took)}${v.late ? ', after the deadline' : ''}` : v.answered ? `Withdrawn ${dayLabel(v.answered)}` : '';
    const asked = `Asked ${dayLabel(v.asked)}${came ? `, ${CAME_WORDS[came]}` : ''}`;
    return `<li><h3>${link}</h3><div class="side">${outcomeBadge(v)}${write}</div><div class="rest"><p>${e([asked, when].filter(Boolean).join('. '))}.</p>${number || who ? `<p class="meta">${e([number, who].filter(Boolean).join(', '))}</p>` : ''}</div></li>`;
  }).join('');
  return `<ul class="give">${rows}</ul>`;
}

const reasonList = (reasons: HoldReason[]) => `<ul class="reasons">${reasons.map((r) => `<li>${e(r.label)}${r.citation ? ` <small>${e(r.citation)}</small>` : ''}</li>`).join('')}</ul>`;

/** The rules for answering, from the law pack. */
function rulesCard(pack: Pack): string {
  const r = pack.law?.requests;
  if (!r) return '';
  const source = pack.board?.records?.sources?.requests;
  return `<section class="card" aria-labelledby="h-rules"><h2 id="h-rules">How to answer one</h2><p class="meta">${rule(r.citation, r.link)}${source ? `; ${e(source)}` : ''}. A summary, not legal advice.</p>
${r.rules?.length || r.certified ? `<ul>${[...(r.rules || []), ...(r.certified ? [r.certified.text] : [])].map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : ''}
${r.must?.length ? `<details><summary>What has to be held back</summary>${reasonList(r.must)}</details>` : ''}${r.may?.length ? `<details><summary>What the association may hold back</summary>${reasonList(r.may)}</details>` : ''}</section>`;
}

export function requestsPage(pack: Pack, ctx: BoardContext, views: RecordsView[], archived: RecordsRow[], year: string): string {
  const clock = recordsClock(pack);
  const open = views.filter((v) => v.outcome === 'open').sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  const rest = views.filter((v) => v.outcome !== 'open' && v.asked.startsWith(year));
  const all = [...new Set([ctx.today.slice(0, 4), ...views.map((v) => v.asked.slice(0, 4))])].sort().reverse();
  const y = recordsYear(pack, views, year);
  const off = archived.filter((r) => r.asked_on.startsWith(year)).length;
  const add = ctx.canAct ? `<a class="btn" href="${REQUESTS}/new">Write one down</a>` : '';
  const inner = `<div class="titlebar"><h1>Records requests</h1><div class="actions">${add}${views.length ? `<a class="btn outline" href="${REQUESTS}.csv">Download as a spreadsheet</a>` : ''}</div></div>
<p>Owners can ask in writing to see the association's records.${clock ? ` They get an answer within ${clockWords(clock)}.` : ''} Requests sent on this site show here by themselves. Write down the ones that come by email, by letter or in person.</p>
<section aria-labelledby="h-open"><h2 id="h-open">Waiting for an answer</h2>${open.length ? requestList(pack, ctx, open) : '<p>None right now.</p>'}</section>
<section aria-labelledby="h-year"><h2 id="h-year">${e(year)} in numbers</h2>${years(all, year, (x) => `${REQUESTS}?year=${x}`)}
<p>For the annual meeting. It names nobody.</p><blockquote class="card" style="margin:0 0 16px">${e(yearWords(pack, y))}</blockquote>
${y.closed ? `<p class="callout">${y.closed} ${y.closed === 1 ? 'was' : 'were'} closed on the desk with no answer written down here. Add ${y.closed === 1 ? 'it' : 'them'} so the numbers are right.</p>` : ''}${off ? `<p class="meta">Not counted: ${off} that ${off === 1 ? 'was' : 'were'} taken off the log.</p>` : ''}
${rest.length ? requestList(pack, ctx, rest) : ''}</section>
${rulesCard(pack)}
${archived.length ? `<details><summary>Taken off the log (${archived.length})</summary><p>Added by mistake, or twice. The year in numbers doesn't count them.</p><ul>${archived.map((r) => `<li><a href="${requestHref(r.id)}">${e(clip(r.what, 100))}</a>, ${e(dayLabel(r.asked_on))}</li>`).join('')}</ul></details>` : ''}`;
  return recordsShell(pack, ctx, 'requests', 'Records requests', inner);
}

/** `site` is for one sent on the site, and `known` when the desk still says which day it came. */
function requestForm(pack: Pack, ctx: BoardContext, values: RecordsValues, action: string, button: string, revision?: number, site = false, known = false): string {
  const id = (key: RecordsKey) => `r-${key.replace(/_/g, '-')}`;
  const label = (key: RecordsKey, hint = '') => `<label for="${id(key)}">${e(recordsLabel(key))}${hint ? `<span class="hint">${e(hint)}</span>` : ''}</label>`;
  const day = (key: RecordsKey, extra = '') => `<div>${label(key)}<input id="${id(key)}" name="${key}" type="date" value="${e(values[key])}"${extra}></div>`;
  const line = (key: RecordsKey, hint = '', extra = '') => `<div>${label(key, hint)}<input id="${id(key)}" name="${key}" type="text" maxlength="${recordsLimit(key)}" value="${e(values[key])}"${extra}></div>`;
  const long = (key: RecordsKey, hint = '', extra = '') => `<div>${label(key, hint)}<textarea id="${id(key)}" name="${key}" maxlength="${recordsLimit(key)}" style="min-height:90px"${extra}>${e(values[key])}</textarea></div>`;
  const menu = (key: RecordsKey, choices: Array<[string, string]>, none: string | null) =>
    `<div>${label(key)}<select id="${id(key)}" name="${key}">${none === null ? '' : `<option value="">${e(none)}</option>`}${choices.map(([v, words]) => `<option value="${v}"${v === values[key] ? ' selected' : ''}>${e(words)}</option>`).join('')}</select></div>`;
  const held = new Set(heldIds(values.held));
  const rules = pack.law?.requests;
  const boxes = (title: string, list: HoldReason[] | undefined) => (list?.length ? `<p class="meta" style="margin-top:12px">${title}</p>${list.map((r) => `<label class="radio"><input type="checkbox" name="held" value="${e(r.id)}"${held.has(r.id) ? ' checked' : ''}><span>${e(shortReason(r))}</span></label>`).join('')}` : '');
  const came = Object.entries(CAME).filter(([v]) => site || v !== 'site');
  return `<form method="post" action="${e(action)}" class="stack"${formType(ctx)}><input type="hidden" name="form-action" value="save">${revision === undefined ? '' : `<input type="hidden" name="form-seen" value="${revision}">`}
${known ? '' : `<div class="two">${day('asked_on', ' required')}${menu('came', came, 'Unknown')}</div>`}
${line('who', 'Only people who can open the board room see this.')}
${long('what', '', ' required')}
<div class="two">${menu('outcome', Object.entries(OUTCOMES), null)}${day('answered_on')}</div>
${long('gave', 'Such as "Copies of the 2026 minutes, by email" or "Looked at the invoices in the office".')}
<details${held.size || values.held_note ? ' open' : ''}><summary>If anything was held back</summary>${holdReasons(rules).length ? `<fieldset><legend>${e(recordsLabel('held'))}</legend>${boxes('Has to be held back', rules?.must)}${boxes('May be held back', rules?.may)}</fieldset>` : ''}
<div style="margin-top:16px">${long('held_note', 'Name the records without saying what is in them.')}</div></details>
${line('fee', 'Leave it empty if they paid nothing.', ' inputmode="decimal"')}
${documentsBox(ctx, { id: id('links'), label: recordsLabel('links'), value: values.links, hint: 'Such as the request itself and what was sent, one on each line.', limit: recordsLimit('links'), who: `${OPENED_BY}.` })}
${long('note')}
<div><button class="btn" type="submit">${e(button)}</button></div></form>`;
}

export function newRequestPage(pack: Pack, ctx: BoardContext, values: RecordsValues, from: { id: string; due_on: string | null } | null, problems: string[] = []): string {
  const site = from ? `<p>It came in on this site on ${e(dayLabel(values.asked_on))} as <a href="/desk/r/${e(from.id)}">${e(from.id)}</a>${from.due_on ? `, and an answer is due ${e(dayLabel(from.due_on))}` : ''}. Answer the owner there, then write down here what they got.</p>` : '';
  const inner = `<p class="label"><a href="${REQUESTS}">Records requests</a></p><h1>${from ? 'Write down the answer' : 'Write down a records request'}</h1>${site}${problemsBox(problems)}${requestForm(pack, ctx, values, `${REQUESTS}/new${from ? `?from=${encodeURIComponent(from.id)}` : ''}`, 'Save', undefined, Boolean(from), Boolean(from))}`;
  return recordsShell(pack, ctx, 'requests', from ? 'Write down the answer' : 'Write down a records request', inner);
}

export interface RequestOptions {
  problems?: string[];
  values?: RecordsValues;
  saved?: boolean;
  wholeHistory?: boolean;
  files?: BoardFile[];
}

export function requestPage(pack: Pack, ctx: BoardContext, v: RecordsView, values: RecordsValues, changes: ChangeRow[], o: RequestOptions = {}): string {
  const r = v.row!;
  const here = requestHref(r.id);
  const claim = claimFrom(pack, v);
  const reasons = heldIds(r.held).map((id) => holdReasons(pack.law?.requests).find((x) => x.id === id)).filter((x): x is HoldReason => Boolean(x));
  const facts = [
    fact('Asked', `${e(dayLabel(r.asked_on))}${under([r.who || '', r.came ? CAME_WORDS[r.came] : ''].filter(Boolean).join(', '))}`),
    v.due && v.outcome === 'open' ? fact('Answer due', `${e(dayLabel(v.due))}${under(daysAway(daysBetween(ctx.today, v.due)))}`) : '',
    v.outcome === 'withdrawn' ? fact('Withdrawn', e(dayLabel(v.answered!))) : fact('Answered', v.took !== null ? `${e(dayLabel(v.answered!))}${under(`${tookWords(pack, v.took)}${v.late ? `, after the deadline of ${dayLabel(v.due!)}` : ''}`)}` : ''),
    fact(recordsLabel('gave'), e(r.gave || '')),
    reasons.length || r.held_note ? fact('Held back', `${reasons.length ? reasonList(reasons) : ''}${under(r.held_note || '')}`) : '',
    fact(recordsLabel('fee'), r.fee_cents === null ? '' : e(money(r.fee_cents))),
    filesFact(pack, o.files, here, ctx.canAct),
    fact(recordsLabel('links'), r.links ? linkList(r.links) : ''),
    fact(recordsLabel('note'), e(r.note || '')),
    fact('On the desk', v.request ? `<a href="/desk/r/${e(v.request.id)}">${e(v.request.id)}</a>` : ''),
  ].join('');
  const still = v.request && v.request.status !== 'closed' && v.outcome !== 'open' ? `<p class="callout"><a href="/desk/r/${e(v.request.id)}">${e(v.request.id)}</a> is still open on the desk. Close it there too, so its deadline stops.</p>` : '';
  const form = ctx.canAct ? `<section aria-labelledby="h-edit"><h2 id="h-edit">Change this</h2>${problemsBox(o.problems || [])}${requestForm(pack, ctx, values, here, 'Save', r.revision, Boolean(r.request_id), Boolean(v.request))}</section>` : '';
  const archive = ctx.canAct ? `<section aria-labelledby="h-off"><h2 id="h-off">${r.archived ? 'Off the log' : 'Added by mistake?'}</h2><p>${r.archived ? "The year in numbers doesn't count it." : "Take it off the log, and the year in numbers won't count it. Its history stays, and you can bring it back. Leave a finished request where it is."}</p>
<form method="post" action="${here}"><input type="hidden" name="form-action" value="${r.archived ? 'restore' : 'archive'}"><button class="btn outline" type="submit">${r.archived ? 'Bring back to the log' : 'Take it off the log'}</button></form></section>` : '';
  const inner = `<p class="label"><a href="${REQUESTS}">Records requests</a></p><h1>${e(clip(r.what, 120))}</h1>
<p>${outcomeBadge(v)}${r.archived ? ' <span class="badge done">Off the log</span>' : ''}</p>
${o.saved ? '<p role="status" class="callout">Saved.</p>' : ''}${still}
${claim ? `<p class="callout">It came by certified mail. Without an answer, an owner who paid any fee for it can claim money from ${e(dayLabel(claim))}.</p>` : ''}
<dl class="facts">${facts}</dl>
${form}${archive}
<section aria-labelledby="h-hist"><h2 id="h-hist">History</h2>${historyList(pack, changes, o.wholeHistory ? null : `${here}?history=all#h-hist`, recordsLabel)}</section>`;
  return recordsShell(pack, ctx, 'requests', 'A records request', inner);
}
