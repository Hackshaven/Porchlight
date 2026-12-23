// Weather near the community: what the board calendar and the climate page read (docs/climate.md).
// scripts/weather.ts fills the tables from NOAA's records each morning. Nothing here calls NOAA.

import type { Database } from './db.ts';
import type { SnowAgreement, WeatherPack } from './types.ts';

export type WeatherKind = 'snow' | 'hail' | 'flood';

/** One gauge's reading: its NOAA ID and the inches of new snow. */
export type SnowReading = [id: string, inches: number];

export interface HailReport {
  size: number;
  miles: number;
  place: string;
  source: string;
}

export interface FloodReport {
  type: string;
  miles: number;
  place: string;
  text: string;
}

interface Day<K extends WeatherKind, D> {
  /** YYYY-MM-DD. For snow, the morning the gauges were read. */
  day: string;
  kind: K;
  /** Snow: inches, the middle of the gauges. Hail: the largest stone, in inches. Flood: miles to the nearest report. */
  amount: number;
  detail: D[];
}
export type SnowDay = Day<'snow', SnowReading>;
export type HailDay = Day<'hail', HailReport>;
export type FloodDay = Day<'flood', FloodReport>;
export type WeatherDay = SnowDay | HailDay | FloodDay;

/** The days one year in ten falls before, the middle year, and the days one year in ten falls after. As MM-DD. */
export type Spread = [early: string, middle: string, late: string];

export interface GaugeInfo {
  id: string;
  name: string;
  miles: number;
  /** First and last day it reported. */
  from: string;
  to: string;
}

export interface AirportYear {
  /** Days with any reading, and the last of them. */
  days: number;
  to: string;
  /** Days with a gust of 50 mph or more, January first. */
  over50: number[];
  /** Days with a gust of 58 mph or more, which the weather service calls damaging. */
  over58: number;
  /** The strongest gust in mph, and its day. */
  max: number;
  maxDay: string;
}

export type Job = 'paint' | 'stain' | 'concrete';

/** What the climate page shows, one row of weather_facts per key. Any of them can be missing. */
export interface WeatherFacts {
  /**
   * The gauges nearby, and the winters whose record is complete, each by the year it began.
   * `snow` is the first day with a snow reading, and the stretches since then without one.
   */
  gauges?: { near: number; list: GaugeInfo[]; winters: number[]; snow?: { from: string; gaps: Array<[from: string, to: string]> } };
  freeze?: {
    stations: Array<{ name: string; miles: number; fall: Spread; spring: Spread; light: string }>;
    /** The first hard freeze of the latest fall at the nearest station that saw one. */
    latest?: { name: string; day: string };
  };
  /** April through October: rain so far against the years before, and heat. */
  season?: {
    year: number;
    /** Days after April 1 that the lists below give, in inches since April 1. `now` stops where the record does. */
    at: number[];
    now: number[];
    mean: number[];
    low: number[];
    high: number[];
    /** Each year's total through the same day as `now`, oldest first, this year last. */
    totals: Array<[year: number, inches: number]>;
    hot: Array<{ name: string; miles: number; days: number; normal: number }>;
    /** The latest full October through March. `rank` 1 is the driest of `of`. */
    winter?: { from: number; inches: number; rank: number; of: number };
    /** The longest run of days without a tenth of an inch. */
    dry?: { days: number; from: string };
  };
  work?: { name: string; miles: number; from: number; to: number; jobs: Record<Job, { mean: number[]; low: number[] }> };
  /** `without` are nearer airports whose records have no gusts, so they aren't read again. */
  wind?: { airports: Array<{ id: string; name: string; miles: number; years: Record<string, AirportYear> }>; without?: string[] };
  rain?: { from: number; days: Array<[day: string, inches: number]>; three: [last: string, inches: number]; over1: number; over2: number };
  /** NOAA's storm reports: how many miles around `at` count, and the version read of each year's file. */
  storms?: { at: [number, number]; from: number; hail: number; flood: number; files: Record<string, string> };
  /** FEMA's flood zones within some feet of the community's middle. */
  flood?: { at: [number, number]; feet: number; zones: Array<{ zone: string; note: string; high: boolean }>; panel?: string; effective?: string };
}
export type FactId = keyof WeatherFacts;

export interface FactStamps {
  through: string | null;
  updated: string;
}

/** What a day without snow on record means: a gauge read none, or the records can't say. */
export function noSnow(gauges: WeatherFacts['gauges'], through: string | null | undefined, day: string): 'none' | 'late' | 'before' | 'gap' {
  if (!gauges || !through || day > through) return 'late';
  if (!gauges.snow) return 'gap';
  if (day < gauges.snow.from) return 'before';
  return gauges.snow.gaps.some(([from, to]) => from <= day && day <= to) ? 'gap' : 'none';
}

export interface WeatherNote {
  id: number;
  day: string;
  text: string;
  at: string;
  actor: string;
}

export const NOTE_MAX = 500;

const read = (rows: Array<{ day: string; kind: WeatherKind; amount: number; detail: string }>): WeatherDay[] => rows.map((r) => ({ ...r, detail: JSON.parse(r.detail) }) as WeatherDay);

/** The days with weather from `from` to `to`, soonest first. */
export async function weatherBetween(db: Database, from: string, to: string): Promise<WeatherDay[]> {
  return read((await db.prepare('SELECT day, kind, amount, detail FROM weather_days WHERE day BETWEEN ? AND ? ORDER BY day, kind DESC').bind(from, to).all<{ day: string; kind: WeatherKind; amount: number; detail: string }>()).results);
}

/** Every snow day's middle reading, without the gauges behind it. */
export async function snowAmounts(db: Database): Promise<Array<{ day: string; amount: number }>> {
  return (await db.prepare("SELECT day, amount FROM weather_days WHERE kind = 'snow' ORDER BY day").all<{ day: string; amount: number }>()).results;
}

export async function stormDays(db: Database): Promise<Array<HailDay | FloodDay>> {
  return read((await db.prepare("SELECT day, kind, amount, detail FROM weather_days WHERE kind IN ('hail', 'flood') ORDER BY day").all<{ day: string; kind: WeatherKind; amount: number; detail: string }>()).results) as Array<HailDay | FloodDay>;
}

/** The snow days just before and after a day. */
export async function snowBeside(db: Database, day: string): Promise<{ before: string | null; after: string | null }> {
  const one = async (sql: string) => (await db.prepare(sql).bind(day).first<{ day: string | null }>())?.day ?? null;
  return {
    before: await one("SELECT max(day) AS day FROM weather_days WHERE kind = 'snow' AND day < ?"),
    after: await one("SELECT min(day) AS day FROM weather_days WHERE kind = 'snow' AND day > ?"),
  };
}

export async function weatherFacts(db: Database): Promise<{ facts: WeatherFacts; stamps: Partial<Record<FactId, FactStamps>> }> {
  const { results } = await db.prepare('SELECT id, value, through, updated_at FROM weather_facts').all<{ id: FactId; value: string; through: string | null; updated_at: string }>();
  const facts: Record<string, unknown> = {};
  const stamps: Partial<Record<FactId, FactStamps>> = {};
  for (const r of results) {
    facts[r.id] = JSON.parse(r.value);
    stamps[r.id] = { through: r.through, updated: r.updated_at };
  }
  return { facts: facts as WeatherFacts, stamps };
}

/** What staff wrote about a day, newest first. */
export async function notesFor(db: Database, day: string): Promise<WeatherNote[]> {
  return (await db.prepare('SELECT id, day, text, at, actor FROM weather_notes WHERE day = ? ORDER BY id DESC LIMIT 50').bind(day).all<WeatherNote>()).results;
}

/** The latest note of each day that has one, newest day first. */
export async function latestNotes(db: Database, limit = 40): Promise<WeatherNote[]> {
  return (await db.prepare("SELECT id, day, text, at, actor FROM weather_notes WHERE id IN (SELECT max(id) FROM weather_notes GROUP BY day) AND text != '' ORDER BY day DESC LIMIT ?").bind(limit).all<WeatherNote>()).results;
}

/** The latest note of each day in a month (YYYY-MM). */
export async function notesIn(db: Database, month: string): Promise<WeatherNote[]> {
  return (await db.prepare("SELECT id, day, text, at, actor FROM weather_notes WHERE id IN (SELECT max(id) FROM weather_notes WHERE day BETWEEN ? AND ? GROUP BY day) AND text != ''").bind(`${month}-01`, `${month}-31`).all<WeatherNote>()).results;
}

/** Saves a note. Says nothing changed when the text is what's there already. */
export async function saveNote(db: Database, day: string, text: string, actor: string, now = new Date()): Promise<boolean> {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
  if (clean === ((await notesFor(db, day))[0]?.text ?? '')) return false;
  await db.prepare('INSERT INTO weather_notes (day, text, at, actor) VALUES (?, ?, ?, ?)').bind(day, clean, now.toISOString(), actor).run();
  return true;
}

// The snow agreement.

/** The agreement in force on a day. When two cover it, the one that began later. */
export function agreementOn(weather: WeatherPack | undefined, day: string): SnowAgreement | undefined {
  return (weather?.agreements || []).filter((a) => a.from <= day && day <= a.to).sort((a, b) => b.from.localeCompare(a.from))[0];
}

export type Depth = 'emergency' | 'plow' | 'shovel' | 'below';

/** How deep a day's snow was under an agreement. */
export function depthOf(a: SnowAgreement, inches: number): Depth {
  if (a.emergency !== undefined && inches >= a.emergency) return 'emergency';
  if (a.plow !== undefined && inches >= a.plow) return 'plow';
  return inches >= a.shovel ? 'shovel' : 'below';
}

/** The year a day's winter began: winters run from July through June. */
export const winterOf = (day: string): number => Number(day.slice(0, 4)) - (day.slice(5, 7) < '07' ? 1 : 0);
/** Such as "2025-26". */
export const winterName = (from: number): string => `${from}-${String((from + 1) % 100).padStart(2, '0')}`;

export interface Winter {
  from: number;
  total: number;
  /** Days that reached each depth asked for. */
  days: number[];
}

/** Each winter's snow and its days at each depth. `winters` are the ones to count, so one without snow shows as zero. */
export function countWinters(snow: Array<{ day: string; amount: number }>, winters: number[], depths: number[]): Winter[] {
  const out = new Map(winters.map((from): [number, Winter] => [from, { from, total: 0, days: depths.map(() => 0) }]));
  for (const s of snow) {
    const w = out.get(winterOf(s.day));
    if (!w) continue;
    w.total += s.amount;
    depths.forEach((d, i) => { if (s.amount >= d) w.days[i]++; });
  }
  return [...out.values()].map((w) => ({ ...w, total: Math.round(w.total * 10) / 10 }));
}
