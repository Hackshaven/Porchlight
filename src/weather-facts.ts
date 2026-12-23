// Works out what the climate page shows from daily records: inches of rain and snow by gauge,
// highs and lows by station, gusts by airport. scripts/weather.ts feeds it NOAA's records and
// the demo feeds it made-up ones. Days are YYYY-MM-DD, rain and snow are inches, heat is °F.

import type { AirportYear, GaugeInfo, Job, SnowReading, Spread, WeatherFacts } from './weather.ts';

export type Daily = Map<string, number>;

export interface Gauge {
  id: string;
  name: string;
  miles: number;
  snow: Daily;
  rain: Daily;
}

export interface Thermometer {
  name: string;
  miles: number;
  /** Whole degrees. */
  high: Daily;
  low: Daily;
  /** From NOAA's 30-year normals. A warm place has no freeze dates. `hot`: days a year of 90°F or more. */
  normals: { freeze?: { fall: Spread; spring: Spread; light: string }; hot?: number };
}

/** The share of days that need a reading before a year or winter counts as complete. */
const COMPLETE = 0.9;

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function* days(from: string, to: string): Generator<string> {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}

const tenth = (n: number) => Math.round(n * 10) / 10;
const hundredth = (n: number) => Math.round(n * 100) / 100;
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

export function median(list: number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const half = s.length >> 1;
  return s.length % 2 ? s[half] : (s[half - 1] + s[half]) / 2;
}

/** The value `share` of the way through a list, between its neighbors when it falls between two. */
export function quantile(list: number[], share: number): number {
  const s = [...list].sort((a, b) => a - b);
  const at = (s.length - 1) * share;
  const low = Math.floor(at);
  return s[low] + (s[Math.min(low + 1, s.length - 1)] - s[low]) * (at - low);
}

function covered(record: Daily, from: string, to: string): number {
  let [has, all] = [0, 0];
  for (const d of days(from, to)) {
    all++;
    if (record.has(d)) has++;
  }
  return all ? has / all : 0;
}

/** Each day's middle reading across the gauges that reported. */
export function middle(gauges: Gauge[], what: 'snow' | 'rain'): Daily {
  const byDay = new Map<string, number[]>();
  for (const g of gauges) {
    for (const [day, v] of g[what]) {
      const list = byDay.get(day);
      if (list) list.push(v);
      else byDay.set(day, [v]);
    }
  }
  return new Map([...byDay].map(([day, list]) => [day, median(list)]));
}

/** The days with at least a tenth of an inch of snow, with every gauge's reading. */
export function snowDays(gauges: Gauge[]): Array<{ day: string; amount: number; detail: SnowReading[] }> {
  const out: Array<{ day: string; amount: number; detail: SnowReading[] }> = [];
  for (const [day, v] of middle(gauges, 'snow')) {
    const amount = tenth(v);
    if (amount < 0.1) continue;
    const detail = gauges.flatMap((g): SnowReading[] => (g.snow.has(day) ? [[g.id, tenth(g.snow.get(day)!)]] : []));
    out.push({ day, amount, detail });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

const last = (record: Daily): string => [...record.keys()].reduce((a, b) => (a > b ? a : b), '');
const first = (record: Daily): string => [...record.keys()].reduce((a, b) => (a < b ? a : b), '9999');

/** The stretches of days without a reading. */
function gaps(record: Daily, from: string, to: string): Array<[from: string, to: string]> {
  const out: Array<[string, string]> = [];
  let open: [string, string] | undefined;
  for (const d of days(from, to)) {
    if (record.has(d)) open = undefined;
    else if (open) open[1] = d;
    else out.push((open = [d, d]));
  }
  return out;
}

export function gaugeFacts(gauges: Gauge[], near: number): { value: NonNullable<WeatherFacts['gauges']>; through: string } | null {
  const snow = middle(gauges, 'snow');
  const rain = middle(gauges, 'rain');
  const through = [last(snow), last(rain)].sort().pop()!;
  if (!through) return null;
  const list = gauges.map((g): GaugeInfo => ({
    id: g.id, name: g.name, miles: tenth(g.miles),
    from: [first(g.snow), first(g.rain)].sort()[0], to: [last(g.snow), last(g.rain)].sort()[1],
  }));
  // In warm places the gauges may never report snow at all.
  if (!snow.size) return { value: { near, list, winters: [] }, through };
  const winters: number[] = [];
  const began = first(snow);
  const start = Number(began.slice(0, 4));
  // A winter counts once its snow months are over and nearly every day has a reading.
  for (let y = start; `${y + 1}-06-30` <= through; y++) if (covered(snow, `${y}-10-01`, `${y + 1}-05-31`) >= COMPLETE) winters.push(y);
  return { value: { near, list, winters, snow: { from: began, gaps: gaps(snow, began, through) } }, through };
}

/** Gauges are read in the morning, so a reading is mostly the day before's rain. */
const fellOn = (rain: Daily): Daily => new Map([...rain].map(([day, v]) => [addDays(day, -1), v]));

const SEASON: [from: string, to: string] = ['04-01', '10-31'];
const HOT = 90;

/**
 * Rain and heat, April through October. Until May it shows the year before, whose season is whole.
 * A season with too many days missing would look dry, so the latest one with nearly every day is shown.
 */
export function seasonFacts(gauges: Gauge[], thermometers: Thermometer[]): { value: NonNullable<WeatherFacts['season']>; through: string } | null {
  const rain = fellOn(middle(gauges, 'rain'));
  const newest = last(rain);
  if (!newest) return null;
  const reach = (y: number) => (newest < `${y}-${SEASON[1]}` ? newest : `${y}-${SEASON[1]}`);
  const start = Number(first(rain).slice(0, 4));
  let year = Number(newest.slice(0, 4)) - (newest.slice(5) < '05-01' ? 1 : 0);
  while (year > start && covered(rain, `${year}-${SEASON[0]}`, reach(year)) < COMPLETE) year--;
  const end = `${year}-${SEASON[1]}`;
  const through = reach(year);
  const length = [...days(`${year}-${SEASON[0]}`, end)].length;
  const reached = [...days(`${year}-${SEASON[0]}`, through)].length;
  const at = [...new Set([...Array.from({ length: Math.ceil(length / 3) }, (_, i) => i * 3), length - 1])];

  /** Inches since April 1, by day. */
  const sums = (y: number): number[] => {
    let sum = 0;
    return [...days(`${y}-${SEASON[0]}`, `${y}-${SEASON[1]}`)].map((d) => (sum += rain.get(d) ?? 0));
  };
  const before: Array<{ year: number; sums: number[] }> = [];
  for (let y = start; y < year; y++) if (covered(rain, `${y}-${SEASON[0]}`, `${y}-${SEASON[1]}`) >= COMPLETE) before.push({ year: y, sums: sums(y) });
  if (before.length < 5) return null;
  const now = sums(year).slice(0, reached);
  const across = (i: number) => before.map((b) => b.sums[i]);
  const totals: Array<[number, number]> = [...before.map((b): [number, number] => [b.year, tenth(b.sums[reached - 1])]), [year, tenth(now[reached - 1])]];

  // The longest stretch without a tenth of an inch, inside the season so far. A day without a reading ends it.
  let dry: { days: number; from: string } | undefined;
  let run = { days: 0, from: '' };
  for (const d of days(`${year}-${SEASON[0]}`, through)) {
    run = (rain.get(d) ?? Infinity) >= 0.1 ? { days: 0, from: '' } : { days: run.days + 1, from: run.from || d };
    if (run.days > (dry?.days ?? 0)) dry = run;
  }

  // The latest October through March, against the ones before it.
  const halves: Array<{ from: number; inches: number }> = [];
  for (let y = start; `${y + 1}-03-31` <= newest; y++) {
    const [a, b] = [`${y}-10-01`, `${y + 1}-03-31`];
    if (covered(rain, a, b) >= COMPLETE) halves.push({ from: y, inches: [...days(a, b)].reduce((n, d) => n + (rain.get(d) ?? 0), 0) });
  }
  const half = halves[halves.length - 1];
  const winter = half && halves.length >= 5 ? { from: half.from, inches: tenth(half.inches), rank: 1 + halves.filter((h) => h.inches < half.inches).length, of: halves.length } : undefined;

  const hot = thermometers.filter((t) => t.normals.hot !== undefined).slice(0, 2).flatMap((t) => {
    const stop = last(t.high) < end ? last(t.high) : end;
    if (stop < `${year}-06-01` || covered(t.high, `${year}-${SEASON[0]}`, stop) < COMPLETE) return [];
    return [{ name: t.name, miles: tenth(t.miles), days: [...t.high].filter(([d, v]) => d.startsWith(`${year}-`) && v >= HOT).length, normal: t.normals.hot! }];
  });

  return {
    value: {
      year, at, totals, hot, winter, dry,
      now: at.filter((i) => i < reached).map((i) => hundredth(now[i])),
      mean: at.map((i) => hundredth(mean(across(i)))),
      low: at.map((i) => hundredth(quantile(across(i), 0.1))),
      high: at.map((i) => hundredth(quantile(across(i), 0.9))),
    },
    through,
  };
}

/** The spread of first and last freezes, from the 30-year normals, and the latest fall's first hard freeze. */
export function freezeFacts(thermometers: Thermometer[]): { value: NonNullable<WeatherFacts['freeze']>; through: string } | null {
  const known = thermometers.filter((t) => t.normals.freeze);
  if (!known.length) return null;
  const through = known.map((t) => last(t.low)).sort().pop() || '';
  const year = Number(through.slice(0, 4)) - (through.slice(5) < '08-01' ? 1 : 0);
  let latest: { name: string; day: string } | undefined;
  for (const t of known) {
    const day = [...t.low].filter(([d, v]) => d >= `${year}-08-01` && d < `${year + 1}-06-30` && v <= 28).map(([d]) => d).sort()[0];
    if (!day) continue;
    // A gap in the readings before it could hide an earlier freeze.
    if (covered(t.low, `${year}-08-01`, day) < COMPLETE) continue;
    latest = { name: t.name, day };
    break;
  }
  return { value: { stations: known.map((t) => ({ name: t.name, miles: tenth(t.miles), ...t.normals.freeze! })), latest }, through };
}

/**
 * What each job needs of a day: its high, its low and the next day's low, its rain and the day before's.
 * A day counts only when every reading its job needs is there, so a missing one is never taken for dry.
 */
const JOBS: Record<Job, (d: { high: number; low: number; next: number; rain: number; before: number | undefined }) => boolean> = {
  paint: (d) => d.high >= 50 && d.high <= 100 && d.low >= 35 && d.next >= 35 && d.rain < 0.01 && d.before !== undefined && d.before < 0.1,
  stain: (d) => d.high >= 50 && d.high <= 90 && d.low >= 35 && d.next >= 35 && d.rain < 0.01 && d.before !== undefined && d.before < 0.1,
  concrete: (d) => d.high <= 100 && d.low >= 40 && d.next >= 40 && d.rain < 0.1,
};

/** Good working days in each month, on average and in all but one year in ten. */
export function workFacts(gauges: Gauge[], thermometers: Thermometer[]): { value: NonNullable<WeatherFacts['work']>; through: string } | null {
  const t = thermometers[0];
  const rain = fellOn(middle(gauges, 'rain'));
  if (!t || !rain.size) return null;
  const years: number[] = [];
  const newest = last(t.high) < last(rain) ? last(t.high) : last(rain);
  for (let y = Number(first(rain).slice(0, 4)); `${y}-12-30` <= newest; y++) {
    const [a, b] = [`${y}-01-01`, `${y}-12-31`];
    if (covered(rain, a, b) >= COMPLETE && covered(t.high, a, b) >= COMPLETE && covered(t.low, a, b) >= COMPLETE) years.push(y);
  }
  if (years.length < 5) return null;
  const count = (job: Job, year: number): number[] => {
    const out = Array.from({ length: 12 }, () => 0);
    for (const d of days(`${year}-01-01`, `${year}-12-31`)) {
      const [high, low, next, fell] = [t.high.get(d), t.low.get(d), t.low.get(addDays(d, 1)), rain.get(d)];
      if (high === undefined || low === undefined || next === undefined || fell === undefined) continue;
      if (JOBS[job]({ high, low, next, rain: fell, before: rain.get(addDays(d, -1)) })) out[Number(d.slice(5, 7)) - 1]++;
    }
    return out;
  };
  const jobs = Object.fromEntries((Object.keys(JOBS) as Job[]).map((job) => {
    const all = years.map((y) => count(job, y));
    const month = (m: number) => all.map((a) => a[m]);
    return [job, { mean: Array.from({ length: 12 }, (_, m) => Math.round(mean(month(m)))), low: Array.from({ length: 12 }, (_, m) => Math.floor(quantile(month(m), 0.1))) }];
  })) as Record<Job, { mean: number[]; low: number[] }>;
  return { value: { name: t.name, miles: tenth(t.miles), from: years[0], to: years[years.length - 1], jobs }, through: `${years[years.length - 1]}-12-31` };
}

/** The wettest days on record, by the morning the gauges were read. */
export function rainFacts(gauges: Gauge[]): { value: NonNullable<WeatherFacts['rain']>; through: string } | null {
  const rain = middle(gauges, 'rain');
  const from = first(rain);
  const through = last(rain);
  if (!through) return null;
  const top = [...rain].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([d, v]): [string, number] => [d, hundredth(v)]);
  let three: [string, number] = ['', 0];
  for (const [d, v] of rain) {
    const sum = v + (rain.get(addDays(d, -1)) ?? 0) + (rain.get(addDays(d, -2)) ?? 0);
    if (sum > three[1]) three = [d, sum];
  }
  const over = (n: number) => [...rain.values()].filter((v) => v >= n).length;
  return { value: { from: Number(from.slice(0, 4)), days: top, three: [three[0], hundredth(three[1])], over1: over(1), over2: over(2) }, through };
}

const KNOTS_TO_MPH = 1.15078;

/** One airport's year, from the strongest gust of each day in whole knots, which is how airports report them. */
export function airportYear(gusts: Daily): AirportYear {
  const out: AirportYear = { days: gusts.size, to: last(gusts), over50: Array.from({ length: 12 }, () => 0), over58: 0, max: 0, maxDay: '' };
  for (const [day, knots] of [...gusts].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (knots >= 44) out.over50[Number(day.slice(5, 7)) - 1]++;
    if (knots >= 50) out.over58++;
    const mph = Math.round(knots * KNOTS_TO_MPH);
    if (mph > out.max) [out.max, out.maxDay] = [mph, day];
  }
  return out;
}
