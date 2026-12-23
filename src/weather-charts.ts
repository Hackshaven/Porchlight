// The climate page's charts, drawn as SVG on the server so the page needs no script. Each is drawn
// twice, for a wide page and for a phone, and CSS shows the one that fits. Pointing at a mark shows
// its value, and the page has the same numbers as a table or in words.

import { escapeHtml as e } from './markdown.ts';
import { steps } from './charts.ts';
import type { AirportYear, HailDay, Spread, WeatherFacts } from './weather.ts';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const M3 = MONTHS.map((m) => m.slice(0, 3));

export const WEATHER_CHART_STYLE = `
.wx svg{display:block;width:100%;height:auto;margin:8px 0;overflow:visible}
.wx text{font:13px var(--body);fill:var(--muted)}
.wx .v{font-weight:700;fill:var(--ink)}
.wx .grid{stroke:var(--line);stroke-width:1;opacity:.6}
.wx .guide{stroke:var(--muted);stroke-width:1.5;stroke-dasharray:6 4;fill:none}
.wx .one{fill:var(--brand)}
.wx .two{fill:var(--brand-2)}
.wx .stem{stroke:var(--brand-2);stroke-width:2}
.wx .band{fill:var(--tint)}
.wx .now{fill:none;stroke:var(--accent);stroke-width:2.5;stroke-linejoin:round}
.wx .end{fill:var(--accent)}
.wx .ring{stroke:var(--raised);stroke-width:2}
.wx .hit{fill:transparent}
.wx .hit:hover{fill:var(--ink);fill-opacity:.07}
.wx.thin{display:none}
@media (max-width:640px){.wx.wide{display:none}.wx.thin{display:block}}
.key{display:flex;flex-wrap:wrap;gap:6px 20px;font-size:15px;color:var(--muted);margin:8px 0 0;padding:0;list-style:none}
.key i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:7px;vertical-align:-1px;background:var(--brand)}
.key .two{background:var(--brand-2)}.key .band{background:var(--tint);border:1px solid var(--brand-2)}.key .round{border-radius:50%}.key .now{height:3px;border-radius:0;vertical-align:4px;background:var(--accent)}.key .dash{height:0;border-radius:0;vertical-align:4px;background:none;border-top:2px dashed var(--muted)}
`;

interface Size {
  w: number;
  thin: boolean;
}

const both = (h: number, label: string, draw: (s: Size) => string): string =>
  [{ w: 800, thin: false }, { w: 340, thin: true }]
    .map((s) => `<div class="wx ${s.thin ? 'thin' : 'wide'}"><svg viewBox="0 0 ${s.w} ${h}" role="img" aria-label="${e(label)}">${draw(s)}</svg></div>`)
    .join('');

const n1 = (n: number) => n.toFixed(1);
const text = (x: number, y: number, s: string | number, anchor = 'middle', cls = '') => `<text x="${n1(x)}" y="${n1(y)}" text-anchor="${anchor}"${cls ? ` class="${cls}"` : ''}>${e(String(s))}</text>`;
const across = (x1: number, x2: number, y: number, cls = 'grid') => `<line class="${cls}" x1="${n1(x1)}" x2="${n1(x2)}" y1="${n1(y)}" y2="${n1(y)}"/>`;
const hit = (x: number, y: number, w: number, h: number, title: string) => `<rect class="hit" x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}"><title>${e(title)}</title></rect>`;

/** A column with its top corners rounded. */
function column(x: number, y: number, w: number, h: number, cls: string): string {
  if (h <= 0) return '';
  const r = Math.min(4, h, w / 2);
  return `<path class="${cls}" d="M${n1(x)} ${n1(y + h)}V${n1(y + r)}q0-${r} ${r}-${r}h${n1(w - 2 * r)}q${r} 0 ${r} ${r}V${n1(y + h)}z"/>`;
}

export interface SnowColumn {
  name: string;
  days: number;
  /** How many of the days were deep enough to plow. */
  plow: number;
  total: number;
}

/** Snow days each winter, with the plow days at the foot of each column. */
export function snowChart(winters: SnowColumn[], average: number, label: string): string {
  const [H, left, foot, head] = [280, 28, 30, 30];
  const ticks = steps(Math.max(...winters.map((w) => w.days), average));
  const top = ticks[ticks.length - 1];
  const most = Math.max(...winters.map((w) => w.days));
  const y = (v: number) => H - foot - ((H - foot - head) * v) / top;
  return both(H, label, ({ w: W, thin }) => {
    const each = (W - left) / winters.length;
    const wide = Math.min(26, each * 0.72);
    const every = Math.max(1, Math.ceil((thin ? 64 : 80) / each));
    const marks = winters.map((w, i) => {
      const x = left + i * each + (each - wide) / 2;
      const rest = w.days - w.plow;
      const plow = rest > 0 ? (w.plow ? `<rect class="one" x="${n1(x)}" y="${n1(y(w.plow))}" width="${n1(wide)}" height="${n1(H - foot - y(w.plow))}"/>` : '') : column(x, y(w.plow), wide, H - foot - y(w.plow), 'one');
      const shovel = rest > 0 ? column(x, y(w.days), wide, y(w.plow) - y(w.days) - (w.plow ? 2 : 0), 'two') : '';
      const last = i === winters.length - 1;
      const value = last || w.days === most ? text(x + wide / 2, y(w.days) - 7, w.days, 'middle', 'v') : '';
      const name = (winters.length - 1 - i) % every ? '' : text(last ? W : x + wide / 2, H - 9, w.name, last ? 'end' : 'middle');
      return `${plow}${shovel}${value}${name}${hit(left + i * each, head, each, H - foot - head, `${w.name}: ${w.days} snow days, ${w.plow} deep enough to plow, ${w.total} inches in all`)}`;
    }).join('');
    return `${ticks.map((t) => across(left, W, y(t)) + text(left - 7, y(t) + 4, t, 'end')).join('')}${marks}${across(left, W, y(average), 'guide')}`;
  });
}

const DAY = 86_400_000;
/** A day of the year as a number, so that days either side of New Year stay in order. */
const place = (day: string, fall: boolean): number => {
  const month = Number(day.slice(0, 2));
  const year = fall ? (month < 7 ? 2002 : 2001) : month > 8 ? 2000 : 2001;
  return Date.parse(`${year}-${day}T00:00:00Z`) / DAY;
};
export const shortDay = (day: string): string => `${M3[Number(day.slice(0, 2)) - 1]} ${Number(day.slice(3))}`;

/** When the first or last hard freeze comes at each station: eight years in ten, and the middle one. */
export function freezeChart(stations: Array<{ name: string; days: Spread }>, fall: boolean, label: string): string {
  const at = stations.map((s) => s.days.map((d) => place(d, fall)));
  const [from, to] = [Math.min(...at.flat()) - 5, Math.max(...at.flat()) + 5];
  const ticks: number[] = [];
  for (let d = from; d <= to; d++) if ([1, 15].includes(new Date(d * DAY).getUTCDate())) ticks.push(d);
  const row = 50;
  const H = stations.length * row + 30;
  return both(H, label, ({ w: W }) => {
    const x = (d: number) => 8 + ((W - 16) * (d - from)) / (to - from);
    const grid = ticks.map((d) => `<line class="grid" x1="${n1(x(d))}" x2="${n1(x(d))}" y1="4" y2="${H - 24}"/>${text(Math.min(Math.max(x(d), 18), W - 18), H - 6, shortDay(new Date(d * DAY).toISOString().slice(5, 10)))}`).join('');
    return grid + stations.map((s, i) => {
      const [early, middle, late] = at[i];
      const y = 34 + i * row;
      const words = `${s.name}: ${shortDay(s.days[1])}`;
      return `<rect fill="var(--raised)" x="0" y="${y - 28}" width="${words.length * 7.4 + 6}" height="18"/>${text(0, y - 14, words, 'start', 'v')}<rect class="two" x="${n1(x(early))}" y="${y - 6}" width="${n1(x(late) - x(early))}" height="12" rx="6"/><circle class="one ring" cx="${n1(x(middle))}" cy="${y}" r="8"/>${hit(0, y - 28, W, 44, `${s.name}: one year in ten before ${shortDay(s.days[0])}, the middle year ${shortDay(s.days[1])}, one year in ten after ${shortDay(s.days[2])}`)}`;
    }).join('');
  });
}

/** Rain since April 1 against the years before. */
export function rainChart(s: NonNullable<WeatherFacts['season']>, label: string): string {
  const [H, left, right, foot, head] = [300, 28, 96, 28, 12];
  const ticks = steps(Math.max(...s.high, ...s.now));
  const top = ticks[ticks.length - 1];
  const end = s.at[s.at.length - 1];
  const y = (v: number) => H - foot - ((H - foot - head) * v) / top;
  const starts = [3, 4, 5, 6, 7, 8, 9].map((m) => ({ name: M3[m], at: (Date.UTC(2001, m, 1) - Date.UTC(2001, 3, 1)) / DAY }));
  return both(H, label, ({ w: W }) => {
    const x = (i: number) => left + ((W - left - right) * i) / end;
    const path = (list: number[]) => list.map((v, j) => `${j ? 'L' : 'M'}${n1(x(s.at[j]))} ${n1(y(v))}`).join('');
    const back = s.low.map((v, j) => `L${n1(x(s.at[j]))} ${n1(y(v))}`).reverse().join('');
    const last = s.now.length - 1;
    const [value, average] = [s.now[last], s.mean[s.mean.length - 1]];
    // The two names at the right would run into each other when the numbers are close.
    let [mine, theirs] = [y(value) + 5, y(average) + 5];
    const done = last === s.at.length - 1;
    if (done && Math.abs(mine - theirs) < 18) [mine, theirs] = value > average ? [theirs - 18, theirs] : [theirs + 18, theirs];
    const wide = (W - left - right) / s.at.length;
    return `${ticks.map((t) => across(left, W - right, y(t)) + text(left - 7, y(t) + 4, t, 'end')).join('')}
${starts.map((m) => text(x(m.at + 15), H - 8, m.name)).join('')}
<path class="band" d="${path(s.high)}${back}Z"/><path class="guide" d="${path(s.mean)}"/><path class="now" d="${path(s.now)}"/>
<circle class="end ring" cx="${n1(x(s.at[last]))}" cy="${n1(y(value))}" r="5"/>${done ? text(x(end) + 10, mine, `${s.year}: ${value.toFixed(1)}`, 'start', 'v') : text(x(s.at[last]) + 8, y(value) - 10, `${s.year}: ${value.toFixed(1)}`, 'start', 'v')}${text(x(end) + 10, theirs, `Usual: ${average.toFixed(1)}`, 'start', 'v')}
${s.at.map((i, j) => {
      const day = new Date(Date.UTC(s.year, 3, 1 + i)).toISOString().slice(5, 10);
      return hit(x(i) - wide / 2, head, wide, H - foot - head, `By ${shortDay(day)}: ${j <= last ? `${s.now[j].toFixed(1)} in ${s.year}, ` : ''}${s.mean[j].toFixed(1)} on average`);
    }).join('')}`;
  });
}

/** Windy days by month at one or two airports, added up over the years given. */
export function windChart(airports: Array<{ name: string; years: AirportYear[] }>, label: string): string {
  const [H, left, foot, head] = [230, 28, 28, 12];
  const sums = airports.map((a) => MONTHS.map((_, m) => a.years.reduce((n, y) => n + y.over50[m], 0)));
  const ticks = steps(Math.max(...sums.flat()));
  const top = ticks[ticks.length - 1];
  const y = (v: number) => H - foot - ((H - foot - head) * v) / top;
  return both(H, label, ({ w: W, thin }) => {
    const each = (W - left) / 12;
    const wide = Math.min(22, each * 0.36);
    return `${ticks.map((t) => across(left, W, y(t)) + text(left - 7, y(t) + 4, t, 'end')).join('')}${MONTHS.map((name, m) => {
      const mid = left + (m + 0.5) * each;
      const from = sums.length > 1 ? mid - wide - 1 : mid - wide / 2;
      return `${sums.map((s, i) => column(from + i * (wide + 2), y(s[m]), wide, H - foot - y(s[m]), i ? 'two' : 'one')).join('')}${text(mid, H - 9, thin ? name[0] : name.slice(0, 3))}${hit(left + m * each, head, each, H - foot - head, `${name}: ${sums.map((s, i) => `${s[m]} at ${airports[i].name}`).join(', ')}`)}`;
    }).join('')}`;
  });
}

/** The largest hail each hail day, on a line of years. `marks` are the community's own, such as new roofs. */
export function hailChart(days: HailDay[], from: number, to: string, marks: Array<{ day: string; label: string }>, label: string): string {
  const [H, left, foot, head] = [250, 28, 28, 34];
  const ticks = steps(Math.max(2, ...days.map((d) => d.amount)));
  const top = ticks[ticks.length - 1];
  const y = (v: number) => H - foot - ((H - foot - head) * v) / top;
  const [start, end] = [Date.UTC(from, 0, 1), Date.parse(`${to}T00:00:00Z`)];
  const years = Number(to.slice(0, 4)) - from;
  return both(H, label, ({ w: W, thin }) => {
    const x = (ms: number) => left + 8 + ((W - left - 24) * (ms - start)) / (end - start);
    const step = Math.max(1, Math.ceil(years / (thin ? 5 : 9)));
    const names: string[] = [];
    for (let v = from; v <= from + years; v += step) names.push(text(x(Date.UTC(v, 0, 1)), H - 8, v));
    const lines = marks.filter((m) => m.day >= `${from}-01-01` && m.day <= to).map((m) => {
      const at = x(Date.parse(`${m.day}T00:00:00Z`));
      const flip = at > W * 0.62;
      return `<line class="guide" x1="${n1(at)}" x2="${n1(at)}" y1="${head - 14}" y2="${H - foot}"/>${text(at + (flip ? -6 : 6), head - 14, m.label, flip ? 'end' : 'start', 'v')}`;
    }).join('');
    const dots = days.map((d) => {
      const at = x(Date.parse(`${d.day}T00:00:00Z`));
      return `<line class="stem" x1="${n1(at)}" x2="${n1(at)}" y1="${n1(y(0))}" y2="${n1(y(d.amount))}"/><circle class="${d.amount >= 1 ? 'one' : 'two'} ring" cx="${n1(at)}" cy="${n1(y(d.amount))}" r="6"/>${hit(at - 8, y(d.amount) - 10, 16, H - foot - y(d.amount) + 10, `${shortDay(d.day.slice(5))}, ${d.day.slice(0, 4)}: ${d.amount} inches`)}`;
    }).join('');
    return `${ticks.map((t) => across(left, W, y(t)) + text(left - 7, y(t) + 4, t, 'end')).join('')}${names.join('')}${lines}${dots}`;
  });
}
