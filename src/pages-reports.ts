// The board room's Reports pages: what the manager's monthly reports say, what changed since the
// last ones, money by month, and the questions a person has chosen to ask. See docs/reports.md.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { copyable } from './render.ts';
import { daysBetween, showDate } from './clocks.ts';
import { clip, forPart, has, problemsBox, projectHref, shell, statusBadge, type BoardContext } from './pages-board.ts';
import { answersBoard, mayOpenDesk } from './roles.ts';
import { sizeText, stampText } from './pages-requests.ts';
import { FILE_ACCEPT } from './files.ts';
import { FILES_HINT, REPLY_FILES_HINT, type QuestionFile } from './question-files.ts';
import { statusGroup, type BoardItem } from './board.ts';
import { joinPages, type ReportKind, type ReportPage, type Sorted } from './report-text.ts';
import { sumProblems, type BudgetLine, type FinancialData } from './financials.ts';
import { maturityOf, monthsOf, operatingCash, reserveCash, versionChanges, yearOf, type MonthFigure } from './financial-checks.ts';
import type { ManagementData, ManagementItem } from './management.ts';
import { mayName } from './private-text.ts';
import { inProcess, matchProjects, newlyDone, openInDone } from './management-checks.ts';
import { addMonths, dayLabel, listWords, money, monthLabel, type Finding } from './findings.ts';
import { lateReports, REPORT_WORDS, waitsOnManager, type FinancialReport, type ManagementReport, type QuestionRow, type Report, type reportFindings, type Reports, type SentQuestion } from './reports.ts';
import { CHART_STYLE, columnChart, lineChart, type ChartPoint } from './charts.ts';

/** The Money pages (pages-money.ts) look the same. */
export const REPORT_STYLE = `${CHART_STYLE}
.subnav{margin:0 0 20px}
.board-main section{margin-top:28px}
.board-main h3 .badge{font-family:var(--body)}
.board-main .months th,.board-main .months td{vertical-align:middle}
.figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px;margin:0 0 20px;padding:0;list-style:none}
.figures li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px}
.figures span{display:block;font-size:14px;color:var(--muted)}
.figures strong{display:block;font-size:26px;line-height:1.25;color:var(--ink)}
.figures small{display:block;color:var(--muted);font-size:14px}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:16px;margin:0 0 20px}
.charts section.chart{margin:0}
.charts section.chart h2{font:700 14px/1.5 var(--body);color:var(--muted);margin:8px 0}
.finds{list-style:none;margin:0 0 20px;padding:0}
.finds>li{border-bottom:1px solid var(--line)}
.finds summary{min-height:44px;padding:10px 0;gap:10px}
.finds p{margin:0 0 12px;padding-left:18px}
.ritems{list-style:none;margin:0 0 20px;padding:0}
.ritems li{padding:10px 0;border-bottom:1px solid var(--line)}
.ritems small{display:block;color:var(--muted)}
.ritems .held{color:var(--muted)}
.amount{text-align:right!important;white-space:nowrap;font-variant-numeric:tabular-nums}
.over{color:var(--accent);font-weight:700}
.board-main table tr.group th,.board-main table tr.group td{font-weight:700}
.board-main table tr.line th{font-weight:400;padding-left:16px;white-space:normal}
.qs{list-style:none;margin:0 0 16px;padding:0;display:grid;gap:12px}
.qs li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px}
.qs textarea{min-height:96px}
.qs p{margin:0 0 8px}
.qs .field{margin-top:12px}
.qfiles{list-style:none;margin:0 0 8px;padding:0}
.qs .qfiles li{display:flex;flex-wrap:wrap;align-items:center;gap:0 12px;background:none;border:0;padding:0}
.qfiles a{display:inline-flex;align-items:center;min-height:44px;font-weight:700;overflow-wrap:anywhere}
.qfiles small{color:var(--muted)}
.check{display:flex;align-items:center;gap:10px;min-height:44px;font-weight:700}
.check input{width:22px;height:22px;flex:none}
.sent{margin:20px 0 12px}.sent .check{align-items:flex-start;font-weight:400;padding:10px 0}
#reader-status:empty{display:none}
input[type=file]{min-height:48px;width:100%;font:17px/1.4 var(--body)}
`;

export const QUESTIONS = '/desk/board/reports/questions';
/** The manager's side of the questions: the ones the board has sent, and a place to answer. */
export const ASKED = '/desk/board/reports/asked';

type Tab = 'latest' | 'money' | 'questions' | '';
const TABS: Array<[Tab, string, string]> = [['latest', '/desk/board/reports', 'Latest'], ['money', '/desk/board/reports/money', 'Money by month'], ['questions', QUESTIONS, 'Questions']];

function page(pack: Pack, ctx: BoardContext, tab: Tab, title: string, inner: string, script = ''): string {
  // Someone who can't open the board's list of questions has the ones the board sent instead.
  const open = TABS.map(([id, href, label]): (typeof TABS)[number] => [id, id === 'questions' && !has(ctx, 'contracts') ? ASKED : href, label]);
  const tabs = `<nav class="subnav" aria-label="Reports"><ul class="seg">${open.filter(([, href]) => !ctx.user || mayOpenDesk(ctx.user, href)).map(([id, href, label]) => `<li><a href="${href}"${id === tab ? ' aria-current="page"' : ''}>${label}</a></li>`).join('')}</ul></nav>`;
  // The questions go with the contracts, so someone may open them without the reports.
  return shell(pack, ctx, has(ctx, 'reports') ? '/desk/board/reports' : '/desk/board/contracts', title, tabs + inner + script, REPORT_STYLE);
}

export const reportHref = (id: number) => `/desk/board/reports/${id}`;
const reviewer = (pack: Pack) => pack.board?.reports?.reviewer || 'the Treasurer';
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const titleOf = (r: Report) => (r.kind === 'financial' ? `${monthLabel(r.period)} financial report` : `Management report, ${dayLabel(r.as_of)}`);

/** The marks left where a name or address was taken out, made easy to see. */
const shown = (text: string) => e(text).replace(/\[(name removed|address removed|contact removed|list of names removed)\]/g, '<em>[$1]</em>').replace(/\n/g, '<br>');

function findings(list: Finding[], open = false): string {
  return `<ul class="finds">${list.map((f) => `<li><details${open ? ' open' : ''}><summary>${e(f.title)}</summary><p>${e(f.text)}</p></details></li>`).join('')}</ul>`;
}

/** What's worth a question, then the rest folded away. */
function standsOut(list: Finding[]): string {
  const ask = list.filter((f) => f.level === 'ask');
  const note = list.filter((f) => f.level === 'note');
  if (!list.length) return '<p>Nothing stands out.</p>';
  return `${ask.length ? `<h3>Worth asking about</h3>${findings(ask)}` : ''}${note.length ? `<details><summary>Also good to know (${note.length})</summary>${findings(note)}</details>` : ''}`;
}

function change(now: number, then: number | undefined, since: string): string {
  if (then === undefined) return '';
  const by = now - then;
  return by ? `${by > 0 ? 'Up' : 'Down'} ${money(Math.abs(by))} since ${since}` : `The same as ${since}`;
}

interface YearSoFar {
  spent: number;
  budget: number;
  annual: number;
}

export function spendingSoFar(data: FinancialData): YearSoFar {
  const lines = data.budget.filter((b) => b.part === 'expense');
  const sum = (pick: (l: BudgetLine) => number) => lines.reduce((s, l) => s + pick(l), 0);
  return { spent: sum((l) => l.year[0]), budget: sum((l) => l.year[1]), annual: sum((l) => l.annual) };
}

function figureTiles(latest: FinancialData, before?: FinancialData): string {
  const s = spendingSoFar(latest);
  const since = before ? monthLabel(before.period) : '';
  const tile = (label: string, value: string, note: string) => `<li><span>${e(label)}</span><strong>${e(value)}</strong>${note ? `<small>${e(note)}</small>` : ''}</li>`;
  const left = s.budget - s.spent;
  return `<ul class="figures">${tile('Operating cash', money(operatingCash(latest)), change(operatingCash(latest), before && operatingCash(before), since))}${tile('Reserves', money(reserveCash(latest)), change(reserveCash(latest), before && reserveCash(before), since))}${tile(`Spent in ${latest.period.slice(0, 4)}, through ${monthLabel(latest.period).split(' ')[0]}`, money(s.spent), `${money(Math.abs(left))} ${left >= 0 ? 'under' : 'over'} the ${money(s.budget)} budgeted by now`)}</ul>`;
}

export function reportsHome(pack: Pack, ctx: BoardContext, reports: Reports, found: ReturnType<typeof reportFindings>, { suggested: waiting, kept }: { suggested: number; kept: number }, notice = ''): string {
  const money0 = reports.financials[reports.financials.length - 1];
  const before = reports.financials[reports.financials.length - 2];
  const manager = reports.management[reports.management.length - 1];
  const add = ctx.canAct ? '<a class="btn" href="/desk/board/reports/add">Add a report</a>' : '';
  // What stands out and what to ask are the board's, not for the manager who wrote the report.
  const review = has(ctx, 'contracts');
  const ask = waiting
    ? `<section class="callout"><p style="margin-top:0"><strong>${waiting} suggested question${waiting === 1 ? '' : 's'} for the manager.</strong> ${e(capital(reviewer(pack)))} can change or leave out any of them. Nothing is sent from here.</p><a class="btn outline" href="${QUESTIONS}">Go through the questions</a></section>`
    : kept
      ? `<section class="callout"><p style="margin-top:0"><strong>${kept} question${kept === 1 ? ' is' : 's are'} ready to send.</strong></p><a class="btn outline" href="${QUESTIONS}">Open the list</a></section>`
      : '';
  if (!money0 && !manager) {
    const inner = `<div class="titlebar"><h1>Reports</h1><div class="actions">${add}</div></div>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
<p>Add the manager's monthly reports to see what changed${review ? ', what has stalled and what to ask' : ' and what is still in process'}. The figures are read on your own computer, pages about owners are left out, and the files stay where they are.</p>
${found.late.length ? findings(found.late, true) : ''}`;
    return page(pack, ctx, 'latest', 'Reports', inner);
  }
  const fin = money0
    ? `<section aria-labelledby="h-money"><div class="titlebar"><h2 id="h-money">Money, as of ${e(dayLabel(money0.as_of))}</h2><p><a href="${reportHref(money0.id)}">The whole report</a></p></div>${figureTiles(money0.data, before?.data)}${review ? standsOut(found.money) : ''}</section>`
    : '';
  let mgt = '';
  if (manager) {
    const all = reports.management.map((r) => r.data);
    const fresh = newlyDone(all).fresh.length;
    const open = inProcess(all).length;
    const board = manager.data.items.filter((i) => i.section === 'board').length;
    mgt = `<section aria-labelledby="h-manager"><div class="titlebar"><h2 id="h-manager">The manager's report of ${e(dayLabel(manager.as_of))}</h2><p><a href="${reportHref(manager.id)}">The whole report</a></p></div>
<p>${fresh} thing${fresh === 1 ? '' : 's'} done since the last one, ${open} still in process and ${board} for the board.</p>${review ? standsOut(found.management) : ''}</section>`;
  }
  const inner = `<div class="titlebar"><h1>Reports</h1><div class="actions">${add}</div></div>
${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
${found.late.length ? findings(found.late, true) : ''}${ask}${fin}${mgt}
<section aria-labelledby="h-have"><h2 id="h-have">Reports by month</h2>${monthTable(pack, ctx, reports)}</section>`;
  return page(pack, ctx, 'latest', 'Reports', inner);
}

function monthTable(pack: Pack, ctx: BoardContext, reports: Reports): string {
  const waits = lateReports(pack, reports, ctx.today);
  const months = new Set([...reports.financials, ...reports.management].map((r) => r.period));
  for (const w of waits) for (const m of [...w.late, w.next.period]) months.add(m);
  const cell = (kind: ReportKind, month: string) => {
    const have = (kind === 'financial' ? reports.financials : reports.management).filter((r) => r.period === month);
    const old = reports.earlier.filter((r) => r.kind === kind && r.period === month);
    if (have.length) return have.map((r) => `<a href="${reportHref(r.id)}">${kind === 'financial' ? 'Open' : e(dayLabel(r.as_of))}<span class="sr">: ${e(titleOf(r))}</span></a>`).join(' ') + (old.length ? ' <span class="badge cat">Revised</span>' : '');
    const w = waits.find((x) => x.kind === kind);
    if (w?.late.includes(month)) return '<span class="over">Not here</span>';
    if (w?.next.period === month) return `Expected ${e(dayLabel(w.next.due))}`;
    return '';
  };
  const rows = [...months].sort().reverse().map((m) => `<tr><th scope="row">${e(monthLabel(m))}</th><td>${cell('financial', m)}</td><td>${cell('management', m)}</td></tr>`).join('');
  return `<div class="table-wrap"><table class="months"><thead><tr><th scope="col">Month</th><th scope="col">Financial report</th><th scope="col">Management report</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function signed(cents: number): string {
  return `<td class="amount${cents < 0 ? ' over' : ''}">${e(money(cents))}</td>`;
}

const plain = (cents: number) => `<td class="amount">${e(money(cents))}</td>`;

function budgetTable(data: FinancialData): string {
  const groups = [...new Set(data.budget.map((b) => b.group))];
  const body = groups.map((g) => {
    const lines = data.budget.filter((b) => b.group === g);
    const total = data.budgetTotals.find((t) => t.name === g)?.cents;
    const row = (name: string, month: number, year: number[], annual: number, cls: string, scope: string) => `<tr class="${cls}"><th scope="${scope}">${e(name)}</th>${plain(month)}${plain(year[0])}${plain(year[1])}${signed(year[2])}${plain(annual)}</tr>`;
    return `<tbody>${total ? row(g, total[0], total.slice(3, 6), total[6], 'group', 'rowgroup') : ''}${lines.map((l) => row(`${l.code ? `${l.code} ` : ''}${l.name}`, l.month[0], l.year, l.annual, 'line', 'row')).join('')}</tbody>`;
  }).join('');
  return `<div class="table-wrap"><table><caption class="sr">Budget and actual</caption><thead><tr><th scope="col">Account</th><th scope="col" class="amount">This month</th><th scope="col" class="amount">Year so far</th><th scope="col" class="amount">Budget so far</th><th scope="col" class="amount">Difference</th><th scope="col" class="amount">Year's budget</th></tr></thead>${body}</table></div><p class="meta">Difference is as the report prints it: for spending, a minus means over budget.</p>`;
}

function balanceTable(data: FinancialData, before?: FinancialData): string {
  const rows = data.balance
    .map((b) => {
      const then = before?.balance.find((x) => (x.code || x.name) === (b.code || b.name));
      return `<tr><th scope="row" style="white-space:normal">${e(b.code ? `${b.code} ${b.name}` : b.name)}</th><td>${e(b.group === b.name ? '' : b.group)}</td>${plain(b.cents)}<td class="amount">${before ? e(then ? (b.cents === then.cents ? 'No change' : money(b.cents - then.cents)) : 'New') : ''}</td></tr>`;
    })
    .join('');
  const gone = before?.balance.filter((x) => !data.balance.some((b) => (x.code || x.name) === (b.code || b.name))) || [];
  return `<div class="table-wrap"><table><caption class="sr">Balance sheet</caption><thead><tr><th scope="col">Account</th><th scope="col">Under</th><th scope="col" class="amount">Balance</th><th scope="col" class="amount">Change${before ? ` since ${e(monthLabel(before.period))}` : ''}</th></tr></thead><tbody>${rows}</tbody></table></div>${gone.length && before ? `<p>In the ${e(monthLabel(before.period))} report and not in this one: ${e(listWords(gone.map((g) => `${g.name} (${money(g.cents)})`)))}.</p>` : ''}`;
}

function about(pack: Pack, ctx: BoardContext, r: Report, replaced: Report | undefined): string {
  const link = r.source ? ` <a href="${e(r.source)}" rel="noreferrer">Open the original</a>.` : '';
  const old = replaced ? `<p class="callout">A later version replaced this one: <a href="${reportHref(replaced.id)}">open it</a>.</p>` : '';
  const remove = ctx.canAct && has(ctx, 'board', 'change') ? `<details><summary>Take this report off the list</summary><form method="post" action="${reportHref(r.id)}"><input type="hidden" name="form-action" value="remove"><p>It stops counting in the checks and the charts. The original file isn't touched.</p><button class="btn outline" type="submit">Take it off</button></form></details>` : '';
  return `<p class="meta">Added ${e(stampText(pack, r.created_at))} by ${e(r.created_by)}.${link}</p>${old}<!--remove-->${remove}`;
}

/** The page's own note first and the way to remove it last. */
const around = (note: string, inner: string) => {
  const [top, end] = note.split('<!--remove-->');
  return `${top}${inner}${end}`;
};

export function financialPage(pack: Pack, ctx: BoardContext, r: FinancialReport, before: FinancialReport | undefined, first: FinancialReport | undefined, replaced: Report | undefined, notice = ''): string {
  const sums = sumProblems(r.data);
  const revised = first ? versionChanges(first.data, r.data) : [];
  const inner = `<p class="label"><a href="/desk/board/reports">Reports</a></p><h1>${e(titleOf(r))}</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
${around(about(pack, ctx, r, replaced), `${sums.length ? `<p class="callout">Some lines may not have been read: what's here doesn't add up to the report's own totals for ${e(listWords(sums))}. Check them against the original.</p>` : ''}
${figureTiles(r.data, before?.data)}
${first ? `<section aria-labelledby="h-rev"><h2 id="h-rev">What the revised version changed</h2>${revised.length ? `<ul>${revised.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : '<p>None of the figures read here changed.</p>'}<p><a href="${reportHref(first.id)}">The earlier version</a></p></section>` : ''}
<section aria-labelledby="h-budget"><h2 id="h-budget">Budget and actual</h2>${budgetTable(r.data)}</section>
<section aria-labelledby="h-balance"><h2 id="h-balance">Balance sheet, ${e(dayLabel(r.as_of))}</h2>${balanceTable(r.data, before?.data)}</section>`)}`;
  return page(pack, ctx, '', titleOf(r), inner);
}

function itemLine(i: ManagementItem, extra = ''): string {
  return `<li${i.held ? ' class="held"' : ''}>${shown(i.text)}<small>${e(i.mark)}, page ${i.page}${extra}</small></li>`;
}

export function managementPage(pack: Pack, ctx: BoardContext, r: ManagementReport, upTo: ManagementReport[], projects: BoardItem[], replaced: Report | undefined, notice = ''): string {
  const all = upTo.map((x) => x.data);
  const { fresh, routine } = newlyDone(all);
  const stalled = inProcess(all);
  const open = openInDone(r.data);
  // Items under a heading that isn't about finished work, work in process or the board.
  const other = r.data.items.filter((i) => i.section === 'other');
  const live = projects.filter((p) => statusGroup(pack, p.status) !== 'done');
  const matches = matchProjects(r.data, live.map((p) => ({ id: p.id, title: p.title, vendor: p.fields.vendor })));
  const none = live.filter((p) => !matches.some((m) => m.id === p.id));
  const list = (items: ManagementItem[], extra?: (i: ManagementItem) => string) => (items.length ? `<ul class="ritems">${items.map((i) => itemLine(i, extra?.(i))).join('')}</ul>` : '<p>None.</p>');
  const board = has(ctx, 'board');
  const suggest = (p: BoardItem, i: ManagementItem) => (forPart(ctx, 'board').canAct ? ` · <a href="${projectHref(p.id)}?suggest=${r.id}.${r.data.items.indexOf(i)}#change">Add to ${e(p.id)}<span class="sr">: ${e(clip(i.text, 60))}</span></a>` : '');
  const matched = matches.length
    ? matches.map((m) => {
        const p = live.find((x) => x.id === m.id)!;
        return `<h3><a href="${projectHref(p.id)}">${e(p.id)}: ${e(p.title)}</a> ${statusBadge(pack, p.status)}</h3><ul class="ritems">${m.items.map((i) => itemLine(i, suggest(p, i))).join('')}</ul>`;
      }).join('')
    : '<p>No item seems to be about an open project.</p>';
  const contracts = r.data.contracts.length
    ? `<div class="table-wrap"><table><caption class="sr">Contracts</caption><thead><tr><th scope="col">Type</th><th scope="col">Vendor</th><th scope="col">Ends</th><th scope="col">Price</th></tr></thead><tbody>${r.data.contracts.map((c) => `<tr><th scope="row">${e(c.type)}</th><td>${e(c.vendor)}</td><td>${e(c.ends)}${c.endsOn && c.endsOn < ctx.today ? ' <span class="over">(past)</span>' : ''}</td><td>${e(c.cost)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p>The report has no list of contracts.</p>';
  const since = (i: ManagementItem) => {
    const s = stalled.find((x) => x.item === i)!;
    return s.reports > 1 ? `. In ${s.reports} reports in a row, since ${e(dayLabel(s.since))}` : '. New in this report';
  };
  const inner = `<p class="label"><a href="/desk/board/reports">Reports</a></p><h1>${e(titleOf(r))}</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}
${around(about(pack, ctx, r, replaced), `
<section aria-labelledby="h-board"><h2 id="h-board">For the board</h2>${list(r.data.items.filter((i) => i.section === 'board'))}</section>
<section aria-labelledby="h-process"><h2 id="h-process">Still in process</h2>${list(stalled.map((s) => s.item), since)}</section>
<section aria-labelledby="h-open"><h2 id="h-open">Listed as finished, with something still open</h2><p class="meta">Their own words say something is still to come.</p>${list(open)}</section>
<section aria-labelledby="h-fresh"><h2 id="h-fresh">${all.length > 1 ? 'Finished since the last report' : 'Finished'}</h2>${list(fresh.filter((i) => !open.includes(i)))}
${routine.length ? `<details><summary>Also done, as in most reports (${routine.length})</summary>${list(routine)}</details>` : ''}</section>
${other.length ? `<section aria-labelledby="h-other"><h2 id="h-other">Also in the report</h2>${list(other)}</section>` : ''}
${board ? `<section aria-labelledby="h-projects"><h2 id="h-projects">Matched to the board's projects</h2><p class="meta">Matched by the words they share, so check each one. "Add" opens the project with the text filled in, and nothing changes until you save it.</p>${matched}
${none.length ? `<h3>Open projects the report doesn't seem to mention</h3><ul>${none.map((p) => `<li><a href="${projectHref(p.id)}">${e(p.id)}: ${e(p.title)}</a></li>`).join('')}</ul>` : ''}</section>` : ''}
<section aria-labelledby="h-contracts"><h2 id="h-contracts">Contracts</h2>${contracts}</section>`)}`;
  return page(pack, ctx, '', titleOf(r), inner);
}

/** Every month from the first report to the last, so a missing one leaves a gap. */
function everyMonth(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

const shortMonth = (m: string) => monthLabel(m).slice(0, 3);

export function moneyPage(pack: Pack, ctx: BoardContext, reports: Reports): string {
  const all = reports.financials.map((r) => r.data);
  const latest = all[all.length - 1];
  if (!latest) return page(pack, ctx, 'money', 'Money by month', '<h1>Money by month</h1><p>Add a financial report to see balances and spending by month.</p>');
  const recent = all.slice(-13);
  const months = everyMonth(recent[0].period, latest.period);
  const at = (pick: (d: FinancialData) => number): ChartPoint[] => months.map((m) => {
    const d = recent.find((r) => r.period === m);
    return { label: shortMonth(m), name: monthLabel(m), value: d ? pick(d) / 100 : null };
  });
  const year = yearOf(all);
  const y = latest.period.slice(0, 4);
  const lines = latest.budget.filter((b) => b.part === 'expense');
  const byLine = new Map(lines.map((l) => [l, monthsOf(year, l.code || l.name.toLowerCase())]));
  const spent = new Map<string, MonthFigure>();
  for (const figures of byLine.values()) {
    for (const f of figures) {
      const s = spent.get(f.period) || { period: f.period, cents: 0, budget: 0 };
      spent.set(f.period, { ...s, cents: s.cents + f.cents, budget: s.budget + f.budget, worked: s.worked || f.worked });
    }
  }
  const spentMonths = everyMonth(year[0].period, latest.period);
  const columns: ChartPoint[] = spentMonths.map((m) => {
    const s = spent.get(m);
    return { label: shortMonth(m), name: `${monthLabel(m)}${s?.worked ? ' (worked out)' : ''}`, value: s ? s.cents / 100 : null, mark: s ? s.budget / 100 : undefined, worked: s?.worked };
  });
  const worked = [...spent.values()].filter((s) => s.worked).map((s) => monthLabel(s.period));
  const cds = latest.balance.map((b) => ({ b, on: maturityOf(b.name) })).filter((x) => x.on);
  const charts = `<div class="charts">
<figure class="chart"><figcaption>Reserves<small>Every reserve account together, at each month's end</small></figcaption>${lineChart(at(reserveCash), 'Reserves at the end of each month.')}</figure>
<figure class="chart"><figcaption>Operating cash<small>Checking, savings and CDs that aren't reserves</small></figcaption>${lineChart(at(operatingCash), 'Operating cash at the end of each month.')}</figure>
<figure class="chart"><figcaption>Spending each month in ${y}<small>The short line across each column is that month's budget${worked.length ? '. A lighter column is worked out, not reported' : ''}</small></figcaption>${columnChart(columns, `Operating spending each month in ${y}, with the budget for each.`)}</figure>
${cds.length ? `<section class="chart" aria-labelledby="h-cds"><h2 id="h-cds">Certificates of deposit</h2><ul>${cds.map(({ b, on }) => `<li>${e(b.name)}<br><strong>${e(money(b.cents))}</strong>, ${on! < ctx.today ? 'matured' : 'matures'} ${e(showDate(on!))}</li>`).join('')}</ul></section>` : ''}
</div>`;
  const row = (m: string) => {
    const d = recent.find((r) => r.period === m);
    const s = spent.get(m);
    return `<tr><th scope="row">${e(monthLabel(m))}</th>${d ? plain(reserveCash(d)) + plain(operatingCash(d)) : '<td class="amount">No report</td><td class="amount">No report</td>'}${s ? `${plain(s.cents)}${plain(s.budget)}` : '<td></td><td></td>'}</tr>`;
  };
  const s = spendingSoFar(latest);
  const groups = [...new Set(lines.map((l) => l.group))];
  const progress = groups.map((g) => {
    const t = lines.filter((l) => l.group === g).reduce((a, l) => ({ spent: a.spent + l.year[0], budget: a.budget + l.year[1], annual: a.annual + l.annual }), { spent: 0, budget: 0, annual: 0 });
    return `<tr><th scope="row" style="white-space:normal">${e(g)}</th>${plain(t.spent)}${plain(t.budget)}${signed(t.budget - t.spent)}${plain(t.annual)}<td class="amount">${t.annual > 0 ? `${Math.round((t.spent / t.annual) * 100)}%` : ''}</td></tr>`;
  }).join('');
  const inner = `<h1>Money by month</h1>
<p class="meta">From ${recent.length} report${recent.length === 1 ? '' : 's'}, the last for ${e(monthLabel(latest.period))}.</p>
${charts}
<section aria-labelledby="h-year"><h2 id="h-year">Spending against the ${y} budget, through ${e(monthLabel(latest.period).split(' ')[0])}</h2>
<div class="table-wrap"><table><thead><tr><th scope="col">Group</th><th scope="col" class="amount">Spent</th><th scope="col" class="amount">Budget so far</th><th scope="col" class="amount">Left (minus is over)</th><th scope="col" class="amount">Year's budget</th><th scope="col" class="amount">Used</th></tr></thead><tbody>${progress}<tr class="group"><th scope="row">All spending</th>${plain(s.spent)}${plain(s.budget)}${signed(s.budget - s.spent)}${plain(s.annual)}<td class="amount">${s.annual > 0 ? `${Math.round((s.spent / s.annual) * 100)}%` : ''}</td></tr></tbody></table></div></section>
<section aria-labelledby="h-table"><h2 id="h-table">The same by month</h2>
<div class="table-wrap"><table><thead><tr><th scope="col">Month</th><th scope="col" class="amount">Reserves</th><th scope="col" class="amount">Operating cash</th><th scope="col" class="amount">Spent</th><th scope="col" class="amount">Budget</th></tr></thead><tbody>${[...months].reverse().map(row).join('')}</tbody></table></div>
${worked.length ? `<p class="meta">${e(listWords(worked))} ${worked.length === 1 ? 'has' : 'have'} no report here. The spending shown for ${worked.length === 1 ? 'it' : 'them'} is worked out from the year-to-date figures of the months before and after.</p>` : ''}</section>`;
  return page(pack, ctx, 'money', 'Money by month', inner);
}

function questionForm(id: number, action: string, inner: string, files = false, to = QUESTIONS): string {
  return `<form method="post" action="${to}"${files ? ' enctype="multipart/form-data"' : ''}><input type="hidden" name="form-action" value="${action}"><input type="hidden" name="id" value="${id}">${inner}</form>`;
}

/** What went wrong with an answer, and what was typed, so nobody has to type it again. */
export interface AnswerProblem {
  id?: number;
  text?: string;
  problems: string[];
}

export interface AnswerParts {
  files: QuestionFile[];
  /** Whether the site has somewhere to keep files. */
  uploads: boolean;
  notice?: string;
  problem?: AnswerProblem;
}

const SMALL = 'style="min-height:44px;font-size:15px;padding:0 14px"';

/** The files that came with a question, each with a button for someone who may take it away. */
function fileList(pack: Pack, own: QuestionFile[], canAct: boolean, at: string): string {
  if (!own.length) return '';
  const line = (f: QuestionFile) => `<li><a href="${at}/${f.question_id}/f/${e(f.id)}"${f.kind === 'pdf' ? ' download' : ''}>${e(f.name)}</a><small>${f.kind === 'pdf' ? 'PDF' : 'Photo'}, ${sizeText(f.bytes)}, added ${e(stampText(pack, f.created_at))} by ${e(f.created_by)}</small>${canAct ? questionForm(f.question_id, 'remove-file', `<input type="hidden" name="file" value="${e(f.id)}"><button class="btn outline" ${SMALL} type="submit" aria-label="Remove ${e(f.name)}">Remove</button>`, false, at) : ''}</li>`;
  return `<ul class="qfiles">${own.map(line).join('')}</ul>`;
}

const filesBox = (id: number, hint: string) =>
  `<div class="field"><label for="f-${id}">Photos or PDFs<span class="hint" style="display:block;font-weight:400">${e(hint)}</span></label><input id="f-${id}" name="files" type="file" multiple accept="${FILE_ACCEPT}"></div>`;

const problemNote = (problem?: AnswerProblem) =>
  problem ? `${problemsBox(problem.problems)}${problem.id ? `<p><a href="#a-${problem.id}">Back to your answer</a></p>` : ''}` : '';

/** What the manager wrote back, with who and when. */
const replyText = (pack: Pack, q: Pick<QuestionRow, 'reply' | 'reply_at' | 'reply_by'>, whose = '') =>
  q.reply_at ? `${q.reply ? `<p style="white-space:pre-line">${e(q.reply)}</p>` : ''}<p class="meta">${whose}${whose ? 's' : 'S'}ent ${e(stampText(pack, q.reply_at))} by ${e(q.reply_by || '')}</p>` : '';

const agoWords = (from: string, to: string) => {
  const n = daysBetween(from, to);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};
/** "Asked Mon, Dec 21, 2026, 4 days ago" */
export const askedWords = (q: { asked_on: string }, day: string) => `Asked ${showDate(q.asked_on)}, ${agoWords(q.asked_on, day)}`;

/** The questions the board has sent, for the manager to answer. Nothing else the board wrote is here. */
export function askedPage(pack: Pack, ctx: BoardContext, questions: SentQuestion[], { files, uploads, notice = '', problem }: AnswerParts): string {
  const own = (q: SentQuestion, canAct = false) => fileList(pack, files.filter((f) => f.question_id === q.id), canAct, ASKED);
  const form = (q: SentQuestion) => {
    const text = problem?.id === q.id ? problem.text || '' : q.reply || '';
    return questionForm(q.id, 'answer', `<label for="a-${q.id}">Your answer<span class="hint" style="display:block;font-weight:400">In a sentence or two${uploads ? ', or add the file that answers it' : ''}. Leave out owners' names.</span></label><textarea id="a-${q.id}" name="answer" maxlength="1500"${uploads ? '' : ' required'}>${e(text)}</textarea>${uploads ? filesBox(q.id, REPLY_FILES_HINT) : ''}<div class="actions"><button class="btn" ${SMALL} type="submit">Send the answer</button><button class="btn outline" ${SMALL} type="submit" name="waiting" value="1">Send, with more to come</button></div>`, uploads, ASKED);
  };
  const list = (id: string, title: string, some: SentQuestion[], inner: (q: SentQuestion) => string, about = '') =>
    some.length ? `<section aria-labelledby="h-${id}"><h2 id="h-${id}">${title} (${some.length})</h2>${about ? `<p>${about}</p>` : ''}<ul class="qs">${some.map((q) => `<li id="q-${q.id}"><p><strong>${e(q.text)}</strong></p>${inner(q)}</li>`).join('')}</ul></section>` : '';
  const open = questions.filter(waitsOnManager);
  const read = questions.filter((q) => q.status === 'asked' && !waitsOnManager(q));
  const settled = questions.filter((q) => q.status === 'answered').reverse();
  const board = has(ctx, 'contracts');
  const theirs = Boolean(ctx.user && answersBoard(ctx.user));
  const inner = `<h1>Questions from the board</h1>${theirs ? '' : `<p class="callout">This is what the manager sees.${board ? ` Write answers down on <a href="${QUESTIONS}">the board's own list</a>.` : ''}</p>`}${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}${problemNote(problem)}
<p>The board sent these to the manager. What you write here goes to the board, not to residents. If you answer by email instead, the board marks it here.</p>
${list('open', 'Waiting for an answer', open, (q) => `<p class="meta">${e(askedWords(q, ctx.today))}</p>${q.reply_at ? `<p>The board has what you sent ${e(stampText(pack, q.reply_at))} and needs the rest.</p>` : ''}${own(q, ctx.canAct)}${ctx.canAct ? form(q) : replyText(pack, q)}`)}
${open.length ? '' : `<p class="card">The board isn't waiting for any answers.</p>`}
${list('read', 'With the board', read, (q) => `${replyText(pack, q)}${own(q, ctx.canAct)}${ctx.canAct ? `<details${problem?.id === q.id ? ' open' : ''}><summary>Change your answer${uploads ? ' or add a file' : ''}</summary>${form(q)}</details>` : ''}`, 'You answered these. The board will say if it needs more.')}
${settled.length ? `<details><summary>Settled (${settled.length})</summary><ul class="qs" style="margin-top:12px">${settled.map((q) => `<li id="q-${q.id}"><p><strong>${e(q.text)}</strong></p>${replyText(pack, q) || '<p class="meta">The board has its answer.</p>'}${own(q)}</li>`).join('')}</ul></details>` : ''}`;
  return page(pack, ctx, board ? '' : 'questions', 'Questions from the board', inner);
}

export function questionsPage(pack: Pack, ctx: BoardContext, suggested: Finding[], questions: QuestionRow[], { files, uploads, notice = '', problem }: AnswerParts): string {
  const who = reviewer(pack);
  const filesOf = (q: QuestionRow) => fileList(pack, files.filter((f) => f.question_id === q.id), ctx.canAct, QUESTIONS);
  const answerForm = (q: QuestionRow) => {
    const failed = problem?.id === q.id;
    const hint = `In a sentence or two${uploads ? ', or add the file that answers it' : ''}. Leave out owners' names.`;
    const text = failed ? problem!.text || '' : q.answer || '';
    const box = `<label for="a-${q.id}">Answer<span class="hint" style="display:block;font-weight:400">${hint}</span></label><textarea id="a-${q.id}" name="answer" maxlength="1500"${uploads ? '' : ' required'}>${e(text)}</textarea>`;
    const add = uploads ? filesBox(q.id, FILES_HINT) : '';
    const wait = q.status === 'asked' ? `<button class="btn outline" ${SMALL} type="submit" name="waiting" value="1">Save, still waiting for more</button>` : '';
    return questionForm(q.id, 'answer', `${box}${add}<div class="actions"><button class="btn outline" ${SMALL} type="submit">Save the answer</button>${wait}</div>`, uploads);
  };
  const by = (status: QuestionRow['status']) => questions.filter((q) => q.status === status);
  const review = suggested.length
    ? `<section aria-labelledby="h-review"><h2 id="h-review">To go through (${suggested.length})</h2>
<p>Drafted from what the reports show. Change the wording, and untick any the board shouldn't ask.</p>
${ctx.canAct ? `<form method="post" action="${QUESTIONS}"><input type="hidden" name="form-action" value="decide"><ul class="qs">${suggested.map((f, i) => `<li><p><strong>${e(f.title)}</strong></p><p>${e(f.text)}</p><input type="hidden" name="key-${i}" value="${e(f.key)}"><label for="q-${i}">Question</label><textarea id="q-${i}" name="text-${i}" maxlength="1500">${e(f.question!)}</textarea><label class="check"><input type="checkbox" name="keep-${i}" value="1" checked> Ask this</label></li>`).join('')}</ul><button class="btn" type="submit">Save these choices</button></form>`
      : `<ul class="qs">${suggested.map((f) => `<li><p><strong>${e(f.title)}</strong></p><p>${e(f.question!)}</p></li>`).join('')}</ul>`}</section>`
    : '';
  const kept = by('kept');
  const letter = kept.map((q, i) => `${i + 1}. ${q.text}`).join('\n\n');
  // What gets marked reaches the manager and can't be called back, so nobody marks a list by pressing once.
  const sent = kept.map((q, i) => `<label class="check"><input type="checkbox" name="ids" value="${q.id}"${kept.length === 1 ? ' checked' : ''}> ${i + 1}. ${e(q.text)}</label>`).join('');
  const ready = kept.length
    ? `<section aria-labelledby="h-ready"><h2 id="h-ready">Ready to send (${kept.length})</h2>
<p>Copy what you need into an email to the manager. The app doesn't send it. Then tick the ones you sent and press "I sent these". A manager who signs in here sees those first thing, and can answer them. The rest stay on this list.</p>
<label for="letter">Questions</label>${copyable(`<textarea id="letter" readonly style="min-height:240px">${e(letter)}</textarea>`, 'letter', 'the questions')}
${ctx.canAct ? `<form method="post" action="${QUESTIONS}" ><input type="hidden" name="form-action" value="asked"><fieldset class="sent"><legend>Which ones did you send?</legend>${sent}</fieldset><div class="actions"><button class="btn" type="submit">I sent these</button></div></form>
<details><summary>Change or take out one of these</summary><ul class="qs" style="margin-top:12px">${kept.map((q) => `<li>${questionForm(q.id, 'text', `<label for="t-${q.id}">Question</label><textarea id="t-${q.id}" name="text" maxlength="1500">${e(q.text)}</textarea><div class="actions"><button class="btn outline" ${SMALL} type="submit">Save the wording</button></div>`)}${questionForm(q.id, 'drop', `<button class="btn outline" ${SMALL} type="submit">Take it out</button>`)}</li>`).join('')}</ul></details>` : ''}</section>`
    : '';
  // What the manager wrote waits here until someone on the board says it settles the question.
  const more = (q: QuestionRow) => questionForm(q.id, 'more', `<button class="btn outline" ${SMALL} type="submit">We still need more</button>`);
  const back = by('asked').filter((q) => q.reply_done);
  const replied = back.length
    ? `<section aria-labelledby="h-replied"><h2 id="h-replied">The manager answered (${back.length})</h2><p>Does it settle the question? If not, it goes back to the top of the manager's page.</p><ul class="qs">${back.map((q) => `<li><p><strong>${e(q.text)}</strong></p>${replyText(pack, q)}${q.answer ? `<p class="meta">The board wrote down:</p><p style="white-space:pre-line">${e(q.answer)}</p>` : ''}${filesOf(q)}${ctx.canAct ? `<div class="actions">${questionForm(q.id, 'settle', `<button class="btn" ${SMALL} type="submit">That settles it</button>`)}${more(q)}</div>` : ''}</li>`).join('')}</ul></section>`
    : '';
  const asked = by('asked').filter((q) => !q.reply_done);
  const waiting = asked.length
    ? `<section aria-labelledby="h-asked"><h2 id="h-asked">Waiting for an answer (${asked.length})</h2><ul class="qs">${asked.map((q) => `<li><p>${e(q.text)}</p><p class="meta">Asked ${e(q.asked_on ? showDate(q.asked_on) : '')}</p>${replyText(pack, q, "The manager's part of the answer, ")}${filesOf(q)}${ctx.canAct ? answerForm(q) : q.answer ? `<p style="white-space:pre-line">${e(q.answer)}</p>` : ''}</li>`).join('')}</ul></section>`
    : '';
  const answered = by('answered').reverse();
  const done = answered.length
    ? `<section aria-labelledby="h-answered"><h2 id="h-answered">Answered</h2><ul class="qs">${answered.map((q) => `<li><p><strong>${e(q.text)}</strong></p>${replyText(pack, q, 'From the manager, ')}${q.answer ? `<p style="white-space:pre-line">${e(q.answer)}</p>` : ''}${filesOf(q)}<p class="meta">Saved ${e(stampText(pack, q.updated_at))} by ${e(q.updated_by)}</p>${ctx.canAct ? `<details${problem?.id === q.id ? ' open' : ''}><summary>${q.reply_at && !q.answer ? 'Add a note for the board' : 'Change the answer'}${uploads ? ' or add a file' : ''}</summary>${answerForm(q)}</details>${q.reply_at ? more(q) : ''}` : ''}</li>`).join('')}</ul></section>`
    : '';
  const dropped = by('dropped').reverse();
  const left = dropped.length
    ? `<details><summary>Left out (${dropped.length})</summary><ul class="qs" style="margin-top:12px">${dropped.map((q) => `<li><p>${e(q.text)}</p>${ctx.canAct ? questionForm(q.id, 'keep', `<button class="btn outline" ${SMALL} type="submit">Put it on the list</button>`) : ''}</li>`).join('')}</ul></details>`
    : '';
  const own = ctx.canAct
    ? `<section aria-labelledby="h-own" style="margin-top:28px"><h2 id="h-own">Add your own</h2><form method="post" action="${QUESTIONS}" class="stack"><input type="hidden" name="form-action" value="own"><div><label for="own">Question</label><textarea id="own" name="text" maxlength="1500" required style="min-height:96px"></textarea></div><div><button class="btn outline" type="submit">Add to the list</button></div></form></section>`
    : '';
  const inner = `<h1>Questions for the manager</h1>${notice ? `<p role="status" class="callout">${e(notice)}</p>` : ''}${problemNote(problem)}
<p>${e(capital(who))} looks these over before anything goes to the manager. Each one is suggested only once, even when next month's report shows the same thing.${has(ctx, 'reports') ? ` <a href="${ASKED}">See what the manager sees</a>.` : ''}</p>
${replied}${review}${ready}${waiting}${!replied && !review && !ready && !waiting ? '<p class="card">No questions are waiting.</p>' : ''}${done}${left}${own}`;
  return page(pack, ctx, 'questions', 'Questions for the manager', inner);
}

// Adding a report.

/** The box that takes a PDF, made by the page's script, so a browser without it only shows the text box. */
export function readerBox(pack: Pack, as: string, many = false): { box: string; script: string } {
  const r = pack.reader;
  if (!r) return { box: '', script: '' };
  return {
    box: `<div id="reader" data-as="${e(as)}" data-worker="/reader/${e(r.worker)}"${many ? ' data-many' : ''}></div><p id="reader-status" role="status" class="callout"></p>`,
    script: `<script type="module" src="/reader/${e(r.js)}"></script>`,
  };
}

const KIND_HINT = 'The financial report is the packet with the balance sheet and the budget comparison. The management report is the manager\'s written list of what was done.';

export function addReportPage(pack: Pack, ctx: BoardContext, kind: ReportKind, values: { text?: string; source?: string } = {}, problems: string[] = []): string {
  const reader = readerBox(pack, kind);
  const tab = (k: ReportKind, label: string) => `<li><a href="/desk/board/reports/add?kind=${k}"${k === kind ? ' aria-current="page"' : ''}>${label}</a></li>`;
  const inner = `<p class="label"><a href="/desk/board/reports">Reports</a></p><h1>Add a ${REPORT_WORDS[kind]}</h1>${problemsBox(problems)}
<ul class="seg" aria-label="Kind of report" style="margin-bottom:12px">${tab('financial', 'Financial')}${tab('management', 'Management')}</ul>
<p class="meta">${KIND_HINT}</p>
<p>${kind === 'financial'
    ? 'Only the balance sheet and the budget comparison are kept. Every other page, such as balances by owner, is left out on your own computer and never sent.'
    : "Owners' names and addresses are taken out, and you see the result before it's saved. Pages that list owners are left out on your own computer and never sent."} The file itself isn't uploaded.</p>
<form method="post" action="/desk/board/reports/add?kind=${kind}" class="stack"><input type="hidden" name="step" value="preview">
${reader.box}
<div><label for="r-text">Text of the report<span class="hint">Filled in when you choose a file. You can also copy the text from the PDF and paste it here${kind === 'financial' ? ', the balance sheet and budget pages only' : ''}.</span></label><textarea id="r-text" name="text" required style="min-height:200px">${e(values.text || '')}</textarea></div>
<div><label for="r-source">Where the original is kept<span class="hint">Optional. A link to the file, such as in the board's shared drive.</span></label><input id="r-source" name="source" type="text" maxlength="400" value="${e(values.source || '')}"></div>
<div><button class="btn" type="submit">Read it</button></div></form>`;
  return page(pack, ctx, '', `Add a ${REPORT_WORDS[kind]}`, inner, reader.script);
}

function keepText(kept: ReportPage[], source: string): string {
  return `<textarea name="text" hidden>${e(joinPages(kept))}</textarea><input type="hidden" name="source" value="${e(source)}">`;
}

/** How many things the cleaning took out, in a sentence. */
export const takenOut = (n: number) => (n ? `Names, addresses and phone numbers were taken out in ${n} place${n === 1 ? '' : 's'}.` : 'No names or addresses were found.');

/** What was left out, in a sentence. */
export function leftOut(left: Sorted['left']): string {
  const count = (why: string) => left.filter((l) => l.why === why).length;
  const parts = [
    count('private') ? `${count('private')} with owners' or bank details` : '',
    count('empty') ? `${count('empty')} with no text to read` : '',
    count('not needed') ? `${count('not needed')} not needed` : '',
  ].filter(Boolean);
  return left.length ? `${left.length} page${left.length === 1 ? ' was' : 's were'} left out: ${listWords(parts)}.` : '';
}

export function financialPreview(pack: Pack, ctx: BoardContext, data: FinancialData, sorted: Sorted, source: string, replaces?: FinancialReport): string {
  const sums = sumProblems(data);
  const inner = `<p class="label"><a href="/desk/board/reports/add?kind=financial">Add a financial report</a></p><h1>${e(monthLabel(data.period))}: check what was read</h1>
<p>${data.balance.length} accounts and ${data.budget.length} budget lines, as of ${e(dayLabel(data.asOf))}. ${e(leftOut(sorted.left))}</p>
${sums.length ? `<p class="callout">Some lines may be missing: what was read doesn't add up to the report's own totals for ${e(listWords(sums))}.</p>` : '<p>Every group adds up to the total printed in the report.</p>'}
${replaces ? `<p class="callout">There is already a ${e(monthLabel(data.period))} report, added ${e(stampText(pack, replaces.created_at))}. This one will count in its place, and the page will show what changed.</p>` : ''}
${figureTiles(data)}
<form method="post" action="/desk/board/reports/add?kind=financial" class="actions"><input type="hidden" name="step" value="save">${keepText(sorted.kept, source)}<button class="btn" type="submit">Save the report</button><a class="btn outline" href="/desk/board/reports/add?kind=financial">Start over</a></form>
<details><summary>Every line that was read</summary>${budgetTable(data)}${balanceTable(data)}</details>`;
  return page(pack, ctx, '', 'Check the report', inner);
}

const SECTION_WORDS: Record<ManagementItem['section'], string> = { done: 'Finished', process: 'In process', board: 'For the board', other: 'Other' };

export function managementPreview(pack: Pack, ctx: BoardContext, data: ManagementData, removed: number, known: string[], sorted: Sorted, source: string, replaces?: ManagementReport): string {
  const sections = (['board', 'process', 'done', 'other'] as const).filter((s) => data.items.some((i) => i.section === s));
  const item = (i: ManagementItem) => {
    const n = data.items.indexOf(i);
    const taken = /\[[^\]]*removed\]/.test(i.text) || i.held;
    return `<li><label for="i-${n}">${e(SECTION_WORDS[i.section])}, ${e(i.mark)}${taken ? ' <span class="badge waiting">Something was taken out</span>' : ''}${mayName(i.text, known) ? ' <span class="badge waiting">May name someone</span>' : ''}</label><textarea id="i-${n}" name="item-${n}" maxlength="4000" style="min-height:${Math.min(220, 56 + Math.floor(i.text.length / 70) * 24)}px">${e(i.text)}</textarea></li>`;
  };
  const inner = `<p class="label"><a href="/desk/board/reports/add?kind=management">Add a management report</a></p><h1>${e(dayLabel(data.date))}: check what was read</h1>
<p>${data.items.length} items and ${data.contracts.length} contracts. ${takenOut(removed)} ${e(leftOut(sorted.left))}</p>
<p class="callout"><strong>Look for owners' names and addresses before you save.</strong> The app can miss one, or take out a business by mistake. Change any item, or empty its box to leave it out.</p>
${replaces ? `<p>There is already a report for this date, added ${e(stampText(pack, replaces.created_at))}. This one will count in its place.</p>` : ''}
<form method="post" action="/desk/board/reports/add?kind=management"><input type="hidden" name="step" value="save">${keepText(sorted.kept, source)}
${sections.map((s) => `<h2>${SECTION_WORDS[s]}</h2><ul class="qs">${data.items.filter((i) => i.section === s).map(item).join('')}</ul>`).join('')}
<div class="actions"><button class="btn" type="submit">Save the report</button><a class="btn outline" href="/desk/board/reports/add?kind=management">Start over</a></div></form>`;
  return page(pack, ctx, '', 'Check the report', inner);
}
