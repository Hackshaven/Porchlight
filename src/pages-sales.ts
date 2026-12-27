// The Money page about recorded sales: the deeds the county recorded for homes here, which ones
// somebody should look at, and whether the fee on each sale shows up in the manager's reports. Pages
// run no script. See docs/property.md.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { dayOf, daysBetween } from './clocks.ts';
import { dayLabel, dollars, listWords, money } from './findings.ts';
import { has, problemsBox, type BoardContext } from './pages-board.ts';
import { homeKey } from '../viewer/places.js';
import { countyPages, feeOn, feeYears, fundCheck, NOTE_MAX, saleFindings, SETTLE_DAYS, toLookAt, type Sale, type SaleCheck } from './property.ts';
import type { FinancialReport } from './reports.ts';
import { reportHref } from './pages-reports.ts';
import { timeZoneOf } from './requests.ts';
import { fact, moneyShell, noteFor, saidOf, SALES, tile, under } from './pages-money.ts';

const saleHref = (id: number) => `${SALES}/${id}`;
const percent = (n: number) => `${n}%`;

/** A month's reading that is this old didn't happen. */
const STALE_DAYS = 45;

const settingsOf = (pack: Pack) => pack.property!.sales!;
const deedWords = (pack: Pack, s: Sale) => settingsOf(pack).deeds?.[s.deed] || (s.deed ? `Deed type ${s.deed}` : 'Deed');
const priceWords = (s: Sale) => (s.price_cents === null ? 'No price' : dollars(s.price_cents));

/** What the fee on it comes to, in words. */
function feeWords(pack: Pack, s: Sale): string {
  const fee = settingsOf(pack).fee;
  if (!fee || s.price_cents === null) return '';
  return s.no_fee ? 'None due' : money(feeOn(s, fee));
}

/** The map and the county's pages about a home. */
function homeLinks(pack: Pack, ctx: BoardContext, s: Sale): string {
  const key = homeKey(s.home);
  const map = pack.map?.spots?.[key] && has(ctx, 'map') ? [`<a href="/desk/map?at=${e(key)}">On the map</a>`] : [];
  return [...map, ...countyPages(pack.property, s.home).map((p) => `<a href="${e(p.href)}" rel="noreferrer">${e(p.name)}</a>`)].join('');
}

const seenField = (s: Sale) => `<input type="hidden" name="form-seen" value="${s.revision}">`;

function checkForm(pack: Pack, s: Sale, typed: SaleCheck = { noFee: Boolean(s.no_fee), note: s.note }): string {
  const fee = settingsOf(pack).fee;
  const none = fee && s.price_cents !== null ? `<label class="radio"><input type="checkbox" name="no-fee" value="yes"${typed.noFee ? ' checked' : ''}> <span>No fee was due on this one</span></label>` : '';
  return `<form method="post" action="${saleHref(s.id)}" class="stack"><input type="hidden" name="form-action" value="check">${seenField(s)}${none}
<div><label for="note-${s.id}">What you found out <span class="hint">Optional. Leave out names.</span></label><input id="note-${s.id}" name="note" type="text" maxlength="${NOTE_MAX}" value="${e(typed.note)}"></div>
<div><button class="btn" type="submit">${s.checked_on ? 'Save' : 'I looked at it'}<span class="sr">: ${e(s.home)}</span></button></div></form>`;
}

const recorded = (pack: Pack, s: Sale) => `${dayLabel(s.day)}. ${deedWords(pack, s)}, ${s.price_cents === null ? 'no price' : priceWords(s)}.`;

function whatToDo(pack: Pack, ctx: BoardContext): string {
  const fee = settingsOf(pack).fee;
  const people = pack.community.signIn ? (has(ctx, 'people') ? 'the <a href="/desk/people">People page</a>' : 'the People page') : '';
  return `<ul><li><strong>Is there a new owner?</strong> A deed with no price is often a move into a trust or within a family, and the same people may still live there. The manager's owner list says.</li>
${people ? `<li><strong>Does the last owner still sign in here?</strong> Take them off the home on ${people}.</li>` : ''}
${fee ? `<li><strong>Did the fee come in?</strong> ${e(fee.name)} is ${percent(fee.percent)} of the price${fee.source ? ` (${e(fee.source)})` : ''}. Some sales owe none.</li>` : ''}
<li><strong>Has anyone said welcome?</strong></li></ul>`;
}

function salesTable(pack: Pack, ctx: BoardContext, sales: Sale[]): string {
  const fee = settingsOf(pack).fee;
  const row = (s: Sale) => `<tr><td>${e(dayLabel(s.day))}</td><th scope="row" class="text"><a href="${saleHref(s.id)}">${e(s.home)}</a>${under(noteFor(ctx, s.note))}</th><td class="text">${e(deedWords(pack, s))}</td><td class="amount">${e(priceWords(s))}</td>${fee ? `<td class="amount">${e(feeWords(pack, s))}</td>` : ''}<td>${s.checked_on ? e(dayLabel(s.checked_on)) : 'Not yet'}</td></tr>`;
  return `<div class="table-wrap"><table><caption class="sr">Recorded deeds, the newest first</caption><thead><tr><th scope="col">Date</th><th scope="col">Home</th><th scope="col">Deed</th><th scope="col" class="amount">Price</th>${fee ? '<th scope="col" class="amount">Fee</th>' : ''}<th scope="col">Looked at</th></tr></thead><tbody>${sales.map(row).join('')}</tbody></table></div>`;
}

/** The fees that were due beside what the reports show. It's the board's check on the manager's books, so it stays with whoever sees what to ask. */
function feeSection(pack: Pack, ctx: BoardContext, sales: Sale[], reports: FinancialReport[]): string {
  const { fee, from } = settingsOf(pack);
  if (!fee || !has(ctx, 'contracts')) return '';
  const lines = `line${fee.lines.length === 1 ? '' : 's'} ${listWords(fee.lines)}`;
  const years = feeYears(sales, fee, reports, from);
  const fund = fundCheck(sales, fee, reports, from);
  const head = `<h2 id="h-fee">Did the fees come in?</h2><p>${e(fee.name)} is ${percent(fee.percent)} of the price of a home${fee.source ? ` (${e(fee.source)})` : ''}. This sets the fees on recorded sales beside ${e(lines)} of the manager's reports.</p>`;
  if (!years.length) return `<section aria-labelledby="h-fee">${head}<p>There is no financial report to compare with yet.</p></section>`;
  const rows = years.map((y, i) => {
    const short = y.due - y.booked;
    return `<tr><th scope="row">${y.year}</th><td><a href="${reportHref(y.report.id)}">${e(dayLabel(y.report.as_of))}</a></td><td class="amount">${e(money(y.due))}${under(saidOf(y.sales.length, 'sale', 'sales'))}${y.later ? under(`${money(y.later)} more ${i ? 'was too late in the year to count here' : 'is too new to count'}`) : ''}</td><td class="amount">${e(money(y.booked))}</td><td class="amount${short > 0 ? ' over' : ''}">${short > 0 ? e(money(short)) : 'None'}</td></tr>`;
  }).join('');
  const found = saleFindings(pack, sales, reports);
  const ask = found.length
    ? `<h3>Worth asking about</h3><ul class="finds">${found.map((f) => `<li><details open><summary>${e(f.title)}</summary><p>${e(f.text)}</p></details></li>`).join('')}</ul><p>A question about each is on the <a href="/desk/board/reports/questions">list for the manager</a>, unless someone has already sent it or left it out.</p>`
    : '';
  return `<section aria-labelledby="h-fee">${head}
<div class="table-wrap"><table><caption class="sr">Fees on sales, by year</caption><thead><tr><th scope="col">Year</th><th scope="col">Report through</th><th scope="col" class="amount">Fees due</th><th scope="col" class="amount">In the report</th><th scope="col" class="amount">Missing</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="meta">Fees due are on sales at least ${SETTLE_DAYS} days before the report, since the books take a while. Those lines may hold other money too, so nothing missing here isn't proof that every fee came in.</p>
${fund ? `<p><strong>${e(fund.name)}</strong> is where the fees belong. It had ${e(money(fund.before))} on ${e(dayLabel(fund.first.as_of))} and ${e(money(fund.after))} on ${e(dayLabel(fund.last.as_of))}. The fees from sales in between come to ${e(money(fund.due))}.</p>` : ''}
${ask}</section>`;
}

export function salesPage(pack: Pack, ctx: BoardContext, sales: Sale[], readAt: string | null, reports: FinancialReport[], saved: boolean): string {
  const { from, fee } = settingsOf(pack);
  const county = pack.property!.county;
  const read = readAt && dayOf(timeZoneOf(pack), readAt);
  const late = read && daysBetween(read, ctx.today) > STALE_DAYS;
  const about = `<p>Deeds that ${e(county)} recorded for homes here since ${e(dayLabel(from))}. ${read ? `They were last read on ${e(dayLabel(read))}. ` : ''}The county can take a few weeks to list a new one. Nobody's name is read or kept here.</p>`;
  const top = `<h1>Recorded sales</h1>${saved ? '<p role="status" class="callout">Saved.</p>' : ''}${about}${read ? '' : "<p class=\"callout\">The county's record hasn't been read yet, so this page is empty. It's read once a month.</p>"}${late ? "<p class=\"callout\">It should be read once a month, and it hasn't been. Whoever looks after the site can find out why.</p>" : ''}`;
  if (!sales.length) return moneyShell(pack, ctx, 'sales', 'Recorded sales', `${top}${read ? '<p>No deed has been recorded since then.</p>' : ''}`);
  const year = ctx.today.slice(0, 4);
  const sold = sales.filter((s) => s.day.startsWith(year) && s.price_cents !== null);
  const fresh = toLookAt(sales, ctx.today);
  const tiles = [
    tile(`Sold in ${year}`, String(sold.length), 'With a price on the deed'),
    ...(fee ? [tile(`Fees due on them`, e(money(sold.reduce((sum, s) => sum + feeOn(s, fee), 0))), `${fee.name}, ${percent(fee.percent)}`)] : []),
    tile('To look at', String(fresh.length), 'From the last six months'),
  ].join('');
  const cards = fresh.map((s) => {
    const owed = feeWords(pack, s);
    return `<li><h3>${e(s.home)}</h3><p>${e(recorded(pack, s))}${owed ? ` Fee: ${e(owed)}.` : ''}</p><p class="go">${homeLinks(pack, ctx, s)}</p>${ctx.canAct ? checkForm(pack, s) : ''}</li>`;
  }).join('');
  const inner = `${top}<ul class="figures">${tiles}</ul>
<section aria-labelledby="h-look"><h2 id="h-look">To look at</h2>${fresh.length ? `${whatToDo(pack, ctx)}<ul class="cards">${cards}</ul>` : '<p>Nothing right now. A new deed shows here until someone has looked at it.</p>'}</section>
${feeSection(pack, ctx, sales, reports)}
<section aria-labelledby="h-all"><h2 id="h-all">All of them</h2>${salesTable(pack, ctx, sales)}</section>`;
  return moneyShell(pack, ctx, 'sales', 'Recorded sales', inner);
}

export function salePage(pack: Pack, ctx: BoardContext, s: Sale, problems: string[] = [], typed?: SaleCheck): string {
  const fee = settingsOf(pack).fee;
  const facts = [
    fact('Recorded', e(dayLabel(s.day))),
    fact('Kind of deed', e(deedWords(pack, s))),
    fact('Price', e(priceWords(s))),
    fee ? fact('Fee', e(feeWords(pack, s))) : '',
    fact('Deed number', s.paper === s.day ? '' : e(s.paper)),
    fact('Looked at', s.checked_on ? e(`${dayLabel(s.checked_on)}, by ${s.checked_by}`) : 'Not yet'),
    fact('Found out', e(noteFor(ctx, s.note))),
    fact('See', `<span class="go">${homeLinks(pack, ctx, s)}</span>`),
  ].join('');
  const undo = s.checked_on ? `<form method="post" action="${saleHref(s.id)}"><input type="hidden" name="form-action" value="undo">${seenField(s)}<button class="btn outline" type="submit">Put it back on the list to look at</button></form>` : '';
  const inner = `<p class="label"><a href="${SALES}">Recorded sales</a></p><h1>${e(s.home)}</h1>${problemsBox(problems)}
<section class="card"><dl class="facts">${facts}</dl></section>
${ctx.canAct ? `<h2>${s.checked_on ? 'Change what you found out' : 'Look at it'}</h2>${s.checked_on ? '' : whatToDo(pack, ctx)}${checkForm(pack, s, typed)}${undo ? `<div class="actions">${undo}</div>` : ''}` : ''}`;
  return moneyShell(pack, ctx, 'sales', s.home, inner);
}
