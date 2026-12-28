// The Money pages about reserves: each fund's balance, how long it lasts, and the work it has to pay
// for. The numbers a projection starts from are on the page and can be tried out without saving
// anything. Pages run no script. See docs/money.md#reserves.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { dayLabel, dollars, listWords, money } from './findings.ts';
import { problemsBox, type BoardContext } from './pages-board.ts';
import { runwayChart } from './charts.ts';
import { toCsv } from './csv.ts';
import { filesFact } from './pages-files.ts';
import type { ChangeRow } from './board.ts';
import type { BalanceLine } from './financials.ts';
import type { FinancialReport } from './reports.ts';
import { moneyLabel, moneyValues, percentText, plainAmount, type Fund, type Work } from './money-records.ts';
import { firstShort, untilThen, type Assumptions, type FundBalance, type YearRow } from './reserves.ts';
import { amount, archivedList, fact, fromReport, moneyForm, moneyShell, noteFor, papers, recordEnd, RESERVES, saidOf, tile, under, unknown, type EditOptions } from './pages-money.ts';

export const fundHref = (id: number) => `${RESERVES}/${id}`;
export const workHref = (w: { fund_id: number; id: number }) => `${fundHref(w.fund_id)}/work/${w.id}`;

export interface FundView {
  fund: Fund;
  balance: FundBalance;
  work: Work[];
  /** Null when the balance isn't known. */
  rows: YearRow[] | null;
}

const lastYear = (rows: YearRow[]) => rows[rows.length - 1].year;

/** How the fund does, in a sentence. */
export function verdict(rows: YearRow[] | null): string {
  if (!rows) return "Its balance isn't known, so there's nothing to work out yet.";
  const short = firstShort(rows);
  return short ? `Runs short in ${short.year}, by ${dollars(-short.closing)}` : `Lasts through ${lastYear(rows)}, as far as this looks`;
}

/** Whole years since a day. */
const yearsSince = (day: string, today: string) => Number(today.slice(0, 4)) - Number(day.slice(0, 4)) - (today.slice(5) < day.slice(5) ? 1 : 0);

function studyWords(fund: Fund, today: string): string {
  if (!fund.study_on) return '';
  const old = yearsSince(fund.study_on, today);
  return `${dayLabel(fund.study_on)}, ${old < 1 ? 'less than a year ago' : `${saidOf(old, 'year', 'years')} ago`}`;
}

const SOON_YEARS = 3;

export function reservesPage(pack: Pack, ctx: BoardContext, report: FinancialReport | undefined, late: string[], funds: FundView[], loose: BalanceLine[], archived: Fund[]): string {
  const add = ctx.canAct ? `<a class="btn" href="${RESERVES}/new">Add a fund</a>` : '';
  const top = `<div class="titlebar"><h1>Reserves</h1><div class="actions">${add}</div></div>`;
  const off = archivedList(archived.map((f) => ({ name: f.name, href: fundHref(f.id) })));
  if (!funds.length) {
    return moneyShell(pack, ctx, 'reserves', 'Reserves', `${top}<p>Add each reserve fund, with its account, what the budget puts in each year and the work it has to pay for. The page then shows how long the money lasts. The last reserve study has most of what it asks for.</p>${off}`);
  }
  const cards = funds.map(({ fund, balance, rows }) => {
    const short = rows && firstShort(rows);
    return `<li><h3><a href="${fundHref(fund.id)}">${e(fund.name)}</a></h3><strong class="big">${balance.own === null ? unknown : e(dollars(balance.own))}</strong>
<p${short ? ' class="over"' : ''}>${e(verdict(rows))}</p>
<p>${fund.yearly_cents === null ? 'What goes in each year is unknown' : `${e(dollars(fund.yearly_cents))} goes in each year${fund.yearly_from ? `, from ${fund.yearly_from}` : ''}`}</p>
<p>${fund.study_on ? `Last study: ${e(studyWords(fund, ctx.today))}` : 'No study written down'}</p></li>`;
  }).join('');
  const year = Number(ctx.today.slice(0, 4));
  const soon = funds
    .flatMap(({ fund, work }) => work.map((w) => ({ fund, w })))
    .filter(({ w }) => w.next_year !== null && w.next_year < year + SOON_YEARS)
    .sort((a, b) => a.w.next_year! - b.w.next_year! || (b.w.cost_cents ?? 0) - (a.w.cost_cents ?? 0));
  const works = soon.length
    ? `<div class="table-wrap"><table><caption class="sr">Work due soon</caption><thead><tr><th scope="col">Due</th><th scope="col">Work</th><th scope="col">Fund</th><th scope="col" class="amount">Price</th></tr></thead><tbody>${soon.map(({ fund, w }) => `<tr><td>${w.next_year}${w.next_year! < year ? ' <span class="badge waiting">Past due</span>' : ''}</td><th scope="row" class="text"><a href="${workHref(w)}">${e(w.name)}</a></th><td>${e(fund.name)}</td>${priceCell(w)}</tr>`).join('')}</tbody></table></div>`
    : '<p>Nothing is due by then, or nobody has written it down.</p>';
  const inner = `${top}${report ? fromReport(report, late) : "<p class=\"callout\">There is no financial report here yet, so no balance is known. <a href=\"/desk/board/reports\">Go to the reports</a></p>"}
<h2 class="sr">Each fund</h2>
<ul class="cards">${cards}</ul>
<p class="meta">Each fund's page shows the numbers behind this, year by year, and lets you try others. It's arithmetic, not a reserve study.</p>
${loose.length ? `<p class="callout"><strong>Not in any fund here:</strong> ${e(listWords(loose.map((l) => `${l.name}${l.code ? ` (account ${l.code})` : ''}, ${dollars(l.cents)}`)))}. Add ${loose.length === 1 ? 'its number' : 'their numbers'} to the fund that owns the money.</p>` : ''}
<section aria-labelledby="h-soon"><h2 id="h-soon">Due through ${year + SOON_YEARS - 1}</h2>${works}</section>${off}`;
  return moneyShell(pack, ctx, 'reserves', 'Reserves', inner);
}

const priceCell = (w: Work) => `<td class="amount">${w.cost_cents === null ? unknown : `${e(dollars(w.cost_cents))}${under(`${w.cost_year} price`)}`}</td>`;

/** What the page's "try other numbers" boxes hold. */
export interface Trial {
  assumptions: Assumptions;
  /** Set when they aren't the saved ones. */
  changed: boolean;
  problems: string[];
}

/** The boxes that can be tried out, by the names the address uses. The year the amount starts is `from`. */
export const TRIES = [['yearly', 'yearly_cents'], ['rise', 'rise_bp'], ['interest', 'interest_bp'], ['inflation', 'inflation_bp']] as const;

export interface FundPage {
  view: FundView;
  trial: Trial;
  /** The yearly amount that would be enough, for the numbers shown. */
  needed: number | null;
  notes: string[];
  report: FinancialReport | undefined;
  late: string[];
  archivedWork: Work[];
  changes: ChangeRow[];
}

const YEARS_OPEN = 10;

function yearTable(rows: YearRow[]): string {
  const body = (list: YearRow[]) => list.map((r) => `<tr><th scope="row">${r.months < 12 ? `Rest of ${r.year}` : r.year}</th>${amount(r.opening)}${amount(r.added)}${amount(r.interest)}<td class="text">${r.work.map((w) => `<div>${e(w.work.name)}, ${e(dollars(w.cents))}${w.late ? under(`Was due in ${w.work.next_year}`) : ''}</div>`).join('')}</td><td class="amount">${r.spent ? e(dollars(r.spent)) : ''}</td><td class="amount${r.closing < 0 ? ' over' : ''}">${e(dollars(r.closing))}</td></tr>`).join('');
  const table = (list: YearRow[], caption: string) => `<div class="table-wrap"><table><caption class="sr">${e(caption)}</caption><thead><tr><th scope="col">Year</th><th scope="col" class="amount">Starts with</th><th scope="col" class="amount">Goes in</th><th scope="col" class="amount">Interest</th><th scope="col">Work</th><th scope="col" class="amount">Goes out</th><th scope="col" class="amount">Ends with</th></tr></thead><tbody>${body(list)}</tbody></table></div>`;
  const rest = rows.slice(YEARS_OPEN);
  return `${table(rows.slice(0, YEARS_OPEN), 'The fund year by year')}${rest.length ? `<details><summary>${rest[0].year} to ${lastYear(rows)}</summary>${table(rest, 'The later years')}</details>` : ''}`;
}

/** What the study planned to have, beside what there is. */
function planWords(fund: Fund, rows: YearRow[]): string {
  if (fund.plan_cents === null) return '';
  const then = rows.find((r) => r.year === fund.plan_year && r.months === 12);
  return `The last study planned for ${dollars(fund.plan_cents)} at the start of ${fund.plan_year}.${then ? ` These numbers come to ${dollars(then.opening)}, ${dollars(Math.abs(fund.plan_cents - then.opening))} ${then.opening < fund.plan_cents ? 'less' : 'more'}.` : ''}`;
}

export function fundPage(pack: Pack, ctx: BoardContext, p: FundPage, options: EditOptions = {}): string {
  const { fund, balance, work, rows } = p.view;
  const { problems = [], values, saved, wholeHistory } = options;
  const here = fundHref(fund.id);
  const a = p.trial.assumptions;
  const taken = fund.held_cents ? `${dollars(balance.held!)} in the accounts, less ${dollars(fund.held_cents)} that isn't the fund's` : '';
  let result = '';
  if (rows) {
    const short = firstShort(rows);
    const low = rows.reduce((m, r) => (r.closing < m.closing ? r : m));
    const enough = p.needed === null
      ? 'No yearly amount would be enough: the first work costs more than the fund has before more goes in.'
      : p.needed === 0
        ? 'The balance alone would pay for all of it.'
        : `About ${dollars(p.needed)} a year${a.before ? ` from ${a.from} on` : ''} would pay for all of the work through ${lastYear(rows)}${a.rise ? `, rising ${percentText(a.rise)} each year` : ''}.`;
    const plan = planWords(fund, rows);
    const query = new URLSearchParams(TRIES.map(([name], i): [string, string] => [name, i ? percentText([0, a.rise, a.interest, a.inflation][i]) : String(a.yearly / 100)]));
    if (a.from !== null) query.set('from', String(a.from));
    const until = untilThen(a);
    result = `<ul class="figures">${tile('Balance', e(dollars(balance.own!)), taken || (balance.lines.length > 1 ? `In ${balance.lines.length} accounts` : ''))}${tile('Goes in each year', e(dollars(a.yearly)), a.from ? `From ${a.from}${until ? `, and ${dollars(until)} until then` : ''}` : '')}${tile('Enough each year', p.needed === null ? unknown : e(dollars(p.needed)), `To last through ${lastYear(rows)}`)}</ul>
<p class="callout"><strong${short ? ' class="over"' : ''}>${e(verdict(rows))}.</strong> ${e(short ? enough : `Its lowest point is ${dollars(low.closing)}, at the end of ${low.year}. ${enough}`)}</p>
${plan ? `<p>${e(plan)}</p>` : ''}
<div class="charts"><figure class="chart"><figcaption>At the end of each year<small>${p.trial.changed ? 'With the numbers being tried out' : 'With the numbers below'}</small></figcaption>${runwayChart(rows.map((r) => ({ label: String(r.year), name: `End of ${r.year}`, value: r.closing / 100 })), `${fund.name} at the end of each year.`)}</figure>`;
    const box = (name: string, column: string, value: string) => `<div><label for="t-${name}">${e(moneyLabel('fund', column))}</label><input id="t-${name}" name="${name}" type="text" inputmode="decimal" maxlength="20" value="${e(value)}"></div>`;
    result += `<section class="card try" aria-labelledby="h-try"><h2 id="h-try">Try other numbers</h2>${problemsBox(p.trial.problems)}<form method="get" action="${here}#h-try" class="stack"><div class="two">${box('yearly', 'yearly_cents', plainAmount(a.yearly))}${box('from', 'yearly_from', a.from === null ? '' : String(a.from))}${box('rise', 'rise_bp', percentText(a.rise))}${box('interest', 'interest_bp', percentText(a.interest))}${box('inflation', 'inflation_bp', percentText(a.inflation))}</div>
<div class="actions"><button class="btn" type="submit">Work it out</button>${p.trial.changed ? `<a class="btn outline" href="${here}">Back to the saved numbers</a>` : ''}</div><p class="meta">Nothing here is saved.</p></form></section></div>
<section aria-labelledby="h-years"><div class="titlebar"><h2 id="h-years">Year by year</h2><p><a href="${here}.csv?${e(query.toString())}">Download as a spreadsheet</a></p></div>${yearTable(rows)}
<p class="meta">Each price rises from its own year to the year of the work. Interest is on what the year starts with. Work that is past due counts in the first whole year.</p></section>`;
  } else {
    result = `<p class="callout">${e(verdict(null))} ${fund.accounts ? e(`The latest report has no account ${listWords(balance.missing)}.`) : 'No account is written down for it.'}</p>`;
  }
  const notes = p.notes.length ? `<section class="card" aria-labelledby="h-miss"><h2 id="h-miss">What this can't tell yet</h2><ul>${p.notes.map((n) => `<li>${e(n)}</li>`).join('')}</ul></section>` : '';
  const items = [...work].sort((x, y) => (x.next_year ?? 9999) - (y.next_year ?? 9999) || x.name.localeCompare(y.name));
  const list = items.length
    ? `<div class="table-wrap"><table><caption class="sr">Work this fund pays for</caption><thead><tr><th scope="col">Work</th><th scope="col">Next due</th><th scope="col">Comes around</th><th scope="col" class="amount">Price</th></tr></thead><tbody>${items.map((w) => `<tr><th scope="row" class="text"><a href="${workHref(w)}">${e(w.name)}</a></th><td>${w.next_year ?? unknown}</td><td>${everyWords(w)}</td>${priceCell(w)}</tr>`).join('')}</tbody></table></div>`
    : '<p>Nothing is listed yet.</p>';
  const facts = [
    fact('Accounts', balance.lines.length ? balance.lines.map((l) => `${e(l.name)}${l.code ? ` (${e(l.code)})` : ''}: ${e(dollars(l.cents))}`).join('<br>') : fund.accounts ? e(fund.accounts) : unknown),
    fact("Not the fund's", fund.held_cents ? `${e(dollars(fund.held_cents))}${under(noteFor(ctx, fund.held_note))}` : ''),
    fact('Goes in each year', fund.yearly_cents === null ? unknown : `${e(dollars(fund.yearly_cents))}${under([fund.yearly_from ? `From ${fund.yearly_from}` : '', fund.rise_bp === null ? '' : `Rises ${percentText(fund.rise_bp)} each year`].filter(Boolean).join('. '))}`),
    fact('Interest', fund.interest_bp === null ? unknown : e(percentText(fund.interest_bp))),
    fact('Prices rise by', fund.inflation_bp === null ? unknown : `${e(percentText(fund.inflation_bp))} each year`),
    fact('Last reserve study', `${fund.study_on ? e(studyWords(fund, ctx.today)) : unknown}${fund.plan_cents !== null ? under(`It planned to have ${dollars(fund.plan_cents)} at the start of ${fund.plan_year}`) : ''}`),
    filesFact(pack, options.files, here, ctx.canAct),
    papers(ctx, fund),
  ].join('');
  const edit = ctx.canAct ? `<details${problems.length ? ' open' : ''}><summary>Change this fund</summary>${problemsBox(problems)}${moneyForm(ctx, 'fund', values || moneyValues('fund', fund), here, 'Save changes', fund.revision)}</details>` : '';
  const inner = `<p class="label"><a href="${RESERVES}">Reserves</a></p><h1>${e(fund.name)}</h1>
${fund.archived ? '<p class="callout">This fund is archived.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}${p.report ? fromReport(p.report, p.late) : ''}
${result}${notes}
<section aria-labelledby="h-work"><div class="titlebar"><h2 id="h-work">Work it pays for</h2>${ctx.canAct && !fund.archived ? `<div class="actions"><a class="btn outline" href="${here}/work/new">Add work</a></div>` : ''}</div>${list}${archivedList(p.archivedWork.map((w) => ({ name: w.name, href: workHref(w) })))}</section>
<section aria-labelledby="h-saved"><h2 id="h-saved">The saved numbers</h2><div class="card"><dl class="facts">${facts}</dl></div></section>
${edit}${recordEnd(pack, ctx, 'fund', here, fund.archived, p.changes, wholeHistory)}`;
  return moneyShell(pack, ctx, 'reserves', fund.name, inner);
}

const everyWords = (w: Work) => (w.every_years === null ? 'Once' : w.every_years === 1 ? 'Every year' : `Every ${w.every_years} years`);

export function workPage(pack: Pack, ctx: BoardContext, fund: Fund, w: Work, changes: ChangeRow[], options: EditOptions = {}): string {
  const { problems = [], values, saved, wholeHistory } = options;
  const here = workHref(w);
  const facts = [
    fact('Fund', `<a href="${fundHref(fund.id)}">${e(fund.name)}</a>`),
    fact('Price', w.cost_cents === null ? unknown : `${e(dollars(w.cost_cents))}${under(`${w.cost_year} price`)}`),
    fact('Next due', w.next_year === null ? unknown : String(w.next_year)),
    fact('Comes around', everyWords(w)),
    filesFact(pack, options.files, here, ctx.canAct),
    papers(ctx, w),
  ].join('');
  const edit = ctx.canAct ? `<details${problems.length ? ' open' : ''}><summary>Change this work</summary>${problemsBox(problems)}${moneyForm(ctx, 'work', values || moneyValues('work', w), here, 'Save changes', w.revision)}</details>` : '';
  const inner = `<p class="label"><a href="${fundHref(fund.id)}">${e(fund.name)}</a></p><h1>${e(w.name)}</h1>
${w.archived ? '<p class="callout">This work is archived, so it isn\'t counted.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
<section class="card"><dl class="facts">${facts}</dl></section>${edit}
${recordEnd(pack, ctx, 'work', here, w.archived, changes, wholeHistory)}`;
  return moneyShell(pack, ctx, 'reserves', w.name, inner);
}

/** The projection as a spreadsheet, with the numbers it was made with at the top. */
export function fundCsv(fund: Fund, a: Assumptions, rows: YearRow[]): string {
  const setup: Array<[string, string | number]> = [
    [moneyLabel('fund', 'yearly_cents'), a.yearly / 100],
    ...(a.from ? [[moneyLabel('fund', 'yearly_from'), a.from] as [string, number]] : []),
    ...(untilThen(a) ? [['What goes in each year until then', untilThen(a) / 100] as [string, number]] : []),
    [moneyLabel('fund', 'rise_bp'), percentText(a.rise)],
    [moneyLabel('fund', 'interest_bp'), percentText(a.interest)],
    [moneyLabel('fund', 'inflation_bp'), percentText(a.inflation)],
  ];
  return toCsv([
    [fund.name],
    ...setup,
    [],
    ['Year', 'Months counted', 'Starts with', 'Goes in', 'Interest', 'Work', 'Goes out', 'Ends with'],
    ...rows.map((r) => [r.year, r.months, r.opening / 100, r.added / 100, r.interest / 100, r.work.map((w) => `${w.work.name} ${money(w.cents)}`).join('; '), r.spent / 100, r.closing / 100]),
  ]);
}
