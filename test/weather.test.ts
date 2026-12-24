import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import type { DeskUser } from '../src/access.ts';
import type { Pack, WeatherPack } from '../src/types.ts';
import { validatePack, weatherProblems } from '../src/validate.ts';
import { agreementOn, countWinters, depthOf, latestNotes, noSnow, notesFor, saveNote, snowBeside, weatherBetween, weatherFacts, winterName, winterOf } from '../src/weather.ts';
import { addDays, airportYear, days, freezeFacts, gaugeFacts, median, quantile, rainFacts, seasonFacts, snowDays, workFacts, type Daily, type Gauge, type Thermometer } from '../src/weather-facts.ts';
import { dayMarks, depthChoices } from '../src/pages-weather.ts';
import { csvRows, localYear, milesBetween, pickGauges, readAirports, readDaily, readFlood, readGusts, readHave, readInventory, readNormals, readStations, readStorms, readZones, stormFiles, tidyName, weatherSql, windStands, type Have } from '../scripts/weather.ts';
import { demoWeather } from '../demo/weather.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const NOW = new Date('2026-12-23T18:00:00Z');
const NONE: Have = { facts: new Map(), days: new Map() };
const made = demoWeather('2026-12-23');

function envWith(sql = ''): Env & { DB: ReturnType<typeof testDatabase> } {
  const DB = testDatabase();
  if (sql) DB.exec(sql);
  return { DB, STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff };
}
const filled = () => envWith(weatherSql(NONE, made.facts, made.days, [], NOW));
const get = async (env: Env, path: string, p: Pack = pack, as?: DeskUser) => handle(new Request(`${origin}${path}`), env, p, undefined, as);
const post = async (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

const gauge = (id: string, snow: Array<[string, number]>, rain: Array<[string, number]> = [], miles = 0.5): Gauge => ({ id, name: id, miles, snow: new Map(snow), rain: new Map(rain) });

// Working out the numbers.

test('a snow day is the middle reading of the gauges that reported, to a tenth of an inch', () => {
  const found = snowDays([
    gauge('A', [['2026-01-09', 3.04], ['2026-01-10', 0], ['2026-01-11', 0.04]]),
    gauge('B', [['2026-01-09', 5], ['2026-01-10', 0.2]]),
    gauge('C', [['2026-01-09', 2]]),
  ]);
  assert.deepEqual(found, [
    { day: '2026-01-09', amount: 3, detail: [['A', 3], ['B', 5], ['C', 2]] },
    { day: '2026-01-10', amount: 0.1, detail: [['A', 0], ['B', 0.2]] },
  ]);
  assert.equal(median([1, 2, 3, 10]), 2.5);
  assert.equal(quantile([0, 10], 0.9), 9);
});

test('winters run July through June, and one without snow counts as none', () => {
  assert.equal(winterOf('2026-06-30'), 2025);
  assert.equal(winterOf('2026-07-01'), 2026);
  assert.equal(winterName(1999), '1999-00');
  assert.deepEqual(countWinters([{ day: '2025-12-01', amount: 2.5 }, { day: '2026-05-06', amount: 6.4 }, { day: '2026-12-07', amount: 9 }], [2024, 2025], [2, 4]), [
    { from: 2024, total: 0, days: [0, 0] },
    { from: 2025, total: 8.9, days: [2, 1] },
  ]);
});

test('a winter counts only when it is over and nearly every day has a reading', () => {
  const zeros = (from: string, to: string): Array<[string, number]> => [...days(from, to)].map((d) => [d, 0]);
  const whole = gaugeFacts([gauge('A', [...zeros('2023-10-01', '2024-05-31'), ...zeros('2024-10-01', '2025-01-31'), ...zeros('2025-10-01', '2026-06-30')])], 1.5);
  assert.deepEqual(whole?.value.winters, [2023, 2025], 'the winter with a four month gap is left out');
  assert.deepEqual(gaugeFacts([gauge('A', zeros('2025-10-01', '2026-06-29'))], 1.5)?.value.winters, [], 'the last winter is not over yet');
  assert.equal(whole?.value.list[0].to, '2026-06-30');
});

test('the season compares rain so far with the same days of other years, and keeps last year until May', () => {
  // A tenth of an inch every day, read the next morning; 2026 gets half as much and stops after June 9.
  const rain: Array<[string, number]> = [...days('2018-01-02', '2026-06-10')].map((d) => [d, d > '2026-04-01' ? 0.05 : 0.1]);
  const s = seasonFacts([gauge('A', [], rain)], [])!;
  assert.equal(s.value.year, 2026);
  assert.equal(s.through, '2026-06-09');
  assert.deepEqual(s.value.totals.slice(-2), [[2025, 7], [2026, 3.5]]);
  assert.equal(s.value.at[s.value.now.length - 1], 69);
  assert.equal(s.value.mean[s.value.mean.length - 1], 21.4);
  assert.deepEqual(s.value.dry, { days: 70, from: '2026-04-01' });
  assert.equal(seasonFacts([gauge('A', [], rain.filter(([d]) => d <= '2026-04-20'))], [])!.value.year, 2025);
  assert.equal(seasonFacts([gauge('A', [], rain.filter(([d]) => d >= '2024-01-01'))], []), null, 'two years are too few to call anything usual');
});

test('days without a reading never pass for dry ones', () => {
  const wet = (from: string, to: string): Array<[string, number]> => [...days(from, to)].map((d) => [d, 0.1]);
  // Half of 2026 has no readings, so 2025 is the latest season worth comparing.
  const holes = wet('2018-01-02', '2026-06-10').filter(([d]) => d < '2026-04-05' || d > '2026-05-10');
  assert.equal(seasonFacts([gauge('A', [], holes)], [])!.value.year, 2025);
  // Dry from June 1, but June 11 was never read: the longest dry run that is known began the day after.
  const dry = wet('2018-01-02', '2026-07-10').map(([d, v]): [string, number] => [d, d >= '2026-06-02' ? 0 : v]).filter(([d]) => d !== '2026-06-12');
  assert.deepEqual(seasonFacts([gauge('A', [], dry)], [])!.value.dry, { days: 28, from: '2026-06-12' });

  const every = (value: number): Daily => new Map([...days('2019-01-01', '2024-12-31')].map((d) => [d, value]));
  const t: Thermometer = { name: 'Here', miles: 2, high: every(75), low: every(50), normals: {} };
  // The reading of the 15th is the rain of the 14th: the 14th is unknown, and the 15th follows an unknown day.
  const rain = [...every(0)].filter(([d]) => !d.endsWith('-15'));
  const w = workFacts([gauge('A', [], rain)], [t])!.value.jobs;
  assert.deepEqual([w.paint.mean[5], w.stain.mean[5], w.concrete.mean[5]], [28, 28, 29]);
});

test('the records say which days they cannot speak for', () => {
  const g = gaugeFacts([gauge('A', [['2026-01-05', 0], ['2026-01-06', 1], ['2026-01-09', 0]], [['2026-01-11', 0]])], 1.5)!;
  assert.deepEqual(g.value.snow, { from: '2026-01-05', gaps: [['2026-01-07', '2026-01-08'], ['2026-01-10', '2026-01-11']] });
  assert.deepEqual(['2026-01-04', '2026-01-05', '2026-01-08', '2026-01-09', '2026-01-11', '2026-01-12'].map((d) => noSnow(g.value, g.through, d)), ['before', 'none', 'gap', 'none', 'gap', 'late']);
  assert.equal(noSnow(undefined, null, '2026-01-05'), 'late');
  assert.equal(noSnow(gaugeFacts([gauge('A', [], [['2026-01-11', 0]])], 1.5)!.value, '2026-01-11', '2026-01-11'), 'gap', 'a place whose gauges never report snow');
});

test('good working days need the right heat, dry weather and mild nights', () => {
  const every = (value: (d: string) => number): Daily => new Map([...days('2019-01-01', '2024-12-31')].map((d) => [d, value(d)]));
  const summer = (d: string) => d.slice(5, 7) >= '06' && d.slice(5, 7) <= '08';
  const t: Thermometer = { name: 'Here', miles: 2, high: every((d) => (d.slice(5, 7) === '07' ? 95 : summer(d) ? 75 : 40)), low: every((d) => (summer(d) ? 50 : 20)), normals: {} };
  const w = workFacts([gauge('A', [], [...every((d) => (d.endsWith('-10') ? 1 : 0))])], [t])!.value;
  assert.deepEqual([w.from, w.to], [2019, 2024]);
  // The reading on the 10th is rain from the 9th: that day is wet, and the 10th follows real rain.
  assert.equal(w.jobs.paint.mean[5], 28);
  assert.equal(w.jobs.paint.mean[6], 29);
  assert.equal(w.jobs.stain.mean[6], 0, 'too hot for stain');
  assert.equal(w.jobs.concrete.mean[6], 30, 'only the wet day is out');
  assert.equal(w.jobs.paint.mean[0], 0);
});

test('the first hard freeze of the fall is left out when a gap could hide an earlier one', () => {
  const lows = (from: string): Daily => new Map([...days(from, '2026-12-20')].map((d) => [d, d >= '2026-11-19' ? 28 : 40]));
  const normals: Thermometer['normals'] = { freeze: { fall: ['09-30', '10-15', '10-30'], spring: ['04-10', '04-27', '05-10'], light: '05-06' } };
  const at = (name: string, low: Daily): Thermometer => ({ name, miles: 7, high: new Map(), low, normals });
  assert.deepEqual(freezeFacts([at('Near', lows('2026-10-20')), at('Far', lows('2026-08-01'))])!.value.latest, { name: 'Far', day: '2026-11-19' });
  assert.equal(freezeFacts([{ ...at('Warm', lows('2026-08-01')), normals: { hot: 120 } }]), null);
});

test('gusts count by the knots airports report, and the wettest days keep their reading date', () => {
  const y = airportYear(new Map([['2025-01-03', 43], ['2025-01-04', 44], ['2025-12-17', 76], ['2025-12-18', 50]]));
  assert.deepEqual([y.over50[0], y.over50[11], y.over58, y.max, y.maxDay, y.to], [1, 2, 2, 87, '2025-12-17', '2025-12-18']);
  const r = rainFacts([gauge('A', [], [['2013-09-11', 1.2], ['2013-09-12', 3.98], ['2013-09-13', 1.1], ['2014-01-01', 0.5]])])!.value;
  assert.deepEqual(r.days[0], ['2013-09-12', 3.98]);
  assert.deepEqual(r.three, ['2013-09-13', 6.28]);
  assert.deepEqual([r.over1, r.over2], [3, 1]);
});

// Reading NOAA's and FEMA's files. The stations are made up.

const STATIONS = [
  'US1XXAA0001  39.0100 -103.0000 1600.0 CO EXAMPLE CITY 0.7 N',
  'US1XXAA0002  39.0000 -103.0400 1610.0 CO EXAMPLE CITY 2.1 W',
  'US1XXAA0003  39.0000 -103.0800 1610.0 CO SAMPLETON 1.0 ENE',
  'USC00059999  39.0010 -103.0010 1620.0 CO EXAMPLE CITY AP',
  'CA006012345  39.0000 -103.0000 1620.0    NOT IN THE COUNTRY',
  'US1XXAA0009  45.0000 -103.0000 1620.0 SD FAR AWAY 1 N',
].join('\n');
const inventory = (rows: Array<[string, string, number, number]>) => rows.map(([id, what, from, to]) => `${id}  39.0000 -103.0000 ${what} ${from} ${to}`).join('\n');

test('stations are found by distance and named the way people write', () => {
  const found = readStations(STATIONS, [39, -103], 30);
  assert.deepEqual(found.map((s) => s.name), ['Example City Airport', 'Example City 0.7 N', 'Example City 2.1 W', 'Sampleton 1.0 ENE']);
  assert.equal(Math.round(milesBetween([39, -103], [40, -103])), 69);
  assert.equal(tidyName('SAMPLE CO MUNI ARPT'), 'Sample County Municipal Airport');
});

test('gauges come from the smallest ring with three reporting and a long record, volunteers first', () => {
  const stations = readStations(STATIONS, [39, -103], 30);
  const ids = new Set(stations.map((s) => s.id));
  const all: Array<[string, string, number, number]> = [['US1XXAA0001', 'PRCP', 2001, 2026], ['US1XXAA0002', 'PRCP', 2015, 2026], ['US1XXAA0003', 'PRCP', 2020, 2026], ['USC00059999', 'PRCP', 1950, 2026]];
  const pick = (rows: typeof all, near?: number) => pickGauges(stations, readInventory(inventory(rows), ids), 2026, near);
  assert.deepEqual(pick(all)?.near, 5);
  assert.deepEqual(pick(all)?.gauges.map((g) => g.id), ['US1XXAA0001', 'US1XXAA0002', 'US1XXAA0003']);
  assert.deepEqual(pick(all, 1)?.gauges.map((g) => g.id), ['US1XXAA0001'], 'the pack can set its own distance');
  assert.deepEqual(pick(all.slice(1))?.gauges.map((g) => g.id), ['USC00059999', 'US1XXAA0002', 'US1XXAA0003'], 'other gauges fill in where volunteers are few');
  assert.equal(pick([]), null);
});

test('daily records leave out what NOAA flagged, and later lines win', () => {
  const r = readDaily([
    'US1XXAA0001,20260109,SNOW,76,,,N,', 'US1XXAA0001,20260110,SNOW,127,,X,N,', 'US1XXAA0001,20260109,PRCP,254,,,N,', 'US1XXAA0001,20260111,SNOW,25,,,N,',
    'US1XXAA0001,20260109,TMAX,322,,,N,', 'US1XXAA0001,20260109,TMIN,-22,,,N,',
    '', 'US1XXAA0001,20260109,SNOW,51,,,N,', 'US1XXAA0001,20260111,SNOW,25,,I,N,',
  ].join('\n'), ['SNOW', 'PRCP', 'TMAX', 'TMIN']);
  assert.deepEqual([...r.SNOW].map(([d, v]) => [d, Math.round(v * 10) / 10]), [['2026-01-09', 2]]);
  assert.equal(r.PRCP.get('2026-01-09'), 1);
  assert.deepEqual([r.TMAX.get('2026-01-09'), r.TMIN.get('2026-01-09')], [90, 28], 'back to the whole degrees the station read');
});

test('normals give freeze dates, or none where it rarely freezes', () => {
  const names = ['STATION', 'ANN-TMIN-PRBFST-T28FP10', 'ANN-TMIN-PRBFST-T28FP50', 'ANN-TMIN-PRBFST-T28FP90', 'ANN-TMIN-PRBLST-T28FP10', 'ANN-TMIN-PRBLST-T28FP50', 'ANN-TMIN-PRBLST-T28FP90', 'ANN-TMIN-PRBLST-T32FP50', 'ANN-TMAX-AVGNDS-GRTH090'];
  const file = (values: string[]) => [names, values].map((l) => l.map((v) => `"${v}"`).join(',')).join('\n');
  assert.deepEqual(readNormals(file(['X', ' 09/30', ' 10/15', ' 10/30', ' 05/10', ' 04/27', ' 04/10', ' 05/06', '   33.1'])), { freeze: { fall: ['09-30', '10-15', '10-30'], spring: ['04-10', '04-27', '05-10'], light: '05-06' }, hot: 33.1 });
  assert.deepEqual(readNormals(file(['X', '-7777', '-7777', '-7777', '-7777', '-7777', '-7777', '01/02', '120.0'])), { hot: 120 });
});

test("gusts are each local day's strongest, without the ones that failed NOAA's checks", () => {
  const airports = readAirports('USW00000001,39.05,-103.0,1500,CO,EXAMPLE CITY MUNI AP,,,,KXXX\nUSW00000002,39.01,-103.0,1500,CO,NO CODE,,,,\nCAW00000003,39.0,-103.0,1500,,ELSEWHERE,,,,CXXX', [39, -103], 30);
  assert.deepEqual(airports.map((a) => a.name), ['Example City Municipal Airport']);
  const gusts = readGusts(['STATION|DATE|wind_gust|wind_gust_Quality_Code', 'X|2025-12-18T02:00:00|38.6|1', 'X|2025-12-18T12:00:00|99.9|3', 'X|2025-12-18T13:00:00||'].join('\n'), -103);
  assert.deepEqual([...gusts], [['2025-12-17', 75], ['2025-12-18', 0]], '2 AM in Greenwich is the evening before');
  assert.throws(() => readGusts('STATION|DATE\nX|2025-12-18T02:00:00', -103), /gust column/);
});

test("a year's last evening comes from the next year's file, and the year is read until it's in", () => {
  const head = 'STATION|DATE|wind_gust|wind_gust_Quality_Code';
  const read = (rows: string[], lon: number) => readGusts([head, ...rows].join('\n'), lon);
  const west = new Map([[2025, read(['X|2025-01-01T02:00:00|40|1', 'X|2025-12-31T18:00:00|10|1'], -103)], [2026, read(['X|2026-01-01T03:00:00|30|1', 'X|2026-01-01T20:00:00|5|1'], -103)]]);
  assert.deepEqual([...localYear(2025, west, -103)], [['2025-12-31', 58]], 'the gust at 8 PM on December 31');
  assert.deepEqual([...localYear(2026, west, -103)], [['2026-01-01', 10]]);
  const east = new Map([[2025, read(['X|2025-12-31T20:00:00|30|1'], 145)], [2026, read(['X|2026-01-01T03:00:00|10|1'], 145)]]);
  assert.deepEqual([...localYear(2026, east, 145)], [['2026-01-01', 58]], 'and east of Greenwich the first morning is in the year before');

  const to = (day: string) => airportYear(new Map([[day, 20]]));
  assert.equal(windStands(2025, { 2025: to('2025-12-31') }, '2026-01-02'), false, 'its evening may be missing');
  assert.equal(windStands(2025, { 2025: to('2025-12-31'), 2026: to('2026-01-01') }, '2026-01-04'), true);
  assert.equal(windStands(2025, { 2025: to('2025-12-20'), 2026: to('2026-01-01') }, '2026-01-04'), false);
  assert.equal(windStands(2025, { 2025: to('2025-12-20') }, '2026-03-15'), true, 'an airport that stopped reporting is not read forever');
  assert.deepEqual([windStands(2026, { 2026: to('2026-05-01') }, '2026-05-08'), windStands(2026, { 2026: to('2026-05-01') }, '2026-05-10'), windStands(2024, {}, '2026-05-10')], [true, false, false]);
});

test('storm reports are read by distance, with commas and quotes in their stories', () => {
  assert.deepEqual([...csvRows('a,"b, ""c""\nd",\r\n1,,3')], [['a', 'b, "c"\nd', ''], ['1', '', '3']]);
  const head = 'BEGIN_YEARMONTH,BEGIN_DAY,EVENT_TYPE,SOURCE,MAGNITUDE,BEGIN_LOCATION,BEGIN_LAT,BEGIN_LON,END_LAT,END_LON,EVENT_NARRATIVE';
  const rows = [
    '202606,17,"Hail","Public",1.00,"SAMPLETON",39.01,-103.0,39.01,-103.0,""',
    '202606,17,"Hail","Trained Spotter",1.75,"SAMPLETON",39.02,-103.0,39.02,-103.0,""',
    '202606,18,"Hail","Public",2.00,"FAR",40.0,-103.0,40.0,-103.0,""',
    '202607,4,"Flash Flood","Public",,"SAMPLETON",39.3,-103.0,39.05,-103.0,"Water, over ""County Road 1""."',
    '202608,31,"Tornado","Public",,"FAR",41.0,-103.0,41.0,-103.0,""',
  ];
  const { days: found, through } = readStorms([head, ...rows].join('\n'), [39, -103]);
  assert.equal(through, '2026-08-31');
  assert.deepEqual(found.map((d) => [d.day, d.kind, d.amount, d.detail.length]), [['2026-06-17', 'hail', 1.75, 2], ['2026-07-04', 'flood', 3.5, 1]]);
  assert.equal((found[1].detail[0] as { text: string }).text, 'Water, over "County Road 1".');
  assert.deepEqual([...stormFiles('StormEvents_details-ftp_v1.0_d2025_c20260301.csv.gz x StormEvents_details-ftp_v1.0_d2025_c20261116.csv.gz')], [[2025, 'StormEvents_details-ftp_v1.0_d2025_c20261116.csv.gz']]);
});

test("FEMA's zones come once each, high risk first, and its error isn't mistaken for no risk", () => {
  const zone = (FLD_ZONE: string, ZONE_SUBTY: string, SFHA_TF: string) => ({ attributes: { FLD_ZONE, ZONE_SUBTY, SFHA_TF } });
  assert.deepEqual(readZones({ features: [zone('X', 'AREA OF MINIMAL FLOOD HAZARD', 'F'), zone('AE', '', 'T'), zone('AE', '', 'T'), zone('AE', 'FLOODWAY', 'T')] }), [
    { zone: 'AE', note: 'floodway', high: true }, { zone: 'AE', note: '', high: true }, { zone: 'X', note: 'low', high: false },
  ]);
  assert.throws(() => readZones({ error: { message: 'busy' } }), /busy/);
});

test('the flood map panel is the one the zones are from, and an error from FEMA stops the reading', async () => {
  const lists: Record<string, Array<Record<string, unknown>>> = {
    '28 around': [{ FLD_ZONE: 'AE', ZONE_SUBTY: '', SFHA_TF: 'T' }],
    '28 at': [{ DFIRM_ID: '00001C' }],
    '3 at': [{ FIRM_PAN: '00002C0001A', EFF_DATE: Date.parse('2021-03-04'), DFIRM_ID: '00002C' }, { FIRM_PAN: '00001C0005B', EFF_DATE: Date.parse('2018-03-16'), DFIRM_ID: '00001C' }],
  };
  const fema = (busy?: string) => async (layer: 28 | 3, around: boolean) => {
    const what = `${layer} ${around ? 'around' : 'at'}`;
    return what === busy ? { error: { message: 'busy' } } : { features: lists[what].map((attributes) => ({ attributes })) };
  };
  assert.deepEqual(await readFlood(fema()), { zones: [{ zone: 'AE', note: '', high: true }], panel: '00001C0005B', effective: '2018-03-16' });
  for (const what of Object.keys(lists)) await assert.rejects(readFlood(fema(what)), /busy/, `${what}: what was known has to stay`);
});

test('a refresh writes only what changed, and leaves alone what it could not read', async () => {
  const env = filled();
  const have = readHave(JSON.stringify([
    { results: (await env.DB.prepare('SELECT id, value, through FROM weather_facts').all()).results },
    { results: (await env.DB.prepare('SELECT day, kind, amount, detail FROM weather_days').all()).results },
  ]));
  const later = new Date('2026-12-24T14:00:00Z');
  const snow = made.days.filter((d) => d.kind === 'snow');
  const same = weatherSql(have, made.facts, snow, [{ kind: 'snow' }], later);
  assert.doesNotMatch(same, /weather_days/);
  assert.equal(same.match(/^UPDATE weather_facts SET updated_at/gm)?.length, made.facts.length);

  const last = snow[snow.length - 1];
  const change = weatherSql(have, [], [...snow.slice(0, -1), { ...last, day: '2026-12-24', amount: 4.5, detail: [["O'Neil's gauge", 4.5]] }], [{ kind: 'snow' }, { kind: 'hail', years: [2026] }], later);
  env.DB.exec(change);
  assert.deepEqual((await weatherBetween(env.DB, last.day, '2026-12-31')).map((d) => [d.day, d.amount]), [['2026-12-24', 4.5]], "the reading NOAA took back is gone, and the new one's quote mark is safe");
  const hail = (await env.DB.prepare("SELECT day FROM weather_days WHERE kind = 'hail'").all<{ day: string }>()).results;
  assert.ok(hail.length > 3 && hail.every((h) => h.day < '2026'), 'only the year that was read again changes');
  assert.equal((await env.DB.prepare("SELECT count(*) AS n FROM weather_days WHERE kind = 'flood'").first<{ n: number }>())?.n, 1);
});

// The snow agreement and the pack.

const weather: WeatherPack = {
  at: [39, -103],
  agreements: [
    { label: 'Old', from: '2024-10-01', to: '2026-05-30', shovel: 2, plow: 4, emergency: 12 },
    { label: 'New', from: '2026-01-01', to: '2027-05-30', shovel: 3 },
  ],
};

test('a day goes by the agreement that covers it, the later one when two do', () => {
  assert.equal(agreementOn(weather, '2025-12-31')?.label, 'Old');
  assert.equal(agreementOn(weather, '2026-01-01')?.label, 'New');
  assert.equal(agreementOn(weather, '2024-09-30'), undefined);
  assert.deepEqual([1.9, 2, 4, 12].map((n) => depthOf(weather.agreements![0], n)), ['below', 'shovel', 'plow', 'emergency']);
  assert.deepEqual(depthChoices(weather).map((c) => [c.depth, c.plow, c.label]), [[2, 4, 'Old'], [3, 5, 'New']]);
  assert.deepEqual(depthChoices({ at: [39, -103] }).map((c) => c.depth), [2, 3]);
});

test('weather.json is checked', () => {
  assert.deepEqual(weatherProblems(weather), []);
  const problems = weatherProblems({
    at: [139, -103], near: 80, skip: [''], marks: [{ day: '2020', label: 'x' }],
    agreements: [{ label: '', from: '2026-05-01', to: '2026-04-01', shovel: 4, plow: 2 }],
    notes: { written: 'today', sections: { rain: {}, snow: { points: ['[x](http://example.org)'] } } },
  } as unknown as WeatherPack).join('\n');
  for (const part of [/latitude/, /near/, /skip/, /marks/, /label/, /from and to/, /plow depth/, /day they were written/, /"rain" isn't a section/, /https link/]) assert.match(problems, part);
  for (const notes of [{ written: '2026-12-15' }, { written: '2026-12-15', sections: null }, { written: '2026-12-15', sections: [] }, null]) assert.match(weatherProblems({ at: [39, -103], notes } as unknown as WeatherPack).join('\n'), /notes needs sections/);
  assert.match(weatherProblems({ at: [39, -103], notes: { written: '2026-12-15', sections: { snow: null } } } as unknown as WeatherPack).join('\n'), /notes\.snow must be a group/);
  assert.match(validatePack({ ...pack, board: undefined }).join('\n'), /needs a board\.json/);
});

// The pages.

test('snow and hail days show on the calendar, and stay out of calendar files', async () => {
  const env = filled();
  const snow = made.days.filter((d) => d.kind === 'snow' && d.day.startsWith('2026-03'));
  const page = await (await get(env, '/desk/board/calendar?month=2026-03')).text();
  for (const d of snow) assert.ok(page.includes(`href="/desk/board/calendar/weather/${d.day}"`), d.day);
  assert.match(page, /class="w deep">[\d.]+ in snow<small>(shovel|plow) depth/);
  assert.match(page, /class="count w deep">[\d.]+ in<span/);
  assert.doesNotMatch(await (await get(env, '/desk/board/calendar?month=2026-07')).text(), /in snow/);
  assert.match(await (await get(env, '/desk/board/calendar?month=2017-05')).text(), /class="w deep">Hail, 2 in/);
  assert.doesNotMatch(await (await get(env, '/desk/board/calendar.ics')).text(), /snow|hail/i);
  assert.match(await (await get(env, '/desk/board/calendar?month=2026-01')).text(), /class="count w[^"]*">[\d.]+ in<span class="sr">: [^<]*inches of snow, (below )?(shovel|plow) depth</);
});

test('without weather.json there is no weather anywhere', async () => {
  const env = filled();
  const plain = { ...pack, weather: undefined } as Pack;
  const page = await (await get(env, '/desk/board/calendar?month=2026-03', plain)).text();
  assert.doesNotMatch(page, /in snow|Climate|middle reading/);
  assert.equal((await get(env, '/desk/board/climate', plain)).status, 404);
  assert.equal((await get(env, '/desk/board/calendar/weather/2026-03-12', plain)).status, 404);
});

test("a day's page lists every gauge and keeps what staff write, with its history", async () => {
  const env = filled();
  const day = made.days.find((d) => d.kind === 'snow' && d.day === '2026-03-12')!;
  const path = `/desk/board/calendar/weather/${day.day}`;
  const page = await (await get(env, path)).text();
  assert.match(page, /Snow on Thursday, March 12, 2026/);
  assert.equal(page.match(/Example City [\d.]+ [NSW]+|Sampleton 2\.4 E/g)?.length, (day.detail as unknown[]).length);
  assert.match(page, /part of a storm that lasted 2 readings/);
  assert.match(page, /under the 2023-26 agreement/);

  assert.equal((await post(env, path, { text: 'Invoice 9 says <b>6 inches</b>.' })).status, 303);
  await post(env, path, { text: 'Invoice 9 says  6 inches.' });
  await post(env, path, { text: 'Invoice 9 says 6 inches.' });
  assert.equal((await notesFor(env.DB, day.day)).length, 2, 'saving the same words again adds nothing');
  const after = await (await get(env, `${path}?saved=1`)).text();
  assert.match(after, /Saved\./);
  assert.match(after, /History \(2\)/);
  assert.ok(after.includes('&lt;b&gt;6 inches') && !after.includes('<b>6 inches'));
  assert.match(await (await get(env, '/desk/board/calendar?month=2026-03')).text(), /Invoice 9 says 6 inches\./);
  assert.match(await (await get(env, '/desk/board/climate')).text(), /Invoice 9 says 6 inches\./);

  await post(env, path, { text: '' });
  assert.deepEqual(await latestNotes(env.DB), [], 'clearing it takes it off the pages');
});

test('a day without snow says so, and one the records have not reached does not claim to know', async () => {
  const env = filled();
  assert.match(await (await get(env, '/desk/board/calendar/weather/2026-07-01')).text(), /<strong>No snow\.<\/strong>/);
  assert.match(await (await get(env, '/desk/board/calendar/weather/2026-07-01')).text(), /No hail or flood was reported near here/);
  const lately = await (await get(env, '/desk/board/calendar/weather/2026-11-20')).text();
  assert.match(lately, /hail and flood reports run through Aug 31, 2026, so they haven't reached this day yet/);
  assert.doesNotMatch(lately, /No hail or flood/);
  const long = await (await get(env, '/desk/board/calendar/weather/1990-01-05')).text();
  assert.match(long, /snow records nearby start on/);
  assert.doesNotMatch(long, /<strong>No snow|No hail or flood/);
  // A day no gauge read, with a note on it: neither page may call it clear.
  const gap = JSON.stringify({ ...(made.facts.find((f) => f.id === 'gauges')!.value as object), snow: { from: '2001-04-02', gaps: [['2026-11-20', '2026-11-20']] } });
  env.DB.exec(`UPDATE weather_facts SET value = '${gap.replaceAll("'", "''")}' WHERE id = 'gauges'`);
  await saveNote(env.DB, '2026-11-20', 'Invoice 12', staff);
  assert.match(await (await get(env, '/desk/board/calendar/weather/2026-11-20')).text(), /can't say whether it snowed/);
  assert.match(await (await get(env, '/desk/board/climate')).text(), /Nov 20, 2026<\/a><\/th><td class="n">No reading</);
  const next = addDays('2026-12-22', 1);
  assert.match(await (await get(env, `/desk/board/calendar/weather/${next}`)).text(), /haven't reached this day yet|still ahead/);
  assert.equal((await get(env, '/desk/board/calendar/weather/2026-02-30')).status, 404);
  assert.equal((await get(env, '/desk/board/calendar/weather/snow')).status, 404);
  assert.equal((await get(env, '/desk/board/calendar/weather?day=2026-03-12')).headers.get('location'), '/desk/board/calendar/weather/2026-03-12');
  assert.equal((await get(env, '/desk/board/calendar/weather?day=//example.org')).headers.get('location'), '/desk/board/climate');
  assert.equal((await post(env, '/desk/board/calendar/weather/2199-01-01', { text: 'x' })).status, 400);
  assert.deepEqual(await snowBeside(env.DB, '1990-01-01').then((b) => b.before), null);
});

test('only people who may change things can write a note', async () => {
  const env = filled();
  const reader: DeskUser = { who: 'reader@example.org', canAct: false } as DeskUser;
  assert.doesNotMatch(await (await get(env, '/desk/board/calendar/weather/2026-03-12', pack, reader)).text(), /<textarea id="w-note"/);
  assert.equal((await post(env, '/desk/board/calendar/weather/2026-03-12', { text: 'x' }, reader)).status, 403);
  assert.equal((await notesFor(env.DB, '2026-03-12')).length, 0);
  assert.equal(await saveNote(env.DB, '2026-03-12', '  ', staff), false);
});

test('the climate page has every section, says how far each record runs, and switches depths', async () => {
  const env = filled();
  const page = await (await get(env, '/desk/board/climate')).text();
  for (const id of ['snow', 'bills', 'freeze', 'season', 'work', 'wind', 'hail', 'flood', 'sources']) assert.ok(page.includes(`<section id="${id}"`), id);
  assert.ok((page.match(/Numbers through /g)?.length ?? 0) >= 7);
  assert.match(page, /For the board <small>written Dec 15, 2026/);
  assert.match(page, /Have the sprinklers drained by (early |mid-|late )October/);
  assert.match(page, /New roofs, 2018/);
  assert.doesNotMatch(page, /<script|undefined|NaN|Infinity/);
  assert.match(page, /depth=2#snow" aria-current="true"/);
  assert.match(await (await get(env, '/desk/board/climate?depth=3')).text(), /depth=3#snow" aria-current="true"/);
  assert.match(await (await get(env, '/desk/board/climate?depth=99')).text(), /depth=2#snow" aria-current="true"/);
  assert.equal((await post(env, '/desk/board/climate', {})).status, 405);
});

test('the climate page works before the first load, with parts missing, and when the refresh stops', async () => {
  assert.match(await (await get(envWith(), '/desk/board/climate')).text(), /No records yet/);
  const only = (ids: string[]) => envWith(weatherSql(NONE, made.facts.filter((f) => ids.includes(f.id)), made.days, [], NOW));
  const part = await (await get(only(['wind', 'storms']), '/desk/board/climate')).text();
  assert.ok(part.includes('<section id="hail"') && !part.includes('<section id="snow"'));
  assert.doesNotMatch(part, /undefined|NaN/);
  const env = only(['gauges']);
  env.DB.exec("UPDATE weather_facts SET updated_at = '2020-01-01T12:00:00Z'");
  assert.match(await (await get(env, '/desk/board/climate')).text(), /last refreshed Wed, Jan 1, 2020/);
  const { facts, stamps } = await weatherFacts(env.DB);
  assert.equal(facts.gauges?.winters.length, 25);
  assert.equal(stamps.gauges?.through, '2026-12-22');
});

test('someone with requests only cannot see the climate page', async () => {
  const some: DeskUser = { who: 'desk@example.org', canAct: true, requestsOnly: true } as unknown as DeskUser;
  const res = await get(filled(), '/desk/board/climate', pack, some);
  assert.notEqual(res.status, 200);
});

test('marks on the calendar follow the agreement of each day', () => {
  const marks = dayMarks({ ...pack, weather } as Pack, [
    { day: '2025-12-03', kind: 'snow', amount: 2.5, detail: [['A', 2.5]] },
    { day: '2026-12-03', kind: 'snow', amount: 2.5, detail: [['A', 2.5]] },
    { day: '2020-01-01', kind: 'snow', amount: 9, detail: [['A', 9]] },
  ], []);
  assert.deepEqual([...marks.values()].map((m) => m.strong), [true, false, false]);
  assert.doesNotMatch(marks.get('2020-01-01')!.cells, /depth/, 'no agreement covers it');
});
