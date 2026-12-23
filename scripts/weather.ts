// Brings NOAA's weather records for a community into its database, for the board calendar and the
// climate page. Everything comes from the location in the pack's weather.json (docs/climate.md).
//
//   PACK_DIR=../my-settings/pack node scripts/weather.ts --out weather.sql [--have have.json] [--cache dir]
//
//     --have    what the database holds now, as `wrangler d1 execute --json` prints it for the
//               query in HAVE below (--have-query prints it). With it, only what changed is
//               written, and storm and airport files read before aren't downloaded again.
//     --cache   keep the downloads in this folder and use them again, for trying things out.
//
// The first run downloads about 700 MB and takes a few minutes. Later ones take about a minute. A source
// that can't be reached leaves its part of the page as it was. It is an error only when the rain
// and snow gauges can't be read.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { WeatherPack } from '../src/types.ts';
import type { AirportYear, FactId, FloodReport, HailReport, Spread, WeatherFacts, WeatherKind } from '../src/weather.ts';
import { airportYear, freezeFacts, gaugeFacts, rainFacts, seasonFacts, snowDays, workFacts, type Daily, type Gauge, type Thermometer } from '../src/weather-facts.ts';
import { weatherProblems } from '../src/validate.ts';

const GHCN = 'https://noaa-ghcn-pds.s3.amazonaws.com';
const NORMALS = 'https://noaa-normals-pds.s3.amazonaws.com/normals-annualseasonal/1991-2020/access';
const HOURLY = 'https://www.ncei.noaa.gov/oa/global-historical-climatology-network/hourly';
const STORMS = 'https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/';
const FEMA = 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer';

/** Storm reports before this are sparse. */
const STORMS_FROM = 2001;
const HAIL_MILES = 3;
const FLOOD_MILES = 5;
const FLOOD_FEET = 1000;
const WIND_YEARS = 10;
/** The end of a year's file that holds the last three weeks or more of everyone's records. */
const RECENT_BYTES = 60_000_000;
const STATION_MILES = 30;
const AIRPORT_MILES = 30;

export const HAVE = 'SELECT id, value, through FROM weather_facts; SELECT day, kind, amount, detail FROM weather_days';

export interface Station {
  id: string;
  name: string;
  lat: number;
  lon: number;
  miles: number;
}

type At = [lat: number, lon: number];

export function milesBetween(a: At, b: At): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 7917.5 * Math.asin(Math.sqrt(h));
}

/** NOAA writes names in capitals. "SAMPLETON MUNI AP" reads better as "Sampleton Municipal Airport". */
export function tidyName(name: string): string {
  const small: Record<string, string> = { AP: 'Airport', ARPT: 'Airport', MUNI: 'Municipal', INTL: 'International', RGNL: 'Regional', FLD: 'Field', CO: 'County' };
  return name.trim().split(/\s+/)
    // A compass direction after a distance stays as it is: "Springfield 1.3 WNW".
    .map((w, i) => (/^[NSEW]{1,3}$/.test(w) && i ? w : (i && small[w]) || w.charAt(0) + w.slice(1).toLowerCase()))
    .join(' ');
}

/** US stations within `miles`, nearest first, from GHCN-Daily's fixed-width list. */
export function readStations(text: string, at: At, miles: number): Station[] {
  const out: Station[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('US')) continue;
    const [lat, lon] = [Number(line.slice(12, 20)), Number(line.slice(21, 30))];
    if (Math.abs(lat - at[0]) > 1 || Math.abs(lon - at[1]) > 1.5) continue;
    const far = milesBetween(at, [lat, lon]);
    if (far <= miles) out.push({ id: line.slice(0, 11), name: tidyName(line.slice(41, 71)), lat, lon, miles: far });
  }
  return out.sort((a, b) => a.miles - b.miles);
}

export type Inventory = Map<string, Record<string, [from: number, to: number]>>;

/** Which measurements the stations have, and their first and last years. */
export function readInventory(text: string, wanted: Set<string>): Inventory {
  const out: Inventory = new Map();
  for (const line of text.split('\n')) {
    const id = line.slice(0, 11);
    if (!wanted.has(id)) continue;
    const [what, from, to] = line.slice(31).trim().split(/\s+/);
    out.set(id, { ...out.get(id), [what]: [Number(from), Number(to)] });
  }
  return out;
}

const RINGS = [1.5, 3, 5, 10, 15];

/**
 * The rain and snow gauges to use: volunteers' first (their IDs start US1), since all of them are
 * read in the morning. The ring widens until three still report and the record goes back 15 years.
 */
export function pickGauges(stations: Station[], inventory: Inventory, year: number, near?: number): { near: number; gauges: Station[] } | null {
  const has = (s: Station) => inventory.get(s.id)?.PRCP;
  const good = (list: Station[]) => list.filter((s) => has(s)![1] >= year - 1).length >= 3 && list.some((s) => has(s)![0] <= year - 15);
  const rain = stations.filter(has);
  const volunteers = rain.filter((s) => s.id.startsWith('US1'));
  const within = (list: Station[], miles: number) => list.filter((s) => s.miles <= miles).slice(0, 40);
  if (near) return within(rain, near).length ? { near, gauges: within(volunteers, near).length ? within(volunteers, near) : within(rain, near) } : null;
  for (const miles of RINGS) if (good(within(volunteers, miles))) return { near: miles, gauges: within(volunteers, miles) };
  for (const miles of RINGS) if (good(within(rain, miles))) return { near: miles, gauges: within(rain, miles) };
  const widest = RINGS[RINGS.length - 1];
  return within(rain, widest).length ? { near: widest, gauges: within(rain, widest) } : null;
}

/** A station's daily records, without the readings NOAA flagged as wrong. Amounts are inches and °F. */
export function readDaily(text: string, wanted: string[]): Record<string, Daily> {
  const out: Record<string, Daily> = Object.fromEntries(wanted.map((w) => [w, new Map()]));
  // Stations read whole degrees Fahrenheit, and NOAA keeps them as tenths Celsius.
  const heat = (n: number) => Math.round(n * 0.18 + 32);
  const turn: Record<string, (n: number) => number> = { PRCP: (n) => n / 254, SNOW: (n) => n / 25.4, TMAX: heat, TMIN: heat };
  for (const line of text.split('\n')) {
    const [, day, what, value, , wrong] = line.split(',');
    if (!out[what] || !/^\d{8}$/.test(day)) continue;
    const on = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
    // A later line about the same day replaces an earlier one.
    if (wrong) out[what].delete(on);
    else out[what].set(on, turn[what](Number(value)));
  }
  return out;
}

/** The first line's names against the second line's values, both in quotes. */
export function readNormals(text: string): Thermometer['normals'] {
  const [names, values] = text.split('\n').map((l) => l.split(/","|^"|"\s*$/).map((v) => v.trim()));
  const get = (name: string) => values?.[names.indexOf(name)] ?? '';
  // Dates come as 10/15. A place too warm to have one has a number such as -7777.
  const date = (name: string) => /^(\d\d)\/(\d\d)$/.exec(get(name))?.slice(1).join('-');
  const spread = (what: string, order: number[]) => order.map((p) => date(`${what}P${p}`));
  const fall = spread('ANN-TMIN-PRBFST-T28F', [10, 50, 90]);
  const spring = spread('ANN-TMIN-PRBLST-T28F', [90, 50, 10]);
  const light = date('ANN-TMIN-PRBLST-T32FP50');
  const hot = get('ANN-TMAX-AVGNDS-GRTH090');
  return {
    ...([...fall, ...spring, light].every(Boolean) ? { freeze: { fall: fall as Spread, spring: spring as Spread, light: light! } } : {}),
    ...(hot && Number(hot) >= 0 ? { hot: Number(hot) } : {}),
  };
}

/** Airports with hourly records, nearest first, from GHCNh's station list. */
export function readAirports(text: string, at: At, miles: number): Station[] {
  return text.split('\n').flatMap((line) => {
    const [id, lat, lon, , , name, , , , icao] = line.split(',');
    if (!id?.startsWith('USW') || !icao?.trim()) return [];
    const far = milesBetween(at, [Number(lat), Number(lon)]);
    return far <= miles ? [{ id, name: tidyName(name), lat: Number(lat), lon: Number(lon), miles: far }] : [];
  }).sort((a, b) => a.miles - b.miles);
}

const MPS_TO_KNOTS = 1.94384;
/** NOAA's checks marked these as wrong. */
const BAD_GUST = new Set(['3', '7']);

/** Each day's strongest gust in whole knots, 0 on a day with readings and no gust. Days are local standard time. */
export function readGusts(text: string, lon: number): Daily {
  const lines = text.split('\n');
  const names = lines[0].split('|');
  const [date, gust, check] = ['DATE', 'wind_gust', 'wind_gust_Quality_Code'].map((n) => names.indexOf(n));
  if (date < 0 || gust < 0) throw new Error("the hourly file doesn't have a gust column");
  const ahead = Math.round(lon / 15) * 3_600_000;
  const out: Daily = new Map();
  for (const line of lines.slice(1)) {
    const f = line.split('|');
    if (!f[date]) continue;
    const day = new Date(Date.parse(`${f[date].slice(0, 19)}Z`) + ahead).toISOString().slice(0, 10);
    const knots = f[gust] && !BAD_GUST.has(f[check]) ? Math.round(Number(f[gust]) * MPS_TO_KNOTS) : 0;
    out.set(day, Math.max(out.get(day) ?? 0, knots));
  }
  return out;
}

/** The year whose file holds the rest of a year's days here. Files run on Greenwich time, so west of it the last evening is in the next year's. */
export const besideYear = (y: number, lon: number): number => (lon < 0 ? y + 1 : y - 1);

/** A year's days here, from the gusts in its own file and the one beside it. */
export function localYear(y: number, files: Map<number, Daily>, lon: number): Daily {
  const out: Daily = new Map();
  for (const file of [files.get(y), files.get(besideYear(y, lon))]) for (const [day, knots] of file || []) if (day.startsWith(`${y}-`)) out.set(day, Math.max(out.get(day) ?? 0, knots));
  return out;
}

/**
 * Whether an airport's year from an earlier run still stands on `today`. The files are large, so this year's is read
 * once a week, and last year's until its last evening is in: once this year has a day of its own, or by March anyway.
 */
export function windStands(y: number, old: Record<string, AirportYear>, today: string): boolean {
  const year = Number(today.slice(0, 4));
  const mine = old[y];
  if (!mine) return false;
  const age = (day: string) => (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000;
  if (y === year) return mine.to !== '' && age(mine.to) < 8;
  return y < year - 1 || (mine.to >= `${y}-12-31` && (old[year]?.to ?? '') >= `${year}-01-01`) || age(`${year}-01-01`) > 60;
}

/** The newest version of each year's storm file in NOAA's folder. */
export function stormFiles(html: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const [file, year] of html.matchAll(/StormEvents_details-ftp_v1\.0_d(\d{4})_c\d{8}\.csv\.gz/g)) if (file > (out.get(Number(year)) ?? '')) out.set(Number(year), file);
  return out;
}

/** Rows of a CSV whose quoted boxes may hold commas and line breaks. */
export function* csvRows(text: string): Generator<string[]> {
  let row: string[] = [];
  let at = 0;
  while (at < text.length) {
    let value: string;
    if (text[at] === '"') {
      let end = text.indexOf('"', at + 1);
      while (end >= 0 && text[end + 1] === '"') end = text.indexOf('"', end + 2);
      if (end < 0) end = text.length;
      value = text.slice(at + 1, end).replaceAll('""', '"');
      at = end + 1;
    } else {
      let end = at;
      while (end < text.length && text[end] !== ',' && text[end] !== '\n' && text[end] !== '\r') end++;
      value = text.slice(at, end);
      at = end;
    }
    row.push(value);
    if (text[at] === ',') {
      at++;
      if (at < text.length) continue;
    }
    if (text[at] === '\r') at++;
    at++;
    yield row;
    row = [];
  }
}

export interface StormDay {
  day: string;
  kind: 'hail' | 'flood';
  amount: number;
  detail: Array<HailReport | FloodReport>;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The hail and flood reports near a place in one year's file, and the last day the file covers. */
export function readStorms(text: string, at: At): { days: StormDay[]; through: string } {
  const rows = csvRows(text);
  const names = rows.next().value ?? [];
  const col = (n: string) => names.indexOf(n);
  const [type, month, day, size, lat, lon, lat2, lon2, place, source, story] = ['EVENT_TYPE', 'BEGIN_YEARMONTH', 'BEGIN_DAY', 'MAGNITUDE', 'BEGIN_LAT', 'BEGIN_LON', 'END_LAT', 'END_LON', 'BEGIN_LOCATION', 'SOURCE', 'EVENT_NARRATIVE'].map(col);
  const found = new Map<string, StormDay>();
  let through = '';
  for (const r of rows) {
    if (!r[month] || !r[day]) continue;
    const on = `${r[month].slice(0, 4)}-${r[month].slice(4)}-${r[day].padStart(2, '0')}`;
    if (on > through) through = on;
    const hail = r[type] === 'Hail';
    if (!hail && r[type] !== 'Flood' && r[type] !== 'Flash Flood') continue;
    // A flood is a stretch of water, so either end counts.
    const ends = [[r[lat], r[lon]], ...(hail ? [] : [[r[lat2], r[lon2]]])].filter(([a, b]) => a && b).map(([a, b]) => milesBetween(at, [Number(a), Number(b)]));
    const miles = Math.min(...ends);
    if (!(miles <= (hail ? HAIL_MILES : FLOOD_MILES))) continue;
    const kind = hail ? 'hail' : 'flood';
    const report = hail ? { size: Number(r[size]), miles: round(miles), place: tidyName(r[place] || ''), source: r[source] || '' } : { type: r[type], miles: round(miles), place: tidyName(r[place] || ''), text: (r[story] || '').replace(/\s+/g, ' ').trim().slice(0, 400) };
    const known = found.get(`${on} ${kind}`) ?? { day: on, kind, amount: hail ? 0 : Infinity, detail: [] };
    known.amount = hail ? Math.max(known.amount, Number(r[size])) : Math.min(known.amount, round(miles));
    known.detail.push(report);
    found.set(`${on} ${kind}`, known);
  }
  return { days: [...found.values()], through };
}

interface FemaAnswer {
  error?: { message?: string };
  features?: Array<{ attributes: Record<string, unknown> }>;
}

/** FEMA's zones, high risk first, each once. */
export function readZones(answer: FemaAnswer): NonNullable<WeatherFacts['flood']>['zones'] {
  if (!answer.features) throw new Error(answer.error?.message || 'FEMA sent no zones');
  const zones = new Map<string, { zone: string; note: string; high: boolean }>();
  for (const { attributes: a } of answer.features) {
    const note = String(a.ZONE_SUBTY || '');
    zones.set(`${a.FLD_ZONE} ${note}`, { zone: String(a.FLD_ZONE), note: /0\.2/.test(note) ? 'moderate' : /MINIMAL/i.test(note) ? 'low' : /FLOODWAY/i.test(note) ? 'floodway' : '', high: a.SFHA_TF === 'T' });
  }
  return [...zones.values()].sort((a, b) => Number(b.high) - Number(a.high) || b.note.localeCompare(a.note));
}

// Writing to the database.

export interface Have {
  facts: Map<string, { value: string; through: string | null }>;
  days: Map<string, { amount: number; detail: string }>;
}

/** What the database holds, from the JSON that `wrangler d1 execute --json` prints for HAVE. */
export function readHave(json: string): Have {
  const [facts, days] = (JSON.parse(json) as Array<{ results: Record<string, unknown>[] }>).map((r) => r.results || []);
  return {
    facts: new Map((facts || []).map((r) => [String(r.id), { value: String(r.value), through: r.through as string | null }])),
    days: new Map((days || []).map((r) => [`${r.kind} ${r.day}`, { amount: Number(r.amount), detail: String(r.detail) }])),
  };
}

const quote = (v: string | number | null) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);

/** The SQL that turns `have` into `want`. A kind of day that isn't in `kinds` is left alone. */
export function weatherSql(have: Have, facts: Array<{ id: FactId; value: unknown; through: string | null }>, days: Array<{ day: string; kind: WeatherKind; amount: number; detail: unknown }>, kinds: Array<{ kind: WeatherKind; years?: number[] }>, now: Date): string {
  const lines: string[] = [];
  const want = new Map(days.map((d) => [`${d.kind} ${d.day}`, d]));
  for (const key of have.days.keys()) {
    const [kind, day] = key.split(' ');
    const mine = kinds.find((k) => k.kind === kind);
    if (mine && (!mine.years || mine.years.includes(Number(day.slice(0, 4)))) && !want.has(key)) lines.push(`DELETE FROM weather_days WHERE day = ${quote(day)} AND kind = ${quote(kind)};`);
  }
  const changed = days.filter((d) => {
    const known = have.days.get(`${d.kind} ${d.day}`);
    return !known || known.amount !== d.amount || known.detail !== JSON.stringify(d.detail);
  });
  for (let i = 0; i < changed.length; i += 40) {
    const rows = changed.slice(i, i + 40).map((d) => `(${quote(d.day)}, ${quote(d.kind)}, ${d.amount}, ${quote(JSON.stringify(d.detail))})`);
    lines.push(`INSERT OR REPLACE INTO weather_days (day, kind, amount, detail) VALUES\n${rows.join(',\n')};`);
  }
  for (const f of facts) {
    const value = JSON.stringify(f.value);
    const at = quote(now.toISOString());
    const known = have.facts.get(f.id);
    lines.push(known?.value === value && known.through === f.through
      ? `UPDATE weather_facts SET updated_at = ${at} WHERE id = ${quote(f.id)};`
      : `INSERT OR REPLACE INTO weather_facts (id, value, through, updated_at) VALUES (${quote(f.id)}, ${quote(value)}, ${quote(f.through)}, ${at});`);
  }
  return `${lines.join('\n')}\n`;
}

// Downloading.

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Downloads a file, unpacked if it was gzipped, or only its last `end` bytes. Null when there is no such file. */
async function download(url: string, cache?: string, end?: number): Promise<Buffer | null> {
  const kept = cache && join(cache, createHash('sha256').update(`${url} ${end ?? ''}`.trim()).digest('hex').slice(0, 24));
  if (kept && existsSync(kept)) return readFileSync(kept);
  let problem = '';
  for (const wait of [0, 1000, 3000, 8000, 15_000, 30_000]) {
    if (wait) await pause(wait);
    try {
      const res = await fetch(url, { headers: end ? { range: `bytes=-${end}` } : {}, signal: AbortSignal.timeout(180_000) });
      if (res.status === 404) return null;
      if (res.ok) {
        const raw = Buffer.from(await res.arrayBuffer());
        const body = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
        if (kept) writeFileSync(kept, body);
        return body;
      }
      problem = `it answered ${res.status}`;
    } catch (err) {
      problem = err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err);
    }
  }
  throw new Error(`${new URL(url).hostname} couldn't be read: ${problem}`);
}

/** Runs a few at a time. */
async function several<T, R>(list: T[], work: (item: T) => Promise<R>, lanes = 4): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(lanes, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await work(list[i]);
    }
  }));
  return out;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  if (args.includes('--have-query')) return void console.log(HAVE);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const packDir = resolve(process.env.PACK_DIR || join(root, 'packs', 'demo'));
  const file = join(packDir, 'weather.json');
  if (!existsSync(file)) return void console.log("This pack has no weather.json, so there's no weather to bring in.");
  const pack = JSON.parse(readFileSync(file, 'utf8')) as WeatherPack;
  const problems = weatherProblems(pack);
  if (problems.length) throw new Error(problems.join('\n'));
  const out = option('--out');
  if (!out) throw new Error('Say where to write the SQL, with --out');
  const cache = option('--cache');
  if (cache) mkdirSync(cache, { recursive: true });
  const have = option('--have') ? readHave(readFileSync(option('--have')!, 'utf8')) : { facts: new Map(), days: new Map() };
  const known = <K extends FactId>(id: K) => (have.facts.has(id) ? (JSON.parse(have.facts.get(id)!.value) as NonNullable<WeatherFacts[K]>) : undefined);

  const now = new Date();
  const year = now.getUTCFullYear();
  const { at } = pack;
  const skip = new Set(pack.skip || []);
  const get = async (url: string) => (await download(url, cache))?.toString('latin1') ?? null;
  const must = async (url: string) => {
    const text = await get(url);
    if (text === null) throw new Error(`${url} isn't there`);
    return text;
  };

  const facts: Array<{ id: FactId; value: unknown; through: string | null }> = [];
  const days: Array<{ day: string; kind: WeatherKind; amount: number; detail: unknown }> = [];
  const kinds: Array<{ kind: WeatherKind; years?: number[] }> = [];
  const keep = (id: FactId, found: { value: unknown; through: string } | null) => { if (found) facts.push({ id, value: found.value, through: found.through || null }); };
  const said: string[] = [];
  const missed: string[] = [];
  const why = (err: unknown) => (err instanceof Error ? err.message : String(err));

  /**
   * Everyone's latest records, by station. NOAA's files for one station can be a week or two behind;
   * the file for the year is two or three days behind, in order of date, so its end has what's new.
   */
  const recentRecords = async (): Promise<Map<string, string[]>> => {
    const out = new Map<string, string[]>();
    const years = [...new Set([new Date(now.getTime() - 25 * 86_400_000).getUTCFullYear(), year])];
    for (const y of years) {
      const text = (await download(`${GHCN}/csv/by_year/${y}.csv`, cache, RECENT_BYTES))?.toString('latin1') ?? '';
      // The first line is cut off where the download began.
      for (const line of text.slice(text.indexOf('\n') + 1).split('\n')) {
        if (!line.startsWith('US')) continue;
        const id = line.slice(0, 11);
        const mine = out.get(id);
        if (mine) mine.push(line);
        else out.set(id, [line]);
      }
    }
    return out;
  };

  /** Rain, snow and heat, from GHCN-Daily and the 30-year normals. */
  const daily = async () => {
    const stations = readStations(await must(`${GHCN}/ghcnd-stations.txt`), at, STATION_MILES).filter((s) => !skip.has(s.id));
    const inventory = readInventory(await must(`${GHCN}/ghcnd-inventory.txt`), new Set(stations.map((s) => s.id)));
    const picked = pickGauges(stations, inventory, year, pack.near);
    if (!picked) throw new Error('there are no rain gauges near this location');
    const recent = await recentRecords();
    const records = async (id: string, wanted: string[]) => readDaily(`${await must(`${GHCN}/csv.gz/by_station/${id}.csv.gz`)}\n${recent.get(id)?.join('\n') ?? ''}`, wanted);
    const gauges = await several(picked.gauges, async (s): Promise<Gauge> => {
      const r = await records(s.id, ['PRCP', 'SNOW']);
      return { id: s.id, name: s.name, miles: s.miles, snow: r.SNOW, rain: r.PRCP };
    });
    const g = gaugeFacts(gauges, picked.near);
    if (!g) throw new Error('the gauges near this location have no readings');
    keep('gauges', g);
    keep('rain', rainFacts(gauges));
    // Every snow day on record goes on the calendar. The climate page counts only the winters that are whole.
    days.push(...snowDays(gauges).map((d) => ({ ...d, kind: 'snow' as const })));
    kinds.push({ kind: 'snow' });
    said.push(`${gauges.length} rain and snow gauges within ${picked.near} miles, through ${g.through}.`);

    // Without the thermometers, the rain is still news. What needs them stays as it was.
    let thermometers: Thermometer[] | null = null;
    try {
      thermometers = await readThermometers(stations, inventory, records);
      keep('freeze', freezeFacts(thermometers));
      keep('work', workFacts(gauges, thermometers));
      said.push(`Temperatures from ${thermometers.map((t) => t.name).join(', ') || 'nowhere nearby'}.`);
    } catch (err) {
      missed.push(`freezes, heat and working days: ${why(err)}`);
    }
    const season = seasonFacts(gauges, thermometers || []);
    const before = known('season');
    if (season && !thermometers && before?.year === season.value.year) season.value.hot = before.hot;
    keep('season', season);
  };

  /** The nearest stations with 30-year normals that are still open. */
  const readThermometers = async (stations: Station[], inventory: Inventory, records: (id: string, wanted: string[]) => Promise<Record<string, Daily>>): Promise<Thermometer[]> => {
    const warm = stations.filter((s) => (inventory.get(s.id)?.TMAX?.[0] ?? 9999) <= 2005 && (inventory.get(s.id)?.TMAX?.[1] ?? 0) >= year - 1).slice(0, 12);
    const normals = await several(warm, async (s) => ({ s, text: await get(`${NORMALS}/${s.id}.csv`) }));
    const chosen = normals.flatMap(({ s, text }) => (text ? [{ s, normals: readNormals(text) }] : [])).filter((x) => x.normals.freeze || x.normals.hot !== undefined).slice(0, 3);
    return several(chosen, async ({ s, normals: n }): Promise<Thermometer> => {
      const r = await records(s.id, ['TMAX', 'TMIN']);
      return { name: s.name, miles: s.miles, high: r.TMAX, low: r.TMIN, normals: n };
    });
  };

  /** Gusts, from the nearest airports' hourly records. */
  const wind = async () => {
    const before = known('wind');
    const without = new Set(before?.without || []);
    const nearest = readAirports(await must(`${HOURLY}/doc/ghcnh-station-list.csv`), at, AIRPORT_MILES).filter((a) => !skip.has(a.id) && !without.has(a.id));
    const airports: NonNullable<WeatherFacts['wind']>['airports'] = [];
    for (const a of nearest) {
      if (airports.length === 2) break;
      const old = before?.airports.find((b) => b.id === a.id)?.years ?? {};
      const shown = Array.from({ length: WIND_YEARS + 1 }, (_, i) => year - i);
      const again = shown.filter((y) => !windStands(y, old, now.toISOString().slice(0, 10)));
      const files = new Map<number, Daily>();
      await several([...new Set(again.flatMap((y) => [y, besideYear(y, a.lon)]))].filter((y) => y <= year), async (y) => {
        const text = await get(`${HOURLY}/access/by-year/${y}/psv/GHCNh_${a.id}_${y}.psv`);
        if (text) files.set(y, readGusts(text, a.lon));
      }, 3);
      const years: Record<string, AirportYear> = Object.fromEntries(shown.map((y) => [y, again.includes(y) ? airportYear(localYear(y, files, a.lon)) : old[y]]));
      // An airport that stopped reporting, or never sends gusts, tells us nothing.
      if (Object.values(years).filter((y) => y.days >= 300 && y.max > 0).length >= 5) airports.push({ id: a.id, name: a.name, miles: round(a.miles), years });
      else without.add(a.id);
    }
    const through = airports.flatMap((a) => Object.values(a.years).map((y) => y.to)).sort().pop() ?? '';
    keep('wind', { value: { airports, ...(without.size ? { without: [...without] } : {}) }, through });
    said.push(airports.length ? `Gusts from ${airports.map((a) => a.name).join(' and ')}, through ${through}.` : 'No airport nearby has gust records.');
  };

  /** Hail and floods, from NOAA's storm reports. Only a year whose file changed is read. */
  const storms = async () => {
    const before = known('storms');
    const same = before && String(before.at) === String(at) && before.from === STORMS_FROM;
    const files = stormFiles(await must(STORMS));
    const mine = [...files].filter(([y]) => y >= STORMS_FROM);
    if (!mine.length) throw new Error("NOAA's list of storm files came back empty");
    const changed = mine.filter(([y, f]) => !same || before.files[y] !== f);
    // Nothing is added until every file is read: some of a year's storms without the rest would pass for all of them.
    const read = await several(changed, async ([, f]) => readStorms(await must(STORMS + f), at), 3);
    days.push(...read.flatMap((r) => r.days));
    const through = [same ? have.facts.get('storms')?.through ?? '' : '', ...read.map((r) => r.through)].sort().pop()!;
    const years = same ? changed.map(([y]) => y) : undefined;
    kinds.push({ kind: 'hail', years }, { kind: 'flood', years });
    keep('storms', { value: { at, from: STORMS_FROM, hail: HAIL_MILES, flood: FLOOD_MILES, files: Object.fromEntries(mine) }, through });
    said.push(`Storm reports through ${through}, ${changed.length} of ${mine.length} files read.`);
  };

  /** Flood zones around the middle of the community, from FEMA's current map. */
  const flood = async () => {
    const [up, over] = [FLOOD_FEET / 364_000, FLOOD_FEET / (364_000 * Math.cos((at[0] * Math.PI) / 180))];
    const ask = async (layer: number, shape: string, fields: string) => JSON.parse(await must(`${FEMA}/${layer}/query?${shape}&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=${fields}&returnGeometry=false&f=json`)) as FemaAnswer;
    const box = `geometry=${[at[1] - over, at[0] - up, at[1] + over, at[0] + up].map((n) => n.toFixed(5)).join(',')}&geometryType=esriGeometryEnvelope`;
    const zones = readZones(await ask(28, box, 'FLD_ZONE,ZONE_SUBTY,SFHA_TF'));
    const panel = (await ask(3, `geometry=${at[1]},${at[0]}&geometryType=esriGeometryPoint`, 'FIRM_PAN,EFF_DATE')).features?.[0]?.attributes;
    const effective = typeof panel?.EFF_DATE === 'number' ? new Date(panel.EFF_DATE).toISOString().slice(0, 10) : undefined;
    facts.push({ id: 'flood', value: { at, feet: FLOOD_FEET, zones, panel: panel?.FIRM_PAN, effective }, through: null });
    said.push(`FEMA zones: ${zones.map((z) => z.zone).join(', ') || 'none mapped'}.`);
  };

  let gaugesRead = true;
  await Promise.all([[daily, 'rain and snow'], [wind, 'wind'], [storms, 'hail and flood reports'], [flood, 'flood zones']].map(async ([work, what]) => {
    try {
      await (work as () => Promise<void>)();
    } catch (err) {
      missed.push(`${what}: ${why(err)}`);
      if (work === daily) gaugesRead = false;
    }
  }));
  writeFileSync(out, weatherSql(have, facts, days, kinds, now));
  for (const s of said) console.log(s);
  for (const m of missed) console.log(`${process.env.GITHUB_ACTIONS ? '::warning::' : ''}Kept as it was, ${m}`);
  console.log(`Wrote ${out}: ${days.length} days read, ${facts.length} parts of the page.`);
  if (!gaugesRead) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
