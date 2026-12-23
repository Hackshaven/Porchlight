// Weather in the board room: the snow and hail days on the calendar, a page for each day, and the
// climate page. The numbers are NOAA's, brought in by scripts/weather.ts (docs/climate.md). What
// they mean for this board is the pack's to say, and shows under the day it was written.

import type { ClimateSection, Pack, SnowAgreement, WeatherPack } from './types.ts';
import { escapeHtml as e, inline } from './markdown.ts';
import { dayOf, daysBetween, showDate } from './clocks.ts';
import { timeZoneOf } from './requests.ts';
import { stampText } from './pages-requests.ts';
import { shell, type BoardContext, type DayMark } from './pages-board.ts';
import {
  agreementOn, countWinters, depthOf, noSnow, NOTE_MAX, winterName, winterOf,
  type FactId, type FactStamps, type FloodDay, type HailDay, type SnowDay, type Spread, type WeatherDay, type WeatherFacts, type WeatherNote,
} from './weather.ts';
import { freezeChart, hailChart, MONTHS, rainChart, shortDay, snowChart, WEATHER_CHART_STYLE, windChart } from './weather-charts.ts';

export const CLIMATE = '/desk/board/climate';
export const WEATHER_DAY = '/desk/board/calendar/weather';
export const weatherHref = (day: string) => `${WEATHER_DAY}/${day}`;

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
const middleOf = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1];
const inches = (n: number) => `${n} in`;
/** Snow is read to a tenth, so 3 inches is written 3.0. */
const snowed = (n: number) => `${n.toFixed(1)} in`;
/** Such as "2 inches". */
const deep = (n: number) => `${n} inch${n === 1 ? '' : 'es'}`;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Such as "Jan 18, 2025". */
const dated = (day: string) => `${shortDay(day.slice(5))}, ${day.slice(0, 4)}`;
const long = (day: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${day}T00:00:00Z`));
const listed = (items: string[]) => (items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const away = (miles: number) => `${Math.round(miles) || 'under 1'} mile${Math.round(miles) === 1 ? '' : 's'}`;
const off = (miles: number) => (miles < 0.1 ? 'under 0.1 miles' : `${miles} miles`);
/** Hail sizes are kept in inches: 1.75 stays, 2.5 stays, 1 loses its zeros. */
const stone = (n: number) => String(Math.round(n * 100) / 100);

/** How deep a day's snow was under the agreement that covered it, in words. */
function depthText(a: SnowAgreement | undefined, amount: number): { deep: boolean; text: string } {
  if (!a) return { deep: false, text: '' };
  const depth = depthOf(a, amount);
  return { deep: depth !== 'below', text: { emergency: 'emergency depth', plow: 'plow depth', shovel: 'shovel depth', below: 'below shovel depth' }[depth] };
}

// On the calendar.

/** What the month calendar shows for each day with weather. */
export function dayMarks(pack: Pack, days: WeatherDay[], notes: Array<{ day: string; text: string }>): Map<string, DayMark> {
  const out = new Map<string, DayMark>();
  const noted = new Map(notes.map((n) => [n.day, n.text]));
  for (const d of days) {
    const mark = out.get(d.day) ?? { cells: '', pill: '', labels: [], lines: '', strong: false };
    const link = (text: string) => `<a href="${weatherHref(d.day)}">${e(text)}</a>`;
    if (d.kind === 'snow') {
      const depth = depthText(agreementOn(pack.weather, d.day), d.amount);
      mark.cells += `<span class="w${depth.deep ? ' deep' : ''}">${snowed(d.amount)} snow${depth.text ? `<small>${depth.text}</small>` : ''}</span>`;
      mark.pill ||= snowed(d.amount);
      mark.strong ||= depth.deep;
      mark.labels.push(`${d.amount} inches of snow${depth.text ? `, ${depth.text}` : ''}`);
      mark.lines += `<div>${link(`Snow: ${snowed(d.amount)}`)}${depth.text ? ` <span class="badge${depth.deep ? '' : ' cat'}">${depth.text}</span>` : ''}${noted.has(d.day) ? `<small>${e(noted.get(d.day)!)}</small>` : ''}</div>`;
    } else if (d.kind === 'hail') {
      mark.cells += `<span class="w${d.amount >= 1 ? ' deep' : ''}">Hail, ${stone(d.amount)} in</span>`;
      mark.pill ||= 'Hail';
      mark.strong ||= d.amount >= 1;
      mark.labels.push(`hail up to ${stone(d.amount)} inches`);
      mark.lines += `<div>${link(`Hail reported nearby: up to ${inches(Number(stone(d.amount)))}`)}</div>`;
    } else {
      mark.cells += '<span class="w">Flood report</span>';
      mark.pill ||= 'Flood';
      mark.labels.push('a flood report nearby');
      mark.lines += `<div>${link(`Flood reported ${d.amount} miles away`)}</div>`;
    }
    out.set(d.day, mark);
  }
  return out;
}

// One day.

export interface WeatherDayView {
  day: string;
  days: WeatherDay[];
  /** Snow on the days around it. */
  around: SnowDay[];
  before: string | null;
  after: string | null;
  facts: WeatherFacts;
  stamps: Partial<Record<FactId, FactStamps>>;
  notes: WeatherNote[];
}

/** The unbroken run of snow days that `day` is part of. */
function storm(around: SnowDay[], day: string): SnowDay[] {
  const at = around.findIndex((d) => d.day === day);
  if (at < 0) return [];
  let [from, to] = [at, at];
  while (from > 0 && daysBetween(around[from - 1].day, around[from].day) === 1) from--;
  while (to < around.length - 1 && daysBetween(around[to].day, around[to + 1].day) === 1) to++;
  return around.slice(from, to + 1);
}

function snowPart(pack: Pack, v: WeatherDayView, snow: SnowDay): string {
  const names = new Map((v.facts.gauges?.list || []).map((g) => [g.id, g]));
  const rows = snow.detail
    .map(([id, amount]) => ({ amount, gauge: names.get(id) }))
    .sort((a, b) => (a.gauge?.miles ?? 99) - (b.gauge?.miles ?? 99))
    .map((r) => `<tr><th scope="row">${e(r.gauge?.name || 'A gauge nearby')}</th><td>${r.gauge ? off(r.gauge.miles) : ''}</td><td>${snowed(r.amount)}</td></tr>`).join('');
  const read = snow.detail.map(([, a]) => a);
  const agreement = agreementOn(pack.weather, v.day);
  const depth = depthText(agreement, snow.amount);
  const terms = agreement ? [`shovel at ${inches(agreement.shovel)}`, ...(agreement.plow ? [`plow at ${inches(agreement.plow)}`] : []), ...(agreement.emergency ? [`emergency at ${inches(agreement.emergency)}`] : [])].join(', ') : '';
  const under = agreement
    ? `<p>That is <strong>${depth.text}</strong> under the ${e(agreement.label)} (${terms}).</p>`
    : pack.weather?.agreements?.length ? '<p>No snow agreement on file covers this day.</p>' : '';
  const run = storm(v.around, v.day);
  const whole = run.length > 1
    ? `<p>It was part of a storm that lasted ${run.length} readings: ${run.map((d) => (d.day === v.day ? `${shortDay(d.day.slice(5))} ${snowed(d.amount)}` : `<a href="${weatherHref(d.day)}">${shortDay(d.day.slice(5))}</a> ${snowed(d.amount)}`)).join(', ')}. Together that is ${Math.round(run.reduce((n, d) => n + d.amount, 0) * 10) / 10} inches.</p>`
    : '';
  return `<section class="card" aria-labelledby="h-snow"><h2 id="h-snow">Snow</h2>
<p class="figure"><b>${snowed(snow.amount)}</b> ${snow.detail.length === 1 ? 'at the one gauge that reported' : `is the middle reading of ${snow.detail.length} gauges, which ran from ${Math.min(...read).toFixed(1)} to ${Math.max(...read).toFixed(1)}`}</p>
${under}${whole}
<div class="table-wrap"><table><caption class="sr">Each gauge's reading</caption><thead><tr><th scope="col">Gauge</th><th scope="col">Distance</th><th scope="col">New snow</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="meta">Volunteers read their gauges at about 7 AM, so most of this snow usually fell the day before. Drifts and shade can leave more or less at any one spot.</p></section>`;
}

const hailPart = (hail: HailDay): string => `<section class="card" aria-labelledby="h-hail"><h2 id="h-hail">Hail</h2>
<p class="figure"><b>${stone(hail.amount)} in</b> is the largest hail reported within 3 miles</p>
<div class="table-wrap"><table><caption class="sr">Each hail report</caption><thead><tr><th scope="col">Size</th><th scope="col">Distance</th><th scope="col">Near</th><th scope="col">Who reported it</th></tr></thead><tbody>${[...hail.detail].sort((a, b) => b.size - a.size).map((r) => `<tr><td>${stone(r.size)} in</td><td>${off(r.miles)}</td><td>${e(r.place)}</td><td>${e(r.source)}</td></tr>`).join('')}</tbody></table></div>
<p class="meta">These are reports from people, so a storm can go unreported, and hail can differ from one block to the next. Have the roofs looked at after hail of an inch or more, and keep the date for a claim.</p></section>`;

const floodPart = (flood: FloodDay): string => `<section class="card" aria-labelledby="h-flood"><h2 id="h-flood">Flooding reported nearby</h2>
<ul>${flood.detail.map((r) => `<li><strong>${e(r.type)}, ${r.miles} miles away${r.place ? ` (${e(r.place)})` : ''}.</strong> ${e(r.text)}</li>`).join('')}</ul></section>`;

const lookup = (day = ''): string => `<form method="get" action="${WEATHER_DAY}" class="lookup"><div><label for="w-day">Look up a day<span class="hint">Such as the date on a snow invoice.</span></label><input id="w-day" name="day" type="date" value="${e(day)}" required></div><button class="btn outline" type="submit">Look it up</button></form>`;

/** What the records say about a day with nothing on it. Only a day they cover can be called clear. */
function nothing(v: WeatherDayView, today: string): string {
  if (v.day > today) return '<p class="callout">That day is still ahead.</p>';
  const { gauges, storms } = v.facts;
  const [read, reported] = [v.stamps.gauges?.through, v.stamps.storms?.through];
  const snow = {
    none: '<strong>No snow.</strong> The middle reading of the gauges nearby was under a tenth of an inch.',
    late: `The gauges' records haven't reached this day yet.${read ? ` They run through ${dated(read)}, and new ones arrive each morning.` : ''}`,
    before: `The snow records nearby start on ${dated(gauges?.snow?.from || v.day)}, so they can't say whether it snowed on this day.`,
    gap: "No gauge nearby has a snow reading for this day, so the records can't say whether it snowed.",
  }[noSnow(gauges, read, v.day)];
  const hail = !storms || !reported ? ''
    : v.day > reported ? ` NOAA's hail and flood reports run through ${dated(reported)}, so they haven't reached this day yet.`
    : v.day < `${storms.from}-01-01` ? ` The hail and flood reports here start in ${storms.from}.`
    : ' No hail or flood was reported near here.';
  return `<p class="callout">${snow}${hail}</p>`;
}

export function weatherDayPage(pack: Pack, ctx: BoardContext, v: WeatherDayView, saved = false): string {
  const parts = v.days.map((d) => (d.kind === 'snow' ? snowPart(pack, v, d) : d.kind === 'hail' ? hailPart(d) : floodPart(d))).join('\n');
  const none = parts ? '' : nothing(v, ctx.today);
  const near = [v.before ? `<a class="btn outline" href="${weatherHref(v.before)}">Snow day before<span class="sr"> it, ${dated(v.before)}</span></a>` : '', v.after ? `<a class="btn outline" href="${weatherHref(v.after)}">Snow day after<span class="sr"> it, ${dated(v.after)}</span></a>` : ''].join('');
  const current = v.notes[0]?.text || '';
  const earlier = v.notes.length > 1 || (v.notes.length && !current)
    ? `<details><summary>History (${v.notes.length})</summary><ul class="history">${v.notes.map((n) => `<li>${n.text ? e(n.text) : '<em>Cleared</em>'} <span class="meta">${e(n.actor)}, ${e(stampText(pack, n.at))}</span></li>`).join('')}</ul></details>`
    : '';
  const written = current ? `<p>${e(current)}</p><p class="meta">${e(v.notes[0].actor)}, ${e(stampText(pack, v.notes[0].at))}</p>` : ctx.canAct ? '' : '<p>Nothing written yet.</p>';
  const form = ctx.canAct && v.day <= ctx.today
    ? `<form method="post" action="${weatherHref(v.day)}" class="stack"><div><label for="w-note">${current ? 'Change it' : 'What was billed or done for this day?'}<span class="hint">Such as "Invoice 114 for $1,200 says 6 inches." Leave out names and unit numbers.</span></label><textarea id="w-note" name="text" maxlength="${NOTE_MAX}" style="min-height:90px">${e(current)}</textarea></div><div><button class="btn" type="submit">Save</button></div></form>`
    : '';
  const title = v.days.some((d) => d.kind === 'snow') || !v.days.length ? 'Snow' : v.days[0].kind === 'hail' ? 'Hail' : 'Flooding';
  const inner = `<p class="label"><a href="/desk/board/calendar?month=${v.day.slice(0, 7)}">Calendar</a></p>
<h1>${title} on ${e(long(v.day))}</h1>
${saved ? '<p role="status" class="callout">Saved.</p>' : ''}${none}${parts}
<section class="card" aria-labelledby="h-billed"><h2 id="h-billed">Our records</h2>${written}${form}${earlier}</section>
<div class="actions">${near}<a class="btn outline" href="${CLIMATE}">The climate page</a></div>
${lookup()}
<p class="meta">From NOAA's daily records and storm reports. This describes past weather. It isn't proof for an insurance claim.</p>`;
  return shell(pack, ctx, '/desk/board/calendar', `${title} on ${dated(v.day)}`, inner, STYLE);
}

// The climate page.

const STYLE = `${WEATHER_CHART_STYLE}
.board-main{--brand-2:color-mix(in srgb,var(--brand) 60%,var(--raised))}
.climate>section{border-top:1px solid var(--line);padding:28px 0 12px}
.climate>section>h2{font-size:27px;max-width:26em;text-wrap:balance}
.climate p{max-width:70ch}
.climate .card h3{font-size:18px;margin:0}
.climate .card p{margin:4px 0 0}
.climate .src{font-size:14px;color:var(--muted);max-width:none}
.jump{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:16px 0 24px;padding:0}
.stats{list-style:none;margin:0 0 16px;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:12px}
.stats li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px;font-size:15px;color:var(--muted)}
.stats b{display:block;font:700 30px/1.15 var(--display);color:var(--brand);margin-bottom:4px}
@media (max-width:520px){.stats{grid-template-columns:1fr 1fr}.stats li{padding:12px}.stats b{font-size:25px}}
.points{background:var(--tint);border-radius:6px;padding:16px 22px;margin:0 0 16px}
.points h3{font-size:18px;margin:0 0 6px}
.points h3 small{font:400 14px var(--body);color:var(--muted);margin-left:6px}
.points ul{margin:0;padding-left:20px;max-width:80ch}
.points li{margin:7px 0}
.climate .seg{display:flex;width:fit-content;margin:0 0 12px}
@media (max-width:760px){.climate .seg{flex-direction:column;width:auto}.climate .seg li+li{border-left:0;border-top:1px solid var(--brand)}.climate .seg a{width:100%;line-height:1.25;padding:6px 16px}}
.figure b{font:700 34px/1 var(--display);color:var(--brand);margin-right:6px}
.lookup{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px;margin:20px 0}
.lookup label{font-weight:700}.lookup .hint{display:block;font-weight:400;color:var(--muted);font-size:15px}
.climate .stack-table :is(td,th){vertical-align:middle}
.climate td.n,.climate th.n{white-space:nowrap;font-variant-numeric:tabular-nums}
.heat{table-layout:fixed;border-spacing:3px;border-collapse:separate}
.heat th,.heat td{border:0;padding:10px 2px;text-align:center;vertical-align:middle;font-variant-numeric:tabular-nums}
.heat thead th{padding:2px;text-transform:none;letter-spacing:0;font-size:14px}
.heat th:first-child{width:130px;text-align:left;font-size:15px}
.heat td{border-radius:4px}
.heat .h1{background:color-mix(in srgb,var(--brand) 9%,var(--raised))}.heat .h2{background:color-mix(in srgb,var(--brand) 24%,var(--raised))}.heat .h3{background:color-mix(in srgb,var(--brand) 42%,var(--raised))}.heat .h4{background:color-mix(in srgb,var(--brand) 84%,var(--raised));color:var(--on-brand)}.heat .h5{background:var(--brand);color:var(--on-brand)}
.heat abbr{text-decoration:none}
@media (max-width:640px){.board-main table.heat th[scope=row]{white-space:normal}.heat th:first-child{width:74px;font-size:13px}.heat{border-spacing:2px;font-size:13px}.heat th,.heat td{padding:9px 0}.heat thead th{font-size:12px}.heat abbr span{display:none}}
@media (max-width:600px){.climate .stack-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.climate .stack-table tr{display:block;padding:10px 0;border-bottom:1px solid var(--line)}.climate .stack-table :is(td,th[scope=row]){display:block;border:0;padding:2px 0}.climate .bills tr{display:flex;flex-wrap:wrap;align-items:center;gap:0 14px;padding:4px 0 8px}.climate .bills td:last-child{flex-basis:100%}}
`;

export interface ClimateView {
  facts: WeatherFacts;
  stamps: Partial<Record<FactId, FactStamps>>;
  snow: Array<{ day: string; amount: number }>;
  storms: Array<HailDay | FloodDay>;
  notes: WeatherNote[];
  /** The shovel depth asked for, in inches. */
  depth: number | null;
}

/** The depths to choose from: each one an agreement has used, oldest first. */
export function depthChoices(weather: WeatherPack | undefined): Array<{ depth: number; plow: number; label: string }> {
  const out = new Map<number, { depth: number; plow: number; label: string }>();
  for (const a of [...(weather?.agreements || [])].sort((x, y) => x.from.localeCompare(y.from))) {
    out.delete(a.shovel);
    out.set(a.shovel, { depth: a.shovel, plow: a.plow ?? a.shovel + 2, label: a.label });
  }
  return out.size ? [...out.values()] : [2, 3].map((depth) => ({ depth, plow: 4, label: '' }));
}

/** "the least of the 25 on record", "the 3rd most of 25", or nothing when it's in the middle. */
function standing(value: number, all: number[], low: string, high: string): string {
  const below = all.filter((v) => v < value).length;
  const above = all.filter((v) => v > value).length;
  const nth = ['', 'second ', 'third '];
  if (below < 3 && below < above) return `the ${nth[below]}${low} of the ${all.length} on record`;
  if (above < 3) return `the ${nth[above]}${high} of the ${all.length} on record`;
  return '';
}

function points(pack: Pack, id: ClimateSection): string {
  const notes = pack.weather?.notes;
  const mine = notes?.sections[id]?.points || [];
  return mine.length ? `<div class="points"><h3>For the board <small>written ${dated(notes!.written)}</small></h3><ul>${mine.map((p) => `<li>${inline(p)}</li>`).join('')}</ul></div>` : '';
}

/** A section with its heading: the community's own if it wrote one, or what the numbers say. */
function section(pack: Pack, id: ClimateSection, says: string, body: string, source: string): string {
  return `<section id="${id}" aria-labelledby="h-${id}"><h2 id="h-${id}">${e(pack.weather?.notes?.sections[id]?.title || says)}</h2>
${body}${points(pack, id)}
<p class="src">${source}</p></section>`;
}

const stats = (list: Array<[figure: string, words: string]>) => `<ul class="stats">${list.map(([b, words]) => `<li><b>${e(b)}</b>${e(words)}</li>`).join('')}</ul>`;
const key = (list: Array<[cls: string, words: string]>) => `<ul class="key">${list.map(([cls, words]) => `<li><i class="${cls}"></i>${e(words)}</li>`).join('')}</ul>`;

function snowSection(pack: Pack, v: ClimateView, today: string, through: (id: FactId) => string): string {
  const { gauges } = v.facts;
  if (!gauges?.winters.length) return '';
  const choices = depthChoices(pack.weather);
  const now = agreementOn(pack.weather, today)?.shovel;
  const chosen = choices.find((c) => c.depth === v.depth) || choices.find((c) => c.depth === now) || choices[choices.length - 1];
  const depths = choices.map((c) => c.depth);
  const winters = countWinters(v.snow, gauges.winters, [chosen.depth, chosen.plow, ...depths]);
  const all = winters.map((w) => w.days[0]);
  const plows = winters.map((w) => w.days[1]);
  const totals = winters.map((w) => w.total);
  const last = winters[winters.length - 1];
  const usual = depths.map((_, i) => Math.round(mean(winters.map((w) => w.days[2 + i])))).sort((a, b) => a - b);
  const [few, many] = [usual[0], usual[usual.length - 1]];
  const year = winterOf(today);
  const current = gauges.winters.includes(year) ? null : countWinters(v.snow, [year], [chosen.depth, chosen.plow])[0];
  const rank = standing(last.total, totals, 'least', 'most');
  const seg = `<ul class="seg" aria-label="Shovel depth">${choices.map((c) => `<li><a href="${CLIMATE}?depth=${c.depth}#snow"${c === chosen ? ' aria-current="true"' : ''}>Shovel at ${deep(c.depth)}${c.label ? ` (${e(c.label)})` : ''}</a></li>`).join('')}</ul>`;
  const others = [...new Set([...depths, chosen.plow])].sort((a, b) => a - b);
  const table = countWinters(v.snow, gauges.winters, others).reverse();
  const n = winters.length;
  const body = `<p>A snow day here means that the middle reading of the gauges within ${gauges.near} miles was ${deep(chosen.depth)} or more in 24 hours. Last winter had ${count(last.days[0], 'snow day')} and ${last.total} inches in all${rank ? `, ${rank}` : ''}.</p>
${choices.length > 1 ? seg : ''}
${stats([
    [mean(all).toFixed(1), `snow days in an average winter`],
    [`${Math.min(...all)} to ${Math.max(...all)}`, 'fewest and most snow days'],
    [mean(plows).toFixed(1), `of them ${deep(chosen.plow)} or more, deep enough to plow (${Math.min(...plows)} to ${Math.max(...plows)})`],
    [`${Math.round(middleOf(totals))} in`, 'of snow in a middling winter'],
    ...(current ? [[inches(current.total), `so far this winter, with ${count(current.days[0], 'snow day')}`] as [string, string]] : []),
  ])}
<div class="card"><h3>Snow days each winter</h3>${snowChart(winters.map((w) => ({ name: winterName(w.from), days: w.days[0], plow: Math.min(w.days[1], w.days[0]), total: w.total })), mean(all), `Snow days of ${deep(chosen.depth)} or more each winter, ${winterName(winters[0].from)} to ${winterName(last.from)}. The average is ${mean(all).toFixed(1)}, and last winter had ${last.days[0]}.`)}
${key([['', `Deep enough to plow (${deep(chosen.plow)} or more)`], ['two', 'Shovel only'], ['dash', `Average, ${mean(all).toFixed(1)}`]])}
<details><summary>Show all ${n} winters as a table</summary><div class="table-wrap"><table><thead><tr><th scope="col">Winter</th><th scope="col">Total snow</th>${others.map((d) => `<th scope="col">Days of ${d} in or more</th>`).join('')}</tr></thead><tbody>${table.map((w) => `<tr><th scope="row" class="n">${winterName(w.from)}</th><td class="n">${inches(w.total)}</td>${w.days.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details></div>`;
  return section(pack, 'snow', !many ? 'Snow deep enough to shovel is rare here' : few === many ? `Plan for about ${few} snow days a winter. Last winter had ${last.days[0]}.` : `Plan for ${few} to ${many} snow days a winter, depending on the shovel depth`, body,
    `The middle reading of the volunteer gauges that reported each day, winters ${winterName(winters[0].from)} to ${winterName(last.from)}. ${through('gauges')}`);
}

const BILLS_SHOWN = 12;

function billsSection(pack: Pack, v: ClimateView, through: (id: FactId) => string): string {
  if (!v.facts.gauges) return '';
  const amounts = new Map(v.snow.map((s) => [s.day, s.amount]));
  const noted = new Map(v.notes.map((n) => [n.day, n.text]));
  const fallback = depthChoices(pack.weather)[0].depth;
  const reached = v.snow.filter((s) => s.amount >= (agreementOn(pack.weather, s.day)?.shovel ?? fallback)).map((s) => s.day);
  const days = [...new Set([...noted.keys(), ...reached.slice(-BILLS_SHOWN)])].sort().reverse().slice(0, BILLS_SHOWN);
  const rows = days.map((day) => {
    const amount = amounts.get(day);
    const depth = depthText(agreementOn(pack.weather, day), amount ?? 0);
    const none = { none: 'No snow', late: 'Not in yet', before: 'No reading', gap: 'No reading' }[noSnow(v.facts.gauges, v.stamps.gauges?.through, day)];
    return `<tr><th scope="row" class="n"><a href="${weatherHref(day)}">${dated(day)}</a></th><td class="n">${amount === undefined ? none : snowed(amount)}</td><td>${amount === undefined ? '' : depth.text}</td><td>${noted.has(day) ? e(noted.get(day)!) : '<span class="meta">Nothing written yet</span>'}</td></tr>`;
  }).join('');
  const body = `<p>Each snow and hail day is on the <a href="/desk/board/calendar">board calendar</a>. Open one to see every gauge, and write down what was billed for it. These are the latest days that were deep enough to shovel, and any other day with a note.</p>
${rows ? `<div class="table-wrap"><table class="stack-table bills"><thead><tr><th scope="col">Day</th><th scope="col">Gauges</th><th scope="col">Depth</th><th scope="col">Our records</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>No day has been deep enough to shovel yet.</p>'}
${lookup()}`;
  return section(pack, 'bills', 'Check snow bills against the gauges', body, `Gauges are read at about 7 AM, so most of the snow fell the day before the date shown. ${through('gauges')}`);
}

/** Early, mid or late in a month. */
const partOf = (day: string) => `${Number(day.slice(3)) <= 10 ? 'early' : Number(day.slice(3)) <= 20 ? 'mid' : 'late'}${Number(day.slice(3)) <= 10 || Number(day.slice(3)) > 20 ? ' ' : '-'}${MONTHS[Number(day.slice(0, 2)) - 1]}`;
/** Sorts days of a cold season, where January comes after December. */
const cold = (a: string, b: string) => (a < '07' ? `1${a}` : `0${a}`).localeCompare(b < '07' ? `1${b}` : `0${b}`);

function freezeSection(pack: Pack, v: ClimateView, through: (id: FactId) => string): string {
  const f = v.facts.freeze;
  if (!f?.stations.length) return '';
  const falls = f.stations.map((s) => s.fall[1]).sort(cold);
  const early = f.stations.map((s) => s.fall[0]).sort(cold)[0];
  const springs = f.stations.map((s) => s.spring[1]).sort();
  const lates = f.stations.map((s) => s.spring[2]).sort();
  const range = (list: string[]) => (list[0] === list[list.length - 1] ? shortDay(list[0]) : `${shortDay(list[0])} to ${shortDay(list[list.length - 1])}`);
  const card = (fall: boolean) => {
    const rows = f.stations.map((s): { name: string; days: Spread } => ({ name: s.name, days: fall ? s.fall : s.spring }));
    return `<div class="card"><h3>${fall ? 'First hard freeze in fall' : 'Last hard freeze in spring'}</h3>${freezeChart(rows, fall, `${fall ? 'First' : 'Last'} hard freeze. ${rows.map((r) => `${r.name}: ${shortDay(r.days[0])} to ${shortDay(r.days[2])}, middle year ${shortDay(r.days[1])}`).join('. ')}.`)}${key([['two', '8 years in 10 fall in this range'], ['round', 'Middle year']])}</div>`;
  };
  const latest = f.latest ? ` This latest fall's first hard freeze came on ${dated(f.latest.day)}, at ${e(f.latest.name)}.` : '';
  const body = `<p>A hard freeze (28°F) can break sprinkler lines and backflow devices. One year in ten it comes by ${shortDay(early)}. The middle year's first is ${range(falls)}, and its last is ${range(springs)}. One year in ten, the last holds off until ${range(lates)}.</p>
${card(true)}${card(false)}`;
  return section(pack, 'freeze', `Have the sprinklers drained by ${partOf(falls[0])}`, body,
    `NOAA's 1991 to 2020 normals for ${listed(f.stations.map((s) => `${e(s.name)} (${away(s.miles)})`))}. They are worked out anew every ten years.${latest} ${through('freeze')}`);
}

function seasonSection(pack: Pack, v: ClimateView, through: (id: FactId) => string): string {
  const s = v.facts.season;
  if (!s) return '';
  const whole = s.now.length === s.at.length;
  const mine = s.totals[s.totals.length - 1][1];
  const others = s.totals.slice(0, -1).map(([, t]) => t);
  const usual = mean(others);
  const [below, above] = [others.filter((t) => t < mine).length, others.filter((t) => t > mine).length];
  const same = s.totals.filter(([y, t]) => t === mine && y !== s.year).map(([y]) => y);
  const nth = ['', 'second-', 'third-'];
  const what = whole ? 'growing season' : 'start to a growing season';
  const lean = mine < usual * 0.85 ? `a drier ${what} than usual` : mine > usual * 1.15 ? `a wetter ${what} than usual` : `close to a usual ${what}`;
  const extreme = below < 3 ? `our ${nth[below]}driest` : above < 3 ? `our ${nth[above]}wettest` : '';
  const verb = extreme && same.length ? (whole ? 'tied for' : 'is tied for') : whole ? 'was' : 'is';
  const hot = whole && s.hot.length && s.hot.every((h) => h.days > h.normal * 1.2);
  const says = `${s.year} ${verb} ${extreme ? `${extreme} ${what} in ${s.totals.length} years` : lean}${hot ? ', and it ran hot' : ''}`;
  const facts: Array<[string, string]> = [
    [inches(mine), `of rain and melted snow since April 1, against ${usual.toFixed(1)} on average`],
    ...s.hot.map((h): [string, string] => [String(h.days), `days of 90°F or more at ${h.name}${whole ? '' : ' so far'} (a usual year has ${Math.round(h.normal)})`]),
    ...(s.winter ? [[inches(s.winter.inches), `from October ${s.winter.from} to March ${s.winter.from + 1}${s.winter.rank <= 3 ? `, the ${nth[s.winter.rank - 1].replace('-', ' ')}driest of ${s.winter.of}` : s.winter.rank > s.winter.of - 3 ? `, the ${nth[s.winter.of - s.winter.rank].replace('-', ' ')}wettest of ${s.winter.of}` : ''}`] as [string, string]] : []),
    ...(s.dry && s.dry.days >= 14 ? [[String(s.dry.days), `days in a row without a tenth of an inch, from ${shortDay(s.dry.from.slice(5))}`] as [string, string]] : []),
  ];
  const body = `<p>${whole ? `April through October ${s.year} brought` : 'Since April 1 we have had'} ${mine} inches of rain and melted snow against an average of ${usual.toFixed(1)}${whole ? '' : ' by this day'}.${same.length ? ` ${listed(same.map(String))} brought the same.` : ''}</p>
${stats(facts)}
<div class="card"><h3>Rain since April 1, in inches</h3>${rainChart(s, `Rain since April 1. ${s.year} reached ${mine} inches, against ${usual.toFixed(1)} on average by then.`)}${key([['now', String(s.year)], ['dash', 'Average'], ['band', '8 years in 10 fall in this band']])}
<details><summary>Show each year as a table</summary><div class="table-wrap"><table><thead><tr><th scope="col">Year</th><th scope="col">Rain since April 1${whole ? '' : ', by the same day'}</th></tr></thead><tbody>${[...s.totals].reverse().map(([y, t]) => `<tr><th scope="row">${y}</th><td>${inches(t)}</td></tr>`).join('')}</tbody></table></div></details></div>`;
  return section(pack, 'season', says, body, `The same gauges, ${s.totals[0][0]} to ${s.totals[s.totals.length - 2][0]} for the average.${s.hot.length ? " Heat: NOAA's daily records and 1991 to 2020 normals." : ''} The page keeps last year's season until May, and skips one with too many days missing. ${through('season')}`);
}

const JOB_NAMES = [['paint', 'Exterior paint'], ['stain', 'Fence stain'], ['concrete', 'Concrete']] as const;

function workSection(pack: Pack, v: ClimateView): string {
  const w = v.facts.work;
  if (!w) return '';
  const both = MONTHS.map((_, m) => w.jobs.paint.mean[m] + w.jobs.stain.mean[m]);
  const best = both.indexOf(Math.max(...both));
  const pour = MONTHS.filter((_, m) => w.jobs.concrete.mean[m] >= 20);
  const shade = (n: number) => (n > 22 ? 5 : n > 16 ? 4 : n > 9 ? 3 : n > 3 ? 2 : 1);
  const heat = `<table class="heat"><caption class="sr">Good working days in an average month</caption><thead><tr><th scope="col"><span class="sr">Job</span></th>${MONTHS.map((m) => `<th scope="col"><abbr title="${m}">${m[0]}<span>${m.slice(1, 3)}</span></abbr></th>`).join('')}</tr></thead><tbody>${JOB_NAMES.map(([id, name]) => `<tr><th scope="row">${name}</th>${w.jobs[id].mean.map((n, m) => `<td class="h${shade(n)}" title="${name}, ${MONTHS[m]}: about ${n} good days, and at least ${w.jobs[id].low[m]} in nine years out of ten">${n}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const body = `<p>Good working days in an average month, by the temperature and dryness each job needs. ${MONTHS[best]} has about ${w.jobs.paint.mean[best]} good days for paint and ${w.jobs.stain.mean[best]} for stain, and at least ${Math.min(w.jobs.paint.low[best], w.jobs.stain.low[best])} in nine years out of ten.${pour.length && pour.length < 12 ? ` Concrete has 20 or more in ${listed(pour)}.` : ''}</p>
<div class="card">${heat}</div>`;
  return section(pack, 'work', `Book painting and fence staining for ${MONTHS[best]}`, body,
    `Paint: a high of 50 to 100°F, nights of 35°F or more, a dry day, and no real rain the day before. Stain: the same, but no hotter than 90°F. Both follow <a href="https://www.sherwin-williams.com/home-builders/probuy/resources/faqs/exterior-product-application-faqs">Sherwin-Williams guidance</a>. Concrete: both nights at 40°F or more, the <a href="https://orf.od.nih.gov/TechnicalResources/Documents/Technical%20Bulletins/21TB/Cold%20Weather%20Concreting%20-%20April%202021%20Technical%20Bulletin_508%20.pdf">American Concrete Institute's cold-weather line</a>, and little rain. Temperatures at ${e(w.name)} with rain from the gauges nearby, ${w.from} to ${w.to}. A full year is added each January. The product's label wins.`);
}

const often = (n: number) => (n < 0.15 ? 'almost never' : n < 0.95 ? 'less than once a year' : `about ${Math.round(n)} ${Math.round(n) === 1 ? 'day' : 'days'} a year`);

/** The five months in a row with the most windy days, when most of the year's come in them. */
function windyMonths(sums: number[]): string {
  const all = sums.reduce((a, b) => a + b, 0);
  const runs = sums.map((_, m) => [0, 1, 2, 3, 4].reduce((n, i) => n + sums[(m + i) % 12], 0));
  const best = runs.indexOf(Math.max(...runs));
  return all && runs[best] / all >= 0.6 ? `${MONTHS[best]} through ${MONTHS[(best + 4) % 12]}` : '';
}

function windSection(pack: Pack, v: ClimateView, today: string, through: (id: FactId) => string): string {
  const airports = (v.facts.wind?.airports || []).map((a) => ({ ...a, whole: Object.entries(a.years).filter(([y, x]) => y < today.slice(0, 4) && x.days >= 300) })).filter((a) => a.whole.length);
  if (!airports.length) return '';
  const years = airports.flatMap((a) => a.whole.map(([y]) => y)).sort();
  const [from, to] = [years[0], years[years.length - 1]];
  const damage = airports.map((a) => mean(a.whole.map(([, y]) => y.over58)));
  const season = windyMonths(MONTHS.map((_, m) => airports.reduce((n, a) => n + a.whole.reduce((k, [, y]) => k + y.over50[m], 0), 0)));
  const strongest = airports.map((a) => {
    const top = Object.values(a.years).reduce((p, q) => (q.max > p.max ? q : p));
    return `${top.max} mph at ${e(a.name)} on ${dated(top.maxDay)}`;
  });
  const body = `<p>Gusts of 58 mph or more do damage. ${airports.map((a, i) => `${e(a.name)}, ${away(a.miles)} away, gets them ${often(damage[i])}`).join('. ')}.${season ? ` Most windy days come ${season}.` : ''}</p>
<div class="card"><h3>Days with gusts of 50 mph or more, ${from} to ${to}</h3>${windChart(airports.map((a) => ({ name: a.name, years: a.whole.map(([, y]) => y) })), `Days with gusts of 50 mph or more by month, ${from} to ${to}. ${season ? `Most come ${season}.` : ''}`)}${airports.length > 1 ? key([['', airports[0].name], ['two', airports[1].name]]) : ''}
<details><summary>Show each year as a table</summary><div class="table-wrap"><table><thead><tr><th scope="col">Year</th>${airports.map((a) => `<th scope="col">${e(a.name)}</th>`).join('')}</tr></thead><tbody>${[...new Set(airports.flatMap((a) => Object.keys(a.years)))].sort().reverse().map((y) => `<tr><th scope="row">${y}${y === today.slice(0, 4) ? ' so far' : ''}</th>${airports.map((a) => { const x = a.years[y]; return `<td>${x?.days ? `${count(x.over50.reduce((p, q) => p + q, 0), 'day')} of 50 mph, ${x.over58} of 58 mph. Strongest ${x.max} mph${x.maxDay ? `, ${shortDay(x.maxDay.slice(5))}` : ''}` : 'No readings'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div></details></div>`;
  return section(pack, 'wind', season ? `Check fences and roofs after the windy months, ${season}` : 'Check fences and roofs after a windstorm', body,
    `Hourly airport records from NOAA. The strongest gusts in these years were ${listed(strongest)}. ${through('wind')}`);
}

function hailSection(pack: Pack, v: ClimateView, through: (id: FactId) => string): string {
  const storms = v.facts.storms;
  const to = v.stamps.storms?.through;
  if (!storms || !to) return '';
  const hail = v.storms.filter((d): d is HailDay => d.kind === 'hail');
  const inch = hail.filter((d) => d.amount >= 1);
  const worst = [...hail].sort((a, b) => b.amount - a.amount || b.day.localeCompare(a.day));
  const top = worst.filter((d) => d.amount === worst[0].amount);
  const big = top.length > 3 ? '' : ` The largest was ${stone(worst[0]?.amount ?? 0)} inches, on ${listed(top.map((d) => dated(d.day)).reverse())}.`;
  const body = hail.length
    ? `<p>Hail an inch wide or more was reported within ${storms.hail} miles on ${count(inch.length, 'day')} since ${storms.from}.${big}</p>
<div class="card"><h3>Largest hail reported within ${storms.hail} miles, in inches</h3>${hailChart(hail, storms.from, to, pack.weather?.marks || [], `Hail days since ${storms.from}: ${hail.length}, with an inch or more on ${inch.length}.`)}${key([['round', 'An inch or more'], ['two round', 'Smaller']])}
<details><summary>Show the hail days as a table</summary><div class="table-wrap"><table><thead><tr><th scope="col">Day</th><th scope="col">Largest hail</th><th scope="col">Closest report</th></tr></thead><tbody>${[...hail].reverse().map((d) => `<tr><th scope="row" class="n"><a href="${weatherHref(d.day)}">${dated(d.day)}</a></th><td>${stone(d.amount)} in</td><td>${off(Math.min(...d.detail.map((r) => r.miles)))}</td></tr>`).join('')}</tbody></table></div></details></div>`
    : `<p>No hail has been reported within ${storms.hail} miles since ${storms.from}.</p>`;
  return section(pack, 'hail', inch.length ? `Hail of an inch or more has come close on ${count(inch.length, 'day')} since ${storms.from}` : 'Big hail has not been reported close by', body,
    `NOAA's Storm Events Database. It only holds hail that somebody reported, and people report more now than they used to. Industry tests found that shingles <a href="https://ibhs.org/wp-content/uploads/member_docs/ibhs-hail-impact-at-a-glance.pdf">hold up well to hail of 1.5 inches or less</a>. NOAA posts storms three to four months after they happen. ${through('storms')}`);
}

const ZONE_NOTES: Record<string, string> = { moderate: 'moderate risk, outside the high-risk area', low: 'low risk', floodway: "high risk, in the stream's own channel" };

function floodSection(pack: Pack, v: ClimateView, through: (id: FactId) => string): string {
  const { flood, rain, storms } = v.facts;
  if (!flood && !rain) return '';
  const high = [...new Set((flood?.zones || []).filter((z) => z.high).map((z) => z.zone))];
  const near = `within ${flood?.feet.toLocaleString('en-US')} feet of the middle of the community`;
  const zones = flood
    ? `<p>${high.length ? `FEMA's flood map has high-risk land (Zone ${listed(high)}) ${near}. Which buildings are in it takes a closer look at the map.` : flood.zones.length ? `FEMA's flood map has no high-risk land ${near}.` : `FEMA has no flood map ${near}.`}${flood.zones.length ? ` The zones there are ${listed(flood.zones.map((z) => `${e(z.zone)}${z.high && !z.note ? ' (high risk)' : ZONE_NOTES[z.note] ? ` (${ZONE_NOTES[z.note]})` : ''}`))}.` : ''} Look up one address at <a href="https://msc.fema.gov/portal/search">FEMA's map service</a>.</p>`
    : '';
  const reports = v.storms.filter((d): d is FloodDay => d.kind === 'flood').reverse();
  const wet = rain
    ? `<div class="card"><h3>The wettest days since ${rain.from}</h3><div class="table-wrap"><table><thead><tr><th scope="col">Morning of the reading</th><th scope="col">Rain in 24 hours</th></tr></thead><tbody>${rain.days.map(([d, n]) => `<tr><th scope="row" class="n">${dated(d)}</th><td>${inches(n)}</td></tr>`).join('')}</tbody></table></div><p>The wettest three days brought ${rain.three[1]} inches, ending ${dated(rain.three[0])}. ${count(rain.over1, 'day')} brought an inch or more, and ${rain.over2 || 'none'} of them two inches or more.</p></div>`
    : '';
  const seen = storms
    ? `<div class="card"><h3>Floods reported within ${storms.flood} miles since ${storms.from}</h3>${reports.length ? `<ul>${reports.map((d) => `<li><a href="${weatherHref(d.day)}">${dated(d.day)}</a>: ${e(d.detail[0].type.toLowerCase())}, ${d.amount} miles away</li>`).join('')}</ul>` : '<p>None.</p>'}</div>`
    : '';
  return section(pack, 'flood', high.length ? "Part of this area is in FEMA's high-risk flood zone" : flood?.zones.length ? 'FEMA maps no high-risk flood zone close by' : 'What heavy rain has done here', `${zones}${wet}${seen}`,
    `${flood?.panel ? `FEMA's National Flood Hazard Layer, panel ${e(flood.panel)}${flood.effective ? `, in force since ${dated(flood.effective)}` : ''}. ` : ''}Rain from the gauges nearby. ${through('rain')} Floods from NOAA's Storm Events Database.`);
}

function trustSection(v: ClimateView): string {
  const { gauges, freeze, season, work, wind, storms, flood } = v.facts;
  const rows: Array<[string, string, string]> = [];
  if (gauges) {
    const lately = gauges.list.filter((g) => daysBetween(g.to, v.stamps.gauges?.through || g.to) <= 30).length;
    rows.push(['Snow and rain', `${count(gauges.list.length, 'volunteer gauge')} within ${gauges.near} miles, ${lately} of them reporting this month, with ${count(gauges.winters.length, 'full winter')}`, gauges.near <= 3 && lately >= 3 ? 'Strong. This is our own neighborhood.' : 'Fair. The gauges are few or some way off.']);
  }
  if (freeze) {
    const far = Math.max(...freeze.stations.map((s) => s.miles));
    rows.push(['Freeze dates', `${count(freeze.stations.length, 'station')} up to ${away(far)} away, 30-year normals`, far <= 15 ? 'Good for planning. A low spot freezes earlier.' : 'Fair. The stations are some way off.']);
  }
  if (season?.hot.length) rows.push(['Heat', `${listed(season.hot.map((h) => `${h.name} (${away(h.miles)})`))}`, 'Fair. Pavement and shade change it from street to street.']);
  if (work) rows.push(['Working days', `Temperatures at ${work.name} (${away(work.miles)}) with local rain`, 'Good for choosing a month, not a day.']);
  if (wind) rows.push(['Wind', listed(wind.airports.map((a) => `${a.name} (${away(a.miles)})`)), 'Fair. Gusts change a lot over a few miles.']);
  if (storms) rows.push(['Hail and floods', 'NOAA storm reports from spotters and the public', 'Fair. A real storm can go unreported.']);
  if (flood) rows.push(['Flood zones', "FEMA's current map", "FEMA's own answer for insurance. It doesn't show drains that back up."]);
  return `<section id="sources" aria-labelledby="h-sources"><h2 id="h-sources">How far to trust each number</h2>
<div class="table-wrap"><table class="stack-table"><thead><tr><th scope="col">Subject</th><th scope="col">Source</th><th scope="col">Confidence</th></tr></thead><tbody>${rows.map(([a, b, c]) => `<tr><th scope="row">${e(a)}</th><td>${e(b)}</td><td>${e(c)}</td></tr>`).join('')}</tbody></table></div>
<p class="src">New records are brought in each morning. This page describes past weather. It is not a forecast, and it is not proof for an insurance claim.</p></section>`;
}

/** Days without a refresh before the page says so. */
const STALE = 4;

export function climatePage(pack: Pack, ctx: BoardContext, v: ClimateView): string {
  const through = (id: FactId) => (v.stamps[id]?.through ? `<strong>Numbers through ${dated(v.stamps[id]!.through!)}.</strong>` : '');
  const sections: Array<[id: string, name: string, html: string]> = [
    ['snow', 'Snow', snowSection(pack, v, ctx.today, through)],
    ['bills', 'Snow bills', billsSection(pack, v, through)],
    ['freeze', 'Freezes', freezeSection(pack, v, through)],
    ['season', 'Rain and heat', seasonSection(pack, v, through)],
    ['work', 'Outdoor work', workSection(pack, v)],
    ['wind', 'Wind', windSection(pack, v, ctx.today, through)],
    ['hail', 'Hail', hailSection(pack, v, through)],
    ['flood', 'Flooding', floodSection(pack, v, through)],
  ];
  const shown = sections.filter(([, , html]) => html);
  const top = `<h1>What our weather means for board decisions</h1>
<p>Local records for budgeting snow, setting contract dates, looking after trees and booking outdoor work.</p>`;
  if (!shown.length) {
    return shell(pack, ctx, CLIMATE, 'Climate', `${top}<p class="callout"><strong>No records yet.</strong> They come from NOAA for this community's location, and the first ones arrive with the next daily refresh.</p>`, STYLE);
  }
  const updated = v.stamps.gauges ? dayOf(timeZoneOf(pack), v.stamps.gauges.updated) : null;
  const stale = updated && daysBetween(updated, ctx.today) > STALE ? `<p class="callout"><strong>These records were last refreshed ${showDate(updated)}.</strong> The daily refresh may have stopped.</p>` : '';
  const inner = `${top}${stale}
<nav aria-label="On this page"><ul class="jump">${shown.map(([id, name]) => `<li><a class="chip" href="#${id}">${name}</a></li>`).join('')}<li><a class="chip" href="#sources">Sources</a></li></ul></nav>
<div class="climate">${shown.map(([, , html]) => html).join('\n')}
${trustSection(v)}</div>`;
  return shell(pack, ctx, CLIMATE, 'Climate', inner, STYLE);
}
