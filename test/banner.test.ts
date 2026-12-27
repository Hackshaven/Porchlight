import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { madeUpWeather } from '../demo/sandbox.ts';
import type { Fetcher, WeatherAlert } from '../src/alerts.ts';
import { contrast, extrasFor, liveBanner, moonPath, readable } from '../src/banner.ts';
import { handle, type Env } from '../src/index.ts';
import type { BannerExtra, Pack } from '../src/types.ts';
import { bannerProblems, weatherProblems } from '../src/validate.ts';
import { heavens, HOURS, onDay, previewScene, PREVIEWS, readReport, readStation, sceneAt, skyWords, weatherNow, type Scene, type WeatherNow } from '../src/weather-now.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const layers = pack.theme.art!.homeBanner!.weather!;
const NOW = new Date('2027-01-05T19:00:00Z');
const C = (value: number | null) => ({ unitCode: 'wmoUnit:degC', value, qualityControl: 'V' });
const KMH = (value: number | null, qualityControl = 'V') => ({ unitCode: 'wmoUnit:km_h-1', value, qualityControl });
const station = (over: Record<string, unknown> = {}) => ({ properties: { timestamp: '2027-01-05T18:45:00+00:00', temperature: C(3.9), windSpeed: KMH(9.4), windGust: KMH(null), windDirection: { unitCode: 'wmoUnit:degree_(angle)', value: 270 }, visibility: { unitCode: 'wmoUnit:m', value: 16090 }, cloudLayers: [{ base: {}, amount: 'FEW' }], presentWeather: [], ...over } });
const read = (over: Record<string, unknown> = {}) => readStation(station(over), 'Example airport', NOW);
const sky = (over: Record<string, unknown>) => read(over)?.sky;
const seen = (weather: string, over: Record<string, unknown> = {}) => ({ intensity: null, modifier: null, weather, inVicinity: false, ...over });
const scene = (query: string) => previewScene(new URLSearchParams(query), '2027')!;
const drawn = (query: string, alerts: WeatherAlert[] = []) => liveBanner(pack, { scene: scene(query), reading: null, alerts });

test('a station’s reading in the words people use', () => {
  assert.deepEqual(read(), { at: '2027-01-05T18:45:00.000Z', station: 'Example airport', tempF: 39, sky: { cover: 'clear' }, windMph: 6, windFrom: 'west' });
  assert.deepEqual(sky({ cloudLayers: [{ amount: 'SCT' }, { amount: 'FEW' }] }), { cover: 'partly' });
  assert.deepEqual(sky({ cloudLayers: [{ amount: 'SCT' }, { amount: 'OVC' }] }), { cover: 'cloudy' });
  assert.deepEqual(sky({ presentWeather: [seen('snow', { intensity: 'light' })] }), { cover: 'cloudy', falling: 'snow', amount: 1 }, 'it never snows from a clear sky');
  assert.deepEqual(sky({ presentWeather: [seen('thunderstorms'), seen('rain', { intensity: 'heavy' })] }), { cover: 'cloudy', falling: 'rain', amount: 3, thunder: true });
  assert.deepEqual(sky({ presentWeather: [seen('rain', { inVicinity: true })] }), { cover: 'clear' }, 'rain nearby isn’t rain here');
  assert.equal(sky({ presentWeather: [seen('unknown')], temperature: C(-3) })?.falling, 'snow');
  assert.equal(sky({ presentWeather: [seen('unknown')], temperature: C(9) })?.falling, 'rain');
  assert.equal(sky({ presentWeather: [seen('fog_mist')], visibility: { value: 800 } })?.haze, 'fog');
  assert.equal(sky({ presentWeather: [seen('fog_mist')], visibility: { value: 8000 } })?.haze, undefined);
  assert.equal(sky({ presentWeather: [seen('smoke')] })?.haze, 'smoke');
  assert.equal(sky({ temperature: C(33) })?.hot, true);
  const windy = read({ windSpeed: KMH(30), windGust: KMH(60) })!;
  assert.deepEqual([windy.windMph, windy.gustMph, windy.sky.windy], [19, 37, true]);
  assert.equal(read({ windSpeed: { unitCode: 'wmoUnit:m_s-1', value: 10 } })!.windMph, 22);
});

test('a reading that is old, broken or says too little isn’t shown', () => {
  assert.equal(read({ timestamp: '2027-01-05T16:59:00+00:00' }), null);
  assert.equal(read({ temperature: C(null) }), null);
  assert.equal(read({ temperature: { ...C(3), qualityControl: 'X' } }), null);
  assert.equal(read({ cloudLayers: [] }), null, 'the sky is unknown');
  assert.equal(read({ windGust: KMH(400, 'X') })!.gustMph, undefined, 'a gust that failed the checks');
  for (const bad of [null, 'no', {}, { properties: null }, { properties: { timestamp: 'soon' } }]) assert.equal(readStation(bad, 'x', NOW), null);
});

test('a report as the airport sent it fills the holes in the reading', () => {
  // The Weather Service's own reading of a report often comes with no temperature, wind or clouds.
  const holes = { temperature: { ...C(null), qualityControl: 'Z' }, windSpeed: KMH(null, 'Z'), windDirection: { value: null }, visibility: { value: 16090 }, cloudLayers: [], presentWeather: [] };
  const sent = (rawMessage: string) => read({ ...holes, rawMessage });
  assert.deepEqual(sent('KXYZ 051845Z AUTO 29013G22KT 10SM CLR 07/M12 A2981 RMK AO2 T00711118 $'), { at: '2027-01-05T18:45:00.000Z', station: 'Example airport', tempF: 45, sky: { cover: 'clear' }, windMph: 15, gustMph: 25, windFrom: 'west' });
  const snow = sent('KXYZ 051845Z 01012KT 1 1/2SM -SN BR FEW003 OVC005 M04/M04 A2965')!;
  assert.deepEqual([snow.tempF, snow.sky], [25, { cover: 'cloudy', falling: 'snow', amount: 1 }]);
  assert.deepEqual(sent('METAR KXYZ 051845Z 18030G45KT 1SM +TSRA BKN020 19/17 A2990')!.sky, { cover: 'cloudy', falling: 'rain', amount: 3, thunder: true, windy: true });
  assert.equal(sent('KXYZ 051845Z 00000KT 1/4SM FZFG VV001 M02/M02 A3010')!.sky.haze, 'fog');
  assert.equal(sent('KXYZ 051845Z 00000KT 1/4SM FZFG VV001 M02/M02 A3010')!.windFrom, undefined);
  for (const [far, haze] of [['1/2SM', 'fog'], ['1SM', 'fog'], ['1 1/2SM', undefined]]) assert.equal(sent(`KXYZ 051845Z 01005KT ${far} BR OVC005 08/08 A3001`)!.sky.haze, haze, far);
  assert.equal(sent('KXYZ 051845Z VRB03KT 3SM FU SKC 31/02 A3010')!.sky.haze, 'smoke');
  for (const near of ['VCSH', 'VCTS', 'BLSN', 'MIFG', 'IC']) assert.deepEqual(sent(`KXYZ 051845Z 27009KT 10SM ${near} SCT040 05/M01 A3001`)!.sky, { cover: 'partly' }, near);
  assert.equal(sent('KXYZ 051845Z AUTO 32004KT 10SM 05/M13 A2985 RMK AO2 SNB1242'), null, 'the sky is unknown, and the remarks are about earlier');
  assert.equal(sent('KXYZ 051845Z AUTO 32004KT 10SM CLR A2985 RMK AO2'), null, 'no temperature');
  assert.deepEqual(readReport(''), {});
  assert.equal(read({ rawMessage: '' })!.tempF, 39, 'without a report, the reading counts');
});

test('the first station with a good reading counts, and trouble shows none', async () => {
  const p = { ...pack, weather: { ...pack.weather!, now: [{ id: 'KAAA', name: 'First' }, { id: 'KBBB', name: 'Second' }] } } as Pack;
  const logged: unknown[] = [];
  const ask = (fetcher: Fetcher, q = p) => weatherNow(q, { now: NOW, fetcher, log: (d) => void logged.push(d) });
  const asked: string[] = [];
  const list = (...of: unknown[]) => Response.json({ features: of });
  const answer: Fetcher = async (url) => (asked.push(url), list(station()));
  assert.equal((await ask(answer))?.station, 'First');
  assert.deepEqual(asked, ['https://api.weather.gov/stations/KAAA/observations?limit=6', 'https://api.weather.gov/stations/KBBB/observations?limit=6']);
  assert.equal((await ask(async (url) => (url.includes('KAAA') ? new Response('gone', { status: 404 }) : list(station()))))?.station, 'Second');
  assert.deepEqual(logged, [{ event: 'weather-now', step: 'failed', reason: 'answered 404' }]);
  // The newest reading comes in without its report and its sky, and is filled in later.
  const holes = station({ cloudLayers: [], rawMessage: '' });
  const [half, hours] = [station({ timestamp: '2027-01-05T18:25:00Z', temperature: C(1) }), station({ timestamp: '2027-01-05T17:40:00Z' })];
  assert.deepEqual((({ at, station: name, tempF }) => [at, name, tempF])((await ask(async () => list(holes, half, hours)))!), ['2027-01-05T18:25:00.000Z', 'First', 34]);
  assert.equal((await ask(async (url) => list(holes, url.includes('KAAA') ? hours : half)))?.station, 'Second', 'a newer one from the next station');
  assert.equal((await ask(async (url) => (url.includes('KAAA') ? list(holes, hours) : list(holes))))?.station, 'First', 'an older one is better than none');
  assert.equal(await ask(async () => list(holes, null, station({ timestamp: '2027-01-05T16:40:00Z' }))), null);
  assert.equal(await ask(async () => { throw new Error('timed out'); }), null);
  assert.equal(await ask(answer, { ...p, weather: { at: [39, -103] } } as Pack), null, 'a pack without stations');
  assert.equal(asked.length, 2);
});

test('the sky in words', () => {
  assert.equal(skyWords({ cover: 'clear' }, false), 'Sunny');
  assert.equal(skyWords({ cover: 'clear' }, true), 'Clear');
  assert.equal(skyWords({ cover: 'cloudy', falling: 'snow', amount: 1, windy: true }, true), 'Light snow and windy');
  assert.equal(skyWords({ cover: 'cloudy', falling: 'rain', thunder: true }, false), 'Thunderstorm');
});

test('the sun and the moon are where they should be', () => {
  // Checked against published tables: noon on the solstice, and the full, new and quarter moons of these days.
  const at: [number, number] = [39, -103];
  assert.ok(Math.abs(heavens(at, new Date('2026-06-21T18:54:00Z')).sun - 74.4) < 0.5);
  assert.ok(Math.abs(heavens(at, new Date('2026-12-21T18:50:00Z')).sun - 27.6) < 0.5);
  assert.ok(heavens(at, new Date('2026-12-24T01:28:00Z')).moon.lit > 0.99);
  assert.ok(heavens(at, new Date('2027-01-07T20:24:00Z')).moon.lit < 0.01);
  const quarter = heavens(at, new Date('2026-06-21T21:55:00Z')).moon;
  assert.ok(Math.abs(quarter.lit - 0.5) < 0.03 && quarter.growing);
  const hour = (utc: string) => sceneAt(at, { cover: 'clear' }, '2026-12-24', new Date(utc)).hour;
  assert.deepEqual(['2026-12-24T14:15:00Z', '2026-12-24T19:00:00Z', '2026-12-24T23:40:00Z', '2026-12-25T04:00:00Z'].map(hour), ['dawn', 'day', 'dusk', 'night']);
  assert.equal(moonPath(0.5, true), 'M0-1A1 1 0 0 1 0 1A0.000 1 0 0 0 0-1z');
});

test('days in a pack’s list', () => {
  assert.ok(onDay(['07-04'], '2027-07-04') && !onDay(['07-04'], '2027-07-05'));
  assert.ok(onDay(['10-25/10-31'], '2027-10-31') && !onDay(['10-25/10-31'], '2027-11-01'));
  for (const day of ['2026-12-01', '2026-12-31', '2027-01-01']) assert.ok(onDay(['12-01/01-01'], day), day);
  for (const day of ['2026-11-30', '2027-01-02']) assert.ok(!onDay(['12-01/01-01'], day), day);
  // Thanksgiving is November 26 in 2026 and November 25 in 2027.
  for (const [day, on] of [['2026-11-22', false], ['2026-11-23', true], ['2026-11-26', true], ['2026-11-29', true], ['2026-11-30', false], ['2027-11-21', false], ['2027-11-22', true], ['2027-11-28', true]] as const) assert.equal(onDay(['thanksgiving-week'], day), on, day);
});

test('extra pictures wait for their day and their weather, one to a group', () => {
  const extras: BannerExtra[] = [
    { file: 'coat', when: ['snow'], group: 'pet' }, { file: 'lamp', when: ['night'], group: 'pet' }, { file: 'pet', group: 'pet' },
    { file: 'lights', days: ['12-01/01-01'], when: ['night'] }, { file: 'dry', when: ['cloudy'] },
  ];
  const shown = (query: string) => extrasFor(extras, scene(query)).map((x) => x.file);
  assert.deepEqual(shown('weather=snow&time=night&day=12-24'), ['coat', 'lights']);
  assert.deepEqual(shown('time=night'), ['lamp']);
  assert.deepEqual(shown('weather=cloudy&day=12-24'), ['pet', 'dry']);
});

test('text can be read on every sky', () => {
  const c = pack.theme.colors;
  for (const weather of PREVIEWS) for (const time of HOURS) {
    const { css, back } = drawn(`weather=${weather}&time=${time}`);
    const top = /linear-gradient\(var\(--header\),(#[0-9a-f]{6}) /.exec(css)![1];
    const decks = [...back.matchAll(/--c:(#[0-9a-f]{6})/g)].map((m) => m[1]);
    for (const color of [top, ...decks]) for (const text of [c.tint, c.onBrand]) assert.ok(contrast(color, text) >= 4.5, `${text} on ${color}, ${weather} at ${time}`);
  }
  assert.equal(readable('#ffffff', '#ffffff', ['#ffffff']), '#ffffff', 'a header nobody can read on is left alone');
});

test('each scene draws its own weather, and all of it can be stopped', () => {
  const has = (query: string, cls: string) => { const b = drawn(query); return (b.back + b.front).includes(`"${cls}"`); };
  assert.ok(has('weather=clear', 'wx-sun') && !has('weather=clear', 'wx-fall') && !has('weather=clear&time=night', 'wx-sun'));
  assert.ok(has('time=night', 'wx-moon') && !has('weather=cloudy&time=night', 'wx-moon'));
  assert.ok(has('weather=snow', 'wx-fall') && has('weather=storm', 'wx-bolt') && has('weather=fog', 'wx-haze') && has('weather=wind', 'wx-gust'));
  assert.ok(has('time=night', 'wx-shoot') && !has('time=day', 'wx-shoot') && !has('weather=smoke&time=night', 'wx-shoot'), 'a shooting star needs a clear night');
  assert.ok(has('time=night&day=07-04', 'wx-burst') && !has('day=07-04', 'wx-burst'), 'fireworks wait for the dark');
  for (const weather of PREVIEWS) for (const time of HOURS) {
    const { css, front } = drawn(`weather=${weather}&time=${time}&day=12-31`);
    const [before, moving = ''] = css.split('@media (prefers-reduced-motion:no-preference){');
    assert.doesNotMatch(before, /animation|@keyframes/, `${weather} at ${time} moves for someone who asked for less motion`);
    assert.equal(/animation:/.test(moving), front.includes('id="wx-still"'), 'whatever moves has a way to stop it');
  }
  // Where nothing moves there is nothing to pause, and a button that does nothing looks broken.
  const button = (query: string) => drawn(`${query}&day=06-15`).front.includes('id="wx-still"');
  for (const weather of ['clear', 'cloudy', 'fog', 'smoke']) assert.ok(!button(`weather=${weather}`), `${weather} has no button by day`);
  for (const weather of ['partly', 'rain', 'snow', 'storm', 'wind', 'clear&time=night']) assert.ok(button(`weather=${weather}`), `${weather} has a button`);
  // A small button with two pictures. Its name is said aloud, a keyboard reaches it, and it's big enough to tap.
  const { css, front } = drawn('weather=snow');
  assert.match(front, /<label class="wx-still" title="[^"]+"><input type="checkbox" id="wx-still" aria-label="Pause the animation"><svg[\s\S]*?<\/svg><svg[\s\S]*?<\/svg><\/label>$/);
  assert.match(css, /\.wx-still input\{width:44px;height:44px;/);
  assert.match(css, /\.wx-still:has\(:focus-visible\)\{outline:/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\.wx-still\{display:none\}\}/);
  const snow = pack.art![layers.snow!].src;
  assert.ok(drawn('weather=snow').front.includes(snow) && !drawn('weather=rain').front.includes(snow));
});

test('during a dangerous storm nothing is playful, and the warning comes first', () => {
  const query = 'weather=snow&time=night&day=12-31';
  const extra = pack.art!['art/banner/acorn-snow.svg'].src;
  assert.ok(drawn(query).front.includes(extra));
  const { back, front, now } = drawn(query, [{ event: 'Blizzard <Warning>', serious: true }]);
  assert.ok(!front.includes(extra) && !back.includes('wx-burst'));
  assert.ok(!drawn('weather=clear&time=night', [{ event: 'High Wind Warning', serious: true }]).back.includes('wx-shoot'));
  assert.match(now, /aria-label="Weather now">\s*<p class="warn"><a href="#alerts">Blizzard &lt;Warning&gt;<\/a>/);
  assert.ok(drawn(query, [{ event: 'Wind Advisory' }]).front.includes(extra));
});

test('the home page shows the weather now, or its usual banner without a reading', async () => {
  const get = async (path: string, fetcher: Fetcher, p = pack) => (await handle(new Request(`http://localhost:8787${path}`), { WEATHER_SERVICE: fetcher } as Env, p)).text();
  const now = await get('/', madeUpWeather);
  assert.match(now, /<b>\d+°F<\/b>Partly cloudy and windy<\/p><p>Wind from the west at 24 mph, gusts to 35<\/p><p>Example airport, \d+:\d\d [AP]M/);
  assert.match(now, /<a href="#alerts">|id="alerts"/);
  assert.match(now, /class="hero brand wx"/);
  assert.doesNotMatch(now, /<script/);
  const usual = pack.art![pack.theme.art!.homeBanner!.file].src;
  assert.ok(!now.includes(usual));
  const quiet = await get('/', async () => new Response('busy', { status: 503 }));
  assert.ok(quiet.includes(usual) && !quiet.includes('class="now"') && !quiet.includes(' wx"'));
  // A made-up sky says so, and doesn't ask the station.
  const asked: string[] = [];
  const preview = await get('/?weather=snow&time=night&day=12-24', async (url) => (asked.push(url), Response.json({ features: [] })));
  assert.match(preview, /<strong>Preview:<\/strong> snow at night<\/p><p>This isn’t the weather now\./);
  assert.ok(asked.length && !asked.some((url) => url.includes('/stations/')));
  const extra = pack.art!['art/banner/acorn-snow.svg'].src;
  assert.ok(preview.includes(extra));
  const warned = await get('/?weather=snow&time=night&day=12-24', async () => Response.json({ features: [{ properties: { event: 'Blizzard Warning', status: 'Actual', messageType: 'Alert', severity: 'Extreme', ends: new Date(Date.now() + 3_600_000).toISOString() } }] }));
  assert.match(warned, /<p class="warn"><a href="#alerts">Blizzard Warning<\/a>/, 'a real warning counts in a preview');
  assert.ok(!warned.includes(extra));
  for (const odd of ['/?weather=frogs', '/?time=noon', '/?day=13-01', '/?weather=__proto__']) assert.doesNotMatch(await get(odd, madeUpWeather), /Preview:/, odd);
  // Without layers there are only the words, over the usual banner.
  const plain = structuredClone(pack);
  delete plain.theme.art!.homeBanner!.weather;
  const words = await get('/?weather=snow', madeUpWeather, plain);
  assert.ok(words.includes(usual) && words.includes('Partly cloudy and windy') && !words.includes('wx-still') && !words.includes('Preview:'));
});

test('the reading’s wind and hour are written out', () => {
  const said = (over: Partial<WeatherNow>) => liveBanner(pack, { scene: scene('weather=clear') as Scene, reading: { at: '2027-01-05T18:45:00.000Z', station: 'A & B', tempF: -4, sky: { cover: 'clear' }, ...over }, alerts: [] }).now;
  assert.match(said({}), /<b>-4°F<\/b>Sunny<\/p><p>A &amp; B, 11:45 AM<\/p>/);
  assert.match(said({ windMph: 0 }), /<p>Calm<\/p>/);
  assert.match(said({ windMph: 12, windFrom: 'northwest' }), /<p>Wind from the northwest at 12 mph<\/p>/);
});

test('a pack’s banner layers and stations are checked', () => {
  assert.deepEqual(bannerProblems(layers, pack.art), []);
  const all = bannerProblems({
    land: 'art/banner/banner-land.svg', snow: 'art/acorn.svg', horizon: 200, sun: { size: 90 }, moon: { left: -1 }, fireworks: ['7-4'],
    extras: [{ file: 'a.svg', days: ['12-01/13-01'], when: ['frogs'], move: 'spin' }] as unknown as BannerExtra[],
  }, pack.art).join('\n');
  for (const want of ['horizon must be', 'sun takes', 'moon takes', 'fireworks must be', '"a.svg" needs days', 'when takes day, night', 'move takes twinkle', 'must be the size of the land, 1920 by 720']) assert.ok(all.includes(want), `${want} in\n${all}`);
  const stations = (now: unknown) => weatherProblems({ at: [39, -103], now } as never).join();
  assert.equal(stations([{ id: 'KXYZ', name: 'Example airport' }]), '');
  for (const bad of [[], 'KXYZ', [{ id: '../x', name: 'x' }], [{ id: 'KXYZ' }], Array(4).fill({ id: 'KXYZ', name: 'x' })]) assert.match(stations(bad), /weather\.now must be/);
});
