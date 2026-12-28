// The board room's Money pages: what they share, the budget, and where the money is kept. Dues,
// reserves and insurance have files of their own. Pages run no script. See docs/money.md.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { daysBetween } from './clocks.ts';
import { dayLabel, dollars, listWords, monthLabel } from './findings.ts';
import { has, historyList, linkList, problemsBox, shell, type BoardContext } from './pages-board.ts';
import { REPORT_STYLE, reportHref } from './pages-reports.ts';
import { contractHref } from './pages-contracts.ts';
import type { BoardFile } from './board-files.ts';
import { documentsBox, filesFact, formType } from './pages-files.ts';
import type { ChangeRow } from './board.ts';
import type { FinancialReport } from './reports.ts';
import { sumProblems, type BalanceLine } from './financials.ts';
import { INSURED_LIMIT, isCash, isReserve, maturityOf } from './financial-checks.ts';
import { sumOf, type BudgetGroup, type BudgetRow, type BudgetSum, type BudgetYear, type LineContract } from './budget.ts';
import { byHome, fieldsOf, MONEY_FIELDS, moneyLabel, moneyLimit, percentText, plainAmount, type Account, type MoneyChoices, type MoneyField, type MoneyKind, type MoneyValues } from './money-records.ts';

export const MONEY = '/desk/board/money';
export const DUES = `${MONEY}/dues`;
export const RESERVES = `${MONEY}/reserves`;
export const INSURANCE = `${MONEY}/insurance`;
export const ACCOUNTS = `${MONEY}/accounts`;
export const SALES = `${MONEY}/sales`;

const STYLE = `${REPORT_STYLE}
.meter{position:relative;display:block;height:8px;margin:6px 0 4px;border-radius:4px;background:var(--tint);min-width:110px}
.meter i{position:absolute;inset:0 auto 0 0;border-radius:4px;background:var(--brand)}
.meter i.past{background:var(--accent)}
.meter b{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;background:var(--ink)}
.board-main .budget td{vertical-align:top}
.board-main table th small{font-weight:400}
@media (max-width:480px){.subnav .seg{display:flex}.subnav .seg li{flex:auto}.subnav .seg a{width:100%;justify-content:center;padding:0 6px;font-size:14px}
.subnav .seg:has(li:nth-child(6)){display:grid;grid-template-columns:repeat(3,1fr)}.subnav li:nth-child(n+4):nth-last-child(-n+3){border-top:1px solid var(--brand)}.subnav li:nth-child(4):nth-last-child(3){border-left:0}}
.board-main .budget th small a{font-weight:700}
.unknown-value{color:var(--muted);font-style:italic}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:16px;align-items:end}
.board-main table small{display:block;color:var(--muted);white-space:normal}
.board-main table td.text{white-space:normal;min-width:180px}
.board-main .facts dd small{display:block;color:var(--muted)}
.board-main .card li small{display:block;color:var(--muted)}
.cards{list-style:none;margin:0 0 20px;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:16px}
.cards li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 18px 18px}
.cards h3{margin:0 0 6px;font-size:20px}
.cards h3 a{display:inline-flex;align-items:center;min-height:44px}
.cards strong.big{display:block;font-size:26px;line-height:1.25}
.cards p{margin:6px 0 0;font-size:15px}
.go{display:flex;flex-wrap:wrap;gap:0 18px}
.go a{display:inline-flex;align-items:center;min-height:44px}
.charts .try{margin:0}
.charts .try .two{grid-template-columns:1fr 1fr;align-items:end}
.charts .try h2{font-size:20px;margin-top:0}
`;

type Tab = 'budget' | 'dues' | 'reserves' | 'insurance' | 'accounts' | 'sales';
const TABS: Array<[Tab, string, string]> = [['budget', MONEY, 'Budget'], ['dues', DUES, 'Dues'], ['reserves', RESERVES, 'Reserves'], ['insurance', INSURANCE, 'Insurance'], ['accounts', ACCOUNTS, 'Accounts'], ['sales', SALES, 'Sales']];

export function moneyShell(pack: Pack, ctx: BoardContext, tab: Tab, title: string, inner: string, style = ''): string {
  const tabs = `<nav class="subnav" aria-label="Money"><ul class="seg">${TABS.filter(([id]) => id !== 'sales' || pack.property?.sales).map(([id, href, label]) => `<li><a href="${href}"${id === tab ? ' aria-current="page"' : ''}>${label}</a></li>`).join('')}</ul></nav>`;
  return shell(pack, ctx, MONEY, title, tabs + inner, STYLE + style);
}

// Parts the pages share.

export const unknown = '<span class="unknown-value">Unknown</span>';
export const under = (text: string) => (text ? `<small>${e(text)}</small>` : '');
export const amount = (cents: number | null) => `<td class="amount">${cents === null ? unknown : e(dollars(cents))}</td>`;
export const tile = (label: string, value: string, note = '') => `<li><span>${e(label)}</span><strong>${value}</strong>${note ? `<small>${e(note)}</small>` : ''}</li>`;
export const saidOf = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Where the figures on a page come from, with a link to the report. */
export function fromReport(r: FinancialReport, late: string[]): string {
  const missing = late.filter((m) => m > r.period);
  return `<p class="meta">From the <a href="${reportHref(r.id)}">${e(monthLabel(r.period))} financial report</a>, as of ${e(dayLabel(r.as_of))}.${missing.length ? ` ${e(listWords(missing.map(monthLabel)))} should be here by now and ${missing.length === 1 ? "isn't" : "aren't"}.` : ''}</p>`;
}

/** The form for one kind of record. Its fields, in their order, come from money-records.ts. */
export function moneyForm(ctx: BoardContext, kind: MoneyKind, values: MoneyValues, action: string, button: string, revision?: number, choices?: MoneyChoices): string {
  const fields = fieldsOf(kind, choices);
  const box = (f: MoneyField) => {
    const id = `m-${f.key.replace(/_/g, '-')}`;
    if (f.type === 'shares') return sharesBoxes(f, values[f.key]);
    if (f.type === 'dues') return duesBoxes(f, values[f.key]);
    if (f.about) return `<fieldset><legend>${e(f.label)}</legend>${Object.entries(f.choices!).map(([v, words]) => `<label class="radio tall"><input type="radio" name="${f.key}" value="${v}" required${v === values[f.key] ? ' checked' : ''}><span><strong>${e(words)}</strong><small>${e(f.about![v])}</small></span></label>`).join('')}</fieldset>`;
    const label = `<label for="${id}">${e(f.label)}${f.hint ? `<span class="hint">${e(f.hint)}</span>` : ''}</label>`;
    const value = values[f.key] || '';
    if (f.key === 'links') return documentsBox(ctx, { id, label: f.label, value, hint: f.hint || '', limit: moneyLimit(f) });
    const max = ` maxlength="${moneyLimit(f)}"`;
    if (f.type === 'long') return `<div>${label}<textarea id="${id}" name="${f.key}"${max} style="min-height:110px">${e(value)}</textarea></div>`;
    if (f.type === 'menu') return `<div>${label}<select id="${id}" name="${f.key}">${f.none === undefined ? '' : `<option value="">${e(f.none)}</option>`}${Object.entries(f.choices!).map(([v, words]) => `<option value="${v}"${v === value ? ' selected' : ''}>${e(words)}</option>`).join('')}</select></div>`;
    if (f.type === 'day') return `<div>${label}<input id="${id}" name="${f.key}" type="date" value="${e(value)}"></div>`;
    const mode = f.type === 'line' ? '' : ` inputmode="${f.type === 'year' || f.type === 'count' || f.type === 'number' ? 'numeric' : 'decimal'}"`;
    return `<div>${label}<input id="${id}" name="${f.key}" type="text"${max} value="${e(value)}"${mode}${f.needed ? ' required' : ''}></div>`;
  };
  // Short boxes sit side by side, and words get the whole width.
  const parts: string[] = [];
  let row: string[] = [];
  const close = () => {
    if (row.length) parts.push(`<div class="two">${row.join('')}</div>`);
    row = [];
  };
  for (const f of fields) {
    if (f.type === 'line' || f.type === 'long' || f.type === 'shares' || f.type === 'dues' || f.about) {
      close();
      parts.push(box(f));
    } else row.push(box(f));
  }
  close();
  return `<form method="post" action="${e(action)}" class="stack"${fields.some((f) => f.key === 'links') ? formType(ctx) : ''}><input type="hidden" name="form-action" value="save">${revision === undefined ? '' : `<input type="hidden" name="form-seen" value="${revision}">`}
<p class="meta">Leave a box empty when nobody knows. It shows as unknown, not as a guess.</p>
${parts.join('\n')}
<div><button class="btn" type="submit">${e(button)}</button></div></form>`;
}

/** Which homes pay for a group: a tick for each kind, its percent of a share, and whether it covers what the others don't pay. */
function sharesBoxes(f: MoneyField, value: string): string {
  const held = byHome<{ pays: number | string; covers?: boolean }>(value);
  const row = ([id, name]: [string, string]) => {
    const s = held[id];
    const part = !s ? '' : typeof s.pays === 'number' ? percentText(s.pays) : s.pays;
    return `<li><label class="radio"><input type="checkbox" name="pays-${id}" value="yes"${s ? ' checked' : ''}><strong>${e(name)}</strong></label>
<div><label class="part" for="part-${id}"><span class="sr">${e(name)} pays </span><input id="part-${id}" name="part-${id}" type="text" inputmode="decimal" maxlength="8" placeholder="100%" value="${e(part)}"> of a share</label><label class="radio"><input type="checkbox" name="covers-${id}" value="yes"${s?.covers ? ' checked' : ''}>Covers the difference<span class="sr"> (${e(name)})</span></label></div></li>`;
  };
  return `<fieldset><legend>${e(f.label)}</legend><p class="hint">Tick each kind that pays. When some pay less than a full share, tick who covers the difference.</p><ul class="shares">${Object.entries(f.choices!).map(row).join('')}</ul></fieldset>`;
}

/** An amount for each kind of home. */
function duesBoxes(f: MoneyField, value: string): string {
  const held = byHome<number | string>(value);
  const box = ([id, name]: [string, string]) => {
    const cents = held[id];
    return `<div><label for="before-${id}">${e(name)}</label><input id="before-${id}" name="before-${id}" type="text" inputmode="decimal" maxlength="20" value="${cents === undefined ? '' : e(typeof cents === 'number' ? plainAmount(cents) : cents)}"></div>`;
  };
  return `<fieldset><legend>${e(f.label)}</legend><p class="hint">${e(f.hint || '')}</p><div class="two">${Object.entries(f.choices!).map(box).join('')}</div></fieldset>`;
}

export interface EditOptions {
  problems?: string[];
  values?: MoneyValues;
  saved?: boolean;
  wholeHistory?: boolean;
  files?: BoardFile[];
}

export const fact = (label: string, html: string) => (html ? `<dt>${e(label)}</dt><dd>${html}</dd>` : '');
/**
 * Whether someone reads what the board wrote down beside its figures. A note can say what nobody has asked
 * the manager yet, so it goes with that part of the desk, or with changing these pages. Anyone else who
 * opens money gets the figures alone.
 */
export const readsNotes = (ctx: BoardContext): boolean => ctx.canAct || has(ctx, 'contracts');
export const noteFor = (ctx: BoardContext, note: string | null | undefined): string => (readsNotes(ctx) ? note || '' : '');
/** The fields a record's history leaves out for someone who doesn't read the notes. */
export const hiddenFrom = (ctx: BoardContext): string[] => (readsNotes(ctx) ? [] : ['note', 'held_note']);

export const papers = (ctx: BoardContext, r: { links: string | null; note: string | null }) => fact('Documents', r.links ? linkList(r.links) : '') + fact('Notes', e(noteFor(ctx, r.note)));

/** The history and, on a record that can be, the way to archive it or bring it back. */
export function recordEnd(pack: Pack, ctx: BoardContext, kind: MoneyKind, here: string, archived: number | null, changes: ChangeRow[], wholeHistory = false): string {
  const archive = ctx.canAct && archived !== null
    ? `<div class="actions"><form method="post" action="${e(here)}"><input type="hidden" name="form-action" value="${archived ? 'restore' : 'archive'}"><button class="btn outline" type="submit">${archived ? 'Bring back to the list' : 'Archive this'}</button></form></div>`
    : '';
  return `${archive}<section aria-labelledby="h-hist"><h2 id="h-hist">History</h2>${historyList(pack, changes, wholeHistory ? null : `${here}?history=all#h-hist`, (f) => moneyLabel(kind, f))}</section>`;
}

export function archivedList(rows: Array<{ name: string; href: string }>): string {
  return rows.length ? `<details><summary>Archived (${rows.length})</summary><ul>${rows.map((r) => `<li><a href="${e(r.href)}">${e(r.name)}</a></li>`).join('')}</ul></details>` : '';
}

/** A page with one form, for something new. */
export function newMoneyPage(pack: Pack, ctx: BoardContext, tab: Tab, title: string, up: { href: string; name: string }, kind: MoneyKind, values: MoneyValues, action: string, problems: string[] = [], choices?: MoneyChoices, style = ''): string {
  return moneyShell(pack, ctx, tab, title, `<p class="label"><a href="${e(up.href)}">${e(up.name)}</a></p><h1>${e(title)}</h1>${problemsBox(problems)}${moneyForm(ctx, kind, values, action, title, undefined, choices)}`, style);
}

// The budget.

/** How far through its budget a line is. The thin line is where the budget says it should be by now. */
function meter(s: BudgetSum, spending: boolean): string {
  if (s.annual <= 0) return '';
  const whole = Math.max(s.annual, s.spent, 1);
  const pct = (n: number) => `${((Math.max(0, n) / whole) * 100).toFixed(1)}%`;
  const used = `${Math.round((s.spent / s.annual) * 100)}%`;
  return `<span class="meter" title="${e(`${used} of the year's budget, with ${Math.round((s.byNow / s.annual) * 100)}% budgeted by now`)}"><i${spending && s.spent > s.annual ? ' class="past"' : ''} style="width:${pct(s.spent)}"></i>${s.byNow === s.annual ? '' : `<b style="left:${pct(s.byNow)}"></b>`}</span><small>${used}<span class="sr"> of the year's budget</span></small>`;
}

/** One price for a whole job says the year it was for, which may be an earlier one. */
const yearWords = ({ contract: c, yearly }: LineContract) =>
  (yearly === null ? '' : `${dollars(yearly)} ${c.cost_per === 'term' && c.price_year && !(c.starts_on && c.ends_on) ? `in ${c.price_year}` : 'a year'}`);

export const contractWords = (c: LineContract) =>
  `<small><a href="${contractHref(c.contract.id)}">${e(c.contract.vendor)}</a> ${e([yearWords(c), c.shared.length ? `with ${listWords(c.shared)}` : ''].filter(Boolean).join(', '))}</small>`;

/** Smaller differences aren't worth a color, or a line at the top. */
const WORTH_NAMING = 250_00;

function budgetRows(groups: BudgetGroup[], over: boolean, spending: boolean): string {
  const cells = (s: BudgetSum) => {
    // For spending, what's left of the budget by now. For income, what came in past it.
    const by = spending ? s.byNow - s.spent : s.spent - s.byNow;
    const ends = over ? '' : `<td class="amount${spending && s.ends >= s.annual + WORTH_NAMING ? ' over' : ''}">${e(dollars(s.ends))}</td>`;
    return `<td class="amount">${e(dollars(s.spent))}${meter(s, spending)}</td>${amount(s.byNow)}<td class="amount${by <= -WORTH_NAMING ? ' over' : ''}">${e(dollars(by))}</td>${amount(s.annual)}${ends}`;
  };
  const line = (r: BudgetRow) => `<tr class="line"><th scope="row">${e(`${r.line.code ? `${r.line.code} ` : ''}${r.line.name}`)}${r.once ? '<small>Paid once, so nothing more is expected</small>' : ''}${r.contracts.map(contractWords).join('')}</th>${cells(r)}</tr>`;
  const all = groups.length > 1 ? `<tbody><tr class="group"><th scope="row">All of it</th>${cells(sumOf(groups.map((g) => g.sum)))}</tr></tbody>` : '';
  return groups.map((g) => `<tbody><tr class="group"><th scope="rowgroup">${e(g.name)}</th>${cells(g.sum)}</tr>${g.rows.map(line).join('')}</tbody>`).join('') + all;
}

function budgetTable(groups: BudgetGroup[], b: BudgetYear, spending: boolean): string {
  const by = b.over ? 'Budget' : 'Budget by now';
  const heads = ['Account', spending ? 'Spent' : 'Came in', by, spending ? 'Left (minus is over)' : 'Ahead (minus is behind)', "Year's budget", ...(b.over ? [] : ['May end at'])];
  return `<div class="table-wrap"><table class="budget"><caption class="sr">${spending ? 'Spending' : 'Income'} against the budget</caption><thead><tr>${heads.map((h, i) => `<th scope="col"${i ? ' class="amount"' : ''}>${e(h)}</th>`).join('')}</tr></thead>${budgetRows(groups, b.over, spending)}</table></div>`;
}

const NAMED = 5;

function furthest(rows: BudgetRow[], sign: 1 | -1): string {
  return rows
    .map((r) => ({ r, by: (r.spent - r.byNow) * sign }))
    .filter((x) => x.by >= WORTH_NAMING)
    .sort((a, b) => b.by - a.by)
    .slice(0, NAMED)
    .map(({ r, by }) => {
      const none = !r.byNow && !r.annual;
      return `<li><strong>${e(r.line.name)}:</strong> ${none ? `${e(dollars(r.spent))}, with no budget` : `${e(dollars(by))} ${sign > 0 ? 'over' : 'under'}${sign > 0 && r.annual && r.spent > r.annual ? ", past the whole year's budget" : ''}`}</li>`;
    })
    .join('');
}

export interface BudgetParts {
  report: FinancialReport;
  /** Years that have a report, the latest first. */
  years: string[];
  late: string[];
}

export function budgetPage(pack: Pack, ctx: BoardContext, b: BudgetYear | null, parts?: BudgetParts): string {
  if (!b || !parts) {
    const add = ctx.canAct ? '<p><a class="btn" href="/desk/board/reports/add">Add a financial report</a></p>' : '';
    return moneyShell(pack, ctx, 'budget', 'Budget', `<h1>Budget</h1><p>Add the manager's financial report to see each budget line against what was spent.</p>${add}`);
  }
  const year = b.latest.period.slice(0, 4);
  const spent = sumOf(b.spending.map((g) => g.sum));
  const income = sumOf(b.income.map((g) => g.sum));
  const left = spent.byNow - spent.spent;
  const ends = spent.annual - spent.ends;
  const ahead = income.spent - income.byNow;
  const month = monthLabel(b.latest.period).split(' ')[0];
  const rows = b.spending.flatMap((g) => g.rows);
  const tiles = [
    tile(b.over ? `Spent in ${year}` : `Spent through ${month}`, e(dollars(spent.spent)), `${dollars(Math.abs(left))} ${left >= 0 ? 'under' : 'over'} the ${dollars(spent.byNow)} budgeted${b.over ? '' : ' by now'}`),
    ...(b.over ? [] : [tile(`${year} may end at`, e(dollars(spent.ends)), `${dollars(Math.abs(ends))} ${ends >= 0 ? 'under' : 'over'} the ${dollars(spent.annual)} budgeted. An estimate`)]),
    tile(b.over ? `Came in during ${year}` : `Came in through ${month}`, e(dollars(income.spent)), `${dollars(Math.abs(ahead))} ${ahead >= 0 ? 'more' : 'less'} than the ${dollars(income.byNow)} budgeted${b.over ? '' : ' by now'}`),
  ].join('');
  const card = (id: string, title: string, items: string) => (items ? `<section class="card" aria-labelledby="${id}"><h2 id="${id}">${title}</h2><ul>${items}</ul></section>` : '');
  const cards = card('h-over', 'Furthest over', furthest(rows, 1)) + card('h-under', 'Furthest under', furthest(rows, -1));
  const sums = sumProblems(b.latest);
  const pick = parts.years.length > 1
    ? `<nav aria-label="Year" style="margin:0 0 16px"><ul class="seg">${parts.years.map((y) => `<li><a href="${MONEY}?year=${y}"${y === year ? ' aria-current="page"' : ''}>${y}</a></li>`).join('')}</ul></nav>`
    : '';
  const moved = b.transfers.length
    ? `<h3>Moved in or out of operating</h3><p>The report lists these with income. They aren't counted above.</p><ul>${b.transfers.map((r) => `<li>${e(r.line.name)}: ${e(dollars(Math.abs(r.spent)))}${r.spent ? (r.spent < 0 ? ' out' : ' in') : ''}</li>`).join('')}</ul>`
    : '';
  const inner = `<div class="titlebar"><h1>${year} budget</h1><div class="actions"><a class="btn outline" href="${MONEY}/budget.csv?year=${year}">Download as a spreadsheet</a></div></div>
${pick}${fromReport(parts.report, parts.late)}
${sums.length ? `<p class="callout">Some lines may not have been read: what's here doesn't add up to the report's own totals for ${e(listWords(sums))}. Check them against the original.</p>` : ''}
<ul class="figures">${tiles}</ul>
${cards ? `<div class="boardcols">${cards}</div>` : ''}
<section aria-labelledby="h-spend"><h2 id="h-spend">Spending</h2>${budgetTable(b.spending, b, true)}
<p class="meta">Each bar is the share of the year's budget that's used. ${b.over ? '' : 'The thin line across it is where the budget says it should be by now. "May end at" is what was spent so far plus what the budget has for the months left. A bill that comes once and is paid gets nothing added. '}Contracts under a line are the ones that name it on the <a href="/desk/board/contracts">Contracts page</a>.</p></section>
<section aria-labelledby="h-income"><h2 id="h-income">Income</h2>${budgetTable(b.income, b, false)}${moved}</section>
<p><a href="/desk/board/reports/money">Balances and spending month by month</a></p>`;
  return moneyShell(pack, ctx, 'budget', `${year} budget`, inner);
}

// Where the money is kept.

/** An account in the latest report, with what someone wrote down about it. */
export interface AccountView {
  line: BalanceLine;
  code: string;
  known: Account | undefined;
  /** Written down, or read from a CD's name in the report. */
  matures: string | null;
}

export const accountCode = (l: { code: string; name: string }) => l.code || l.name;
export const accountHref = (code: string) => `${ACCOUNTS}/${encodeURIComponent(code)}`;

export function accountViews(balance: BalanceLine[], known: Account[]): AccountView[] {
  return balance.filter(isCash).map((line) => {
    const code = accountCode(line);
    const own = known.find((k) => k.code.toLowerCase() === code.toLowerCase());
    return { line, code, known: own, matures: own?.matures_on || maturityOf(line.name) };
  });
}

interface BankSum {
  bank: string | null;
  /** What's deposited there. */
  cents: number;
  /** What the bank doesn't spread to others, or nobody knows whether it does. */
  here: number;
  /** Accounts nobody has answered that for. */
  asked: string[];
}

export function bankSums(views: AccountView[]): BankSum[] {
  const banks = new Map<string, BankSum>();
  for (const v of views) {
    const bank = v.known?.bank || null;
    const key = (bank || '').toLowerCase();
    const sum = banks.get(key) || { bank, cents: 0, here: 0, asked: [] };
    // An overdrawn account doesn't make the others any safer.
    const deposit = Math.max(0, v.line.cents);
    sum.cents += deposit;
    if (v.known?.spread !== 'yes') sum.here += deposit;
    if (deposit && !v.known?.spread) sum.asked.push(v.line.name);
    banks.set(key, sum);
  }
  return [...banks.values()].sort((a, b) => Number(a.bank === null) - Number(b.bank === null) || b.cents - a.cents);
}

function dueCell(v: AccountView, today: string): string {
  if (!v.matures) return /\bcds?\b|certificate/i.test(v.line.name) ? unknown : '';
  const left = daysBetween(today, v.matures);
  const note = left < 0 ? 'That day has passed. Find out what happened to it' : left <= 60 ? `In ${saidOf(left, 'day', 'days')}` : '';
  return `${e(dayLabel(v.matures))}${under(note)}`;
}

const INSURANCE_SOURCE = 'https://www.fdic.gov/resources/deposit-insurance/brochures/insured-deposits';

export function accountsPage(pack: Pack, ctx: BoardContext, report: FinancialReport | undefined, views: AccountView[], late: string[]): string {
  if (!report) return moneyShell(pack, ctx, 'accounts', 'Accounts', "<h1>Accounts</h1><p>Add the manager's financial report to see each account and what's in it.</p>");
  const total = (pick: (v: AccountView) => boolean) => views.filter(pick).reduce((s, v) => s + v.line.cents, 0);
  const rows = views.map((v) => {
    const rate = v.known?.rate_bp ?? null;
    const spread = v.known?.spread;
    return `<tr><th scope="row" class="text"><a href="${e(accountHref(v.code))}">${e(v.line.name)}</a>${under(`${isReserve(v.line) ? 'Reserves' : 'Operating'}${v.line.code ? `, account ${v.line.code}` : ''}`)}</th>${amount(v.line.cents)}<td class="text">${v.known?.bank ? e(v.known.bank) : unknown}</td><td class="amount">${rate === null ? unknown : `${e(percentText(rate))}${under(`${dollars(Math.round((v.line.cents * rate) / 10_000))} a year`)}`}</td><td class="text">${dueCell(v, ctx.today)}</td><td>${spread ? (spread === 'yes' ? 'Yes' : 'No') : unknown}</td></tr>`;
  }).join('');
  const banks = bankSums(views).map((b) => {
    const over = b.here - INSURED_LIMIT;
    const say = b.bank === null
      ? 'Write down the bank for each of these to see if they share a limit.'
      : over <= 0
        ? `Within the ${dollars(INSURED_LIMIT)} limit${b.here < b.cents ? ', counting only what is not spread among other banks' : ''}.`
        : `${dollars(over)} is above the ${dollars(INSURED_LIMIT)} limit.${b.asked.length ? ` It may still be insured: whether the bank spreads it isn't known for ${listWords(b.asked)}.` : ''}`;
    return `<li><h3>${b.bank === null ? 'Bank not written down' : e(b.bank)}</h3><strong class="big">${e(dollars(b.cents))}</strong><p${over > 0 && b.bank !== null ? ' class="over"' : ''}>${e(say)}</p></li>`;
  }).join('');
  const inner = `<h1>Accounts</h1>${fromReport(report, late)}
<ul class="figures">${tile('Operating', e(dollars(total((v) => !isReserve(v.line)))))}${tile('Reserves', e(dollars(total((v) => isReserve(v.line)))))}</ul>
<section aria-labelledby="h-each"><h2 id="h-each">Each account</h2>
<div class="table-wrap"><table><caption class="sr">Bank accounts</caption><thead><tr><th scope="col">Account</th><th scope="col" class="amount">Balance</th><th scope="col">Bank</th><th scope="col" class="amount">Interest</th><th scope="col">Comes due</th><th scope="col">Spread among banks</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="meta">Names and balances come from the report. Open an account to write down its bank, its rate and when it comes due.</p></section>
<section aria-labelledby="h-banks"><h2 id="h-banks">At each bank</h2><p>Deposit insurance covers ${dollars(INSURED_LIMIT)} for one association at one bank, all of its accounts there together (<a href="${INSURANCE_SOURCE}" rel="noreferrer">FDIC</a>). Some banks spread larger balances among others, so that all of it is insured.</p><ul class="cards">${banks}</ul></section>`;
  return moneyShell(pack, ctx, 'accounts', 'Accounts', inner);
}

export function accountPage(pack: Pack, ctx: BoardContext, code: string, view: AccountView | undefined, known: Account | null, values: MoneyValues, changes: ChangeRow[], options: EditOptions = {}): string {
  const name = view?.line.name || code;
  const here = accountHref(code);
  const { problems = [], saved, wholeHistory } = options;
  const facts = [
    fact('Balance', view ? e(dollars(view.line.cents)) : `${unknown}${under("The latest report doesn't have this account")}`),
    fact('Bank', known?.bank ? e(known.bank) : unknown),
    fact('Interest rate', known?.rate_bp === null || known?.rate_bp === undefined ? unknown : e(percentText(known.rate_bp))),
    fact('Comes due', view ? dueCell(view, ctx.today) : known?.matures_on ? e(dayLabel(known.matures_on)) : ''),
    fact('Spread among banks', known?.spread ? e(MONEY_FIELDS.account.find((f) => f.key === 'spread')!.choices![known.spread]) : unknown),
    filesFact(pack, options.files, here, ctx.canAct),
    papers(ctx, { links: known?.links ?? null, note: known?.note ?? null }),
  ].join('');
  const edit = ctx.canAct ? `<details${problems.length ? ' open' : ''}><summary>${known ? 'Change what we know' : 'Write down what we know'}</summary>${problemsBox(problems)}${moneyForm(ctx, 'account', values, here, 'Save', known?.revision ?? 0)}</details>` : '';
  const inner = `<p class="label"><a href="${ACCOUNTS}">Accounts</a></p><h1>${e(name)}</h1>${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
<section class="card"><dl class="facts">${facts}</dl></section>${edit}
${recordEnd(pack, ctx, 'account', here, null, changes, wholeHistory)}`;
  return moneyShell(pack, ctx, 'accounts', name, inner);
}
