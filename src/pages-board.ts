// The board room's pages on the staff desk: what needs the board, projects, the calendar, meetings,
// decisions and feedback. Pages run no script: every action is a link or a form.

import type { BoardColumn, Pack } from './types.ts';
import type { FeedRow } from './feeds.ts';
import { mayOpenDesk, opens, type Area, type DeskUser, type Level } from './roles.ts';
import { escapeHtml as e } from './markdown.ts';
import { layout } from './render.ts';
import { dayOf, daysBetween, showDate } from './clocks.ts';
import { atDesk, stampText } from './pages-requests.ts';
import { timeZoneOf } from './requests.ts';
import {
  columnLabel, columnsFor, editableColumns, HISTORY_SHOWN, isMeeting, meetingHref, OTHER, pickerTime, readTime, RESULTS, statusGroup, valueOf,
  type BoardItem, type BoardSummary, type CalendarEntry, type ChangeRow, type DecisionRow, type FeedbackRow, type ImportPlan, type ItemKind, type Meeting, type ParsedCsv,
} from './board.ts';

export interface BoardContext {
  staff: string;
  canAct: boolean;
  /** The person, for what their role opens. Without it, everything. */
  user?: DeskUser;
  /** Feedback notes nobody has marked done. */
  openFeedback: number;
  /** The page's own path, so feedback says where it came from. */
  path: string;
  /** Set after feedback was sent from this page. */
  thanks?: boolean;
  today: string;
  /** Live calendar links are turned on (CALENDAR_FEEDS). */
  feeds?: boolean;
  /** What waits in this person's own inbox. */
  inbox?: number;
  /** The address people's own AI agents read the board room at, when it's on (AGENT_HOST). */
  agents?: string | null;
}

const STYLE = `
.board{display:grid;grid-template-columns:200px minmax(0,1fr);gap:32px;align-items:start;margin-top:8px}
.board-nav{display:flex;flex-direction:column;gap:4px;position:sticky;top:12px}
.board-nav a{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:0 12px;border-radius:6px;color:var(--ink);text-decoration:none;font-weight:700;font-size:15px}
.board-nav a:hover{background:var(--tint)}
.board-nav a[aria-current]{background:var(--brand);color:var(--on-brand)}
.board-nav .count{background:var(--warm);color:var(--ink);border-radius:999px;padding:0 8px;font-size:13px}
@media (max-width:820px){.board{grid-template-columns:minmax(0,1fr);gap:16px}.board-nav{position:static;flex-direction:row;flex-wrap:wrap}}
.proto{background:var(--warm);border-radius:6px;padding:8px 20px;margin:8px 0 16px}
.proto p{margin:10px 0}
.proto form{margin:4px 0 16px}
.needs{list-style:none;margin:0 0 28px;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr));gap:16px}
.need{background:var(--raised);border:1px solid var(--line);border-top:6px solid var(--brand);border-radius:6px;padding:14px 18px 18px;display:flex;flex-direction:column;gap:8px}
.need.late{border-top-color:var(--accent)}
.need.soon{border-top-color:var(--highlight)}
.need h3{font-size:19px;margin:0}
.need p{margin:0;font-size:15px}
.need .label{margin:0}
.need .badge{align-self:flex-start}
.need .btn{margin-top:auto;align-self:flex-start;min-height:44px;font-size:15px;padding:0 16px}
.boardcols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:16px;margin:20px 0}
.boardcols h2,.board-main section>h2{font-size:22px}
.boardcols ul{margin:0;padding-left:20px}
.boardcols li+li{margin-top:8px}
.badge.waiting{background:var(--warm);color:var(--ink)}
.badge.done{background:transparent;border:1px solid var(--line);color:var(--muted)}
.badge.cat{background:transparent;border:1px solid var(--line);color:var(--ink);font-weight:400}
.times input{width:100%}
.times{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:12px}
.pick .other{margin-top:12px}
@supports selector(:has(*)){.pick .other{display:none}.pick:has(option[value="${OTHER}"]:checked) .other{display:block}}
.opt{font-weight:400;color:var(--muted)}
.coming{list-style:none;padding:0;margin:0 0 24px;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr));gap:12px}
.coming li{border:1px dashed var(--muted);border-radius:6px;padding:14px 16px;display:flex;flex-direction:column;gap:6px}
.coming strong{font-family:var(--display);color:var(--brand);font-size:18px}
.coming p{margin:0;font-size:15px}
.coming a{display:inline-flex;align-items:center;min-height:44px;margin-top:auto;font-weight:700}
.dates{list-style:none;margin:0 0 24px;padding:0}
.dates li{display:grid;grid-template-columns:130px minmax(0,1fr);gap:2px 16px;padding:10px 0;border-bottom:1px solid var(--line)}
.dates time{font-weight:700}
.dates small{display:block;color:var(--muted)}
.dates a{display:inline-flex;align-items:center;min-height:44px}
.dates li:target{background:var(--tint)}
.feeds{list-style:none;padding:0;margin:0}.feeds li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;padding:12px 0;border-bottom:1px solid var(--line)}.feeds li small{display:block;color:var(--muted)}.feeds li.off strong{color:var(--muted)}
.monthbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;margin:20px 0 8px}
.monthbar h2{margin:0}
.monthnav{display:flex;flex-wrap:wrap;gap:8px}
.monthnav a{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:1px solid var(--brand);border-radius:6px;font-weight:700;font-size:15px;color:var(--brand);background:var(--raised);text-decoration:none}
.month-wrap{position:relative}
table.month{width:100%;table-layout:fixed;border-collapse:collapse;margin:0 0 16px}
table.month th{font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);padding:6px 4px;text-align:left}
table.month abbr{text-decoration:none}
table.month td{border:1px solid var(--line);vertical-align:top;height:108px;padding:0;background:var(--raised)}
table.month td.out{background:transparent}
table.month td.meet{box-shadow:inset 0 4px 0 var(--brand)}
table.month .dn{display:block;font-weight:700;font-size:14px;padding:6px 8px 2px}
table.month td.today .dn{color:var(--accent)}
table.month td.today{outline:2px solid var(--accent);outline-offset:-2px}
table.month td a{display:block;min-height:108px;color:var(--ink);text-decoration:none}
table.month td a:hover,table.month td a:focus-visible{background:var(--tint)}
table.month .ev span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;font-size:13px;line-height:1.3;margin:2px 6px;padding:2px 6px;border-radius:4px;background:var(--tint);overflow:hidden;overflow-wrap:anywhere}
table.month .ev .m{background:var(--brand);color:var(--on-brand)}
table.month .ev .p{background:var(--warm)}
table.month .ev .w{display:block;background:none;border:1px solid var(--line)}
table.month .ev .w.deep{background:var(--ink);border-color:var(--ink);color:var(--raised)}
table.month .ev .w small{display:block;font-size:12px}
table.month .ev .more{display:block;background:none;color:var(--muted)}
table.month .count{display:none}
.month-list{font-size:20px;margin-top:8px}
@media (max-width:420px){.month-wrap{margin:0 -24px}table.month th:first-child{padding-left:6px}table.month td:first-child{border-left:0}table.month td:last-child{border-right:0}}
@media (max-width:640px){table.month th{font-size:11px;letter-spacing:0;padding:4px 2px}table.month td{height:56px}table.month td a{min-height:56px}table.month .ev{display:none}table.month .dn{padding:4px 6px 0}table.month .count{display:inline-block;margin:2px 6px;min-width:22px;padding:0 4px;border-radius:999px;background:var(--tint);color:var(--ink);font-size:12px;font-weight:700;text-align:center;line-height:22px}table.month td.meet .count{background:var(--brand);color:var(--on-brand)}table.month .count.w{background:none;border:1px solid var(--line);padding:0 3px;margin:2px 3px;line-height:20px}table.month .count.w.deep,table.month td.meet .count.w.deep{background:var(--ink);border-color:var(--ink);color:var(--raised)}table.month td.meet .count.w{color:var(--ink)}}
@media (max-width:520px){.dates li{grid-template-columns:1fr}}
.board-main table td.next{min-width:240px}
.board-main table th[scope=row]{white-space:nowrap}
.board-main .table-wrap{position:relative}
.board-main table a{display:inline-flex;align-items:center;min-height:44px}
.facts dt{font-weight:700}
.facts dd{margin:0;white-space:pre-line}
.history{list-style:none;margin:0;padding:0;font-size:15px}
.history li{padding:8px 0;border-bottom:1px solid var(--line)}
.history del{color:var(--muted)}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}
.actions form{margin:0}
input[type=date],input[type=time]{min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}
.plan li{margin:4px 0}
.plan del{color:var(--muted)}
.fb{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.fb li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px}
.fb li.done{opacity:.75}
.fb p{margin:0 0 8px;white-space:pre-line}
`;

const coming = (pack: Pack) => pack.board?.coming || [];

const REPORTS = '/desk/board/reports';
const MONEY = '/desk/board/money';
const CLIMATE = '/desk/board/climate';
const RECORDS = '/desk/board/records';
const MEETINGS = '/desk/board/meetings';
export const AGENTS = '/desk/board/agents';
const NAV: Array<[string, string]> = [
  ['/desk/board', 'Needs the board'],
  ['/desk/board/projects', 'Projects'],
  ['/desk/board/calendar', 'Calendar'],
  [MEETINGS, 'Meetings'],
  ['/desk/board/contracts', 'Contracts'],
  [CLIMATE, 'Climate'],
  ['/desk/board/decisions', 'Decisions'],
  ['/desk/board/minutes', 'Minutes'],
  [REPORTS, 'Reports'],
  [MONEY, 'Money'],
  [RECORDS, 'Records'],
  ['/desk/board/inbox', 'Your inbox'],
  [AGENTS, 'AI agents'],
  ['/desk/board/feedback', 'Feedback'],
];

/** Whether the person looking has this part of the desk. */
export const has = (ctx: BoardContext, area: Area, level?: Level) => !ctx.user || opens(ctx.user, area, level);

/** The same page for its pieces from another part of the desk: `canAct` says what the person may do in that part. */
export const forPart = (ctx: BoardContext, area: Area): BoardContext => (ctx.user ? { ...ctx, canAct: has(ctx, area, 'change') } : ctx);

/** Where the meetings are listed: the calendar, or a list of their own for someone who can't open it. */
export const meetingsHome = (ctx: BoardContext): [href: string, name: string] => (has(ctx, 'board') ? ['/desk/board/calendar', 'Calendar'] : [MEETINGS, 'Meetings']);

function feedbackForm(ctx: BoardContext, id: string, label: string, about = ''): string {
  return `<form method="post" action="/desk/board/feedback" class="stack"><input type="hidden" name="page" value="${e(ctx.path)}">${about ? `<input type="hidden" name="about" value="${e(about)}">` : ''}
<div><label for="${id}">${e(label)}</label><textarea id="${id}" name="text" maxlength="2000" required style="min-height:110px"></textarea></div>
<div><button class="btn" type="submit">Send feedback</button></div></form>`;
}

function prototypeNote(pack: Pack, ctx: BoardContext): string {
  const note = pack.board?.prototype;
  if (!note) return '';
  const form = ctx.canAct && has(ctx, 'board', 'change')
    ? `<details><summary>Tell us what would help on this page</summary>${feedbackForm(ctx, 'fb-proto', 'What would make this page more useful? What is missing or wrong?')}</details>`
    : '';
  const thanks = ctx.thanks ? '<p role="status"><strong>Thank you. Your note is saved.</strong></p>' : '';
  return `<section class="proto" aria-label="About this trial"><p><span class="badge">Trying it out</span> ${e(note)}</p>${thanks}${form}</section>`;
}

export function shell(pack: Pack, ctx: BoardContext, active: string, title: string, inner: string, style = ''): string {
  const nav = NAV.filter(([href]) => ((href !== REPORTS && href !== MONEY) || pack.board?.reports) && (href !== CLIMATE || pack.weather) && (href !== RECORDS || pack.board?.records) && (href !== AGENTS || ctx.agents) && (href !== MEETINGS || !has(ctx, 'board')) && (!ctx.user || mayOpenDesk(ctx.user, href))).map(([href, label]) => {
    const [n, what] = href === '/desk/board/feedback' ? [ctx.openFeedback, 'not done'] : href === '/desk/board/inbox' ? [ctx.inbox, 'waiting'] : [0, ''];
    const count = n ? ` <span class="count" aria-label="${n} ${what}">${n}</span>` : '';
    return `<a href="${href}"${href === active ? ' aria-current="page"' : ''}>${e(label)}${count}</a>`;
  }).join('');
  const body = `<main id="content"><div class="wrap">
<p class="label"><a href="/desk">Staff desk</a> · Board room · ${atDesk(ctx.staff)}</p>
${prototypeNote(pack, ctx)}
<div class="board">
<nav class="board-nav" aria-label="Board room">${nav}</nav>
<div class="board-main">${inner}</div>
</div></div></main>`;
  return layout(pack, `${title} · Board room`, '/desk', body, undefined, STYLE + style);
}

export function statusBadge(pack: Pack, status: string | null): string {
  if (!status) return '';
  const group = statusGroup(pack, status);
  return `<span class="badge${group === 'active' ? '' : ` ${group}`}">${e(status)}</span>`;
}

const short = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
const longDate = (date: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`));

function dueCell(item: BoardItem, today: string): string {
  const text = item.due_text || '';
  if (!item.on_date) return e(text);
  const late = item.on_date < today;
  return `${e(text)}${late ? ' <span class="due late">(past)</span>' : ''}`;
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export const projectHref = (id: string) => `/desk/board/projects/${encodeURIComponent(id)}`;
const dateHref = (id: string) => `/desk/board/calendar/${encodeURIComponent(id)}`;

function projectTable(pack: Pack, items: BoardItem[], today: string, caption: string): string {
  if (!items.length) return '<p>No projects here.</p>';
  const rows = items
    .map((p) => `<tr><th scope="row"><a href="${projectHref(p.id)}">${e(p.id)}</a></th><td>${e(p.title)}</td><td>${e(p.owner || '')}</td><td>${statusBadge(pack, p.status)}</td><td class="next">${e(clip(p.fields.next || '', 160))}</td><td>${dueCell(p, today)}</td></tr>`)
    .join('');
  return `<div class="table-wrap"><table><caption class="sr">${e(caption)}</caption><thead><tr><th scope="col">${e(columnLabel(pack, 'project', 'id'))}</th><th scope="col">${e(columnLabel(pack, 'project', 'title'))}</th><th scope="col">${e(columnLabel(pack, 'project', 'owner'))}</th><th scope="col">${e(columnLabel(pack, 'project', 'status'))}</th><th scope="col">${e(columnLabel(pack, 'project', 'next'))}</th><th scope="col">${e(columnLabel(pack, 'project', 'due'))}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** The board room's front page. */
export function boardHome(pack: Pack, ctx: BoardContext, s: BoardSummary): string {
  const n = s.needs.length;
  const meetingLine = s.meeting ? ` · ${daysBetween(ctx.today, s.meeting.item.on_date!)} days to the ${short(s.meeting.item.on_date!)} meeting` : '';
  const needs = n
    ? `<h2 class="sr">What needs the board</h2><ul class="needs">${s.needs
        .map((x) => `<li class="need ${x.tone}"><p class="label">${e(x.label)}</p><h3>${e(x.title)}</h3>${x.text ? `<p>${e(x.text)}</p>` : ''}<a class="btn outline" href="${e(x.href)}">${e(x.action)}<span class="sr">: ${e(x.title)}</span></a></li>`)
        .join('')}</ul>`
    : '<p class="card">Nothing is due in the next two weeks, no deadline is close, and no request is waiting on a reply.</p>';
  const clocks = s.clocks.length
    ? `<ul>${s.clocks.map((c) => `<li><strong>${e(c.label)}</strong>: ${c.open} open, the soonest due ${e(short(c.soonest))}</li>`).join('')}</ul>`
    : '<p>No request clocks are running.</p>';
  const upcoming = s.upcoming.length
    ? `<ul>${s.upcoming.map((d) => `<li><strong>${e(short(d.on_date!))}</strong>: <a href="${isMeeting(pack, d) ? meetingHref(d) : dateHref(d.id)}">${e(d.title)}</a></li>`).join('')}</ul><p><a href="/desk/board/calendar">The whole calendar</a></p>`
    : '<p>Nothing on the calendar yet. <a href="/desk/board/calendar">Add dates</a>.</p>';
  const changes = s.changes.length ? `<ul>${s.changes.map((c) => `<li>${e(c)}</li>`).join('')}</ul>` : '<p>Nothing changed in the last week.</p>';
  const ideas = coming(pack)
    .map((c) => `<li><strong>${e(c.title)}</strong><p>${e(c.text)}</p><a href="/desk/board/feedback?about=${encodeURIComponent(c.id)}#send">Would this help? Tell us<span class="sr"> about ${e(c.title.toLowerCase())}</span></a></li>`)
    .join('');
  const inner = `<p class="meta">${e(longDate(ctx.today))}${e(meetingLine)}</p>
<h1>${n ? `${n} thing${n === 1 ? ' needs' : 's need'} the board` : 'Nothing needs the board right now'}</h1>
${needs}
<section aria-labelledby="h-projects"><div class="titlebar"><h2 id="h-projects">Open projects</h2><p><a href="/desk/board/projects">All projects</a></p></div>
${projectTable(pack, s.projects, ctx.today, 'Open projects, soonest due first')}</section>
<div class="boardcols">
<section class="card" aria-labelledby="h-upcoming"><h2 id="h-upcoming">Coming up</h2>${upcoming}</section>
${has(ctx, 'requests') ? `<section class="card" aria-labelledby="h-clocks"><h2 id="h-clocks">Clocks running</h2><p class="meta">Deadlines on requests, from the rule each one names.</p>${clocks}</section>` : ''}
<section class="card" aria-labelledby="h-changed"><h2 id="h-changed">What changed this week</h2>${changes}</section>
</div>
${ideas ? `<section aria-labelledby="h-coming"><h2 id="h-coming">Ideas for later</h2><p>Not built yet. Say which would help and how.</p><ul class="coming">${ideas}</ul></section>` : ''}`;
  return shell(pack, ctx, '/desk/board', 'Needs the board', inner);
}

export interface ProjectFilter {
  owner: string;
  show: 'open' | 'active' | 'waiting' | 'done' | 'archived';
}

const SHOW_LABELS: Record<ProjectFilter['show'], string> = { open: 'All open', active: 'Active', waiting: 'Paused', done: 'Finished', archived: 'Archived' };

export function projectsPage(pack: Pack, ctx: BoardContext, items: BoardItem[], owners: string[], filter: ProjectFilter, notice = ''): string {
  const ownerOptions = ['<option value="">Everyone</option>', ...owners.map((o) => `<option${o === filter.owner ? ' selected' : ''}>${e(o)}</option>`)].join('');
  const showOptions = (Object.keys(SHOW_LABELS) as ProjectFilter['show'][]).map((k) => `<option value="${k}"${k === filter.show ? ' selected' : ''}>${SHOW_LABELS[k]}</option>`).join('');
  const add = ctx.canAct ? '<a class="btn" href="/desk/board/projects/new">Add a project</a>' : '';
  const inner = `<div class="titlebar"><h1>Projects</h1><div class="actions">${add}<a class="btn outline" href="/desk/board/import?kind=project">Bring in the spreadsheet</a><a class="btn outline" href="/desk/board/projects.csv">Download as a spreadsheet</a></div></div>
${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<form method="get" action="/desk/board/projects" class="inline-form" style="margin:8px 0"><label for="f-owner">Owner</label><select id="f-owner" name="owner">${ownerOptions}</select><label for="f-show">Show</label><select id="f-show" name="show">${showOptions}</select><button class="btn outline" type="submit">Show</button></form>
<p class="meta">${items.length} project${items.length === 1 ? '' : 's'}.</p>
${projectTable(pack, items, ctx.today, 'Projects')}`;
  return shell(pack, ctx, '/desk/board/projects', 'Projects', inner);
}

/** A plain name for a link, from its address. */
function linkName(href: string): string {
  try {
    const u = new URL(href);
    if (u.hostname === 'drive.google.com') return u.pathname.includes('/folders/') ? 'Folder' : 'Drive file';
    if (u.hostname === 'docs.google.com') {
      const kind = u.pathname.split('/')[1];
      return kind === 'spreadsheets' ? 'Spreadsheet' : kind === 'presentation' ? 'Slides' : kind === 'forms' ? 'Form' : 'Document';
    }
    return u.hostname.replace(/^www\./, '');
  } catch {
    return 'Link';
  }
}

/** Each https address in the text as a link, named by the words before it on its line. */
export function linkList(text: string): string {
  const items: string[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const urls = [...line.matchAll(/https:\/\/[^\s<>"]+/g)];
    if (!urls.length) {
      items.push(`<li>${e(line)}</li>`);
      continue;
    }
    const label = line.slice(0, urls[0].index).replace(/[:\s]+$/, '').trim();
    urls.forEach((m, i) => items.push(`<li><a href="${e(m[0])}" rel="noreferrer">${e(i === 0 && label ? label : linkName(m[0]))}</a></li>`));
  }
  return `<ul style="margin:0;padding-left:20px">${items.join('')}</ul>`;
}

function factList(pack: Pack, kind: ItemKind, item: BoardItem): string {
  const rows = columnsFor(pack, kind)
    .filter((c) => !c.skip && !['id', 'title'].includes(c.key))
    .map((c) => {
      const v = valueOf(item, c.key, timeZoneOf(pack));
      if (!v) return '';
      const shown = c.key === 'links' ? linkList(v) : c.key === 'status' ? statusBadge(pack, v) : c.key === 'date' ? e(showDate(v)) : c.key === 'updated' ? e(showDate(v)) : e(v);
      return `<dt>${e(c.label)}</dt><dd>${shown}</dd>`;
    })
    .join('');
  return `<dl class="facts">${rows}</dl>`;
}

/** One column's box. `end` is set on the calendar, whose time has two pickers: null, or the end as it was sent when the two didn't make sense. */
function field(c: BoardColumn, value: string, id: string, lists: Record<string, string[]>, end?: string | null): string {
  const list = lists[c.key];
  const listAttr = list?.length ? ` list="${id}-list"` : '';
  const datalist = list?.length ? `<datalist id="${id}-list">${list.map((o) => `<option value="${e(o)}"></option>`).join('')}</datalist>` : '';
  const hint =
    c.key === 'due' ? '<span class="hint">Write a date such as "Mar 4, 2027" to put it on the calendar and the meeting\'s list.</span>'
    : c.key === 'links' ? '<span class="hint">One per line. Write a name before each address, such as "Bid scorecard: https://…".</span>'
    : c.key === 'id' ? '<span class="hint">Leave empty to get one made up.</span>'
    : '';
  if (c.key === 'time' && end !== undefined) {
    // Two pickers, so nobody has to know how to write a time. What was typed before still shows if it can be read.
    const t = readTime(value);
    const at = (n: number | null | undefined) => (n === null || n === undefined ? '' : pickerTime(n));
    return `<div class="times"><div><label for="${id}">Starts</label><input id="${id}" name="time" type="time" value="${at(t?.start)}"></div><div><label for="${id}-end">Ends <span class="opt">(optional)</span></label><input id="${id}-end" name="time-end" type="time" value="${at(end === null ? t?.end : readTime(end)?.start)}"></div></div>`;
  }
  if (c.choices) {
    const labels = new Map(c.choices.map((x): [string, string] => (typeof x === 'string' ? [x, x] : [x.value, x.label])));
    const options = value && !list?.includes(value) ? [...(list || []), value] : list || [];
    return `<div class="pick"><label for="${id}">${e(c.label)}</label><select id="${id}" name="${e(c.key)}"><option value="">Choose one</option>${options.map((o) => `<option value="${e(o)}"${o === value ? ' selected' : ''}>${e(labels.get(o) || o)}</option>`).join('')}<option value="${OTHER}">Something else</option></select>
<div class="other"><label for="${id}-other">If it's something else, what is it?</label><input id="${id}-other" name="other-${e(c.key)}" type="text" maxlength="400"></div></div>`;
  }
  const control =
    c.key === 'date' ? `<input id="${id}" name="${e(c.key)}" type="date" value="${e(value)}" required>`
    : c.long ? `<textarea id="${id}" name="${e(c.key)}" maxlength="4000" style="min-height:110px">${e(value)}</textarea>`
    : `<input id="${id}" name="${e(c.key)}" type="text" maxlength="${c.key === 'title' ? 200 : 400}" value="${e(value)}"${listAttr}${c.key === 'title' ? ' required' : ''}>`;
  return `<div><label for="${id}">${e(c.label)}${hint}</label>${control}${datalist}</div>`;
}

function itemForm(pack: Pack, kind: ItemKind, item: BoardItem | null, values: Record<string, string>, action: string, lists: Record<string, string[]>, button: string): string {
  const cols = editableColumns(pack, kind).filter((c) => !(item && c.key === 'id'));
  const valueIn = (c: BoardColumn) => (c.key in values ? values[c.key] : item ? valueOf(item, c.key) : '');
  const boxes = (list: BoardColumn[]) => list.map((c) => field(c, valueIn(c), `f-${c.key}`, lists, kind === 'date' ? values['time-end'] ?? null : undefined)).join('');
  const more = cols.filter((c) => c.more);
  const fields = boxes(cols.filter((c) => !c.more))
    + (more.length ? `<details${more.some(valueIn) ? ' open' : ''}><summary><span>More details <span class="opt">(optional)</span></span></summary><div class="stack">${boxes(more)}</div></details>` : '');
  // The hidden names have a dash, so they can never be a column's key. form-seen lets a save notice
  // that someone else saved in the meantime.
  const seen = item ? `<input type="hidden" name="form-seen" value="${e(item.updated_at)}">` : '';
  return `<form method="post" action="${e(action)}" class="stack"><input type="hidden" name="form-action" value="save">${seen}${fields}<div><button class="btn" type="submit">${e(button)}</button></div></form>`;
}

export function problemsBox(problems: string[]): string {
  return problems.length ? `<div class="problems" role="alert"><p style="margin-top:0"><strong>Please fix this:</strong></p><ul>${problems.map((p) => `<li>${e(p)}</li>`).join('')}</ul></div>` : '';
}

/** An item's changes, newest first. Past HISTORY_SHOWN, a link to `all` shows the rest. `labelOf` names a field. */
export function historyList(pack: Pack, changes: ChangeRow[], all: string | null, labelOf: (field: string) => string): string {
  if (!changes.length) return '<p>No changes yet.</p>';
  const more = all !== null && changes.length > HISTORY_SHOWN;
  const items = (more ? changes.slice(0, HISTORY_SHOWN) : changes).map((c) => {
    const who = `${e(c.actor)}${c.via === 'import' ? ' (from the spreadsheet)' : ''}`;
    const when = e(stampText(pack, c.at));
    if (c.what !== 'changed') return `<li>${when}: ${c.what === 'added' ? 'Added' : c.what === 'archived' ? 'Archived' : 'Restored'} by ${who}.</li>`;
    const label = e(labelOf(c.field || ''));
    const old = c.old ? `<del>${e(c.old)}</del> ` : '';
    return `<li>${when}: <strong>${label}</strong> ${old}${c.new ? `→ ${e(c.new)}` : 'cleared'} <small>by ${who}</small></li>`;
  });
  return `<ul class="history">${items.join('')}</ul>${more ? `<p><a href="${e(all)}">Show the whole history</a></p>` : ''}`;
}

function decisionList(decisions: DecisionRow[], withProject = true): string {
  if (!decisions.length) return '<p>None recorded.</p>';
  const rows = decisions
    .map((d) => `<tr><td>${e(short(d.decided_on))}</td><td>${e(d.text)}</td><td>${e(d.result)}${d.vote ? `<br><small>${e(d.vote)}</small>` : ''}</td>${withProject ? `<td>${d.project_id ? `<a href="${projectHref(d.project_id)}">${e(d.project_id)}</a>` : ''}</td>` : ''}<td>${e(d.source || '')}</td></tr>`)
    .join('');
  return `<div class="table-wrap"><table><thead><tr><th scope="col">Date</th><th scope="col">Decision</th><th scope="col">Result</th>${withProject ? '<th scope="col">Project</th>' : ''}<th scope="col">Source</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function projectPage(pack: Pack, ctx: BoardContext, item: BoardItem, changes: ChangeRow[], decisions: DecisionRow[], lists: Record<string, string[]>, problems: string[] = [], values: Record<string, string> = {}, saved = false, wholeHistory = false, suggested = '', filed = ''): string {
  const archive = ctx.canAct
    ? `<form method="post" action="${projectHref(item.id)}"><input type="hidden" name="form-action" value="${item.archived ? 'restore' : 'archive'}"><button class="btn outline" type="submit">${item.archived ? 'Bring back to the list' : 'Archive this project'}</button></form>`
    : '';
  const edit = ctx.canAct
    ? `<details id="change"${problems.length || suggested ? ' open' : ''}><summary>Change this project</summary>${problemsBox(problems)}${suggested ? `<p class="callout">${e(suggested)}</p>` : ''}${itemForm(pack, 'project', item, values, projectHref(item.id), lists, 'Save changes')}</details>`
    : '';
  const inner = `<p class="label"><a href="/desk/board/projects">Projects</a></p>
<h1>${e(item.id)}: ${e(item.title)}</h1>
${item.archived ? '<p class="callout">This project is archived.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
<section class="card">${factList(pack, 'project', item)}</section>
${edit}
<div class="actions">${archive}</div>
<section aria-labelledby="h-dec"><h2 id="h-dec">Decisions</h2>${decisionList(decisions, false)}${ctx.canAct ? `<p><a href="/desk/board/decisions?project=${encodeURIComponent(item.id)}#record">Record a decision about ${e(item.id)}</a></p>` : ''}</section>
${filed}
<section aria-labelledby="h-hist"><h2 id="h-hist">History</h2>${historyList(pack, changes, wholeHistory ? null : `${projectHref(item.id)}?history=all#h-hist`, (f) => columnLabel(pack, 'project', f))}</section>`;
  return shell(pack, ctx, '/desk/board/projects', `${item.id} ${item.title}`, inner);
}

export function newItemPage(pack: Pack, ctx: BoardContext, kind: ItemKind, lists: Record<string, string[]>, problems: string[] = [], values: Record<string, string> = {}): string {
  const project = kind === 'project';
  const action = project ? '/desk/board/projects/new' : '/desk/board/calendar/new';
  const inner = `<p class="label"><a href="${project ? '/desk/board/projects' : '/desk/board/calendar'}">${project ? 'Projects' : 'Calendar'}</a></p>
<h1>${project ? 'Add a project' : 'Add a date'}</h1>${problemsBox(problems)}${itemForm(pack, kind, null, values, action, lists, project ? 'Add the project' : 'Add the date')}`;
  return shell(pack, ctx, project ? '/desk/board/projects' : '/desk/board/calendar', project ? 'Add a project' : 'Add a date', inner);
}

/** A meeting in as few boxes as it takes. The app sets its category, which is what makes it a meeting. */
export function newMeetingPage(pack: Pack, ctx: BoardContext, forMinutes: boolean, problems: string[] = [], values: Record<string, string> = {}): string {
  const cols = editableColumns(pack, 'date');
  const boxes = ['date', 'time', 'place', 'title'].flatMap((key) => cols.filter((c) => c.key === key))
    .map((c) => field(c.key === 'title' ? { ...c, label: 'What to call it' } : c.key === 'date' ? { ...c, label: 'Date' } : { ...c, choices: undefined }, values[c.key] || '', `f-${c.key}`, {}, values['time-end'] ?? null)).join('');
  const inner = `<p class="label"><a href="${forMinutes ? '/desk/board/minutes' : '/desk/board/calendar'}">${forMinutes ? 'Minutes' : 'Calendar'}</a></p>
<h1>Add a meeting</h1>${forMinutes ? '<p>This puts the meeting on the calendar. Then you can draft its minutes.</p>' : ''}${problemsBox(problems)}
<form method="post" action="/desk/board/calendar/new?kind=meeting${forMinutes ? '&amp;then=minutes' : ''}" class="stack"><input type="hidden" name="form-action" value="save">${boxes}<div><button class="btn" type="submit">${forMinutes ? 'Add it and draft the minutes' : 'Add the meeting'}</button></div></form>
${forMinutes ? '' : '<p>Adding a deadline or something else? <a href="/desk/board/calendar/new">Add a date</a></p>'}`;
  return shell(pack, ctx, forMinutes ? '/desk/board/minutes' : '/desk/board/calendar', 'Add a meeting', inner);
}

function monthName(date: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** One date in a list. A meeting links to its meeting page, unless `details` (already on that page). */
/**
 * One date in a list. A meeting links to its meeting page, unless `details` (already on that page).
 * `id` anchors the line, so a day in the month grid can point at it.
 */
function dateLine(pack: Pack, d: BoardItem, details = false, id = '', projects = 0): string {
  const meeting = isMeeting(pack, d) && !details;
  const link = meeting ? `<a href="${meetingHref(d)}">${e(d.title)}</a>` : `<a href="${dateHref(d.id)}">${e(d.title)}</a>`;
  const cat = d.fields.category ? ` <span class="badge cat">${e(d.fields.category)}</span>` : '';
  const lead = d.owner ? `<small>${e(columnLabel(pack, 'date', 'owner'))}: ${e(d.owner)}</small>` : '';
  const time = d.fields.time ? `<small>${e(columnLabel(pack, 'date', 'time'))}: ${e(d.fields.time)}</small>` : '';
  const due = meeting && projects ? `<small>${projects} project${projects === 1 ? ' comes' : 's come'} to this meeting</small>` : '';
  return `<li${id ? ` id="${id}"` : ''}><time datetime="${e(d.on_date || '')}">${e(d.on_date ? short(d.on_date) : '')}</time><div>${link}${cat}${time}${lead}${due}${meeting ? ` <small><a href="${dateHref(d.id)}">Details of this date</a></small>` : ''}</div></li>`;
}

/** A project due on a day with no meeting, in a list of dates. */
function dueLine(pack: Pack, p: BoardItem, id = ''): string {
  const owner = p.owner ? `<small>${e(columnLabel(pack, 'project', 'owner'))}: ${e(p.owner)}</small>` : '';
  return `<li${id ? ` id="${id}"` : ''}><time datetime="${e(p.on_date || '')}">${e(p.on_date ? short(p.on_date) : '')}</time><div><a href="${projectHref(p.id)}">Due: ${e(p.id)} ${e(p.title)}</a> ${statusBadge(pack, p.status)}${owner}</div></li>`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayAnchor = (date: string) => `day-${date}`;

/** The month before or after `month` (YYYY-MM). */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** A day's weather on the month calendar (pages-weather.ts makes these). */
export interface DayMark {
  /** In the day's box: one line for each kind of weather. */
  cells: string;
  /** The same on a phone, in a few letters. */
  pill: string;
  /** Read aloud with the day. */
  labels: string[];
  /** In the list under the grid. */
  lines: string;
  /** Enough to act on: deep enough to shovel, or hail big enough to check roofs. */
  strong: boolean;
}

/** A month as a grid of weeks. Each day with something on it links to that day in the list below. */
function monthGrid(month: string, entries: CalendarEntry[], today: string, weather: Map<string, DayMark>): string {
  const [y, m] = month.split('-').map(Number);
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDay = new Map<string, CalendarEntry[]>();
  for (const x of entries) byDay.set(x.date, [...(byDay.get(x.date) || []), x]);
  const cells: string[] = Array.from({ length: lead }, () => '<td class="out"></td>');
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    const list = byDay.get(date) || [];
    const meeting = list.some((x) => x.meeting);
    const cls = [meeting ? 'meet' : '', date === today ? 'today' : ''].filter(Boolean).join(' ');
    const attrs = `${cls ? ` class="${cls}"` : ''}${date === today ? ' aria-current="date"' : ''}`;
    const mark = weather.get(date);
    if (!list.length && !mark) {
      cells.push(`<td${attrs}><span class="dn">${d}</span></td>`);
      continue;
    }
    // The link's name is what it shows, with a few words only a screen reader needs.
    const [weekday, monthDay] = longDate(date).split(', ');
    const sr = (words: string) => `<span class="sr">${e(words)}</span>`;
    const shown = list.slice(0, 3).map((x) => `<span class="${x.meeting ? 'm' : x.kind === 'project' ? 'p' : 'd'}">${e(x.kind === 'project' ? `Due: ${x.item.id} ${x.item.title}` : x.item.title)}</span>`).join('');
    const more = list.length > 3 ? `<span class="more">${list.length - 3} more</span>` : '';
    cells.push(`<td${attrs}><a href="#${dayAnchor(date)}"><span class="dn">${sr(`${weekday}, ${monthDay.split(' ')[0]} `)}${d}${meeting ? sr(', board meeting') : ''}</span><span class="ev">${shown}${more}${mark?.cells || ''}</span>${list.length ? `<span class="count">${list.length}${sr(list.length === 1 ? ' entry' : ' entries')}</span>` : ''}${mark ? `<span class="count w${mark.strong ? ' deep' : ''}">${e(mark.pill)}${sr(`: ${mark.labels.join('. ')}`)}</span>` : ''}</a></td>`);
  }
  while (cells.length % 7) cells.push('<td class="out"></td>');
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(`<tr>${cells.slice(i, i + 7).join('')}</tr>`);
  const head = WEEKDAYS.map((w) => `<th scope="col"><abbr title="${w}">${w.slice(0, 3)}</abbr></th>`).join('');
  return `<div class="month-wrap"><table class="month"><caption class="sr">${e(monthName(`${month}-01`))}</caption><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

export interface MonthView {
  /** YYYY-MM */
  month: string;
  /** Every entry on the calendar; the page picks out the month's own. */
  entries: CalendarEntry[];
  /** The month's weather, by day. Left out, the pack doesn't show any. */
  weather?: Map<string, DayMark>;
}

const VIEW_TABS = (current: 'month' | 'list') =>
  `<ul class="seg" aria-label="How to show the calendar"><li><a href="/desk/board/calendar"${current === 'month' ? ' aria-current="page"' : ''}>Month</a></li><li><a href="/desk/board/calendar?view=list"${current === 'list' ? ' aria-current="page"' : ''}>List</a></li></ul>`;

function exportCard(ctx: BoardContext): string {
  const live = ctx.feeds
    ? `<p>To keep a calendar app up to date instead, <a href="/desk/board/calendar/links">make a live calendar link</a>.</p>`
    : '';
  return `<section class="card" aria-labelledby="h-export"><h2 id="h-export">Add to your calendar</h2>
<p>Download a calendar file, then open it in Apple Calendar, Google Calendar or Outlook. On a phone, tap a link and choose to add the events.</p>
<div class="actions"><a class="btn outline" href="/desk/board/calendar.ics">Everything (.ics)</a><a class="btn outline" href="/desk/board/calendar.ics?only=meetings">Board meetings only (.ics)</a></div>
<p class="meta">A file is a copy as of today: changes made here later don't reach it. Each date's page has its own file too.</p>${live}</section>`;
}

/** The live calendar links page. `made` is a link just made, shown this once with its secret address. */
export function feedsPage(pack: Pack, ctx: BoardContext, feeds: FeedRow[], made?: { label: string; url: string; onlyMeetings: boolean }, problem = '', notice = ''): string {
  const shown = made
    ? `<section class="card callout" aria-labelledby="h-made"><h2 id="h-made">The link for ${e(made.label)}</h2>
<p>This is the only time the link is shown. Send it to ${e(made.label)} privately, or open it on their phone. If it's lost, turn it off and make a new one.</p>
<div><label for="feed-url">Link${made.onlyMeetings ? ' (board meetings only)' : ''}</label><input id="feed-url" type="text" readonly value="${e(made.url)}"></div>
<div class="actions" style="margin-top:12px"><a class="btn" href="${e(made.url.replace(/^https?:/, 'webcal:'))}">Open in Apple Calendar</a></div>
<ul>
<li><strong>iPhone or Mac:</strong> tap "Open in Apple Calendar" on that device, then Subscribe. Or in Calendar, choose File, New Calendar Subscription, and paste the link.</li>
<li><strong>Google Calendar:</strong> on a computer, next to "Other calendars" choose the plus sign, then "From URL", and paste the link. Google checks for changes on its own schedule, usually within a day.</li>
<li><strong>Outlook:</strong> choose Add calendar, then Subscribe from web, and paste the link.</li>
</ul></section>`
    : '';
  const when = (at: string | null) => (at ? short(dayOf(timeZoneOf(pack), at)) : '');
  const items = feeds
    .map((f) => {
      const state = f.turned_off_at ? `Turned off ${e(when(f.turned_off_at))}${f.turned_off_by ? ` by ${e(f.turned_off_by)}` : ''}` : f.last_used_at ? `Last checked ${e(when(f.last_used_at))}` : 'Not used yet';
      const off = ctx.canAct && !f.turned_off_at
        ? `<form method="post" action="/desk/board/calendar/links"><input type="hidden" name="form-action" value="off"><input type="hidden" name="id" value="${f.id}"><button class="btn outline" type="submit">Turn off<span class="sr"> the link for ${e(f.label)}</span></button></form>`
        : '';
      return `<li${f.turned_off_at ? ' class="off"' : ''}><div><strong>${e(f.label)}</strong> <span class="badge">${f.only_meetings ? 'Board meetings' : 'Everything'}</span><small>Made ${e(when(f.created_at))} by ${e(f.created_by)}. ${state}.</small></div>${off}</li>`;
    })
    .join('');
  const list = feeds.length ? `<ul class="feeds">${items}</ul>` : '<p>No links yet.</p>';
  const form = ctx.canAct
    ? `${problem ? problemsBox([problem]) : ''}<form method="post" action="/desk/board/calendar/links" class="stack"><input type="hidden" name="form-action" value="make">
<div><label for="feed-label">Whose link is it?<span class="hint">Such as a director's name. Only staff see this.</span></label><input id="feed-label" name="label" type="text" maxlength="60" required></div>
<div><label for="feed-only">What it shows</label><select id="feed-only" name="only"><option value="all">Everything on the calendar</option><option value="meetings">Board meetings only</option></select></div>
<div><button class="btn" type="submit">Make a link</button></div></form>`
    : '';
  const inner = `<p class="label"><a href="/desk/board/calendar">Calendar</a></p><h1>Live calendar links</h1>
${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<p>A live link keeps the board calendar up to date in Apple Calendar, Google Calendar or Outlook. Calendar apps can't sign in, so each link is a secret address: anyone who has it can see the calendar's dates and notes until the link is turned off. Make one link per person, so one can be turned off without the others.</p>
${shown}
<section aria-labelledby="h-make"><h2 id="h-make">Make a link</h2>
${form || '<p>Only staff who can make changes can make links.</p>'}</section>
<section aria-labelledby="h-links" style="margin-top:32px"><h2 id="h-links">Links</h2>
${list}</section>`;
  return shell(pack, ctx, '/desk/board/calendar', 'Live calendar links', inner);
}

export function calendarPage(pack: Pack, ctx: BoardContext, dates: BoardItem[], notice = '', archived?: BoardItem[], view?: MonthView): string {
  const add = ctx.canAct ? `${editableColumns(pack, 'date').some((c) => c.key === 'category') ? '<a class="btn" href="/desk/board/calendar/new?kind=meeting">Add a meeting</a>' : ''}<a class="btn" href="/desk/board/calendar/new">Add a date</a>` : '';
  const titlebar = `<div class="titlebar"><h1>Calendar</h1><div class="actions">${add}<a class="btn outline" href="/desk/board/import?kind=date">Bring in a spreadsheet</a><a class="btn outline" href="/desk/board/calendar.csv">Download as a spreadsheet</a></div></div>
${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}`;
  if (view) {
    const { month, entries } = view;
    const mine = entries.filter((x) => x.date.startsWith(`${month}-`));
    const thisMonth = ctx.today.slice(0, 7);
    const nav = `<nav class="monthnav" aria-label="Months"><a href="/desk/board/calendar?month=${shiftMonth(month, -1)}">Previous<span class="sr"> month</span></a>${month === thisMonth ? '' : `<a href="/desk/board/calendar?month=${thisMonth}">This month</a>`}<a href="/desk/board/calendar?month=${shiftMonth(month, 1)}">Next<span class="sr"> month</span></a></nav>`;
    const seen = new Set<string>();
    const anchor = (date: string) => (seen.has(date) ? '' : (seen.add(date), dayAnchor(date)));
    const after = entries.find((x) => x.date > `${month}-31`);
    const weather = view.weather ?? new Map<string, DayMark>();
    const lines = [
      ...mine.map((x) => ({ date: x.date, html: () => (x.kind === 'project' ? dueLine(pack, x.item, anchor(x.date)) : dateLine(pack, x.item, false, anchor(x.date), x.projects)) })),
      ...[...weather].map(([date, w]) => ({ date, html: () => { const id = anchor(date); return `<li${id ? ` id="${id}"` : ''}><time datetime="${date}">${e(short(date))}</time><div>${w.lines}</div></li>`; } })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    const list = lines.length
      ? `<ul class="dates">${lines.map((l) => l.html()).join('')}</ul>`
      : `<p>Nothing on the calendar in ${e(monthName(`${month}-01`))}.${after ? ` The next date is <a href="/desk/board/calendar?month=${after.date.slice(0, 7)}">${e(longDate(after.date))}</a>.` : ''}</p>`;
    const inner = `${titlebar}
<p>Board meetings, deadlines and the projects due on other days. A meeting's page lists the projects due at it.</p>
${VIEW_TABS('month')}
<div class="monthbar"><h2>${e(monthName(`${month}-01`))}</h2>${nav}</div>
${monthGrid(month, entries, ctx.today, weather)}
${view.weather ? `<p class="meta">Snow is the middle reading of the gauges nearby, by the morning they were read. A dark day ${pack.weather?.agreements?.length ? 'was deep enough to shovel under the snow agreement, or ' : ''}had hail of an inch or more. Weather shows here only, not in calendar files or live links. <a href="${CLIMATE}">See what a usual year brings</a>.</p>` : ''}
<h3 class="month-list">In ${e(monthName(`${month}-01`))}</h3>
${list}
${exportCard(ctx)}
<p><a href="/desk/board/calendar?show=archived">Dates taken off the calendar</a></p>`;
    return shell(pack, ctx, '/desk/board/calendar', `Calendar, ${monthName(`${month}-01`)}`, inner);
  }
  if (archived) {
    const list = archived.length
      ? `<ul class="dates">${archived.map((d) => dateLine(pack, d, true)).join('')}</ul>`
      : '<p>No dates have been taken off the calendar.</p>';
    const inner = `<p class="label"><a href="/desk/board/calendar">Calendar</a></p><h1>Dates taken off the calendar</h1>
<p>Open one to see its history or bring it back.</p>${list}`;
    return shell(pack, ctx, '/desk/board/calendar', 'Dates taken off the calendar', inner);
  }
  const upcoming = dates.filter((d) => d.on_date && d.on_date >= ctx.today);
  const past = dates.filter((d) => d.on_date && d.on_date < ctx.today).reverse();
  const months = new Map<string, BoardItem[]>();
  for (const d of upcoming) {
    const m = monthName(d.on_date!);
    months.set(m, [...(months.get(m) || []), d]);
  }
  const list = upcoming.length
    ? [...months].map(([m, items]) => `<h2>${e(m)}</h2><ul class="dates">${items.map((d) => dateLine(pack, d)).join('')}</ul>`).join('')
    : '<p>No dates ahead. Add the board meetings and deadlines.</p>';
  const earlier = past.length ? `<details><summary>Earlier dates (${past.length})</summary><ul class="dates">${past.map((d) => dateLine(pack, d)).join('')}</ul></details>` : '';
  const inner = `${titlebar}
<p>Board meetings and deadlines. A meeting's page lists the projects due that day.</p>
${VIEW_TABS('list')}
${list}${earlier}
${exportCard(ctx)}
<p><a href="/desk/board/calendar?show=archived">Dates taken off the calendar</a></p>`;
  return shell(pack, ctx, '/desk/board/calendar', 'Calendar', inner);
}

export function datePage(pack: Pack, ctx: BoardContext, item: BoardItem, changes: ChangeRow[], lists: Record<string, string[]>, problems: string[] = [], values: Record<string, string> = {}, saved = false, wholeHistory = false, residents = ''): string {
  const archive = ctx.canAct
    ? `<form method="post" action="${dateHref(item.id)}"><input type="hidden" name="form-action" value="${item.archived ? 'restore' : 'archive'}"><button class="btn outline" type="submit">${item.archived ? 'Bring back to the calendar' : 'Take off the calendar'}</button></form>`
    : '';
  const edit = ctx.canAct
    ? `<details${problems.length ? ' open' : ''}><summary>Change this date</summary>${problemsBox(problems)}${itemForm(pack, 'date', item, values, dateHref(item.id), lists, 'Save changes')}</details>`
    : '';
  const meeting = isMeeting(pack, item) && item.on_date ? `<a class="btn" href="${meetingHref(item)}">Get ready for this meeting</a>` : '';
  const file = item.on_date && !item.archived ? `<a class="btn outline" href="${dateHref(item.id)}.ics">Add to your calendar<span class="sr">: ${e(item.title)}</span></a>` : '';
  const top = meeting || file ? `<div class="actions" style="margin-bottom:16px">${meeting}${file}</div>` : '';
  const inner = `<p class="label"><a href="/desk/board/calendar">Calendar</a></p>
<h1>${e(item.title)}</h1>
${item.archived ? '<p class="callout">This date is off the calendar.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
${residents}${top}<section class="card">${factList(pack, 'date', item)}</section>
${edit}<div class="actions">${archive}</div>
<section aria-labelledby="h-hist"><h2 id="h-hist">History</h2>${historyList(pack, changes, wholeHistory ? null : `${dateHref(item.id)}?history=all#h-hist`, (f) => columnLabel(pack, 'date', f))}</section>`;
  return shell(pack, ctx, '/desk/board/calendar', item.title, inner);
}

function decisionForm(ctx: BoardContext, projects: BoardItem[], values: Record<string, string>, problems: string[], back: string): string {
  const v = (k: string) => e(values[k] || '');
  const options = ['<option value="">None</option>', ...projects.map((p) => `<option value="${e(p.id)}"${values.project_id === p.id ? ' selected' : ''}>${e(p.id)}: ${e(clip(p.title, 60))}${p.archived ? ' (archived)' : ''}</option>`)].join('');
  const results = RESULTS.map((r) => `<option value="${e(r)}"></option>`).join('');
  return `${problemsBox(problems)}<form method="post" action="/desk/board/decisions" class="stack" id="record"><input type="hidden" name="back" value="${e(back)}">
<div><label for="d-date">Date</label><input id="d-date" name="decided_on" type="date" value="${v('decided_on') || e(ctx.today)}" required></div>
<div><label for="d-text">What was decided<span class="hint">The way the minutes would say it, such as "Approved the 2027 tree care proposal for $5,100."</span></label><textarea id="d-text" name="text" maxlength="4000" required style="min-height:110px">${v('text')}</textarea></div>
<div><label for="d-result">Result</label><input id="d-result" name="result" type="text" maxlength="60" list="d-results" value="${v('result')}" required><datalist id="d-results">${results}</datalist></div>
<div><label for="d-vote">Vote<span class="hint">Optional, such as "4 to 0".</span></label><input id="d-vote" name="vote" type="text" maxlength="200" value="${v('vote')}"></div>
<div><label for="d-project">Project</label><select id="d-project" name="project_id">${options}</select></div>
<div><label for="d-source">Where it's recorded<span class="hint">Optional, such as "Feb 1 meeting minutes" or "Email vote".</span></label><input id="d-source" name="source" type="text" maxlength="400" value="${v('source')}"></div>
<div><button class="btn" type="submit">Record the decision</button></div></form>`;
}

/** What other parts of the board room add to a meeting's page: before its projects, and at its end. */
export interface MeetingParts {
  top: string;
  end: string;
  style: string;
}

export function meetingPage(pack: Pack, ctx: BoardContext, m: Meeting, decisions: DecisionRow[], projects: BoardItem[], others: BoardItem[], problems: string[] = [], values: Record<string, string> = {}, parts: MeetingParts = { top: '', end: '', style: '' }): string {
  const date = m.item.on_date!;
  const left = daysBetween(ctx.today, date);
  const when = left > 1 ? `in ${left} days` : left === 1 ? 'tomorrow' : left === 0 ? 'today' : `${-left} days ago`;
  const cards = m.projects.length
    ? `<ul class="needs">${m.projects
        .map((p) => `<li class="need"><p class="label">${e(p.id)}${p.owner ? ` · ${e(p.owner)}` : ''}</p><h3>${e(p.title)}</h3>${statusBadge(pack, p.status)}${p.fields.next ? `<p>${e(clip(p.fields.next, 280))}</p>` : ''}<a class="btn outline" href="${projectHref(p.id)}">Open project<span class="sr">: ${e(p.title)}</span></a></li>`)
        .join('')}</ul>`
    : `<p>No projects are due on this date. Set a project's ${e(columnLabel(pack, 'project', 'due').toLowerCase())} to a date such as "${e(showDate(date).replace(/^\w+, /, ''))}" to list it here.</p>`;
  const board = has(ctx, 'board');
  const sameDay = m.sameDay.length ? `<section aria-labelledby="h-same"><h2 id="h-same">Also on the calendar that day</h2><ul class="dates">${m.sameDay.map((d) => dateLine(pack, d)).join('')}</ul></section>` : '';
  const note = m.item.fields.note ? `<section class="card" aria-labelledby="h-note"><h2 id="h-note">${e(columnLabel(pack, 'date', 'note'))}</h2><p style="white-space:pre-line;margin:0">${e(m.item.fields.note)}</p></section>` : '';
  const record = forPart(ctx, 'board').canAct ? `<details${problems.length ? ' open' : ''}><summary>Record a decision from this meeting</summary>${decisionForm(ctx, projects, { decided_on: date, ...values }, problems, meetingHref(m.item))}</details>` : '';
  const more = others.filter((o) => o !== m.item && o.id !== m.item.id).map((o) => `<a href="${meetingHref(o)}">${e(short(o.on_date!))}${o.on_date === date ? `: ${e(o.title)}` : ''}</a>`).join(' · ');
  const [home, homeName] = meetingsHome(ctx);
  const inner = `<p class="label"><a href="${home}">${homeName}</a></p>
<h1>${e(m.item.title)}</h1>
<p class="meta">${e(showDate(date))}${m.item.fields.time ? `, ${e(m.item.fields.time)}` : ''}, ${e(when)}.${m.item.owner ? ` ${e(columnLabel(pack, 'date', 'owner'))}: ${e(m.item.owner)}.` : ''}</p>
<div class="actions" style="margin-bottom:16px"><a class="btn outline" href="${dateHref(m.item.id)}.ics">Add to your calendar<span class="sr">: ${e(m.item.title)}</span></a></div>
${board ? note : ''}
${parts.top}
${board ? `<section aria-labelledby="h-agenda"><h2 id="h-agenda">Projects that come to this meeting (${m.projects.length})</h2>${cards}</section>
${sameDay}
<section aria-labelledby="h-dec"><h2 id="h-dec">Decisions recorded for this date</h2>${decisionList(decisions)}${record}</section>` : ''}
${parts.end}
${more ? `<p>Other meetings: ${more}</p>` : ''}`;
  return shell(pack, ctx, home, m.item.title, inner, parts.style);
}

/** The board's meetings and how far each one's packet is, for someone whose role leaves out the calendar. */
export function meetingsPage(pack: Pack, ctx: BoardContext, meetings: BoardItem[], packets: Array<{ meeting_id: string; status: 'draft' | 'checked' }>): string {
  const state = (m: BoardItem) => {
    const own = packets.filter((p) => p.meeting_id === m.id);
    return own.some((p) => p.status === 'checked') ? 'The packet is summed up' : own.length ? 'A draft summary of the packet waits to be checked' : 'No packet yet';
  };
  const list = (items: BoardItem[]) => `<ul class="dates">${items.map((m) => `<li><time datetime="${m.on_date!}">${e(showDate(m.on_date!))}</time><div><a href="${meetingHref(m)}">${e(m.title)}</a><p class="meta">${m.fields.time ? `${e(m.fields.time)}. ` : ''}${state(m)}.</p></div></li>`).join('')}</ul>`;
  const next = meetings.filter((m) => m.on_date! >= ctx.today);
  const past = meetings.filter((m) => m.on_date! < ctx.today).reverse();
  const inner = `<h1>Meetings</h1><p>Open a meeting to add its packet or read the summary.</p>
${next.length ? list(next) : '<p class="card">No meeting is on the calendar yet.</p>'}
${past.length ? `<details><summary>Earlier meetings (${past.length})</summary>${list(past)}</details>` : ''}`;
  return shell(pack, ctx, MEETINGS, 'Meetings', inner);
}

export function decisionsPage(pack: Pack, ctx: BoardContext, decisions: DecisionRow[], projects: BoardItem[], problems: string[] = [], values: Record<string, string> = {}, notice = '', back = '/desk/board/decisions'): string {
  const record = ctx.canAct ? `<details${problems.length || values.project_id || values.text ? ' open' : ''}><summary>Record a decision</summary>${decisionForm(ctx, projects, values, problems, back)}</details>` : '';
  const rows = decisions.length
    ? `<div class="table-wrap"><table><thead><tr><th scope="col">Date</th><th scope="col">Decision</th><th scope="col">Result</th><th scope="col">Project</th><th scope="col">Source</th><th scope="col"><span class="sr">Remove</span></th></tr></thead><tbody>${decisions
        .map((d) => `<tr><td>${e(short(d.decided_on))}</td><td>${e(d.text)}<br><small>Recorded by ${e(d.created_by)}</small></td><td>${e(d.result)}${d.vote ? `<br><small>${e(d.vote)}</small>` : ''}</td><td>${d.project_id ? `<a href="${projectHref(d.project_id)}">${e(d.project_id)}</a>` : ''}</td><td>${e(d.source || '')}</td><td>${ctx.canAct ? `<form method="post" action="/desk/board/decisions"><input type="hidden" name="action" value="remove"><input type="hidden" name="id" value="${d.id}"><button class="btn outline" type="submit" style="min-height:44px;font-size:14px;padding:0 12px">Remove<span class="sr"> the decision of ${e(short(d.decided_on))}</span></button></form>` : ''}</td></tr>`)
        .join('')}</tbody></table></div>`
    : '<p>No decisions recorded yet. Record them as the board makes them, so anyone can find what was decided and when.</p>';
  const inner = `<h1>Decisions</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<p>A running log of what the board decided. The minutes stay the official record.</p>
${record}${rows}`;
  return shell(pack, ctx, '/desk/board/decisions', 'Decisions', inner);
}

export function feedbackPage(pack: Pack, ctx: BoardContext, notes: FeedbackRow[], about: string, notice = ''): string {
  const topics = coming(pack);
  const aboutLabel = (a: string | null) => (a ? topics.find((t) => t.id === a)?.title || a : '');
  const chosen = topics.find((t) => t.id === about);
  const form = ctx.canAct
    ? `<section class="card" aria-labelledby="send"><h2 id="send">${chosen ? `Would ${e(chosen.title.toLowerCase())} help?` : 'Send feedback'}</h2>${chosen ? `<p>${e(chosen.text)}</p>` : ''}${feedbackForm(ctx, 'fb-text', chosen ? 'How would you use it, or why not?' : 'What would make the board room more useful?', chosen?.id)}</section>`
    : '';
  const list = notes.length
    ? `<ul class="fb">${notes
        .map((n) => {
          const toggle = ctx.canAct
            ? `<form method="post" action="/desk/board/feedback"><input type="hidden" name="action" value="${n.done_at ? 'reopen' : 'done'}"><input type="hidden" name="id" value="${n.id}"><button class="btn outline" type="submit" style="min-height:44px;font-size:14px;padding:0 12px">${n.done_at ? 'Not done' : 'Mark done'}</button></form>`
            : '';
          const topic = aboutLabel(n.about);
          return `<li${n.done_at ? ' class="done"' : ''}><p class="meta">${e(stampText(pack, n.created_at))} · ${e(n.actor)} · from <a href="${e(n.page)}">${e(n.page)}</a>${topic ? ` · about ${e(topic)}` : ''}${n.done_at ? ' · done' : ''}</p><p>${e(n.text)}</p>${toggle}</li>`;
        })
        .join('')}</ul>`
    : '<p>No feedback yet.</p>';
  const inner = `<h1>Feedback</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<p>What people said while trying the board room. Mark a note done once it's handled.</p>
${form}<h2>Notes</h2>${list}`;
  return shell(pack, ctx, '/desk/board/feedback', 'Feedback', inner);
}

const KIND_WORDS: Record<ItemKind, { one: string; many: string; list: string; back: string }> = {
  project: { one: 'project', many: 'projects', list: 'Projects', back: '/desk/board/projects' },
  date: { one: 'date', many: 'dates', list: 'Calendar', back: '/desk/board/calendar' },
};

/** Every value a new row brings, under its column's heading. */
function rowFacts(pack: Pack, kind: ItemKind, values: Record<string, string>): string {
  const facts = editableColumns(pack, kind)
    .filter((c) => values[c.key])
    .map((c) => `<dt>${e(c.label)}</dt><dd>${e(values[c.key])}</dd>`)
    .join('');
  return `<dl class="facts">${facts}</dl>`;
}

export function importPage(pack: Pack, ctx: BoardContext, kind: ItemKind, parsed?: ParsedCsv, plan?: ImportPlan, csv = '', notice = ''): string {
  const w = KIND_WORDS[kind];
  const labels = editableColumns(pack, kind).map((c) => `"${c.label}"`).join(', ');
  const intro = `<p>Bring the ${w.many} in from a spreadsheet. In Google Sheets, open the tab, then choose File, Download, Comma-separated values. Choose that file here, or paste its text.</p>
<p class="meta">Columns this reads: ${e(labels)}. ${kind === 'project' ? `Rows match by ${e(columnLabel(pack, kind, 'id'))}, or by name when there's no ID.` : 'Rows match by date and item.'} Nothing is removed: ${w.many} the file doesn't have stay as they are.</p>`;
  let preview = '';
  if (parsed && plan) {
    const issues = [...parsed.problems, ...plan.problems, ...(parsed.ignored.length ? [`These columns aren't used and were left out: ${parsed.ignored.join(', ')}.`] : [])];
    const name = (title: string, id?: string) => (id ? `${e(id)}: ${e(title)}` : e(title));
    const adds = plan.adds.map((r) => `<li><details><summary>${name(r.values.title, kind === 'project' ? r.values.id : r.values.date)}</summary>${rowFacts(pack, kind, r.values)}</details></li>`).join('');
    const changes = plan.changes
      .map((c) => `<li>${name(c.item.title, kind === 'project' ? c.item.id : c.item.on_date || '')}<ul>${c.changes.map((x) => `<li><strong>${e(columnLabel(pack, kind, x.key))}</strong>: <span style="white-space:pre-line">${x.old ? `<del>${e(x.old)}</del> ` : ''}→ ${x.new ? e(x.new) : 'cleared'}</span></li>`).join('')}</ul></li>`)
      .join('');
    const missing = plan.missing.map((m) => `<li>${name(m.title, kind === 'project' ? m.id : m.on_date || '')}</li>`).join('');
    const nothing = !plan.adds.length && !plan.changes.length;
    preview = `<section class="card plan" aria-labelledby="h-plan"><h2 id="h-plan">What this file would change</h2>
${issues.length ? `<div class="problems"><ul>${issues.map((p) => `<li>${e(p)}</li>`).join('')}</ul></div>` : ''}
<p>${plan.adds.length} to add, ${plan.changes.length} to change, ${plan.unchanged} the same.</p>
${adds ? `<h3>Add</h3><ul>${adds}</ul>` : ''}${changes ? `<h3>Change</h3><ul>${changes}</ul>` : ''}${missing ? `<details><summary>In the board room but not in the file (${plan.missing.length}): left as they are</summary><ul>${missing}</ul></details>` : ''}
${nothing ? '<p><strong>Nothing to change.</strong></p>' : `<form method="post" action="/desk/board/import?kind=${kind}" enctype="multipart/form-data"><input type="hidden" name="step" value="apply"><input type="hidden" name="version" value="${e(plan.version)}"><textarea name="csv" hidden aria-hidden="true">\n${e(csv)}</textarea><button class="btn" type="submit">Make these changes</button></form>`}</section>`;
  } else if (parsed) {
    preview = problemsBox([...parsed.problems, ...(parsed.ignored.length ? [`Unused columns: ${parsed.ignored.join(', ')}.`] : [])]);
  }
  const form = ctx.canAct
    ? `<form method="post" action="/desk/board/import?kind=${kind}" class="stack" enctype="multipart/form-data"><input type="hidden" name="step" value="preview">
<div><label for="i-file">The spreadsheet file (.csv)</label><input id="i-file" name="file" type="file" accept=".csv,text/csv"></div>
<div><label for="i-text">Or paste it here</label><textarea id="i-text" name="text" maxlength="300000" style="min-height:120px"></textarea></div>
<div><button class="btn" type="submit">See what would change</button></div></form>`
    : '<p>This sign-in can look but not bring anything in.</p>';
  const inner = `<p class="label"><a href="${w.back}">${w.list}</a></p><h1>Bring in ${w.many} from a spreadsheet</h1>${notice ? `<p role="alert" class="callout">${e(notice)}</p>` : ''}${intro}${preview}${form}`;
  return shell(pack, ctx, w.back, `Bring in ${w.many}`, inner);
}
