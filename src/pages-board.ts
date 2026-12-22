// The board room's pages on the staff desk: what needs the board, projects, the calendar, meetings,
// decisions and feedback. Pages run no script: every action is a link or a form.

import type { BoardColumn, Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { layout } from './render.ts';
import { daysBetween, showDate } from './clocks.ts';
import { stampText } from './pages-requests.ts';
import {
  columnLabel, columnsFor, editableColumns, HISTORY_SHOWN, isMeeting, RESULTS, statusGroup, valueOf,
  type BoardItem, type BoardSummary, type ChangeRow, type DecisionRow, type FeedbackRow, type ImportPlan, type ItemKind, type Meeting, type ParsedCsv,
} from './board.ts';

export interface BoardContext {
  staff: string;
  canAct: boolean;
  /** Feedback notes nobody has marked done. */
  openFeedback: number;
  /** The page's own path, so feedback says where it came from. */
  path: string;
  /** Set after feedback was sent from this page. */
  thanks?: boolean;
  today: string;
}

const STYLE = `
.board{display:grid;grid-template-columns:200px minmax(0,1fr);gap:32px;align-items:start;margin-top:8px}
.board-nav{display:flex;flex-direction:column;gap:4px;position:sticky;top:12px}
.board-nav a{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;padding:0 12px;border-radius:6px;color:var(--ink);text-decoration:none;font-weight:700;font-size:15px}
.board-nav a:hover{background:var(--tint)}
.board-nav a[aria-current]{background:var(--brand);color:var(--on-brand)}
.board-nav .count{background:var(--highlight);color:var(--ink);border-radius:999px;padding:0 8px;font-size:13px}
.board-nav .sep{border-top:1px solid var(--line);margin:8px 0}
@media (max-width:820px){.board{grid-template-columns:minmax(0,1fr);gap:16px}.board-nav{position:static;flex-direction:row;flex-wrap:wrap}.board-nav .sep{display:none}}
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
input[type=date]{min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}
.plan li{margin:4px 0}
.plan del{color:var(--muted)}
.fb{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.fb li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px}
.fb li.done{opacity:.75}
.fb p{margin:0 0 8px;white-space:pre-line}
`;

const DEFAULT_COMING = [
  { id: 'packets', title: 'Packet digests', text: 'Add the meeting packet and get a one-page summary that points to the pages it came from.' },
  { id: 'minutes', title: 'Minutes drafts', text: 'Turn a meeting recording into draft minutes for the secretary to correct and approve.' },
  { id: 'connectors', title: 'Email and recordings in', text: 'Forward an email or a meeting recording into the board room and file it to a project.' },
  { id: 'money', title: 'Budget and reserves', text: 'Budget against actual and how long reserves last, from the monthly financial packet.' },
];

function coming(pack: Pack) {
  return pack.board?.coming?.length ? pack.board.coming : DEFAULT_COMING;
}

const NAV: Array<[string, string]> = [
  ['/desk/board', 'Needs the board'],
  ['/desk/board/projects', 'Projects'],
  ['/desk/board/calendar', 'Calendar'],
  ['/desk/board/decisions', 'Decisions'],
  ['/desk/board/feedback', 'Feedback'],
];

function feedbackForm(ctx: BoardContext, id: string, label: string, about = ''): string {
  return `<form method="post" action="/desk/board/feedback" class="stack"><input type="hidden" name="page" value="${e(ctx.path)}">${about ? `<input type="hidden" name="about" value="${e(about)}">` : ''}
<div><label for="${id}">${e(label)}</label><textarea id="${id}" name="text" maxlength="2000" required style="min-height:110px"></textarea></div>
<div><button class="btn" type="submit">Send feedback</button></div></form>`;
}

function prototypeNote(pack: Pack, ctx: BoardContext): string {
  const note = pack.board?.prototype;
  if (!note) return '';
  const form = ctx.canAct
    ? `<details><summary>Tell us what would help on this page</summary>${feedbackForm(ctx, 'fb-proto', 'What would make this page more useful? What is missing or wrong?')}</details>`
    : '';
  const thanks = ctx.thanks ? '<p role="status"><strong>Thank you. Your note is saved.</strong></p>' : '';
  return `<section class="proto" aria-label="About this prototype"><p><span class="badge">Prototype</span> ${e(note)}</p>${thanks}${form}</section>`;
}

function shell(pack: Pack, ctx: BoardContext, active: string, title: string, inner: string): string {
  const nav = NAV.map(([href, label]) => {
    const count = href === '/desk/board/feedback' && ctx.openFeedback ? ` <span class="count" aria-label="${ctx.openFeedback} not done">${ctx.openFeedback}</span>` : '';
    return `<a href="${href}"${href === active ? ' aria-current="page"' : ''}>${e(label)}${count}</a>`;
  }).join('');
  const body = `<main id="content"><div class="wrap">
<p class="label"><a href="/desk">Staff desk</a> · Board room · signed in as ${e(ctx.staff)}</p>
${prototypeNote(pack, ctx)}
<div class="board">
<nav class="board-nav" aria-label="Board room">${nav}<span class="sep" aria-hidden="true"></span><a href="/desk">Requests</a>${pack.map ? '<a href="/desk/map">Map</a>' : ''}</nav>
<div class="board-main">${inner}</div>
</div></div></main>`;
  return layout(pack, `${title} · Board room`, '/desk', body, undefined, STYLE);
}

function statusBadge(pack: Pack, status: string | null): string {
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

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const projectHref = (id: string) => `/desk/board/projects/${encodeURIComponent(id)}`;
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
    ? `<ul class="needs">${s.needs
        .map((x) => `<li class="need ${x.tone}"><p class="label">${e(x.label)}</p><h3>${e(x.title)}</h3>${x.text ? `<p>${e(x.text)}</p>` : ''}<a class="btn outline" href="${e(x.href)}">${e(x.action)}<span class="sr">: ${e(x.title)}</span></a></li>`)
        .join('')}</ul>`
    : '<p class="card">Nothing is due in the next two weeks, no deadline is close, and no request is waiting on a reply.</p>';
  const clocks = s.clocks.length
    ? `<ul>${s.clocks.map((c) => `<li><strong>${e(c.label)}</strong>: ${c.open} open, the soonest due ${e(short(c.soonest))}</li>`).join('')}</ul>`
    : '<p>No request clocks are running.</p>';
  const upcoming = s.upcoming.length
    ? `<ul>${s.upcoming.map((d) => `<li><strong>${e(short(d.on_date!))}</strong>: <a href="${isMeeting(pack, d) ? `/desk/board/meeting/${d.on_date}` : dateHref(d.id)}">${e(d.title)}</a></li>`).join('')}</ul><p><a href="/desk/board/calendar">The whole calendar</a></p>`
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
<section class="card" aria-labelledby="h-clocks"><h2 id="h-clocks">Clocks running</h2><p class="meta">Deadlines on requests, from the rule each one names.</p>${clocks}</section>
<section class="card" aria-labelledby="h-changed"><h2 id="h-changed">What changed this week</h2>${changes}</section>
</div>
<section aria-labelledby="h-coming"><h2 id="h-coming">Ideas for later</h2><p>Not built yet. Say which would help and how.</p><ul class="coming">${ideas}</ul></section>`;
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
function linkList(text: string): string {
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
      const v = valueOf(item, c.key);
      if (!v) return '';
      const shown = c.key === 'links' ? linkList(v) : c.key === 'status' ? statusBadge(pack, v) : c.key === 'date' ? e(showDate(v)) : c.key === 'updated' ? e(showDate(v)) : e(v);
      return `<dt>${e(c.label)}</dt><dd>${shown}</dd>`;
    })
    .join('');
  return `<dl class="facts">${rows}</dl>`;
}

function field(c: BoardColumn, value: string, id: string, lists: Record<string, string[]>): string {
  const list = lists[c.key];
  const listAttr = list?.length ? ` list="${id}-list"` : '';
  const datalist = list?.length ? `<datalist id="${id}-list">${list.map((o) => `<option value="${e(o)}"></option>`).join('')}</datalist>` : '';
  const hint =
    c.key === 'due' ? '<span class="hint">Write a date such as "Mar 4, 2027" to put it on the calendar and the meeting\'s list.</span>'
    : c.key === 'links' ? '<span class="hint">One per line. Write a name before each address, such as "Bid scorecard: https://…".</span>'
    : c.key === 'id' ? '<span class="hint">Leave empty to get one made up.</span>'
    : '';
  const control =
    c.key === 'date' ? `<input id="${id}" name="${e(c.key)}" type="date" value="${e(value)}" required>`
    : c.long ? `<textarea id="${id}" name="${e(c.key)}" maxlength="4000" style="min-height:110px">${e(value)}</textarea>`
    : `<input id="${id}" name="${e(c.key)}" type="text" maxlength="${c.key === 'title' ? 200 : 400}" value="${e(value)}"${listAttr}${c.key === 'title' ? ' required' : ''}>`;
  return `<div><label for="${id}">${e(c.label)}${hint}</label>${control}${datalist}</div>`;
}

function itemForm(pack: Pack, kind: ItemKind, item: BoardItem | null, values: Record<string, string>, action: string, lists: Record<string, string[]>, button: string): string {
  const fields = editableColumns(pack, kind)
    .filter((c) => !(item && c.key === 'id'))
    .map((c) => field(c, c.key in values ? values[c.key] : item ? valueOf(item, c.key) : '', `f-${c.key}`, lists))
    .join('');
  // The hidden names have a dash, so they can never be a column's key. form-seen lets a save notice
  // that someone else saved in the meantime.
  const seen = item ? `<input type="hidden" name="form-seen" value="${e(item.updated_at)}">` : '';
  return `<form method="post" action="${e(action)}" class="stack"><input type="hidden" name="form-action" value="save">${seen}${fields}<div><button class="btn" type="submit">${e(button)}</button></div></form>`;
}

function problemsBox(problems: string[]): string {
  return problems.length ? `<div class="problems" role="alert"><p style="margin-top:0"><strong>Please fix this:</strong></p><ul>${problems.map((p) => `<li>${e(p)}</li>`).join('')}</ul></div>` : '';
}

/** An item's changes, newest first. Past HISTORY_SHOWN, a link to `all` shows the rest. */
function historyList(pack: Pack, kind: ItemKind, changes: ChangeRow[], all: string | null): string {
  if (!changes.length) return '<p>No changes yet.</p>';
  const more = all !== null && changes.length > HISTORY_SHOWN;
  const items = (more ? changes.slice(0, HISTORY_SHOWN) : changes).map((c) => {
    const who = `${e(c.actor)}${c.via === 'import' ? ' (from the spreadsheet)' : ''}`;
    const when = e(stampText(c.at));
    if (c.what !== 'changed') return `<li>${when}: ${c.what === 'added' ? 'Added' : c.what === 'archived' ? 'Archived' : 'Restored'} by ${who}.</li>`;
    const label = e(columnLabel(pack, kind, c.field || ''));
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

export function projectPage(pack: Pack, ctx: BoardContext, item: BoardItem, changes: ChangeRow[], decisions: DecisionRow[], lists: Record<string, string[]>, problems: string[] = [], values: Record<string, string> = {}, saved = false, wholeHistory = false): string {
  const archive = ctx.canAct
    ? `<form method="post" action="${projectHref(item.id)}"><input type="hidden" name="form-action" value="${item.archived ? 'restore' : 'archive'}"><button class="btn outline" type="submit">${item.archived ? 'Bring back to the list' : 'Archive this project'}</button></form>`
    : '';
  const edit = ctx.canAct
    ? `<details${problems.length ? ' open' : ''}><summary>Change this project</summary>${problemsBox(problems)}${itemForm(pack, 'project', item, values, projectHref(item.id), lists, 'Save changes')}</details>`
    : '';
  const inner = `<p class="label"><a href="/desk/board/projects">Projects</a></p>
<h1>${e(item.id)}: ${e(item.title)}</h1>
${item.archived ? '<p class="callout">This project is archived.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
<section class="card">${factList(pack, 'project', item)}</section>
${edit}
<div class="actions">${archive}</div>
<section aria-labelledby="h-dec"><h2 id="h-dec">Decisions</h2>${decisionList(decisions, false)}${ctx.canAct ? `<p><a href="/desk/board/decisions?project=${encodeURIComponent(item.id)}#record">Record a decision about ${e(item.id)}</a></p>` : ''}</section>
<section aria-labelledby="h-hist"><h2 id="h-hist">History</h2>${historyList(pack, 'project', changes, wholeHistory ? null : `${projectHref(item.id)}?history=all#h-hist`)}</section>`;
  return shell(pack, ctx, '/desk/board/projects', `${item.id} ${item.title}`, inner);
}

export function newItemPage(pack: Pack, ctx: BoardContext, kind: ItemKind, lists: Record<string, string[]>, problems: string[] = [], values: Record<string, string> = {}): string {
  const project = kind === 'project';
  const action = project ? '/desk/board/projects/new' : '/desk/board/calendar/new';
  const inner = `<p class="label"><a href="${project ? '/desk/board/projects' : '/desk/board/calendar'}">${project ? 'Projects' : 'Calendar'}</a></p>
<h1>${project ? 'Add a project' : 'Add a date'}</h1>${problemsBox(problems)}${itemForm(pack, kind, null, values, action, lists, project ? 'Add the project' : 'Add the date')}`;
  return shell(pack, ctx, project ? '/desk/board/projects' : '/desk/board/calendar', project ? 'Add a project' : 'Add a date', inner);
}

function monthName(date: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** One date in a list. A meeting links to its meeting page, unless `details` (already on that page). */
function dateLine(pack: Pack, d: BoardItem, details = false): string {
  const meeting = isMeeting(pack, d) && !details;
  const link = meeting ? `<a href="/desk/board/meeting/${d.on_date}">${e(d.title)}</a>` : `<a href="${dateHref(d.id)}">${e(d.title)}</a>`;
  const cat = d.fields.category ? ` <span class="badge cat">${e(d.fields.category)}</span>` : '';
  const lead = d.owner ? `<small>${e(columnLabel(pack, 'date', 'owner'))}: ${e(d.owner)}</small>` : '';
  return `<li><time datetime="${e(d.on_date || '')}">${e(d.on_date ? short(d.on_date) : '')}</time><div>${link}${cat}${lead}${meeting ? ` <small><a href="${dateHref(d.id)}">Details of this date</a></small>` : ''}</div></li>`;
}

export function calendarPage(pack: Pack, ctx: BoardContext, dates: BoardItem[], notice = '', archived?: BoardItem[]): string {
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
  const add = ctx.canAct ? '<a class="btn" href="/desk/board/calendar/new">Add a date</a>' : '';
  const inner = `<div class="titlebar"><h1>Calendar</h1><div class="actions">${add}<a class="btn outline" href="/desk/board/import?kind=date">Bring in a spreadsheet</a><a class="btn outline" href="/desk/board/calendar.csv">Download as a spreadsheet</a></div></div>
${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<p>Board meetings and deadlines. A meeting's page lists the projects due that day.</p>
${list}${earlier}
<p><a href="/desk/board/calendar?show=archived">Dates taken off the calendar</a></p>`;
  return shell(pack, ctx, '/desk/board/calendar', 'Calendar', inner);
}

export function datePage(pack: Pack, ctx: BoardContext, item: BoardItem, changes: ChangeRow[], lists: Record<string, string[]>, problems: string[] = [], values: Record<string, string> = {}, saved = false, wholeHistory = false): string {
  const archive = ctx.canAct
    ? `<form method="post" action="${dateHref(item.id)}"><input type="hidden" name="form-action" value="${item.archived ? 'restore' : 'archive'}"><button class="btn outline" type="submit">${item.archived ? 'Bring back to the calendar' : 'Take off the calendar'}</button></form>`
    : '';
  const edit = ctx.canAct
    ? `<details${problems.length ? ' open' : ''}><summary>Change this date</summary>${problemsBox(problems)}${itemForm(pack, 'date', item, values, dateHref(item.id), lists, 'Save changes')}</details>`
    : '';
  const meeting = isMeeting(pack, item) && item.on_date ? `<p><a class="btn" href="/desk/board/meeting/${item.on_date}">Get ready for this meeting</a></p>` : '';
  const inner = `<p class="label"><a href="/desk/board/calendar">Calendar</a></p>
<h1>${e(item.title)}</h1>
${item.archived ? '<p class="callout">This date is off the calendar.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
${meeting}<section class="card">${factList(pack, 'date', item)}</section>
${edit}<div class="actions">${archive}</div>
<section aria-labelledby="h-hist"><h2 id="h-hist">History</h2>${historyList(pack, 'date', changes, wholeHistory ? null : `${dateHref(item.id)}?history=all#h-hist`)}</section>`;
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

export function meetingPage(pack: Pack, ctx: BoardContext, m: Meeting, decisions: DecisionRow[], projects: BoardItem[], others: BoardItem[], problems: string[] = [], values: Record<string, string> = {}): string {
  const date = m.item.on_date!;
  const left = daysBetween(ctx.today, date);
  const when = left > 1 ? `in ${left} days` : left === 1 ? 'tomorrow' : left === 0 ? 'today' : `${-left} days ago`;
  const cards = m.projects.length
    ? `<ul class="needs">${m.projects
        .map((p) => `<li class="need"><p class="label">${e(p.id)}${p.owner ? ` · ${e(p.owner)}` : ''}</p><h3>${e(p.title)}</h3>${statusBadge(pack, p.status)}${p.fields.next ? `<p>${e(clip(p.fields.next, 280))}</p>` : ''}<a class="btn outline" href="${projectHref(p.id)}">Open project<span class="sr">: ${e(p.title)}</span></a></li>`)
        .join('')}</ul>`
    : `<p>No projects are due on this date. Set a project's ${e(columnLabel(pack, 'project', 'due').toLowerCase())} to a date such as "${e(showDate(date).replace(/^\w+, /, ''))}" to list it here.</p>`;
  const sameDay = m.sameDay.length ? `<section aria-labelledby="h-same"><h2 id="h-same">Also on the calendar that day</h2><ul class="dates">${m.sameDay.map((d) => dateLine(pack, d, true)).join('')}</ul></section>` : '';
  const note = m.item.fields.note ? `<section class="card" aria-labelledby="h-note"><h2 id="h-note">${e(columnLabel(pack, 'date', 'note'))}</h2><p style="white-space:pre-line;margin:0">${e(m.item.fields.note)}</p></section>` : '';
  const record = ctx.canAct ? `<details${problems.length ? ' open' : ''}><summary>Record a decision from this meeting</summary>${decisionForm(ctx, projects, { decided_on: date, ...values }, problems, `/desk/board/meeting/${date}`)}</details>` : '';
  const more = others.filter((o) => o.on_date !== date).map((o) => `<a href="/desk/board/meeting/${o.on_date}">${e(short(o.on_date!))}</a>`).join(' · ');
  const inner = `<p class="label"><a href="/desk/board/calendar">Calendar</a></p>
<h1>${e(m.item.title)}</h1>
<p class="meta">${e(showDate(date))}, ${e(when)}.${m.item.owner ? ` ${e(columnLabel(pack, 'date', 'owner'))}: ${e(m.item.owner)}.` : ''}</p>
${note}
<section aria-labelledby="h-agenda"><h2 id="h-agenda">Projects that come to this meeting (${m.projects.length})</h2>${cards}</section>
${sameDay}
<section aria-labelledby="h-dec"><h2 id="h-dec">Decisions recorded for this date</h2>${decisionList(decisions)}${record}</section>
${more ? `<p>Other meetings: ${more}</p>` : ''}`;
  return shell(pack, ctx, '/desk/board/calendar', m.item.title, inner);
}

export function decisionsPage(pack: Pack, ctx: BoardContext, decisions: DecisionRow[], projects: BoardItem[], problems: string[] = [], values: Record<string, string> = {}, notice = ''): string {
  const record = ctx.canAct ? `<details${problems.length || values.project_id ? ' open' : ''}><summary>Record a decision</summary>${decisionForm(ctx, projects, values, problems, '/desk/board/decisions')}</details>` : '';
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
          return `<li${n.done_at ? ' class="done"' : ''}><p class="meta">${e(stampText(n.created_at))} · ${e(n.actor)} · from <a href="${e(n.page)}">${e(n.page)}</a>${topic ? ` · about ${e(topic)}` : ''}${n.done_at ? ' · done' : ''}</p><p>${e(n.text)}</p>${toggle}</li>`;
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
