// The Money pages about dues: what each home would pay for a year's budget and why, the rules behind
// it, the form for its costs, and the page owners get. dues.ts has the arithmetic. Pages run no
// script, and trying other numbers saves nothing. See docs/dues.md.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { dayLabel, dollars, listWords, money, monthLabel } from './findings.ts';
import { problemsBox, type BoardContext } from './pages-board.ts';
import type { ChangeRow } from './board.ts';
import type { FinancialReport } from './reports.ts';
import type { LineContract } from './budget.ts';
import { toCsv } from './csv.ts';
import { EACH_TIME, forEach, type Check } from './dues-checks.ts';
import { adds, splitCost, TIMES, weigh, type Dues, type GroupDues, type GroupRule, type Rules } from './dues.ts';
import { byHome, EVERY, moneyValues, partText, percentText, plainAmount, SPLIT, type Every, type Group, type Homes, type Line, type MoneyChoices, type MoneyValues, type Plan, type Share, type Split } from './money-records.ts';
import { archivedList, contractWords, DUES, fact, moneyForm, moneyShell, newMoneyPage, recordEnd, saidOf, under, unknown, type EditOptions } from './pages-money.ts';
import { fundHref } from './pages-reserves.ts';

export const RULES = `${DUES}/rules`;
export const homesHref = (id: number) => `${RULES}/homes/${id}`;
export const groupHref = (id: number) => `${RULES}/groups/${id}`;
export const planHref = (id: number) => `${DUES}/${id}`;
export const costsHref = (id: number) => `${planHref(id)}/costs`;
export const lineHref = (l: { plan_id: number; id: number }) => `${costsHref(l.plan_id)}/${l.id}`;

export const DUES_STYLE = `
.titlebar+.problems{margin-top:16px}
.rates strong.big{font-family:var(--display);font-size:32px;color:var(--brand)}
.rates h3{margin:0;font-family:var(--body);font-size:16px;color:var(--ink)}
.rates p{margin:2px 0 0;color:var(--muted)}
@media (max-width:560px){.cards.rates{gap:8px}.rates li{display:grid;grid-template-columns:1fr auto;align-items:baseline;gap:0 12px;padding:10px 16px 12px}.rates strong.big{font-size:24px;grid-column:2;grid-row:1}.rates p{grid-column:1/-1;margin:0}}
.checks{list-style:none;margin:0 0 8px;padding:0}
.checks li{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)}
.checks svg{flex:none;width:24px;height:24px;margin-top:1px}
.checks p{margin:0}
.checks a,.after a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
.dues-group{border-bottom:1px solid var(--line);padding:6px 0}
.dues-group>summary{min-height:56px;color:var(--ink);font-weight:400}
.dues-group>summary>span{flex:1 1 auto;min-width:0}
.dues-group>summary>span+span{flex:none;text-align:right}
.dues-group strong{display:block;font-size:18px}
.dues-group>summary>span:not(.sum)>strong{font-family:var(--display);color:var(--brand)}
.dues-group small{display:block;color:var(--muted);font-size:15px}
.board-main .dues-group th,.board-main .who th{white-space:normal;font-weight:400}
.board-main .dues-group th a{font-weight:700}
.board-main .who th strong{display:block}
.board-main .who td.part strong{color:var(--accent)}
.board-main .none{color:var(--muted)}
.sumline{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 16px}
.sumline h2{margin-bottom:0}.sumline p{margin:0;font-weight:700;font-size:18px}
.shares{list-style:none;margin:0;padding:0}
.shares li{display:flex;flex-wrap:wrap;align-items:center;gap:0 24px;padding:6px 0;border-top:1px solid var(--line)}
.shares li>.radio{flex:1 1 200px}
.shares li>div{flex:2 1 320px;display:flex;flex-wrap:wrap;align-items:center;gap:0 24px}
form.stack .shares .part{display:flex;align-items:center;gap:8px;margin:0;font-weight:400}
.shares .part input{width:92px}
.shares li:not(:has(input[name^=pays]:checked))>div{display:none}
form.stack .radio.tall{align-items:flex-start;padding:8px 0}.radio.tall input{margin-top:2px}.radio.tall small{display:block;color:var(--muted);font-size:15px}
.note-box{background:var(--tint);border-radius:6px;padding:14px 18px;margin:0 0 20px}.note-box p{margin:0}.note-box p+p{margin-top:8px}
form.costs .sumline{margin-top:28px;padding-bottom:10px}
.cost{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2.6fr) minmax(0,3fr) minmax(0,1.5fr);gap:6px 18px;align-items:center;padding:12px 0;border-top:1px solid var(--line)}
.cost>div:first-child a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
.cost small{display:block;color:var(--muted);font-size:15px}.cost small.over{color:var(--accent)}
.cost label{display:block;font-size:14px;font-weight:700;margin-bottom:4px}
.cost input{text-align:right}
@media (max-width:760px){.cost{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}.cost>div:nth-child(-n+2){grid-column:1/-1}}
@media (max-width:560px){.board-main .facts{grid-template-columns:1fr;gap:0}.board-main .facts dd{margin-bottom:12px}}
.savebar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;margin-top:24px;padding:16px 20px;background:var(--tint);border-radius:6px}
.savebar p{margin:0;flex:1 1 320px}
.owners{max-width:780px;background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:28px 32px}
.owners .label{margin:0}.owners h1{margin:4px 0 16px}.owners h2{font-size:22px;margin-top:26px}
.owners table th[scope=row]{white-space:normal;font-weight:400}.owners table tfoot :is(th[scope=row],td){font-weight:700;border-bottom:0}
.owners ul{margin:0;padding-left:20px}.owners li{margin:0 0 6px}
@media (max-width:560px){.owners{padding:18px 16px}}
@media print{header.site,footer.site,.footer-sky,.skip,.demobar,.proto,.subnav,.noprint{display:none!important}body{background:#fff;font-size:11pt}main,main .wrap{padding:0!important}.owners{border:0;padding:0;background:none;max-width:none}.owners h2{margin-top:18px}.owners :is(th,td){padding-top:5px;padding-bottom:5px}.owners tr,.owners li{break-inside:avoid}}
`;

const page = (pack: Pack, ctx: BoardContext, title: string, inner: string) => moneyShell(pack, ctx, 'dues', title, inner, DUES_STYLE);
const up = (href: string, name: string) => `<p class="label"><a href="${e(href)}">${e(name)}</a></p>`;
export const planTitle = (p: Pick<Plan, 'year' | 'name'>) => `${p.year} dues${p.name ? `: ${p.name}` : ''}`;
const homesIn = (rules: Rules, pick: (h: Rules['homes'][number]) => unknown = () => true) => rules.homes.filter(pick).reduce((s, h) => s + h.homes, 0);

/** "+$1,200", "-$300" or "Same". */
function by(now: number, was: number): string {
  const off = Math.round((now - was) / 100);
  return off ? `${off > 0 ? '+' : '-'}${dollars(Math.abs(off) * 100)}` : 'Same';
}

/** "Up $10.00 from $200.00 (5.0%)". */
export function changeWords(now: number, was: number | null, before: number): string {
  if (was === null) return '';
  if (now === was) return `The same as ${before}`;
  const off = Math.abs(now - was);
  return `${now > was ? 'Up' : 'Down'} ${money(off)} from ${money(was)}${was ? ` (${((off / was) * 100).toFixed(1)}%)` : ''}`;
}

const SPLIT_SHORT: Record<Split, string> = { each: 'equal shares', feet: 'by square feet', share: 'by share of ownership' };

/** Who pays for a group, in a sentence or two: "All 13 homes, equal shares. House pays 60% of a share." */
export function whoWords(g: GroupRule, rules: Rules): string {
  const paying = rules.homes.filter((h) => g.shares[h.id]);
  if (!paying.length) return 'Nobody pays for it.';
  const less = paying.filter((h) => g.shares[h.id].pays < 10_000);
  const count = homesIn(rules, (h) => g.shares[h.id]);
  const who = paying.length === rules.homes.length ? `All ${count} homes` : `${listWords(paying.map((h) => h.name))}, ${saidOf(count, 'home', 'homes')}`;
  return `${who}, ${SPLIT_SHORT[g.split]}.${less.map((h) => ` ${h.name} pays ${percentText(g.shares[h.id].pays)} of a share.`).join('')}`;
}

/** What a group's rule does with a year's costs, so the person changing it can see what it means. */
function effectWords(g: GroupRule, rules: Rules, cents: number, plan: Plan): string {
  const { each, left } = splitCost(g, rules.homes, cents);
  if (!cents || left >= 1) return '';
  const less = rules.homes.filter((h) => g.shares[h.id] && g.shares[h.id].pays < 10_000);
  const covers = rules.homes.filter((h) => g.shares[h.id]?.covers);
  const paid = forEach(rules, each.map((c) => Math.round(c / TIMES[plan.every])));
  const gap = less.length ? cents - splitCost({ ...g, shares: Object.fromEntries(Object.entries(g.shares).map(([id, s]) => [id, { pays: s.pays }])) }, rules.homes, cents).each.reduce((s, c, i) => s + c * rules.homes[i].homes, 0) : 0;
  return `<p>In the ${e(planTitle(plan))} plan this group costs ${e(dollars(cents))} for the year. That comes to ${e(paid)} ${EACH_TIME[plan.every]}.</p>${gap >= 1 ? `<p>${e(listWords(less.map((h) => h.name)))} ${less.length === 1 ? 'pays' : 'pay'} less than a full share, which leaves ${e(dollars(gap))} a year. ${e(listWords(covers.map((h) => h.name)))} ${covers.length === 1 ? 'covers' : 'cover'} it.</p>` : ''}`;
}

const OK_MARK = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="var(--brand)"/><path d="M7 12.5l3.3 3.3L17 9" fill="none" stroke="var(--on-brand)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const LOOK_MARK = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="var(--accent)"/><path d="M12 6.5v7M12 17v.2" fill="none" stroke="var(--raised)" stroke-width="2.6" stroke-linecap="round"/></svg>';

function checkItem(c: Check, plan: Plan, canChange: boolean): string {
  const link = (href: string, words: string) => ` <a href="${e(href)}">${words}</a>`;
  let go = '';
  if (c.to === 'rules') go = link(RULES, 'See who pays what');
  else if (c.to === 'costs') go = canChange ? link(costsHref(plan.id), 'Change the costs') : '';
  else if (typeof c.to === 'object' && 'fund' in c.to) go = link(`${fundHref(c.to.fund)}?yearly=${c.to.yearly / 100}&from=${c.to.from}`, 'Open the forecast');
  else if (typeof c.to === 'object') go = canChange ? link(`${costsHref(plan.id)}/new?add=${encodeURIComponent(c.to.add)}`, 'Add a line') : '';
  return `<li>${c.ok ? OK_MARK : LOOK_MARK}<p><span class="sr">${c.ok ? 'Fine: ' : 'Needs a look: '}</span><strong>${e(c.title)}</strong> ${e(c.text)}${go}</p></li>`;
}

/** What the years ahead were worked out with. */
export interface Rises {
  /** For every line with no percent of its own. */
  all: number | null;
  /** Lines with their own, and the percent being tried. */
  own: Array<{ line: Line; bp: number }>;
  changed: boolean;
  problems: string[];
}

export interface PlanPage {
  plan: Plan;
  /** What its dues were worked out from, for the vote (workedFrom in dues-records.ts). */
  from: string;
  rules: Rules;
  dues: Dues;
  before: Array<number | null>;
  checks: Check[];
  rises: Rises;
  /** Dues for the plan's year and each one after it. */
  years: number[][];
  /** By line id. */
  contracts: Map<number, LineContract[]>;
  /** Every plan on the list, the latest year first. */
  plans: Plan[];
  archivedLines: Line[];
  changes: ChangeRow[];
}

function planPicker(plans: Plan[], here: number | null): string {
  if (plans.length < 2 && here !== null) return '';
  return `<nav aria-label="Dues by year" class="noprint" style="margin:0 0 16px"><ul class="chips">${plans.map((p) => `<li><a class="chip" href="${planHref(p.id)}"${p.id === here ? ' aria-current="page"' : ''}>${e(p.name ? `${p.year}: ${p.name}` : String(p.year))}</a></li>`).join('')}</ul></nav>`;
}

function groupBlock(g: GroupDues, p: PlanPage, open: boolean): string {
  const { plan, rules } = p;
  const lines = g.lines.map((l) => {
    const notes = [
      l.flow === 'income' ? under('Comes in, so it lowers the dues') : '',
      ...(p.contracts.get(l.id) || []).map(contractWords),
    ].join('');
    const show = (cents: number | null) => (cents === null ? unknown : e(`${l.flow === 'income' && cents ? '-' : ''}${dollars(cents)}`));
    return `<tr><th scope="row"><a href="${lineHref(l)}">${e(l.name)}</a>${notes}</th><td class="amount">${show(l.was_cents)}</td><td class="amount"><strong>${show(l.cents)}</strong></td><td class="amount">${l.was_cents === null || l.cents === null ? '' : e(by(weigh(l, l.cents), weigh(l, l.was_cents)))}</td></tr>`;
  }).join('');
  const table = lines
    ? `<div class="table-wrap"><table><caption class="sr">${e(g.group ? g.group.name : 'Nobody yet')}</caption><thead><tr><th scope="col">Cost</th><th scope="col" class="amount">${plan.year - 1} budget</th><th scope="col" class="amount">${plan.year}</th><th scope="col" class="amount">Change</th></tr></thead><tbody>${lines}</tbody></table></div>`
    : '<p>No costs are in this group.</p>';
  const known = g.lines.some((l) => l.was_cents !== null);
  return `<details class="dues-group"${open ? ' open' : ''}><summary><span><strong>${e(g.group ? g.group.name : 'Nobody pays for these yet')}</strong><small>${e(g.group ? whoWords(g.group, rules) : 'Choose who pays under "Change the costs".')}</small></span><span class="sum"><strong>${e(dollars(g.cents))}</strong>${known ? `<small>${e(by(g.cents, g.was))} from ${plan.year - 1}</small>` : ''}</span></summary>${table}</details>`;
}

const THOUSAND = 1_000_00;

function thousandTable({ plan, rules, dues }: PlanPage): string {
  const rows = dues.groups.filter((g) => g.group).map(({ group }) => {
    const more = adds(group!, rules.homes, THOUSAND, plan.every);
    return `<tr><th scope="row">${e(group!.name)}</th>${more.map((c) => `<td class="amount${c ? '' : ' none'}">${c ? e(money(c)) : 'Nothing'}</td>`).join('')}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="who"><caption class="sr">What another $1,000 a year would add to each home's dues</caption><thead><tr><th scope="col">If the cost is for</th>${rules.homes.map((h) => `<th scope="col" class="amount">${e(h.name)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

export const riseBox = (l: Line) => `up-${l.id}`;

function yearsAheadPart(p: PlanPage): string {
  const { plan, rules, rises, years } = p;
  const box = (id: string, label: string, bp: number | null) => `<div><label for="${id}">${e(label)}</label><input id="${id}" name="${id}" type="text" inputmode="decimal" maxlength="8" value="${bp === null ? '' : e(percentText(bp))}"></div>`;
  const all = rises.own.length ? 'Everything else goes up each year by' : 'Costs go up each year by';
  return `<section class="card" aria-labelledby="h-ahead"><h2 id="h-ahead">The next five years</h2>${problemsBox(rises.problems)}
<form method="get" action="${planHref(plan.id)}#h-ahead" class="stack"><div class="two">${rises.own.map(({ line, bp }) => box(riseBox(line), `${line.name} goes up each year by`, bp)).join('')}${box('up', all, rises.all)}</div>
<div class="actions" style="margin:0"><button class="btn outline" type="submit">Try these</button>${rises.changed ? `<a class="btn outline" href="${planHref(plan.id)}#h-ahead">Back to the saved numbers</a>` : ''}</div></form>
<div class="table-wrap"><table class="who"><caption class="sr">Dues ${EACH_TIME[plan.every]}, year by year</caption><thead><tr><th scope="col">Dues ${EACH_TIME[plan.every]}</th>${years.map((_, y) => `<th scope="col" class="amount">${plan.year + y}</th>`).join('')}</tr></thead><tbody>${rules.homes.map((h, i) => `<tr><th scope="row">${e(h.name)}</th>${years.map((each) => `<td class="amount">${e(money(each[i]))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p class="meta">${rises.all === null ? 'Nobody has written down how fast costs go up, so they stay the same here. ' : ''}Nothing you try here is saved.</p></section>`;
}

/** What the vote's form was drawn from. A draft's dues also move with its costs and the rules, so they count too (workedFrom in dues-records.ts). */
export const voteSeen = (plan: Plan, from: string) => (plan.adopted_on ? String(plan.revision) : `${plan.revision}/${from}`);

function votePart(plan: Plan, from: string, ctx: BoardContext): string {
  if (!ctx.canAct || plan.archived) return '';
  const here = planHref(plan.id);
  const seen = `<input type="hidden" name="form-seen" value="${e(voteSeen(plan, from))}">`;
  if (plan.adopted_on) {
    return `<section aria-labelledby="h-vote"><h2 id="h-vote">The board's vote</h2><p>The board adopted this on ${e(dayLabel(plan.adopted_on))}. Its costs and its rules stay as they were that day.</p><form method="post" action="${here}"><input type="hidden" name="form-action" value="reopen">${seen}<button class="btn outline" type="submit">Make it a draft again</button></form></section>`;
  }
  return `<section aria-labelledby="h-vote"><h2 id="h-vote">The board's vote</h2><p>The board adopts a budget at a meeting. Write it down here after the vote. The numbers can't change after that, unless you make it a draft again.</p><form method="post" action="${here}" class="stack"><input type="hidden" name="form-action" value="adopt">${seen}<div><label for="adopted-on">The day of the vote</label><input id="adopted-on" name="adopted_on" type="date" max="${ctx.today}" required></div><div><button class="btn outline" type="submit">The board adopted it</button></div></form></section>`;
}

export const planChoices = (rules: Rules): MoneyChoices => ({ before_dues: Object.fromEntries(rules.homes.map((h) => [String(h.id), h.name])) });

export function planPage(pack: Pack, ctx: BoardContext, p: PlanPage, options: EditOptions = {}): string {
  const { plan, rules, dues, before } = p;
  const { problems = [], values, saved, wholeHistory } = options;
  const here = planHref(plan.id);
  const canChange = ctx.canAct && !plan.adopted_on && !plan.archived;
  const cards = rules.homes.map((h, i) => `<li><h3>${e(h.name)}</h3><strong class="big">${e(money(dues.each[i]))}</strong><p>${saidOf(h.homes, 'home', 'homes')}${before[i] === null ? '' : `. ${e(changeWords(dues.each[i], before[i], plan.year - 1))}`}</p></li>`).join('');
  const was = dues.groups.reduce((s, g) => s + g.was, 0);
  const known = dues.groups.some((g) => g.lines.some((l) => l.was_cents !== null));
  const badge = plan.adopted_on ? '<span class="badge done">Adopted</span>' : '<span class="badge waiting">Draft</span>';
  const buttons = `${canChange ? `<a class="btn" href="${costsHref(plan.id)}">Change the costs</a>` : ''}<a class="btn outline" href="${here}/owners">Page for owners</a>`;
  // The groups that cost the most come first, after what nobody pays.
  const groups = [...dues.groups].sort((a, b) => Number(a.group !== null) - Number(b.group !== null) || b.cents - a.cents);
  // What's wrong with the settings goes beside them. Anything else, such as a vote that came too late, goes on top.
  const beside = canChange && values !== undefined;
  const settings = canChange ? `<details${beside && problems.length ? ' open' : ''}><summary>Change how it's set up</summary>${beside ? problemsBox(problems) : ''}${moneyForm(ctx, 'plan', values || moneyValues('plan', plan), here, 'Save changes', plan.revision, planChoices(rules))}</details>` : '';
  const inner = `<div class="titlebar"><div><h1 style="margin-bottom:4px">${e(planTitle(plan))}</h1><p class="meta" style="margin:0">${badge} Billed ${EVERY[plan.every].toLowerCase()}. Only people who can open the Money pages see this.</p></div><div class="actions">${buttons}</div></div>
${planPicker(p.plans, plan.id)}${plan.archived ? '<p class="callout">This plan is archived.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}${beside ? '' : problemsBox(problems)}
<section aria-labelledby="h-each"><h2 id="h-each">What each home ${plan.adopted_on ? 'pays' : 'would pay'} ${EACH_TIME[plan.every]}</h2><ul class="cards rates">${cards}</ul><p class="after"><a href="${RULES}">See who pays what, and why</a></p></section>
<section aria-labelledby="h-checks"><h2 id="h-checks">Checks</h2><ul class="checks">${p.checks.map((c) => checkItem(c, plan, canChange)).join('')}</ul></section>
<section aria-labelledby="h-goes"><div class="sumline"><h2 id="h-goes">Where the money goes</h2><p>${e(dollars(dues.needed))} in all${known ? `, ${e(by(dues.needed, was))} from ${plan.year - 1}` : ''}</p></div>${groups.map((g, i) => groupBlock(g, p, i === 0)).join('')}
<p class="after"><a href="${here}.csv">Download as a spreadsheet</a></p></section>
<section aria-labelledby="h-more"><h2 id="h-more">What another $1,000 a year would add</h2><p>To each home, ${EACH_TIME[plan.every]}. It helps when the board weighs one cost against another.</p>${thousandTable(p)}</section>
${yearsAheadPart(p)}
${plan.note ? `<section class="card" aria-labelledby="h-note"><h2 id="h-note">Notes</h2><p style="white-space:pre-line;margin:0">${e(plan.note)}</p></section>` : ''}
${votePart(plan, p.from, ctx)}
<section aria-labelledby="h-set"><h2 id="h-set">This plan</h2>${settings}
${ctx.canAct ? `<p class="after"><a href="${DUES}/new?from=${plan.id}">Start another one from this</a></p>` : ''}
${archivedList(p.archivedLines.map((l) => ({ name: l.name, href: lineHref(l) })))}</section>
${recordEnd(pack, ctx, 'plan', here, plan.archived, p.changes, wholeHistory)}`;
  return page(pack, ctx, planTitle(plan), inner);
}

/** The first visit: what to write down before there can be dues, with what's done already. */
export function duesStart(pack: Pack, ctx: BoardContext, rules: Rules, archived: Plan[]): string {
  const steps: Array<[done: boolean, title: string, text: string, href: string, button: string]> = [
    [rules.homes.length > 0, 'Your kinds of homes', 'Homes that all pay the same dues are one kind. Some communities have one kind, and some have ten.', `${RULES}/homes/new`, 'Add a kind of home'],
    [rules.groups.length > 0, 'Who shares which costs', 'A group is a set of costs that the same homes pay in the same way, such as costs for everyone. The declaration says who pays.', `${RULES}/groups/new`, 'Add a group'],
    [false, 'A year to plan', 'Start from the budget in the manager\'s latest report, or from nothing.', `${DUES}/new`, 'Start a plan'],
  ];
  const next = steps.findIndex(([done]) => !done);
  const list = steps.map(([done, title, text, href, button], i) => `<li><h3>${i + 1}. ${e(title)}</h3>${done ? '<p><span class="badge done">Done</span></p>' : ''}<p>${e(text)}</p>${ctx.canAct && i <= next ? `<p><a class="btn${i === next ? '' : ' outline'}" href="${href}">${done && i < 2 ? 'Add another' : e(button)}</a></p>` : ''}</li>`).join('');
  return page(pack, ctx, 'Dues', `<h1>Dues</h1><p>Plan next year's budget and see what each home would pay. The rules are your community's own, so there are three things to write down first.</p><ul class="cards">${list}</ul>${rules.homes.length || rules.groups.length ? `<p class="after"><a href="${RULES}">See who pays what</a></p>` : ''}${archivedList(archived.map((p) => ({ name: planTitle(p), href: planHref(p.id) })))}`);
}

export interface StartForm {
  year: string;
  from: string;
}

/** What a new plan can start from: the address's word for it, and what it is. */
export type StartChoices = Array<[value: string, label: string, about: string]>;

export function startPage(pack: Pack, ctx: BoardContext, form: StartForm, choices: StartChoices, problems: string[] = []): string {
  return page(pack, ctx, 'Start a plan', `${up(DUES, 'Dues')}<h1>Start a plan</h1>${problemsBox(problems)}
<form method="post" action="${DUES}/new" class="stack"><div><label for="year">Which year is it for?</label><input id="year" name="year" type="text" inputmode="numeric" maxlength="4" required value="${e(form.year)}"></div>
<fieldset><legend>What does it start from?</legend>${choices.map(([value, label, about]) => `<label class="radio tall"><input type="radio" name="from" value="${e(value)}" required${value === form.from ? ' checked' : ''}><span><strong>${e(label)}</strong><small>${e(about)}</small></span></label>`).join('')}</fieldset>
<div><button class="btn" type="submit">Start the plan</button></div></form>`);
}

// Who pays what.

const sizeWords = (h: { feet: number | null; part: number | null }) => [h.feet === null ? '' : `${h.feet.toLocaleString('en-US')} square feet each`, h.part === null ? '' : `${partText(h.part)} of ownership each`].filter(Boolean).join(', ');

export function rulesPage(pack: Pack, ctx: BoardContext, rules: Rules, archived: { homes: Homes[]; groups: Group[] }): string {
  const add = (href: string, words: string) => (ctx.canAct ? `<div class="actions"><a class="btn outline" href="${href}">${words}</a></div>` : '');
  const homes = rules.homes.length
    ? `<ul class="cards rates">${rules.homes.map((h) => `<li><h3><a href="${homesHref(h.id)}">${e(h.name)}</a></h3><strong class="big">${h.homes}</strong><p>${h.homes === 1 ? 'home' : 'homes'}${sizeWords(h) ? `, ${e(sizeWords(h))}` : ''}</p></li>`).join('')}</ul><p class="meta">${saidOf(homesIn(rules), 'home', 'homes')} in all.</p>`
    : '<p>No kind of home is written down yet. Homes that all pay the same dues are one kind.</p>';
  const cell = (s: Share | undefined, differs: boolean) => (!s ? '<td class="amount none">Doesn\'t pay</td>' : `<td class="amount${s.pays < 10_000 ? ' part' : ''}">${s.pays < 10_000 ? `<strong>${percentText(s.pays)} of a share</strong>` : 'Full share'}${differs && s.covers ? under('and the difference') : ''}</td>`);
  const rows = rules.groups.map((g) => {
    const differs = Object.values(g.shares).some((s) => s.pays < 10_000);
    return `<tr><th scope="row"><a href="${groupHref(g.id)}">${e(g.name)}</a>${under(SPLIT[g.split])}${g.source ? under(g.source) : ''}</th>${rules.homes.map((h) => cell(g.shares[h.id], differs)).join('')}</tr>`;
  }).join('');
  const table = rules.groups.length
    ? `<div class="table-wrap"><table class="who"><caption class="sr">Who pays for each group of costs</caption><thead><tr><th scope="col">Group of costs</th>${rules.homes.map((h) => `<th scope="col" class="amount">${e(h.name)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div><p class="meta">"And the difference" means those homes cover what the others don't pay.</p>`
    : '<p>No group is written down yet. A group is a set of costs that the same homes pay in the same way, such as costs for everyone.</p>';
  const old = archivedList([...archived.homes.map((h) => ({ name: h.name, href: homesHref(h.id) })), ...archived.groups.map((g) => ({ name: g.name, href: groupHref(g.id) }))]);
  return page(pack, ctx, 'Who pays what', `${up(DUES, 'Dues')}<h1>Who pays what</h1><p>These are your community's own rules, from its declaration. Every draft uses them, so a change here changes the drafts. A plan the board adopted keeps the rules it had.</p>
<section aria-labelledby="h-homes"><div class="titlebar"><h2 id="h-homes">Kinds of homes</h2>${add(`${RULES}/homes/new`, 'Add a kind of home')}</div>${homes}</section>
<section aria-labelledby="h-groups"><div class="titlebar"><h2 id="h-groups">Who shares each cost</h2>${rules.homes.length ? add(`${RULES}/groups/new`, 'Add a group') : ''}</div>${table}</section>${old}`);
}

export const newHomesPage = (pack: Pack, ctx: BoardContext, values: MoneyValues, problems: string[] = []) =>
  newMoneyPage(pack, ctx, 'dues', 'Add a kind of home', { href: RULES, name: 'Who pays what' }, 'homes', values, `${RULES}/homes/new`, problems, undefined, DUES_STYLE);

export function homesPage(pack: Pack, ctx: BoardContext, h: Homes, changes: ChangeRow[], options: EditOptions = {}): string {
  const { problems = [], values, saved, wholeHistory } = options;
  const here = homesHref(h.id);
  const facts = [
    fact('How many there are', String(h.homes)),
    fact('Square feet of one', h.feet === null ? unknown : h.feet.toLocaleString('en-US')),
    fact("One home's share of ownership", h.part === null ? unknown : e(partText(h.part))),
    fact('Notes', e(h.note || '')),
  ].join('');
  const edit = ctx.canAct ? `<details${problems.length ? ' open' : ''}><summary>Change this kind of home</summary>${problemsBox(problems)}${moneyForm(ctx, 'homes', values || moneyValues('homes', h), here, 'Save changes', h.revision)}</details>` : '';
  return page(pack, ctx, h.name, `${up(RULES, 'Who pays what')}<h1>${e(h.name)}</h1>${h.archived ? '<p class="callout">This kind of home is archived, so no draft counts it.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
<section class="card"><dl class="facts">${facts}</dl></section>${edit}${recordEnd(pack, ctx, 'homes', here, h.archived, changes, wholeHistory)}`);
}

export const groupChoices = (rules: Rules): MoneyChoices => ({ shares: Object.fromEntries(rules.homes.map((h) => [String(h.id), h.name])) });

export const newGroupPage = (pack: Pack, ctx: BoardContext, rules: Rules, values: MoneyValues, problems: string[] = []) =>
  newMoneyPage(pack, ctx, 'dues', 'Add a group', { href: RULES, name: 'Who pays what' }, 'group', values, `${RULES}/groups/new`, problems, groupChoices(rules), DUES_STYLE);

/** `latest` is the newest plan and what this group costs in it, to show what the rule does. */
export function groupPage(pack: Pack, ctx: BoardContext, g: Group, rules: Rules, latest: { plan: Plan; cents: number } | null, changes: ChangeRow[], options: EditOptions = {}): string {
  const { problems = [], values, saved, wholeHistory } = options;
  const here = groupHref(g.id);
  const rule: GroupRule = { id: g.id, name: g.name, split: g.split, shares: byHome<Share>(g.shares), source: g.source };
  const effect = latest ? effectWords(rule, rules, latest.cents, latest.plan) : '';
  const facts = [fact('How the cost is split', e(SPLIT[g.split])), fact('Who pays', e(whoWords(rule, rules))), fact('Where the rule comes from', g.source ? e(g.source) : unknown), fact('Notes', e(g.note || ''))].join('');
  const edit = ctx.canAct ? `<details${problems.length ? ' open' : ''}><summary>Change this group</summary>${problemsBox(problems)}${moneyForm(ctx, 'group', values || moneyValues('group', g), here, 'Save this group', g.revision, groupChoices(rules))}</details>` : '';
  return page(pack, ctx, g.name, `${up(RULES, 'Who pays what')}<h1>${e(g.name)}</h1>${g.archived ? '<p class="callout">This group is archived. A draft\'s costs in it have nobody to pay them.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
<section class="card"><dl class="facts">${facts}</dl></section>${effect ? `<div class="note-box">${effect}</div>` : ''}${edit}${recordEnd(pack, ctx, 'group', here, g.archived, changes, wholeHistory)}`);
}

// The costs.

/** What the manager's report says about a cost: where its lines may end this year, or did. */
export interface Reference {
  words: string;
  cents: number;
  /** Other costs in the plan that name the same line of the report. */
  shared: number;
}

export interface CostsPage {
  plan: Plan;
  rules: Rules;
  groups: GroupDues[];
  references: Map<number, Reference>;
  contracts: Map<number, LineContract[]>;
  report: FinancialReport | undefined;
}

/** What someone typed for a line, when the form comes back. */
export type TypedCosts = Map<number, { cents: string; group: string }>;

export function costsPage(pack: Pack, ctx: BoardContext, p: CostsPage, problems: string[] = [], typed?: TypedCosts): string {
  const { plan, rules } = p;
  const here = costsHref(plan.id);
  const before = plan.year - 1;
  const row = (l: Line) => {
    const ref = p.references.get(l.id);
    const t = typed?.get(l.id);
    const chosen = t ? t.group : l.group_id === null ? '' : String(l.group_id);
    const name = `<span class="sr"> for ${e(l.name)}</span>`;
    const notes = [l.flow === 'income' ? under('Comes in, so it lowers the dues') : '', ...(p.contracts.get(l.id) || []).map(contractWords)].join('');
    const known = [
      l.was_cents === null ? '' : `${before} budget: ${dollars(l.was_cents)}`,
      ref ? `${ref.words} ${dollars(ref.cents)}${ref.shared ? `, with ${saidOf(ref.shared, 'other cost', 'other costs')}` : ''}` : '',
    ].filter(Boolean);
    return `<div class="cost"><div><a href="${lineHref(l)}">${e(l.name)}</a>${notes}</div><div>${known.map((k) => `<small${ref && k.startsWith(ref.words) && !ref.shared && l.was_cents !== null && l.flow === 'cost' && ref.cents > l.was_cents * 1.02 ? ' class="over"' : ''}>${e(k)}</small>`).join('')}</div>
<div><label for="g-${l.id}">Who pays${name}</label><select id="g-${l.id}" name="g-${l.id}"><option value="">Nobody yet</option>${rules.groups.map((g) => `<option value="${g.id}"${String(g.id) === chosen ? ' selected' : ''}>${e(g.name)}</option>`).join('')}</select></div>
<div><label for="a-${l.id}">${plan.year}${name}</label><input id="a-${l.id}" name="a-${l.id}" type="text" inputmode="decimal" maxlength="20" value="${e(t ? t.cents : l.cents === null ? '' : plainAmount(l.cents))}"><input type="hidden" name="r-${l.id}" value="${l.revision}"></div></div>`;
  };
  const groups = [...p.groups].sort((a, b) => Number(a.group !== null) - Number(b.group !== null)).filter((g) => g.lines.length);
  const sections = groups.map((g) => `<div class="sumline"><h2>${e(g.group ? g.group.name : 'Nobody pays for these yet')}</h2><p>${e(dollars(g.cents))}</p></div>${g.lines.map(row).join('\n')}`).join('\n');
  const form = groups.length
    ? `<form method="post" action="${here}" class="costs">${sections}
<div class="savebar"><p>Save to see what the new numbers do to each home's dues. Nothing goes to owners from here.</p><button class="btn" type="submit">Save and work out the dues</button></div></form>`
    : '<p>No costs are here yet.</p>';
  return page(pack, ctx, `Change the ${plan.year} costs`, `${up(planHref(plan.id), planTitle(plan))}<div class="titlebar"><h1>Change the ${plan.year} costs</h1><div class="actions"><a class="btn outline" href="${here}/new">Add a cost</a></div></div>
<p>Write what each cost will be for the whole year. To drop a cost, make it $0, so the ${before} total stays right.${p.report && p.references.size ? ` What the year may end at is a guess from the ${e(monthLabel(p.report.period))} report.` : ''}</p>${problemsBox(problems)}${form}`);
}

export function lineChoices(rules: Rules, funds: Array<{ id: number; name: string }>): MoneyChoices {
  const names = (list: Array<{ id: number; name: string }>) => Object.fromEntries(list.map((x) => [String(x.id), x.name]));
  return { group_id: names(rules.groups), fund_id: names(funds) };
}

export const newLinePage = (pack: Pack, ctx: BoardContext, plan: Plan, choices: MoneyChoices, values: MoneyValues, problems: string[] = []) =>
  newMoneyPage(pack, ctx, 'dues', 'Add a cost', { href: planHref(plan.id), name: planTitle(plan) }, 'line', values, `${costsHref(plan.id)}/new`, problems, choices, DUES_STYLE);

export function linePage(pack: Pack, ctx: BoardContext, plan: Plan, l: Line, choices: MoneyChoices, contracts: LineContract[], reference: Reference | undefined, changes: ChangeRow[], options: EditOptions = {}): string {
  const { problems = [], values, saved, wholeHistory } = options;
  const here = lineHref(l);
  const show = (cents: number | null) => (cents === null ? unknown : e(money(cents)));
  const facts = [
    fact('What it is', l.flow === 'income' ? 'Money that comes in, which lowers the dues' : ''),
    fact('Who pays', l.group_id !== null && choices.group_id[l.group_id] ? `<a href="${groupHref(l.group_id)}">${e(choices.group_id[l.group_id])}</a>` : 'Nobody yet'),
    fact(String(plan.year), show(l.cents)),
    fact(`${plan.year - 1} budget`, show(l.was_cents)),
    fact("In the manager's report", reference ? `${e(reference.words)} ${e(dollars(reference.cents))}${reference.shared ? under(`With ${saidOf(reference.shared, 'other cost', 'other costs')} here`) : ''}` : ''),
    fact('Contracts', contracts.map(contractWords).join('')),
    fact('Goes up each year by', l.rise_bp === null ? '' : e(percentText(l.rise_bp))),
    fact('Reserve fund it goes to', l.fund_id !== null && choices.fund_id[l.fund_id] ? `<a href="${fundHref(l.fund_id)}">${e(choices.fund_id[l.fund_id])}</a>` : ''),
    fact('Heading on the page for owners', e(l.heading || '')),
    fact("Its lines in the manager's report", e(l.accounts || '')),
    fact('Notes', e(l.note || '')),
  ].join('');
  const open = ctx.canAct && !plan.adopted_on && !plan.archived;
  const edit = open ? `<details${problems.length ? ' open' : ''}><summary>Change this cost</summary>${problemsBox(problems)}${moneyForm(ctx, 'line', values || moneyValues('line', l), here, 'Save changes', l.revision, choices)}</details>` : problemsBox(problems);
  return page(pack, ctx, l.name, `${up(planHref(plan.id), planTitle(plan))}<h1>${e(l.name)}</h1>${l.archived ? '<p class="callout">This cost is archived, so the plan doesn\'t count it.</p>' : ''}${plan.adopted_on ? '<p class="callout">The board adopted this plan, so its costs can\'t change.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
<section class="card"><dl class="facts">${facts}</dl></section>${edit}${recordEnd(pack, ctx, 'line', here, open ? l.archived : null, changes, wholeHistory)}`);
}

// What owners get.

/** The costs under each heading, the largest first. A line without one is a heading of its own, and what comes in is last. */
export function byHeading(lines: Line[]): Array<{ name: string; cents: number }> {
  const sums = new Map<string, { name: string; cents: number }>();
  for (const l of lines) {
    const name = l.heading || (l.flow === 'income' ? 'Other income' : l.name);
    // "Grounds" and "grounds" are one heading, spelled the first way it came.
    const sum = sums.get(name.toLowerCase()) || { name, cents: 0 };
    sums.set(name.toLowerCase(), { ...sum, cents: sum.cents + weigh(l, l.cents) });
  }
  return [...sums.values()].filter((x) => x.cents).sort((a, b) => b.cents - a.cents);
}

export function ownersPage(pack: Pack, ctx: BoardContext, plan: Plan, rules: Rules, dues: Dues, before: Array<number | null>, lines: Line[]): string {
  const c = pack.community;
  const known = before.some((b) => b !== null);
  const each = rules.homes.map((h, i) => {
    const was = before[i];
    const off = was === null ? '' : dues.each[i] === was ? 'Same' : `${dues.each[i] > was ? '+' : '-'}${money(Math.abs(dues.each[i] - was))}`;
    return `<tr><th scope="row">${e(h.name)} <small style="display:inline">(${h.homes})</small></th>${known ? `<td class="amount">${was === null ? '' : e(money(was))}</td>` : ''}<td class="amount"><strong>${e(money(dues.each[i]))}</strong></td>${known ? `<td class="amount">${e(off)}</td>` : ''}</tr>`;
  }).join('');
  const costs = byHeading(lines).map((x) => `<tr><th scope="row">${e(x.name)}</th><td class="amount">${e(dollars(x.cents))}</td></tr>`).join('');
  const shared = dues.groups.flatMap(({ group: g, cents }) => (g && cents ? [`<li><strong>${e(g.name)}:</strong> ${e(whoWords(g, rules))}${g.source ? ` See ${e(g.source.replace(/\.$/, ''))}.` : ''}</li>`] : [])).join('');
  const state = plan.adopted_on ? `<span class="badge done">Adopted ${e(dayLabel(plan.adopted_on))}</span>` : '<span class="badge waiting">Draft, not adopted</span>';
  return page(pack, ctx, `${plan.year} budget and dues`, `<div class="noprint">${up(planHref(plan.id), planTitle(plan))}<p>This is the page to give owners. To print it or save it as a PDF, use your browser's Print. The site doesn't send it to anyone.</p></div>
<article class="owners"><div class="titlebar" style="align-items:center"><p class="label">${e(c.name)}</p>${state}</div><h1>${plan.year} budget and dues</h1>
<h2>What one home pays ${EACH_TIME[plan.every]}</h2><div class="table-wrap"><table><caption class="sr">Dues for each kind of home</caption><thead><tr><th scope="col">Kind of home (how many)</th>${known ? `<th scope="col" class="amount">${plan.year - 1}</th>` : ''}<th scope="col" class="amount">${plan.year}</th>${known ? '<th scope="col" class="amount">Change</th>' : ''}</tr></thead><tbody>${each}</tbody></table></div>
<h2>What it pays for</h2><div class="table-wrap"><table><caption class="sr">Costs for the year</caption><thead><tr><th scope="col">For the whole community</th><th scope="col" class="amount">${plan.year}</th></tr></thead><tbody>${costs}</tbody><tfoot><tr><th scope="row">Dues have to cover</th><td class="amount">${e(dollars(dues.needed))}</td></tr></tfoot></table></div>
<h2>How the costs are shared</h2><ul>${shared}</ul></article>`);
}

/** The plan as a spreadsheet: the dues on top, then every cost with what it adds for one home of each kind. */
export function duesCsv(plan: Plan, rules: Rules, dues: Dues, before: Array<number | null>): string {
  const times = TIMES[plan.every];
  return toCsv([
    [planTitle(plan), plan.adopted_on ? `Adopted ${plan.adopted_on}` : 'Draft', EVERY[plan.every]],
    [],
    ['Kind of home', 'Homes', `${plan.year - 1} dues`, `${plan.year} dues`],
    ...rules.homes.map((h, i) => [h.name, h.homes, before[i] === null ? '' : before[i]! / 100, dues.each[i] / 100]),
    [],
    ['Group', 'Cost', 'Heading', "Lines in the manager's report", `${plan.year - 1} budget`, String(plan.year), ...rules.homes.map((h) => `One ${h.name}, each time`)],
    ...dues.groups.flatMap(({ group, lines }) => lines.map((l) => {
      const cents = weigh(l, l.cents);
      return [group?.name || 'Nobody yet', l.name, l.heading || '', l.accounts || '', l.was_cents === null ? '' : weigh(l, l.was_cents) / 100, l.cents === null ? '' : cents / 100, ...(group ? splitCost(group, rules.homes, cents).each.map((c) => (Math.round(c / times) / 100)) : rules.homes.map(() => ''))];
    })),
    ['All of it', '', '', '', dues.groups.reduce((s, g) => s + g.was, 0) / 100, dues.needed / 100],
  ]);
}
