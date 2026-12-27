// The page about how the site is used (docs/visits.md): how many people came, what they opened, how long
// they stayed, and for administrators, the days each person on the staff side came in.

import type { Pack } from './types.ts';
import { CHART_STYLE, columnChart, type ChartPoint } from './charts.ts';
import { daysBetween, dueDate, showDate } from './clocks.ts';
import { addMonths, monthLabel } from './findings.ts';
import { escapeHtml as e } from './markdown.ts';
import { deskHead } from './pages-forms.ts';
import { layout } from './render.ts';
import { DEEDS, WHO, type Deed, type VisitDay, type Who } from './visits.ts';

export const VISITS = '/desk/visits';

export const SPANS = { week: '7 days', month: '30 days', year: '12 months' } as const;
export type Span = keyof typeof SPANS;

/** The first day a span covers. */
export const spanStart = (span: Span, day: string): string => (span === 'year' ? `${addMonths(day.slice(0, 7), -11)}-01` : dueDate(day, span === 'week' ? -6 : -29, 'calendar'));

/** Someone with a staff sign-in, and how often they came. */
export interface CameIn {
  name: string;
  group: Exclude<Who, 'visitor'>;
  days: number;
  last: string | null;
  pages: number;
  changes: number;
  /** Their sign-in has been taken away since. */
  left?: boolean;
}

export interface VisitsView {
  /** Where the page is, for its own links. */
  at: string;
  who: Who;
  span: Span;
  day: string;
  /** The first day anything was counted. */
  since: string | null;
  rows: VisitDay[];
  /** What answers, documents, forms and pages are called, by the kind of page. */
  titles: Map<string, string>;
  /** Everyone on the staff side, for someone who may see that. Null for anyone else. */
  people: CameIn[] | null;
  /** The groups to choose from. The public demo has only visitors. */
  groups: readonly Who[];
}

export const VISITS_STYLE = `${CHART_STYLE}
.pickers{display:flex;flex-wrap:wrap;gap:12px 24px;margin:20px 0 24px}
@media (max-width:560px){.pickers nav,.pickers .seg{width:100%}.pickers .seg{display:flex}.pickers .seg li{flex:auto}.pickers .seg a{width:100%;justify-content:center;padding:0 8px;font-size:14px}}
.figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px;margin:0 0 20px;padding:0;list-style:none}
.figures li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px}
.figures span,.figures small{display:block;font-size:14px;color:var(--muted)}
.figures strong{display:block;font-size:26px;line-height:1.25}
.visits section{margin-top:32px}
.visits .halves{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:0 40px}.visits .halves .chart{margin:0 0 8px}
.bars{list-style:none;margin:0;padding:0}
.bars li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 12px;align-items:center;padding:6px 0 10px;border-bottom:1px solid var(--line)}
.bars .bar-name{overflow-wrap:anywhere}.bars a{display:inline-flex;align-items:center;min-height:44px}
.bars small{color:var(--muted)}
.bars b{font-variant-numeric:tabular-nums}
.bars i{grid-column:1/-1;display:block;height:8px;min-width:3px;border-radius:0 4px 4px 0;background:var(--brand)}
.visits td,.visits tbody th{overflow-wrap:break-word}.visits td.n,.visits th.n{text-align:right;font-variant-numeric:tabular-nums}.visits .n+:not(.n){padding-left:20px}
.visits .meta{color:var(--muted);font-size:15px;margin:12px 0}
`;

const GROUPS: Record<Who, string> = { visitor: 'Residents', board: 'Board', manager: 'Manager' };
const WHO_WORDS: Record<Who, string> = {
  visitor: 'Residents, and anyone else who comes to the site. Staff are left out while they are signed in.',
  board: 'The board, and anyone else with a staff sign-in who isn\'t the manager.',
  manager: 'The management company.',
};

const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const TENTHS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
/** An average: 2.4 matters when there are few, and 124 is 124. */
const about = (n: number) => (n < 10 ? TENTHS : NUMBER).format(n);
const some = (n: number, one: string, many = `${one}s`) => `${about(n)} ${n === 1 ? one : many}`;
const percent = (part: number, whole: number) => `${Math.round((100 * part) / whole)}%`;
const shortDay = (day: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${day}T00:00:00Z`));

function time(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)} sec`;
  return `${about(seconds / 60)} min`;
}

/** What each kind of page is called. The staff side's have the name the menu gives them. */
const NAMES: Record<string, string> = {
  home: 'Home page', faq: 'Questions', 'faq/suggest': 'Telling us about an answer', request: 'Send a request', forms: 'Forms', r: 'A private link to a request', me: 'Your home', signin: 'Signing in', neighbors: 'Neighbors',
  calendar: 'Calendar', library: 'Documents', map: 'Map', emergency: 'Emergencies', explorer: 'Who fixes this?', help: 'Help', privacy: 'Your privacy', paint: 'Paint colors', demo: "The demo's own pages", other: 'Other pages',
  desk: 'Staff home', 'desk/help': 'Staff help', 'desk/requests': 'Requests', 'desk/reviews': 'Reviews', 'desk/people': 'People', 'desk/answers': 'Questions', 'desk/news': 'News', 'desk/forms': 'Forms', 'desk/visits': 'Visits', 'desk/map': 'Map', 'desk/neighbors': 'Cards to check', 'desk/mail': 'Mail', 'desk/accounts': 'Accounts',
  'desk/board': 'Board room', 'desk/board/projects': 'Projects', 'desk/board/calendar': 'Calendar', 'desk/board/meetings': 'Meetings', 'desk/board/packets': 'Meeting packets', 'desk/board/decisions': 'Decisions', 'desk/board/minutes': 'Minutes', 'desk/board/recordings': 'Recordings', 'desk/board/records': 'Records',
  'desk/board/inbox': 'Your inbox', 'desk/board/filed': 'Filed email', 'desk/board/money': 'Budget and reserves', 'desk/board/reports': 'Reports', 'desk/board/contracts': 'Contracts', 'desk/board/climate': 'Climate', 'desk/board/agents': 'AI agents', 'desk/board/feedback': 'Feedback', 'desk/board/import': 'Bringing in a spreadsheet',
};
/** Pages of one person, which an address alone doesn't open. */
const NO_LINK = ['r', 'me', 'other', 'demo', 'desk/board'];

function pageName(pack: Pack, kind: string, titles: Map<string, string>): { name: string; note: string; href: string } {
  const [first, one] = kind.split('/');
  const link = NO_LINK.includes(kind) ? '' : kind === 'home' ? '/' : `/${kind}`;
  if (kind === 'ask') return { name: `Ask ${pack.community.assistant?.name || 'the AI helper'}`, note: '', href: link };
  if (Object.hasOwn(NAMES, kind)) return { name: NAMES[kind], note: first === 'desk' && kind !== 'desk' ? 'Staff desk' : '', href: link };
  const title = titles.get(kind);
  // Something that has been taken down since keeps its count, and there is nowhere to go.
  return { name: title || one || kind, note: { faq: 'Question', library: 'Document', forms: 'Form' }[first] || '', href: title ? link : '' };
}

interface Bar {
  name: string;
  note?: string;
  href?: string;
  n: number;
  said?: string;
}

function bars(list: Bar[], most = Math.max(...list.map((b) => b.n))): string {
  return `<ul class="bars">${list
    .map((b) => `<li><span class="bar-name">${b.href ? `<a href="${e(b.href)}">${e(b.name)}</a>` : e(b.name)}${b.note ? ` <small>${e(b.note)}</small>` : ''}</span><b>${e(b.said ?? NUMBER.format(b.n))}</b>${b.n ? `<i aria-hidden="true" style="width:${((100 * b.n) / most).toFixed(1)}%"></i>` : ''}</li>`)
    .join('')}</ul>`;
}

const tile = (label: string, value: string, note = '') => `<li><span>${e(label)}</span><strong>${e(value)}</strong>${note ? `<small>${e(note)}</small>` : ''}</li>`;
const sum = (rows: VisitDay[], key: Exclude<keyof VisitDay, 'day' | 'who' | 'counts'>) => rows.reduce((n, r) => n + r[key], 0);

/** How often each thing with this first word was counted, the most first. */
function tally(rows: VisitDay[], first: 'page' | 'did'): Array<[what: string, n: number]> {
  const all = new Map<string, number>();
  for (const r of rows) for (const [key, n] of Object.entries(r.counts)) if (key.startsWith(`${first}:`)) all.set(key.slice(first.length + 1), (all.get(key.slice(first.length + 1)) || 0) + n);
  return [...all].sort((a, b) => b[1] - a[1]);
}

const TOP = 10;

/** The chart, and the same numbers as a table. */
function chart(v: VisitsView, rows: VisitDay[], from: string): string {
  const staff = v.who !== 'visitor';
  const start = spanStart(v.span, v.day);
  let points: ChartPoint[];
  let title: string;
  let note: string;
  let every: number;
  let lines: Array<[string, VisitDay[]]>;
  const table = (name: string) => `<details><summary>The numbers for each ${name}</summary><div class="table-wrap"><table><thead><tr><th scope="col">${name === 'day' ? 'Day' : 'Month'}</th>${name === 'day' ? '<th scope="col" class="n">People</th>' : ''}<th scope="col" class="n">Visits</th><th scope="col" class="n">Pages opened</th></tr></thead><tbody>${lines
    .map(([label, list]) => `<tr><th scope="row">${e(label)}</th>${name === 'day' ? `<td class="n">${NUMBER.format(sum(list, 'people'))}</td>` : ''}<td class="n">${NUMBER.format(sum(list, 'visits'))}</td><td class="n">${NUMBER.format(tally(list, 'page').reduce((n, [, k]) => n + k, 0))}</td></tr>`).join('')}</tbody></table></div></details>`;
  if (v.span === 'year') {
    const months = Array.from({ length: 12 }, (_, i) => addMonths(start.slice(0, 7), i));
    /** How many days of a month were counted. */
    const counted = (m: string) => Math.max(0, daysBetween(m === from.slice(0, 7) ? from : `${m}-01`, m === v.day.slice(0, 7) ? v.day : dueDate(`${addMonths(m, 1)}-01`, -1, 'calendar')) + 1);
    const of = (m: string) => rows.filter((r) => r.day.startsWith(m));
    points = months.map((m) => ({
      label: monthLabel(m).slice(0, 3),
      name: monthLabel(m),
      value: m < from.slice(0, 7) ? null : staff ? of(m).length : sum(of(m), 'people') / counted(m),
    }));
    title = staff ? 'Days someone came in, each month' : 'People a day, on average, each month';
    note = '';
    every = 1;
    lines = months.filter((m) => m >= from.slice(0, 7)).reverse().map((m) => [monthLabel(m), of(m)]);
  } else {
    const days = Array.from({ length: daysBetween(start, v.day) + 1 }, (_, i) => dueDate(start, i, 'calendar'));
    points = days.map((d) => ({ label: shortDay(d), name: showDate(d), value: d < from ? null : sum(rows.filter((r) => r.day === d), 'people') }));
    title = 'People each day';
    note = 'Today isn\'t over yet';
    every = v.span === 'week' ? 1 : 7;
    lines = days.filter((d) => d >= from).reverse().map((d) => [showDate(d), rows.filter((r) => r.day === d)]);
  }
  const say = v.span === 'year' && staff ? (n: number) => some(n, 'day') : (n: number) => some(n, 'person', 'people');
  const peak = points.reduce((a, b) => ((b.value ?? 0) > (a.value ?? 0) ? b : a));
  const drawn = columnChart(points, `${title}. The most was ${say(peak.value ?? 0)}, ${v.span === 'year' ? 'in' : 'on'} ${peak.name}.`, undefined, { say, every });
  return `<figure class="chart"><figcaption>${e(title)}${note ? `<small>${e(note)}</small>` : ''}</figcaption>${drawn}</figure>${table(v.span === 'year' ? 'month' : 'day')}`;
}

/** Who came in on the staff side, by name. */
function cameIn(v: VisitsView, counted: number): string {
  const group = v.who === 'manager' ? 'the management company' : 'the board';
  if (!v.people) return `<section aria-labelledby="h-people"><h2 id="h-people">Who came in</h2><p>Administrators see this by name.</p></section>`;
  const list = v.people.filter((p) => p.group === v.who).sort((a, b) => b.days - a.days || b.changes - a.changes || a.name.localeCompare(b.name));
  const table = list.length
    ? `<div class="table-wrap"><table><thead><tr><th scope="col">Person</th><th scope="col" class="n">Days here</th><th scope="col" class="n">Saves</th><th scope="col" class="n">Pages</th><th scope="col">Last day</th></tr></thead><tbody>${list
        .map((p) => `<tr><th scope="row">${e(p.name).replace('@', '@<wbr>')}${p.left ? ' <small>No longer has a sign-in</small>' : ''}</th><td class="n">${p.days} of ${counted}</td><td class="n">${NUMBER.format(p.changes)}</td><td class="n">${NUMBER.format(p.pages)}</td><td>${p.last ? shortDay(p.last) : 'Didn\'t come'}</td></tr>`).join('')}</tbody></table></div>`
    : `<p>Nobody from ${group} has a sign-in of their own.</p>`;
  return `<section aria-labelledby="h-people"><h2 id="h-people">Who came in</h2>${table}
<p class="meta">A save is one change made on the staff desk. Only administrators see this list, and Help tells everyone on the staff side that it's kept. It shows who opened the site. It can't show what someone did by email, by phone or at a meeting, so ask before you read much into a low number.</p></section>`;
}

/** Everything under the page's heading. */
export function visitsBody(pack: Pack, v: VisitsView): string {
  const link = (who: Who, span: Span) => {
    const q = [who === 'visitor' ? '' : `who=${who}`, span === 'month' ? '' : `span=${span}`].filter(Boolean).join('&amp;');
    return `${v.at}${q ? `?${q}` : ''}`;
  };
  const picker = (label: string, items: Array<[href: string, name: string, here: boolean]>) =>
    `<nav aria-label="${label}"><ul class="seg">${items.map(([href, name, here]) => `<li><a href="${href}"${here ? ' aria-current="page"' : ''}>${e(name)}</a></li>`).join('')}</ul></nav>`;
  const pickers = `<div class="pickers">${v.groups.length > 1 ? picker('Whose visits', v.groups.map((g) => [link(g, v.span), GROUPS[g], g === v.who])) : ''}${picker('How far back', (Object.keys(SPANS) as Span[]).map((s) => [link(v.who, s), SPANS[s], s === v.span]))}</div>`;

  const start = spanStart(v.span, v.day);
  const from = v.since && v.since > start ? v.since : start;
  const counted = daysBetween(from, v.day) + 1;
  const rows = v.rows.filter((r) => r.who === v.who);
  const visits = sum(rows, 'visits');
  const staff = v.who !== 'visitor';
  const about1 = `<p class="meta">${v.groups.length > 1 ? `${e(WHO_WORDS[v.who])} ` : ''}${v.since ? (v.since > start ? `Counted since ${e(showDate(v.since))}.` : '') : 'Nothing has been counted yet. Open a page of the site, then look again.'}</p>`;
  const people = staff && v.since ? cameIn(v, counted) : '';
  const deeds = tally(rows, 'did');
  const did = `<section aria-labelledby="h-did"><h2 id="h-did">What they did</h2>${deeds.length ? bars(deeds.map(([d, n]) => ({ name: Object.hasOwn(DEEDS, d) ? DEEDS[d as Deed] : d, n }))) : '<p>They read pages and sent nothing.</p>'}</section>`;
  // A link in an email can bring someone a date for their calendar without opening a page here.
  if (!visits) return `${pickers}${about1}${v.since ? '<p>Nobody opened a page in this time.</p>' : ''}${people}${deeds.length ? did : ''}${how(pack, v)}`;

  const pages = tally(rows, 'page');
  const opened = pages.reduce((n, [, k]) => n + k, 0);
  const busiest = rows.reduce((a, b) => (b.people > a.people ? b : a));
  const several = visits - sum(rows, 'one_page');
  const figures = `<ul class="figures">${staff
    ? tile('Days someone came in', `${rows.length} of ${counted}`)
    : tile('People a day', about(sum(rows, 'people') / counted), `On average. The most was ${NUMBER.format(busiest.people)}, on ${shortDay(busiest.day)}`)}
${tile('Visits', NUMBER.format(visits), 'Half an hour away starts another')}
${tile('Pages opened', NUMBER.format(opened), `${some(opened / visits, 'page')} a visit`)}
${tile('Time in a visit', several ? time(sum(rows, 'seconds') / several) : 'Not known', several ? 'On average, when someone opened more than one page' : 'Nobody opened more than one page')}</ul>`;

  const list: Bar[] = pages.map(([kind, n]) => ({ ...pageName(pack, kind, v.titles), n }));
  const lengths: Bar[] = ([['one_page', 'One page only'], ['under_1', 'Under 1 minute'], ['under_5', '1 to 5 minutes'], ['under_15', '5 to 15 minutes'], ['longer', '15 minutes or more']] as const).map(([key, name]) => ({ name, n: sum(rows, key), said: percent(sum(rows, key), visits) }));
  return `${pickers}${about1}${figures}${people}
<div class="halves"><section aria-labelledby="h-when"><h2 id="h-when">When they came</h2>${chart(v, rows, from)}</section>
<section aria-labelledby="h-long"><h2 id="h-long">How long they stayed</h2>${bars(lengths)}<p class="meta">From the first page to the last one. The site can't tell how long someone read the last page, so these run short.</p></section></div>
<div class="halves"><section aria-labelledby="h-pages"><h2 id="h-pages">What they opened</h2>${bars(list.slice(0, TOP))}
${list.length > TOP ? `<details><summary>${list.length - TOP} more</summary>${bars(list.slice(TOP), list[0].n)}</details>` : ''}</section>
${did}</div>
${how(pack, v)}`;
}

/** How the counting works, in words for a director who gets asked about it. */
const how = (pack: Pack, v: VisitsView): string => `<section aria-labelledby="h-how"><h2 id="h-how">How this is counted</h2><ul>
<li>${e(pack.community.shortName)}'s own site counts the pages it sends. No other company does, and there is no cookie for it.</li>
<li>Residents are numbers here, never names. The site forgets who was who each night, so someone who comes back tomorrow is counted again.</li>
<li>It never keeps what someone searched for or asked, or which private link they opened.</li>
<li>Two people on one home's internet with the same kind of phone can count as one. One person with a phone and a laptop counts as two.</li>
<li>Search engines and other programs are left out, and so are browsers from before 2023.</li>
${v.groups.length > 1 ? '<li>Staff are counted by name: the days they came, the pages they opened and how often they saved something. That is kept for two years. The totals have no names in them and stay for good.</li>' : ''}</ul></section>`;

/** /desk/visits */
export function visitsPage(pack: Pack, v: VisitsView): string {
  return layout(pack, 'Visits · Staff desk', '/desk', `<main id="content"><div class="wrap"><div class="visits">${deskHead('Visits')}<p style="max-width:780px">How many people use the site, what they open and how long they stay.</p>${visitsBody(pack, v)}</div></div></main>`, undefined, VISITS_STYLE);
}

/** What the address asks for. */
export function asked(url: URL): { who: Who; span: Span } {
  const [who, span] = [url.searchParams.get('who'), url.searchParams.get('span')];
  return { who: WHO.find((w) => w === who) ?? 'visitor', span: span && Object.hasOwn(SPANS, span) ? (span as Span) : 'month' };
}
