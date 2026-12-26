// The board room's Contracts pages: a timeline of what ends when, what to act on, what isn't known,
// and a page for each contract. Pages run no script. See docs/board.md#contracts.

import type { Pack } from './types.ts';
import { escapeHtml as e } from './markdown.ts';
import { addMonths, dayLabel, dollars, monthLabel } from './findings.ts';
import { historyList, linkList, problemsBox, shell, type BoardContext } from './pages-board.ts';
import type { BoardFile } from './board-files.ts';
import { documentsBox, filesFact, formType } from './pages-files.ts';
import type { ChangeRow } from './board.ts';
import {
  AT_END, CONTRACT_FIELDS, contractGaps, contractGroups, contractLabel, contractName, COST_PER, costWords, limitOf, PAPER, startOf, startWords, valuesOf, yearlyCents,
  type ContractGroup, type ContractKey, type ContractValues, type ContractView, type PriceHistory, type PricePoint, type VendorContract,
} from './contracts.ts';

export const CONTRACTS = '/desk/board/contracts';
export const PRICES = `${CONTRACTS}/prices`;
export const contractHref = (id: number) => `${CONTRACTS}/${id}`;

const STYLE = `
.tl{margin:0 0 28px;background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 18px 18px}
.tl figcaption{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:14px;color:var(--muted);margin-bottom:10px}
.tl figcaption span{display:inline-flex;align-items:center;gap:8px}
.tl .key{display:inline-block;width:22px;height:12px;border-radius:3px;background:var(--brand)}
.tl .key.upcoming{background:var(--tint);border:2px solid var(--brand)}
.tl .key.ended{background:var(--line)}
.tl .key.unknown{background:none;border:2px dashed var(--muted)}
.tl .key.notice{position:static;width:12px;margin:0;transform:rotate(45deg)}
.tl-row{display:grid;grid-template-columns:170px minmax(0,1fr);gap:0 14px;align-items:center}
.tl-name{padding:7px 0;line-height:1.3;font-size:15px}
.tl-name small{display:block;color:var(--muted);font-size:13px}
.tl-track{position:relative;align-self:stretch;min-height:44px;background-image:linear-gradient(to right,var(--line) 1px,transparent 1px);background-size:calc(100%/var(--months)) 100%;border-right:1px solid var(--line)}
.tl-row+.tl-row{border-top:1px solid var(--line)}
.tl-axis{position:relative;height:52px;font-size:12px;color:var(--muted)}
.tl-axis span{position:absolute;bottom:2px;padding-left:3px;line-height:1.2;white-space:nowrap}
.tl-axis b{display:block;color:var(--ink)}
.tl-track .bar{position:absolute;height:24px;border-radius:4px;background:var(--brand);color:var(--on-brand);font-size:13px;line-height:24px;padding:0 8px;box-sizing:border-box;overflow:hidden;white-space:nowrap;min-width:4px}
.tl-track .bar.slim{padding:0}
.tl-track .bar.upcoming{background:var(--tint);color:var(--ink);box-shadow:inset 0 0 0 2px var(--brand)}
.tl-track .bar.ended{background:var(--line);color:var(--ink)}
.tl-track .bar.unknown{background:var(--raised);color:var(--ink);border:2px dashed var(--muted);line-height:20px}
.tl-track .bar.open{border-radius:4px 0 0 4px;-webkit-mask-image:linear-gradient(to right,#000 80%,transparent);mask-image:linear-gradient(to right,#000 80%,transparent)}
.tl-track .bar.before{border-top-left-radius:0;border-bottom-left-radius:0}
.tl-track .bar.after{border-top-right-radius:0;border-bottom-right-radius:0}
.tl-track .beside{position:absolute;background:var(--raised);margin-left:2px;font-size:13px;line-height:24px;padding:0 6px;color:var(--ink);white-space:nowrap}
.tl .notice{position:absolute;width:12px;height:12px;margin:6px 0 0 -6px;background:var(--accent);box-shadow:0 0 0 2px var(--raised);transform:rotate(45deg)}
.tl-track .now{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--ink)}
.tl-axis .now{color:var(--ink);font-weight:700;top:0;bottom:auto;padding:0;transform:translateX(-50%)}
@media (max-width:640px){.tl{padding:12px}.tl-row{grid-template-columns:minmax(0,1fr)}.tl-name{padding:8px 0 2px}.tl-name small{display:inline;margin-left:6px}.tl-row.head .tl-name{display:none}.tl-axis .minor,.tl-track .tight{visibility:hidden}.tl-axis .minor b{visibility:visible}.tl-track{margin-bottom:8px}}
.board-main table .contract a{font-weight:700}
.board-main table small{display:block;color:var(--muted)}
.board-main table .badge{white-space:nowrap}
.board-main table td.when,.board-main table td.cost{min-width:150px}
.unknown-value{color:var(--muted);font-style:italic}
.gaps li+li{margin-top:8px}
.board-main table.prices :is(th,td){vertical-align:baseline}
.board-main table.prices td.when{width:30%;min-width:0}
.board-main table.prices td.cost{width:42%;min-width:0}
.board-main table.prices tr>:last-child{padding-right:0}
.prices .size{display:block;height:10px;max-width:280px;margin:6px 0 4px}
.prices .size i{display:block;height:100%;box-sizing:border-box;min-width:3px;border-radius:0 4px 4px 0;background:var(--brand)}
.prices .size i.upcoming{background:var(--tint);border:2px solid var(--brand)}
`;

const unknown = '<span class="unknown-value">Unknown</span>';
const under = (text: string) => (text ? `<small>${e(text)}</small>` : '');

// The timeline. Months are all as wide as each other, so the lines between them are even.

const MONTHS_BACK = 3;
const MONTHS = 18;
/** A bar this wide, in percent, holds its label. On a phone it takes about twice that. */
const FITS = 17;
const FITS_PHONE = 33;

const monthName = (period: string) => monthLabel(period).slice(0, 3);

/** Where a day is across the timeline, in percent. Below 0 or above 100 is off its ends. `end` counts the day itself. */
function place(first: string, day: string, end = false): number {
  const [[y0, m0], [y, m, d]] = [first.split('-').map(Number), day.split('-').map(Number)];
  const inMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return (((y - y0) * 12 + m - m0 + (d - (end ? 0 : 1)) / inMonth) / MONTHS) * 100;
}

const shortDay = (day: string) => dayLabel(day).replace(/^(\w{3})\w*/, '$1');
const pct = (n: number) => `${n.toFixed(2)}%`;
const LANE = 30;

interface Bar {
  view: ContractView;
  from: number;
  to: number;
  kind: 'current' | 'upcoming' | 'ended' | 'unknown';
  classes: string[];
  label: string;
}

function barOf(v: ContractView, first: string): Bar | null {
  const c = v.contract;
  const open = c.at_end === 'open' && !c.ends_on;
  const start = startOf(c);
  const from = start ? place(first, start) : 0;
  // One that something else took over from stops where that starts.
  const then = v.next && startOf(v.next);
  const stop = c.ends_on ? place(first, c.ends_on, true) : then ? place(first, then) : 100;
  if (stop <= 0 || from >= 100) return null;
  const isUnknown = !c.ends_on && !open;
  const label = c.ends_on ? `${v.phase === 'ended' ? 'Ended' : 'Ends'} ${shortDay(c.ends_on)}` : open ? 'No end date' : 'End not known';
  const classes = [open ? 'open' : '', from < 0 || !start ? 'before' : '', stop > 100 ? 'after' : ''].filter(Boolean);
  return { view: v, from: Math.max(0, from), to: Math.min(100, stop), kind: isUnknown ? 'unknown' : v.phase, classes, label };
}

/** What a bar says when pointed at: everything it draws, in words. */
function barWords(v: ContractView): string {
  const c = v.contract;
  return [
    c.vendor,
    c.starts_on ? `starts ${dayLabel(c.starts_on)}` : startWords(c),
    c.ends_on ? `ends ${dayLabel(c.ends_on)}` : c.at_end === 'open' ? 'no end date' : 'end not known',
    v.noticeBy ? `last day to give notice ${dayLabel(v.noticeBy)}` : '',
  ].filter(Boolean).join(', ');
}

function timeline(groups: ContractGroup[], today: string): string {
  const first = addMonths(today, -MONTHS_BACK);
  const now = place(first, today);
  const kinds = new Set<string>();
  const row = (service: string, vendor: string, drawn: string, lanes: number) =>
    `<div class="tl-row"><div class="tl-name"><strong>${e(service)}</strong><small>${e(vendor)}</small></div><div class="tl-track" style="min-height:${14 + lanes * LANE}px"><span class="now" style="left:${pct(now)}"></span>${drawn}</div></div>`;
  const rows = groups.map((g) => {
    const bars = g.views.map((v) => barOf(v, first)).filter((b): b is Bar => b !== null);
    if (!bars.length) {
      // Too far back or ahead to draw, so the row says when instead.
      const c = g.views[g.views.length - 1].contract;
      const when = c.ends_on && c.ends_on < today ? `<span class="beside off" style="left:0;top:10px">← Ended ${e(shortDay(c.ends_on))}</span>` : `<span class="beside off" style="right:0;top:10px">Starts ${e(c.starts_on ? shortDay(c.starts_on) : `in ${c.price_year}`)} →</span>`;
      return row(g.service, c.vendor, when, 1);
    }
    // Two that run at the same time go one under the other.
    const lanes: number[] = [];
    const drawn = bars.map((b, i) => {
      let lane = lanes.findIndex((end) => end <= b.from + 0.6);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = b.to;
      kinds.add(b.kind);
      const top = `top:${10 + lane * LANE}px`;
      const by = b.view.noticeBy && b.view.phase !== 'ended' ? place(first, b.view.noticeBy, true) : -1;
      const wide = b.to - b.from;
      // The label stops short of the notice mark.
      const room = by >= b.from && by <= b.to ? by - b.from - 2 : wide;
      const inside = room >= FITS;
      // A 2-pixel gap keeps one contract apart from the next.
      const bar = `<span class="bar ${b.kind}${b.classes.map((c) => ` ${c}`).join('')}${inside ? '' : ' slim'}" style="left:${pct(b.from)};width:calc(${pct(wide)} - 2px);${top}" title="${e(barWords(b.view))}">${inside ? `<span${room < FITS_PHONE ? ' class="tight"' : ''}>${e(b.label)}</span>` : ''}</span>`;
      const alone = !bars.some((o, j) => j !== i && o.from >= b.to - 0.6);
      const beside = !inside && alone && b.to <= 100 - FITS - 3 ? `<span class="beside${b.to > 100 - FITS_PHONE ? ' tight' : ''}" style="left:${pct(b.to)};${top}">${e(b.label)}</span>` : '';
      const notice = by >= 0 && by <= 100 ? `<span class="notice" style="left:${pct(by)};${top}" title="${e(`Last day to give notice: ${dayLabel(b.view.noticeBy!)}`)}"></span>` : '';
      if (notice) kinds.add('notice');
      return bar + beside + notice;
    }).join('');
    const vendors = [...new Set(bars.map((b) => b.view.contract.vendor))].join(', then ');
    return row(g.service, vendors, drawn, lanes.length);
  }).join('');
  const months = Array.from({ length: MONTHS }, (_, i) => {
    const m = addMonths(first, i);
    const year = i === 0 || m.endsWith('-01') ? `<b>${m.slice(0, 4)}</b>` : '';
    return `<span${i % 3 ? ' class="minor"' : ''} style="left:${pct((i / MONTHS) * 100)}">${year}${monthName(m)}</span>`;
  }).join('');
  const key = [['current', 'Running'], ['upcoming', "Hasn't started"], ['ended', 'Ended'], ['unknown', 'End not known'], ['notice', 'Last day to give notice']]
    .filter(([k]) => kinds.has(k)).map(([k, words]) => `<span><i class="key ${k}"></i>${words}</span>`).join('');
  const label = `Each contract as a bar from its start to its end, from ${monthLabel(first)} to ${monthLabel(addMonths(first, MONTHS - 1))}. The table below has the same dates.`;
  return `<figure class="tl"><figcaption>${key}</figcaption><div role="img" aria-label="${e(label)}" style="--months:${MONTHS}">
<div class="tl-row head"><div class="tl-name"></div><div class="tl-axis">${months}<span class="now" style="left:${pct(now)}">Today</span></div></div>${rows}</div></figure>`;
}

// What the table and a contract's own page say about each part.

function endsCell(v: ContractView): string {
  const c = v.contract;
  const then = c.at_end === 'renews' ? 'Renews by itself' : c.at_end === 'ends' ? 'Needs a new agreement to go on' : '';
  if (c.ends_on) {
    const label = `${v.phase === 'ended' ? 'Ended ' : ''}${dayLabel(c.ends_on)}`;
    return `${e(label)}${under(v.phase === 'upcoming' ? (c.starts_on ? `Starts ${dayLabel(c.starts_on)}` : `Starts in ${c.price_year}`) : '')}${under(then || "What happens then isn't known")}`;
  }
  return c.at_end === 'open' ? `No end date${under('Runs until someone ends it')}` : `${unknown}${under(then)}`;
}

function noticeCell(v: ContractView, today: string): string {
  const c = v.contract;
  const how = c.notice ? under(c.notice) : '';
  const days = c.notice_days === null ? '' : c.notice_days === 1 ? '1 day' : `${c.notice_days} days`;
  if (c.at_end === 'ends') return `None needed at the end${under(days ? `${days} to end it early` : "How much it takes to end it early isn't known")}${how}`;
  if (!days) return `${unknown}${how}`;
  if (!v.noticeBy) return c.at_end === 'open' ? `Any time${under(`${days} ahead`)}${how}` : `${unknown}${under(`${days} before it ends`)}${how}`;
  const past = v.noticeBy < today;
  return `${past ? 'Was ' : ''}${e(dayLabel(v.noticeBy))}${under(`${days} before it ends`)}${how}`;
}

function costCell(c: VendorContract): string {
  const words = costWords(c);
  const year = c.cost_per === 'month' || c.cost_per === 'quarter' ? yearlyCents(c) : null;
  return `${words ? e(words) : unknown}${year === null ? '' : under(`${dollars(year)} a year`)}${under(c.price_year ? `The price for ${c.price_year}` : '')}${under(c.cost_note || '')}`;
}

const paperBadge = (c: VendorContract) => `<span class="badge${c.paper === 'signed' ? '' : c.paper === 'unsigned' ? ' waiting' : ' cat'}">${{ signed: 'Signed copy', unsigned: 'Not signed', none: 'Nothing' }[c.paper]}</span>`;

function table(views: ContractView[], today: string, caption: string): string {
  const rows = views.map((v) => {
    const c = v.contract;
    return `<tr><td class="contract"><a href="${contractHref(c.id)}">${e(c.service)}</a>${under(c.vendor)}</td><td class="when">${endsCell(v)}</td><td class="when">${noticeCell(v, today)}</td><td class="cost">${costCell(c)}</td><td>${paperBadge(c)}</td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table><caption class="sr">${e(caption)}</caption><thead><tr><th scope="col">Contract</th><th scope="col">Ends</th><th scope="col">Give notice by</th><th scope="col">Price</th><th scope="col">On file</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/** What the running contracts come to in a year, and how many that leaves out. */
function yearLine(views: ContractView[], today: string): string {
  const live = views.filter((v) => v.phase === 'current');
  // A whole job's price from an earlier year is the last one known, not something being paid now.
  const past = (c: VendorContract) => c.cost_per === 'term' && !c.ends_on && c.price_year !== null && c.price_year < Number(today.slice(0, 4));
  const known = live.map((v) => (past(v.contract) ? null : yearlyCents(v.contract))).filter((n): n is number => n !== null);
  if (!known.length) return '';
  const left = live.length - known.length;
  // The work may be going on without a contract, so the total says that it isn't in there.
  const over = views.filter((v) => v.phase === 'ended' && v.look).length;
  return ` The ones running now that have a set price come to about ${dollars(known.reduce((s, n) => s + n, 0))} a year.${left ? ` ${left} more ${left === 1 ? 'varies or has' : 'vary or have'} no yearly price here.` : ''}${over ? ` ${over} that ended with nothing newer ${over === 1 ? "isn't" : "aren't"} counted.` : ''}`;
}

export function contractsPage(pack: Pack, ctx: BoardContext, views: ContractView[]): string {
  const add = ctx.canAct ? `<a class="btn" href="${CONTRACTS}/new">Add a contract</a>` : '';
  const actions = `<div class="titlebar"><h1>Contracts</h1><div class="actions">${add}${views.length ? `<a class="btn outline" href="${PRICES}">Price history</a><a class="btn outline" href="${CONTRACTS}.csv">Download as a spreadsheet</a>` : ''}</div></div>`;
  const off = `<p><a href="${CONTRACTS}?show=archived">Archived contracts</a></p>`;
  if (!views.length) {
    return shell(pack, ctx, CONTRACTS, 'Contracts', `${actions}<p>Add each vendor contract to see what ends when, how much notice it takes and what it costs. Leave out what you don't know yet. It shows as unknown until someone finds it.</p>${off}`, STYLE);
  }
  const groups = contractGroups(views, ctx.today);
  const ordered = groups.flatMap((g) => g.views);
  const looks = ordered.filter((v) => v.look).sort((a, b) => a.look!.when.localeCompare(b.look!.when));
  const cards = looks.length
    ? `<section aria-labelledby="h-look"><h2 id="h-look">Needs a look</h2><ul class="needs">${looks.map((v) => `<li class="need ${v.look!.tone}"><p class="label">${e(v.look!.label)}</p><h3>${e(v.contract.service)}</h3><p>${e(`${v.contract.vendor}. ${v.look!.text}`)}</p><a class="btn outline" href="${contractHref(v.contract.id)}">Open contract<span class="sr">: ${e(v.contract.service)}</span></a></li>`).join('')}</ul></section>`
    : '';
  // One that something newer has taken over from is history.
  const live = ordered.filter((v) => v.phase !== 'ended' || v.look);
  const earlier = ordered.filter((v) => !live.includes(v));
  const gaps = contractGaps(ordered);
  const inner = `${actions}
<p>${live.length} contract${live.length === 1 ? '' : 's'}${earlier.length ? `, and ${earlier.length} earlier one${earlier.length === 1 ? '' : 's'}` : ''}.${e(yearLine(views, ctx.today))}</p>
${cards}
<section aria-labelledby="h-when"><h2 id="h-when">What ends when</h2>${timeline(groups, ctx.today)}</section>
<section aria-labelledby="h-all"><h2 id="h-all">Each contract</h2>${table(live, ctx.today, 'Contracts, the soonest date to act on first')}
${earlier.length ? `<details><summary>Earlier contracts (${earlier.length})</summary>${table(earlier, ctx.today, 'Contracts that a newer one took over from')}</details>` : ''}</section>
${gaps.length ? `<section class="card" aria-labelledby="h-gaps"><h2 id="h-gaps">What we don't have yet</h2><p>Ask the manager or the vendor for these.</p><ul class="gaps">${gaps.map((g) => `<li><strong>${e(g.what)}:</strong> ${e(g.names.join('; '))}</li>`).join('')}</ul></section>` : ''}
${off}`;
  return shell(pack, ctx, CONTRACTS, 'Contracts', inner, STYLE);
}

// What each thing has cost over the years.

/** "4%" or "0.6%", and whole numbers from 10 up. */
const percent = (n: number) => `${Math.abs(n) >= 10 ? Math.round(Math.abs(n)) : Number(Math.abs(n).toFixed(1))}%`;

/** How a price differs from the last one known. `above` is the row before it, which needs no name. */
function changeCell({ change }: PricePoint, above: PricePoint | undefined): string {
  if (!change) return '';
  const than = change.from === above || !change.from.when ? '' : ` ${change.cents ? 'than' : 'as'} ${change.from.when}`;
  if (!change.cents) return `The same${under(than.trim())}`;
  return `${change.cents > 0 ? 'Up' : 'Down'} ${percent(change.percent)}${under(`${dollars(Math.abs(change.cents))} a year ${change.cents > 0 ? 'more' : 'less'}${than}`)}`;
}

/** The prices of one thing as a table. `here` is the contract whose page it's on. */
function priceTable(h: PriceHistory, here?: number): string {
  const most = Math.max(...h.points.map((p) => p.yearly ?? 0));
  const rows = h.points.map((p, i) => {
    const c = p.view.contract;
    const when = e(p.when || 'No date');
    const name = c.id === here ? `<strong>${when}</strong>` : `<a href="${contractHref(c.id)}">${when}<span class="sr">: ${e(c.service)} with ${e(c.vendor)}</span></a>`;
    const words = costWords(c);
    // A bar as long as the price for a year, against the highest one here.
    const size = p.yearly && most ? `<span class="size" aria-hidden="true"><i${p.view.phase === 'upcoming' ? ' class="upcoming"' : ''} style="width:${pct((p.yearly / most) * 100)}"></i></span>` : '';
    const year = p.yearly !== null && (c.cost_per === 'month' || c.cost_per === 'quarter') ? under(`${dollars(p.yearly)} a year`) : '';
    return `<tr><td class="when">${name}${under(c.vendor)}${under(p.view.phase === 'upcoming' ? "Hasn't started" : '')}</td><td class="cost">${words ? e(words) : unknown}${year}${size}${under(c.cost_note || '')}</td>${most ? `<td>${changeCell(p, h.points[i - 1])}</td>` : ''}</tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="prices"><caption class="sr">${e(`${h.service} prices, oldest first`)}</caption><thead><tr><th scope="col">When</th><th scope="col">Price</th>${most ? '<th scope="col">Change</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function overallLine({ overall }: PriceHistory): string {
  if (!overall) return '';
  const { first, last } = overall;
  const words = Math.abs(overall.percent) < 0.05 ? 'the same' : `${overall.percent > 0 ? 'up' : 'down'} ${percent(overall.percent)}${last.yearly ? `, or about ${percent(overall.perYear)} a year` : ''}`;
  return `<p>${e(`From ${dollars(first.yearly!)} a year (${first.when}) to ${dollars(last.yearly!)} (${last.when}): ${words}.`)}</p>`;
}

export function pricesPage(pack: Pack, ctx: BoardContext, histories: PriceHistory[]): string {
  const [several, single] = [histories.filter((h) => h.points.length > 1), histories.filter((h) => h.points.length === 1)];
  const inner = `<p class="label"><a href="${CONTRACTS}">Contracts</a></p><h1>Price history</h1>
${several.length
    ? `<p>What each thing has cost from one contract to the next, oldest first. A contract can cover more or less than the one before it, so open it and read its notes before you compare.</p>`
    : `<p>Nothing here has two contracts to compare yet. Add last year's under the same name as this year's, and both prices show here.</p>`}
${several.map((h, i) => `<section aria-labelledby="h-p${i}"><h2 id="h-p${i}">${e(h.service)}</h2>${overallLine(h)}${priceTable(h)}</section>`).join('\n')}
${single.length ? `<p class="meta">${e(`With one contract so far: ${single.map((h) => h.service).join(', ')}.`)}</p>` : ''}`;
  return shell(pack, ctx, CONTRACTS, 'Price history', inner, STYLE);
}

export function archivedContractsPage(pack: Pack, ctx: BoardContext, views: ContractView[]): string {
  const inner = `<p class="label"><a href="${CONTRACTS}">Contracts</a></p><h1>Archived contracts</h1>
${views.length ? `<p>Open one to see its history or bring it back.</p>${table(views, ctx.today, 'Archived contracts')}` : '<p>No contracts have been archived.</p>'}`;
  return shell(pack, ctx, CONTRACTS, 'Archived contracts', inner, STYLE);
}

/** Names already in use, offered while typing, so contracts for the same thing are named the same. */
export interface ContractNames {
  services: string[];
  vendors: string[];
}

function contractForm(ctx: BoardContext, values: ContractValues, names: ContractNames, action: string, button: string, revision?: number): string {
  const id = (key: ContractKey) => `c-${key.replace(/_/g, '-')}`;
  const label = (key: ContractKey, hint = '') => `<label for="${id(key)}">${e(contractLabel(key))}${hint ? `<span class="hint">${e(hint)}</span>` : ''}</label>`;
  const input = (key: ContractKey, hint = '', extra = '', list?: string[]) =>
    `<div>${label(key, hint)}<input id="${id(key)}" name="${key}" type="text" maxlength="${limitOf(key)}" value="${e(values[key])}"${extra}${list?.length ? ` list="${id(key)}-list"` : ''}>${list?.length ? `<datalist id="${id(key)}-list">${list.map((x) => `<option value="${e(x)}"></option>`).join('')}</datalist>` : ''}</div>`;
  const date = (key: ContractKey) => `<div>${label(key)}<input id="${id(key)}" name="${key}" type="date" value="${e(values[key])}"></div>`;
  const menu = (key: ContractKey, choices: Record<string, string>, none: string | null, hint = '') =>
    `<div>${label(key, hint)}<select id="${id(key)}" name="${key}">${none === null ? '' : `<option value="">${e(none)}</option>`}${Object.entries(choices).map(([v, words]) => `<option value="${v}"${v === values[key] ? ' selected' : ''}>${e(words)}</option>`).join('')}</select></div>`;
  const long = (key: ContractKey, hint = '') => `<div>${label(key, hint)}<textarea id="${id(key)}" name="${key}" maxlength="${limitOf(key)}" style="min-height:110px">${e(values[key])}</textarea></div>`;
  return `<form method="post" action="${e(action)}" class="stack"${formType(ctx)}><input type="hidden" name="form-action" value="save">${revision === undefined ? '' : `<input type="hidden" name="form-seen" value="${revision}">`}
<p class="meta">Leave a box empty when no document says. It shows as unknown, not as a guess.</p>
${input('service', 'Such as Landscaping. Name next year\'s contract the same, so the two follow each other.', ' required', names.services)}
${input('vendor', '', ' required', names.vendors)}
<fieldset><legend>When it ends</legend><div class="two">${date('starts_on')}${date('ends_on')}</div>
${menu('at_end', AT_END, 'Unknown')}
${input('notice_days', 'How many days ahead someone has to say so to end it, such as 30.', ' inputmode="numeric"')}
${input('notice', 'In the contract\'s words, such as "in writing, by certified mail".')}</fieldset>
<fieldset><legend>What it costs</legend><div class="two">${input('cost', '', ' inputmode="decimal"')}${menu('cost_per', COST_PER, 'Unknown')}</div>
${input('price_year', 'Only when the dates above aren\'t known, such as 2027. It keeps older prices in order.', ' inputmode="numeric"')}
${input('cost_note', 'Such as hourly rates, or how it is split.')}
${input('budget_line', 'The number or name of each line that pays for it in the manager\'s financial report, with commas between them.')}</fieldset>
<fieldset><legend>The paperwork</legend>${menu('paper', PAPER, null)}
${documentsBox(ctx, { id: id('links'), label: contractLabel('links'), value: values.links, hint: 'One per line. Write a name before each address, such as "Signed contract: https://…".', limit: limitOf('links') })}
${long('note', 'Where the dates and the price come from, and what is still open.')}</fieldset>
<div><button class="btn" type="submit">${e(button)}</button></div></form>`;
}

export const emptyValues = (): ContractValues => ({ ...(Object.fromEntries(CONTRACT_FIELDS.map(([key]) => [key, ''])) as ContractValues), paper: 'none' });

export function newContractPage(pack: Pack, ctx: BoardContext, values: ContractValues, names: ContractNames, problems: string[] = [], after = ''): string {
  const inner = `<p class="label"><a href="${CONTRACTS}">Contracts</a></p><h1>Add a contract</h1>${problemsBox(problems)}
${after ? `<p class="callout">${e(after)}</p>` : ''}${contractForm(ctx, values, names, `${CONTRACTS}/new`, 'Add the contract')}`;
  return shell(pack, ctx, CONTRACTS, 'Add a contract', inner, STYLE);
}

export function contractPage(pack: Pack, ctx: BoardContext, v: ContractView, changes: ChangeRow[], names: ContractNames, prices: PriceHistory | undefined, options: { problems?: string[]; values?: ContractValues; saved?: boolean; wholeHistory?: boolean; files?: BoardFile[] } = {}): string {
  const { problems = [], values, saved, wholeHistory } = options;
  const c = v.contract;
  const here = contractHref(c.id);
  const fact = (label: string, html: string) => (html ? `<dt>${e(label)}</dt><dd>${html}</dd>` : '');
  const facts = [
    fact('Vendor', e(c.vendor)),
    fact('Starts', c.starts_on ? e(dayLabel(c.starts_on)) : unknown),
    fact('Ends', endsCell(v)),
    fact('Give notice by', noticeCell(v, ctx.today)),
    fact('Price', costCell(c)),
    fact('Budget lines', e(c.budget_line || '')),
    fact('The copy we have', e(PAPER[c.paper])),
    filesFact(pack, options.files, here, ctx.canAct),
    fact('Documents', c.links ? linkList(c.links) : ''),
    fact('What comes after', v.next ? `<a href="${contractHref(v.next.id)}">${e(v.next.vendor)}${startWords(v.next) ? `, ${e(startWords(v.next))}` : ''}</a>` : ''),
    fact('Notes', e(c.note || '')),
  ].join('');
  const edit = ctx.canAct
    ? `<details${problems.length ? ' open' : ''}><summary>Change this contract</summary>${problemsBox(problems)}${contractForm(ctx, values || valuesOf(c), names, here, 'Save changes', c.revision)}</details>`
    : '';
  const next = ctx.canAct && !c.archived && !v.next ? `<a class="btn outline" href="${CONTRACTS}/new?after=${c.id}">Add the one that comes next</a>` : '';
  const archive = ctx.canAct
    ? `<form method="post" action="${here}"><input type="hidden" name="form-action" value="${c.archived ? 'restore' : 'archive'}"><button class="btn outline" type="submit">${c.archived ? 'Bring back to the list' : 'Archive this contract'}</button></form>`
    : '';
  const inner = `<p class="label"><a href="${CONTRACTS}">Contracts</a></p>
<h1>${e(c.service)}: ${e(c.vendor)}</h1>
${c.archived ? '<p class="callout">This contract is archived.</p>' : ''}${saved ? '<p role="status" class="callout">Saved.</p>' : ''}
${v.look && !c.archived ? `<p class="callout"><strong>${e(v.look.label)}.</strong> ${e(v.look.text)}</p>` : ''}
<section class="card"><dl class="facts contract-facts">${facts}</dl></section>
${prices && prices.points.length > 1 ? `<section aria-labelledby="h-prices"><h2 id="h-prices">Price over the years</h2>${overallLine(prices)}${priceTable(prices, c.id)}<p><a href="${PRICES}">Price history of every contract</a></p></section>` : ''}
${edit}<div class="actions">${next}${archive}</div>
<section aria-labelledby="h-hist"><h2 id="h-hist">History</h2>${historyList(pack, changes, wholeHistory ? null : `${here}?history=all#h-hist`, contractLabel)}</section>`;
  return shell(pack, ctx, CONTRACTS, contractName(v), inner, `${STYLE}.contract-facts dd small{display:block;color:var(--muted)}`);
}
