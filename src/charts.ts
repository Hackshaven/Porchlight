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
.chart .bar{fill:var(--brand)}
.chart .worked{fill-opacity:.45}
.chart .mark{stroke:var(--muted);stroke-width:2}
.chart .hit{fill:transparent}
.chart .hit:hover{fill:var(--ink);fill-opacity:.06}
`;

/** Round steps from 0 to the largest value or just past it: up to five of them, and at least one, so a chart of zeros has a scale. */
export function steps(max: number): number[] {
  const rough = Math.max(max, 4) / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough)!;
  const out = [0];
  while (out.length < 2 || out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

const WHOLE = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const format = (v: number) => `$${WHOLE.format(v)}`;
const compact = (v: number, top: number) => (top >= 10_000 ? `$${Math.round(v / 100) / 10}K`.replace('$0K', '$0') : format(v));

function frame(points: ChartPoint[], top: number, ticks: number[], label: string, inner: string): string {
  const x = (i: number) => LEFT + ((WIDTH - LEFT - RIGHT) * (i + 0.5)) / points.length;
  const y = (v: number) => HEIGHT - BOTTOM - ((HEIGHT - TOP - BOTTOM) * v) / top;
  const grid = ticks.map((t) => `<line class="grid" x1="${LEFT}" x2="${WIDTH - RIGHT}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text x="${LEFT - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${e(compact(t, top))}</text>`).join('');
  // Every other month's name when they would run into each other.
  const skip = points.length > 12 ? 2 : 1;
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

/** An amount each month, in dollars, with an optional line across each column for its budget. */
export function columnChart(points: ChartPoint[], label: string, markName = 'budget'): string {
  const values = points.flatMap((p) => [p.value ?? 0, p.mark ?? 0]);
  if (!points.some((p) => p.value !== null)) return '';
  const ticks = steps(Math.max(...values));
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
      const said = p.value === null ? 'no report' : format(p.value);
      return `${bar}${mark}<rect class="hit" x="${(mid - slot / 2).toFixed(1)}" y="${TOP}" width="${slot.toFixed(1)}" height="${HEIGHT - TOP - BOTTOM}"><title>${e(p.name)}: ${said}${p.mark ? `, ${markName} ${format(p.mark)}` : ''}</title></rect>`;
    })
    .join('');
  return frame(points, top, ticks, label, inner);
}
