// The Money pages about insurance: the policies, which are contracts like any other, and what they do
// and don't cover. Pages run no script. See docs/money.md#insurance.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { dayOf } from './clocks.ts';
import { dayLabel, dollars, monthLabel } from './findings.ts';
import { problemsBox, type BoardContext } from './pages-board.ts';
import { timeZoneOf } from './requests.ts';
import { contractHref, PRICES } from './pages-contracts.ts';
import { costWords, PAPER, startOf, startWords, type ContractView } from './contracts.ts';
import { filesFact } from './pages-files.ts';
import type { ChangeRow } from './board.ts';
import { isFor } from './budget.ts';
import type { FinancialData } from './financials.ts';
import { COVER_STATE, moneyLabel, moneyValues, percentText, type Cover } from './money-records.ts';
import { archivedList, fact, INSURANCE, MONEY, moneyForm, moneyShell, noteFor, papers, recordEnd, under, unknown, type EditOptions } from './pages-money.ts';

export const coverHref = (id: number) => `${INSURANCE}/${id}`;

/** Contracts for insurance, by what they're called: the ones running or coming, and one that ended with nothing after it. */
export const policiesIn = (views: ContractView[]) => views.filter((v) => /\binsur/i.test(v.contract.service) && (v.phase !== 'ended' || !v.next));

/** The day the policy now running began, when that's known. */
export const policyBegan = (views: ContractView[]): string | null =>
  policiesIn(views).filter((v) => v.phase === 'current').map((v) => startOf(v.contract)).filter((day) => day !== null).sort().pop() || null;

/** What was last looked at before the policy now running began may be about the one before it. What nobody knows is still to be asked either way. */
export const isOld = (pack: Pack, c: Cover, began: string | null) => Boolean(began && c.state !== 'unknown' && (c.checked_on || dayOf(timeZoneOf(pack), c.updated_at)) < began);

function limitWords(c: Cover): string {
  if (c.limit_cents !== null) return `${e(dollars(c.limit_cents))}${under(c.limit_note || '')}`;
  return c.limit_note ? e(c.limit_note) : unknown;
}

function deductibleWords(c: Cover): string {
  const note = under(c.deductible_note || '');
  if (c.deductible_cents !== null) return `${e(dollars(c.deductible_cents))}${note}`;
  if (c.deductible_bp !== null) return `${e(percentText(c.deductible_bp))} of the limit${c.limit_cents === null ? '' : under(`${dollars(Math.round((c.limit_cents * c.deductible_bp) / 10_000))} if all of it were lost`)}${note}`;
  return c.deductible_note ? e(c.deductible_note) : unknown;
}

function policyCard(v: ContractView, latest: FinancialData | undefined): string {
  const c = v.contract;
  // A policy that hasn't begun, or that ended before the year did, has nothing to do with the year's budget.
  const lines = latest && (startOf(c) || '') <= latest.asOf ? latest.budget.filter((l) => l.part === 'expense' && isFor(v, l, latest.period.slice(0, 4))) : [];
  const [spent, annual] = [lines.reduce((s, l) => s + l.year[0], 0), lines.reduce((s, l) => s + l.annual, 0)];
  const when = c.starts_on && c.ends_on ? `${dayLabel(c.starts_on)} to ${dayLabel(c.ends_on)}` : c.ends_on ? `Until ${dayLabel(c.ends_on)}` : startWords(c).replace(/^f/, 'F') || 'Dates unknown';
  const paid = lines.length ? `<p>The budget has ${e(dollars(annual))} for it in ${latest!.period.slice(0, 4)}, and ${e(dollars(spent))} was spent through ${e(monthLabel(latest!.period).split(' ')[0])}.</p>` : '';
  return `<li><h3><a href="${contractHref(c.id)}">${e(c.vendor)}</a></h3><strong class="big">${costWords(c) ? e(costWords(c)) : unknown}</strong><p>${e(when)}</p><p>On file: ${e(PAPER[c.paper].charAt(0).toLowerCase() + PAPER[c.paper].slice(1))}</p>${paid}${v.look ? `<p class="over">${e(v.look.label)}. ${e(v.look.text)}</p>` : ''}</li>`;
}

export function insurancePage(pack: Pack, ctx: BoardContext, covers: Cover[], policies: ContractView[] | null, began: string | null, latest: FinancialData | undefined, archived: Cover[]): string {
  const add = ctx.canAct ? `<a class="btn" href="${INSURANCE}/new">Add coverage</a>` : '';
  const by = (state: Cover['state']) => covers.filter((c) => c.state === state);
  const recheck = (c: Cover) => (isOld(pack, c, began) ? under(`From before the policy that began ${dayLabel(began!)}. Check it.`) : '');
  const have = by('yes');
  const table = have.length
    ? `<div class="table-wrap"><table><caption class="sr">What is covered</caption><thead><tr><th scope="col">Covers</th><th scope="col">Pays up to</th><th scope="col">The association pays first</th></tr></thead><tbody>${have.map((c) => `<tr><th scope="row" class="text"><a href="${coverHref(c.id)}">${e(c.name)}</a>${recheck(c)}</th><td class="text">${limitWords(c)}</td><td class="text">${deductibleWords(c)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p>Nothing is listed yet. The policy or its certificate has the limits and the deductibles.</p>';
  const gap = (id: string, title: string, say: string, list: Cover[]) => (list.length
    ? `<section class="card" aria-labelledby="${id}"><h2 id="${id}">${title}</h2><p>${say}</p><ul>${list.map((c) => `<li><a href="${coverHref(c.id)}">${e(c.name)}</a>${noteFor(ctx, c.note) ? `. ${e(firstLine(noteFor(ctx, c.note)))}` : ''}${recheck(c)}</li>`).join('')}</ul></section>`
    : '');
  const inner = `<div class="titlebar"><h1>Insurance</h1><div class="actions">${add}</div></div>
${policies ? `<section aria-labelledby="h-pol" style="margin-top:0"><h2 id="h-pol">Policies</h2>${policies.length ? `<ul class="cards">${policies.map((v) => policyCard(v, latest)).join('')}</ul><p class="meta">Policies are kept with the <a href="/desk/board/contracts">contracts</a>, where <a href="${PRICES}">Price history</a> has what earlier ones cost. The budget figures come from the <a href="${MONEY}">latest financial report</a>.</p>` : '<p>No contract here is called insurance. <a href="/desk/board/contracts/new">Add the policy as a contract</a> to see its dates and price.</p>'}</section>` : ''}
<section aria-labelledby="h-has"><h2 id="h-has">What is covered</h2>${table}</section>
<div class="boardcols">${gap('h-not', "What isn't covered", 'The association would pay for these itself.', by('no'))}${gap('h-ask', 'What nobody has found out', "Ask the insurance agent, through the manager.", by('unknown'))}</div>
${archivedList(archived.map((c) => ({ name: c.name, href: coverHref(c.id) })))}`;
  return moneyShell(pack, ctx, 'insurance', 'Insurance', inner);
}

const firstLine = (note: string) => note.split('\n')[0];

export function coverPage(pack: Pack, ctx: BoardContext, c: Cover, began: string | null, changes: ChangeRow[], options: EditOptions = {}): string {
  const { problems = [], values, saved, wholeHistory } = options;
  const here = coverHref(c.id);
  const facts = [
    fact('Covered?', e(COVER_STATE[c.state])),
    c.state === 'yes' ? fact('Pays up to', limitWords(c)) + fact('The association pays first', deductibleWords(c)) : '',
    c.checked_on ? fact(moneyLabel('cover', 'checked_on'), e(dayLabel(c.checked_on))) : '',
    filesFact(pack, options.files, here, ctx.canAct),
    papers(ctx, c),
  ].join('');
  const recheck = !c.archived && isOld(pack, c, began)
    ? `<div class="callout"><p style="margin-top:0">This is from before the policy that began ${e(dayLabel(began!))}. Look it up in the policy, then change it here${ctx.canAct ? ' or say that it still holds' : ''}.</p>${ctx.canAct ? `<form method="post" action="${here}"><input type="hidden" name="form-action" value="checked"><input type="hidden" name="form-seen" value="${c.revision}"><button class="btn" type="submit">It still holds</button></form>` : ''}</div>`
    : '';
  const edit = ctx.canAct ? `<details${problems.length ? ' open' : ''}><summary>Change this</summary>${problemsBox(problems)}${moneyForm(ctx, 'cover', values || moneyValues('cover', c), here, 'Save changes', c.revision)}</details>` : '';
  const inner = `<p class="label"><a href="${INSURANCE}">Insurance</a></p><h1>${e(c.name)}</h1>
${c.archived ? '<p class="callout">This is archived.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
${recheck}<section class="card"><dl class="facts">${facts}</dl></section>${edit}
${recordEnd(pack, ctx, 'cover', here, c.archived, changes, wholeHistory)}`;
  return moneyShell(pack, ctx, 'insurance', c.name, inner);
}
