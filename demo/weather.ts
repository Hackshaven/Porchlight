// Made-up weather for the demo: 26 years of it for a town that doesn't exist, run through the same
// arithmetic as NOAA's real records (src/weather-facts.ts). Each day's weather is worked out from
// its date alone, so every copy of the demo agrees and a new day only adds to what was there.

import type { FactId, WeatherFacts, WeatherKind } from '../src/weather.ts';
import { addDays, airportYear, days, freezeFacts, gaugeFacts, rainFacts, seasonFacts, snowDays, workFacts, type Daily, type Gauge, type Thermometer } from '../src/weather-facts.ts';

const FIRST = 2001;

/** A number from 0 to 1 that is always the same for the same words. */
function chance(words: string): number {
  let h = 2166136261;
  for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Spread around 0 the way measurements are, mostly between -2 and 2. */
const wobble = (words: string) => (chance(`${words}a`) + chance(`${words}b`) + chance(`${words}c`) - 1.5) * 2;

// January first: the share of days with rain or snow, inches on such a day, and the usual high.
const WET = [0.13, 0.15, 0.2, 0.25, 0.3, 0.24, 0.24, 0.25, 0.18, 0.15, 0.14, 0.13];
const INCHES = [0.12, 0.15, 0.24, 0.32, 0.32, 0.26, 0.26, 0.24, 0.24, 0.26, 0.17, 0.12];
const HIGH = [44, 46, 55, 62, 71, 83, 89, 86, 79, 66, 53, 44];

const GAUGES = [
  { id: 'US1DEMO0001', name: 'Example City 0.6 NW', miles: 0.4, from: `${FIRST}-04-02` },
  { id: 'US1DEMO0002', name: 'Example City 1.1 W', miles: 0.8, from: `${FIRST}-06-20` },
  { id: 'US1DEMO0003', name: 'Example City 0.3 S', miles: 1.1, from: '2009-03-11' },
  { id: 'US1DEMO0004', name: 'Sampleton 2.4 E', miles: 1.4, from: '2016-10-05' },
];

const HAIL: Array<[day: string, size: number, miles: number, source: string]> = [
  ['2004-06-09', 1, 2.6, 'Trained Spotter'], ['2007-08-02', 0.75, 1.9, 'Public'], ['2010-05-26', 1.5, 2.2, 'Trained Spotter'], ['2013-07-14', 1, 0.8, 'Public'],
  ['2017-05-08', 2, 1.3, 'Trained Spotter'], ['2017-06-23', 0.88, 2.8, 'Social Media'], ['2020-07-19', 1.25, 1.1, 'Public'], ['2024-06-11', 1, 0.5, 'Public'], ['2026-06-17', 1.75, 0.9, 'Trained Spotter'],
];

export interface DemoWeather {
  days: Array<{ day: string; kind: WeatherKind; amount: number; detail: unknown }>;
  facts: Array<{ id: FactId; value: unknown; through: string | null }>;
}

/** The made-up record as it stands on a day. The gauges run through the day before. */
export function demoWeather(today: string): DemoWeather {
  const through = addDays(today, -1);
  const gauges = GAUGES.map((g): Gauge => ({ ...g, snow: new Map(), rain: new Map() }));
  const stations: Array<{ high: Daily; low: Daily }> = [{ high: new Map(), low: new Map() }, { high: new Map(), low: new Map() }];
  let [spell, dry] = [0, 1];
  for (const day of days(`${FIRST}-04-01`, through)) {
    const month = Number(day.slice(5, 7)) - 1;
    const date = Number(day.slice(8));
    // Weather comes in spells, and some years are wetter than others.
    spell = spell * 0.7 + wobble(`${day}spell`) * 0.7;
    if (day.endsWith('-01') || dry === 1) dry = 0.75 + chance(`${day.slice(0, 4)}wet`) * 0.6;
    const next = date > 15 ? (month + 1) % 12 : (month + 11) % 12;
    const share = Math.abs(date - 15.5) / 31;
    const usual = HIGH[month] * (1 - share) + HIGH[next] * share;
    const wet = chance(`${day}wet`) < WET[month] * dry * (1 - spell * 0.15);
    const fell = wet ? -Math.log(1 - chance(`${day}rain`) * 0.995) * INCHES[month] : 0;
    const high = Math.round(usual + spell * 7 + wobble(`${day}high`) * 3 - (wet ? 9 : 0));
    const low = Math.round(high - (wet ? 17 : 28) + wobble(`${day}low`) * 3);
    stations.forEach((s, i) => {
      s.high.set(day, high + i * 2 + Math.round(wobble(`${day}high${i}`)));
      s.low.set(day, low + i * 3 + Math.round(wobble(`${day}low${i}`)));
    });
    const snow = wet && low <= 32 && high <= 47 ? fell * (15 - low / 8) : 0;
    // The gauges are read the next morning.
    const read = addDays(day, 1);
    for (const g of gauges) {
      if (read > through || read < GAUGES.find((x) => x.id === g.id)!.from || chance(`${read}${g.id}`) < 0.04) continue;
      const here = 1 + wobble(`${read}${g.id}`) * 0.12;
      g.rain.set(read, Math.round(fell * here * 100) / 100);
      g.snow.set(read, Math.round(snow * here * 10) / 10);
    }
  }
  const thermometers: Thermometer[] = [
    { name: 'Example City', miles: 3.2, ...stations[0], normals: { freeze: { fall: ['10-02', '10-16', '11-01'], spring: ['04-08', '04-24', '05-08'], light: '05-04' }, hot: 41 } },
    { name: 'Sampleton', miles: 8.7, ...stations[1], normals: { freeze: { fall: ['10-08', '10-23', '11-07'], spring: ['04-02', '04-17', '05-02'], light: '04-29' }, hot: 52 } },
  ];

  const year = Number(today.slice(0, 4));
  const airports = [{ id: 'USWDEMO0001', name: 'Example City Municipal Airport', miles: 4.2, windy: 1 }, { id: 'USWDEMO0002', name: 'Sample County Airport', miles: 9.5, windy: 1.12 }].map(({ windy, ...a }) => ({
    ...a,
    years: Object.fromEntries(Array.from({ length: 11 }, (_, i) => year - 10 + i).map((y) => {
      const gusts: Daily = new Map();
      for (const day of days(`${y}-01-01`, `${y}-12-31` < through ? `${y}-12-31` : through)) {
        const winter = [1.25, 1.25, 1.2, 1.15, 1, 0.95, 0.9, 0.85, 0.85, 1, 1.1, 1.25][Number(day.slice(5, 7)) - 1];
        gusts.set(day, Math.round((14 - Math.log(1 - chance(`${day}${a.id}`) * 0.9995) * 5.2) * winter * windy));
      }
      return [y, airportYear(gusts)];
    })),
  }));

  // NOAA posts storms about four months late.
  const posted = addDays(`${addDays(today, -110).slice(0, 7)}-01`, -1);
  const hail = HAIL.filter(([day]) => day <= posted);
  const facts: DemoWeather['facts'] = [
    { id: 'storms', value: { at: [0, 0], from: FIRST, hail: 3, flood: 5, files: {} } satisfies WeatherFacts['storms'], through: posted },
    { id: 'flood', value: { at: [0, 0], feet: 1000, zones: [{ zone: 'AE', note: '', high: true }, { zone: 'X', note: 'moderate', high: false }, { zone: 'X', note: 'low', high: false }], panel: '00000C0000X', effective: '2018-03-16' } satisfies WeatherFacts['flood'], through: null },
    { id: 'wind', value: { airports } satisfies WeatherFacts['wind'], through },
  ];
  const found = { gauges: gaugeFacts(gauges, 1.5), rain: rainFacts(gauges), season: seasonFacts(gauges, thermometers), freeze: freezeFacts(thermometers), work: workFacts(gauges, thermometers) };
  for (const [id, f] of Object.entries(found)) if (f) facts.push({ id: id as FactId, ...f });
  return {
    facts,
    days: [
      ...snowDays(gauges).map((d) => ({ ...d, kind: 'snow' as const })),
      ...hail.map(([day, size, miles, source]) => ({ day, kind: 'hail' as const, amount: size, detail: [{ size, miles, place: 'Example City', source }] })),
      { day: '2013-09-13', kind: 'flood', amount: 3.8, detail: [{ type: 'Flash Flood', miles: 3.8, place: 'Sampleton', text: 'Heavy rain sent water over a county road for two hours. A made-up report for the demo.' }] },
    ],
  };
}
