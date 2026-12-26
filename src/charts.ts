// Small charts drawn as SVG on the server, so pages need no script. Each shows one thing in the
// site's own color, with a table of the same numbers beside it on the page. Pointing at a mark
// shows its value.

import { escapeHtml as e } from './markdown.ts';

export interface ChartPoint {
  /** Under the axis, such as "Mar". */
  label: string;
  /** In full, for the value shown on pointing, such as "March 2027". */
  name: string;
  /** Null leaves a gap. */
  value: number | null;
  /** A second number to draw as a short line across the column, such as the budget. */
  mark?: number;
  /** Drawn lighter: worked out rather than reported. */
  worked?: boolean;
}

const WIDTH = 360;
const HEIGHT = 200;
const LEFT = 46;
const RIGHT = 14;
const TOP = 26;
const BOTTOM = 26;

export const CHART_STYLE = `
.chart{margin:0;background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px}
.chart figcaption{font-weight:700}
.chart figcaption small{display:block;font-weight:400;color:var(--muted);font-size:14px}
.chart svg{display:block;width:100%;height:auto;max-width:560px;margin-top:8px}
.chart text{font:12px var(--body);fill:var(--muted)}
.chart text.value{font-weight:700;fill:var(--ink);font-size:13px}
.chart .grid{stroke:var(--line);stroke-width:1;opacity:.5}
.chart .line{fill:none;stroke:var(--brand);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.chart .dot{fill:var(--brand);stroke:var(--raised);stroke-width:2}
.chart .zero{stroke:var(--muted);stroke-width:1.5}
.chart .lead{stroke:var(--accent);stroke-width:1}
.chart .wash{fill:var(--brand);fill-opacity:.1}
.chart .line.below{stroke:var(--accent)}
.chart .dot.below{fill:var(--accent)}
.chart .wash.below{fill:var(--accent);fill-opacity:.16}
.chart .bar{fill:var(--brand)}
.chart .worked{fill-opacity:.45}
.chart .mark{stroke:var(--muted);stroke-width:2}
.chart .hit{fill:transparent}
.chart .hit:hover{fill:var(--ink);fill-opacity:.06}
`;

/** Round steps from 0 to the largest value or just past it: up to five of them, and at least one, so a chart of zeros has a scale. `whole` leaves out steps such as 2.5. */
export function steps(max: number, whole = false): number[] {
  const rough = Math.max(max, 4) / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  // Half a person is no use on a scale.
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough && (!whole || Number.isInteger(n)))!;
  const out = [0];
  while (out.length < 2 || out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const format = (v: number) => `${v < 0 ? '-' : ''}$${WHOLE.format(Math.abs(v))}`;

/** An amount on the axis, short enough for the space beside it. `most` is the largest there, so they are all in one style. */
function compact(v: number, most: number): string {
  if (!v || most < 10_000) return format(v);
  const [size, letter] = most >= 1_000_000 ? [1_000_000, 'M'] : [1000, 'K'];
  return `${v < 0 ? '-' : ''}$${Math.round((Math.abs(v) / size) * 10) / 10}${letter}`;
}

/** How a chart that isn't about dollars says its numbers. */
export interface Counted {
  /** A value in full, such as "3 people". */
  say(v: number): string;
  /** Names every so many columns under the chart. */
  every?: number;
}

/** The first tick is the bottom of the chart: 0, or less when a value goes below it. */
function frame(points: ChartPoint[], top: number, ticks: number[], label: string, inner: string, every?: number, tick = (t: number) => compact(t, Math.max(top, -ticks[0]))): string {
  const low = ticks[0];
  const x = (i: number) => LEFT + ((WIDTH - LEFT - RIGHT) * (i + 0.5)) / points.length;
  const y = (v: number) => HEIGHT - BOTTOM - ((HEIGHT - TOP - BOTTOM) * (v - low)) / (top - low);
  const grid = ticks.map((t) => `<line class="grid" x1="${LEFT}" x2="${WIDTH - RIGHT}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text x="${LEFT - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${e(tick(t))}</text>`).join('');
  // Every other month's name when they would run into each other.
  const skip = every ?? (points.length > 12 ? 2 : 1);
  const names = points.map((p, i) => ((points.length - 1 - i) % skip ? '' : `<text x="${x(i).toFixed(1)}" y="${HEIGHT - 8}" text-anchor="middle">${e(p.label)}</text>`)).join('');
  return `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${e(label)}">${grid}${inner}${names}</svg>`;
}

/** A balance over time, in dollars. The last value is written at the line's end. */
export function lineChart(points: ChartPoint[], label: string): string {
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  if (!values.length) return '';
  const ticks = steps(Math.max(...values));
  const top = ticks[ticks.length - 1];
  const x = (i: number) => LEFT + ((WIDTH - LEFT - RIGHT) * (i + 0.5)) / points.length;
  const y = (v: number) => HEIGHT - BOTTOM - ((HEIGHT - TOP - BOTTOM) * v) / top;
  // A month with no report breaks the line: nobody said what happened in between.
  const placed = points.flatMap((p, i) => (p.value === null ? [] : [{ ...p, value: p.value, x: x(i), y: y(p.value), starts: i === 0 || points[i - 1].value === null }]));
  const path = placed.map((p) => `${p.starts ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const last = placed[placed.length - 1];
  const wide = (WIDTH - LEFT - RIGHT) / points.length;
  const dots = placed.map((p) => `<circle class="dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4"/>`).join('');
  const hits = placed.map((p) => `<rect class="hit" x="${(p.x - wide / 2).toFixed(1)}" y="${TOP}" width="${wide.toFixed(1)}" height="${HEIGHT - TOP - BOTTOM}"><title>${e(p.name)}: ${format(p.value)}</title></rect>`).join('');
  const inner = `<path class="line" d="${path}"/>${dots}<text class="value" x="${Math.min(last.x, WIDTH - RIGHT).toFixed(1)}" y="${(last.y - 10).toFixed(1)}" text-anchor="${last.x > WIDTH - 60 ? 'end' : 'middle'}">${format(last.value)}</text>${hits}`;
  return frame(points, top, ticks, `${label} From ${format(placed[0].value)} in ${placed[0].name} to ${format(last.value)} in ${last.name}.`, inner);
}

interface Stretch {
  below: boolean;
  dots: Array<[x: number, value: number]>;
}

/** A balance over many years, which can go below zero. What's below is in the accent color, and the first year there is named. */
export function runwayChart(points: Array<ChartPoint & { value: number }>, label: string): string {
  const values = points.map((p) => p.value);
  const most = Math.max(0, ...values);
  const least = Math.min(0, ...values);
  const size = steps(Math.max(most, -least))[1];
  const ticks: number[] = [];
  for (let n = Math.floor(least / size); n <= Math.max(1, Math.ceil(most / size)); n++) ticks.push(n * size);
  const low = ticks[0];
  const top = ticks[ticks.length - 1];
  const wide = (WIDTH - LEFT - RIGHT) / points.length;
  const x = (i: number) => LEFT + wide * (i + 0.5);
  const y = (v: number) => HEIGHT - BOTTOM - ((HEIGHT - TOP - BOTTOM) * (v - low)) / (top - low);
  // Each stretch above or below zero is a shape of its own, and they meet where the line crosses.
  const stretches: Stretch[] = [];
  points.forEach((p, i) => {
    const below = p.value < 0;
    const open = stretches[stretches.length - 1];
    if (open && open.below === below) {
      open.dots.push([x(i), p.value]);
      return;
    }
    const dots: Stretch['dots'] = [];
    if (open) {
      const before = points[i - 1].value;
      const crossing = x(i - 1) + (wide * before) / (before - p.value);
      open.dots.push([crossing, 0]);
      dots.push([crossing, 0]);
    }
    dots.push([x(i), p.value]);
    stretches.push({ below, dots });
  });
  const spot = (px: number, v: number) => `${px.toFixed(1)} ${y(v).toFixed(1)}`;
  const shapes = stretches.map(({ below, dots }) => {
    const kind = below ? ' below' : '';
    const line = dots.map(([px, v], i) => `${i ? 'L' : 'M'}${spot(px, v)}`).join('');
    return `<path class="wash${kind}" d="${line}L${spot(dots[dots.length - 1][0], 0)}L${spot(dots[0][0], 0)}z"/><path class="line${kind}" d="${line}"/>`;
  }).join('');
  // One mark: where it first runs short, or where it ends.
  const last = points.length - 1;
  const short = points.findIndex((p) => p.value < 0);
  const at = short < 0 ? last : short;
  const side = at > last * 0.8 ? 'end' : at < last * 0.2 ? 'start' : 'middle';
  const [mx, my] = [x(at).toFixed(1), y(points[at].value)];
  // The figure at the end sits over the line's last few years, which may be higher than its end.
  const over = Math.min(...values.slice(-Math.ceil(points.length / 4)).map(y)) - 10;
  // The words go above the chart, clear of the line, with a thin one down to the year.
  const lead = short < 0 ? '' : `<line class="lead" x1="${mx}" x2="${mx}" y1="${TOP - 6}" y2="${my.toFixed(1)}"/>`;
  const mark = `${lead}<circle class="dot${short < 0 ? '' : ' below'}" cx="${mx}" cy="${my.toFixed(1)}" r="4"/><text class="value" x="${mx}" y="${(short < 0 ? over : TOP - 11).toFixed(1)}" text-anchor="${side}">${e(short < 0 ? format(points[last].value) : `Short in ${points[at].label}`)}</text>`;
  const hits = points.map((p, i) => `<rect class="hit" x="${(x(i) - wide / 2).toFixed(1)}" y="${TOP}" width="${wide.toFixed(1)}" height="${HEIGHT - TOP - BOTTOM}"><title>${e(p.name)}: ${format(p.value)}</title></rect>`).join('');
  const zero = `<line class="zero" x1="${LEFT}" x2="${WIDTH - RIGHT}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>`;
  const said = `${label} From ${format(values[0])} in ${points[0].label} to ${format(values[last])} in ${points[last].label}.${short < 0 ? '' : ` It first goes below zero in ${points[short].label}.`}`;
  return frame(points, top, ticks, said, `${zero}${shapes}${mark}${hits}`, 5);
}

/** An amount each month, in dollars, with an optional line across each column for its budget. `counted` makes it a chart of something else. */
export function columnChart(points: ChartPoint[], label: string, markName = 'budget', counted?: Counted): string {
  const say = counted?.say ?? format;
  const values = points.flatMap((p) => [p.value ?? 0, p.mark ?? 0]);
  if (!points.some((p) => p.value !== null)) return '';
  const ticks = steps(Math.max(...values), Boolean(counted));
  const top = ticks[ticks.length - 1];
  const slot = (WIDTH - LEFT - RIGHT) / points.length;
  const wide = Math.min(24, slot * 0.62);
  const y = (v: number) => HEIGHT - BOTTOM - ((HEIGHT - TOP - BOTTOM) * v) / top;
  const inner = points
    .map((p, i) => {
      const mid = LEFT + slot * (i + 0.5);
      const v = Math.max(0, p.value ?? 0);
      const tall = y(0) - y(v);
      const r = Math.min(4, tall, wide / 2);
      const bar = tall > 0
        ? `<path class="bar${p.worked ? ' worked' : ''}" d="M${(mid - wide / 2).toFixed(1)} ${y(0).toFixed(1)}v${(-(tall - r)).toFixed(1)}q0 ${-r} ${r} ${-r}h${(wide - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}v${(tall - r).toFixed(1)}z"/>`
        : '';
      const mark = p.mark ? `<line class="mark" x1="${(mid - slot * 0.42).toFixed(1)}" x2="${(mid + slot * 0.42).toFixed(1)}" y1="${y(p.mark).toFixed(1)}" y2="${y(p.mark).toFixed(1)}"/>` : '';
      const said = p.value === null ? (counted ? 'not counted' : 'no report') : say(p.value);
      return `${bar}${mark}<rect class="hit" x="${(mid - slot / 2).toFixed(1)}" y="${TOP}" width="${slot.toFixed(1)}" height="${HEIGHT - TOP - BOTTOM}"><title>${e(p.name)}: ${said}${p.mark ? `, ${markName} ${say(p.mark)}` : ''}</title></rect>`;
    })
    .join('');
  return frame(points, top, ticks, label, inner, counted?.every, counted && ((t) => WHOLE.format(t)));
}
