// What it's like outside: the latest reading from a weather station, and where the sun and the moon are.
// The home page's banner is drawn from it (banner.ts, docs/banner.md). The sun and the moon are worked out
// here, without asking anyone.

import type { Pack, SkyWord } from './types.ts';
import { askWeatherService, type Asking } from './alerts.ts';

export type Cover = 'clear' | 'partly' | 'cloudy';

export interface WeatherNow {
  /** When the station took the reading, as an ISO time, and what the pack calls the station. */
  at: string;
  station: string;
  tempF: number;
  sky: Sky;
  windMph?: number;
  gustMph?: number;
  /** Where the wind comes from, such as "west". */
  windFrom?: string;
}

/** What the sky is doing, whatever the hour. */
export interface Sky {
  cover: Cover;
  falling?: 'rain' | 'snow';
  /** How hard it falls: 1 light, 2 steady, 3 heavy. */
  amount?: 1 | 2 | 3;
  thunder?: boolean;
  haze?: 'fog' | 'smoke';
  windy?: boolean;
  hot?: boolean;
}

/** A reading older than this isn't shown. Stations report every 20 to 60 minutes, and a report can take an hour to come through. */
const TOO_OLD = 2 * 3_600_000;
/** A station whose reading is newer than this doesn't need the next one to cover for it. */
const FRESH = 3_600_000;
/** How many of a station's readings to look through. The newest often comes with holes, and is filled in later. */
const LAST_FEW = 6;
/** Sustained wind and gusts, in miles an hour, that count as windy, and the heat that counts as hot. */
const WINDY = 20;
const GUSTY = 30;
const HOT = 88;
const FROM = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

type Measure = { value?: unknown; unitCode?: unknown; qualityControl?: unknown } | null | undefined;

/** A measured number, unless it's missing or the Weather Service marked it as failing its checks. */
function measured(m: Measure): { value: number; unit: string } | null {
  if (!m || typeof m.value !== 'number' || !Number.isFinite(m.value) || m.qualityControl === 'X') return null;
  return { value: m.value, unit: String(m.unitCode ?? '') };
}

function mph(m: Measure): number | undefined {
  const w = measured(m);
  return w ? Math.round(w.value * (w.unit.endsWith('m_s-1') ? 2.23694 : 0.621371)) : undefined;
}

const CODES: Record<string, string> = { SN: 'snow', SG: 'snow_grains', GS: 'snow_pellets', PL: 'ice_pellets', RA: 'rain', DZ: 'drizzle', GR: 'hail', UP: 'unknown', FG: 'fog', BR: 'fog_mist', FU: 'smoke', HZ: 'haze' };
const WEATHER = /^([-+]|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)?((?:SN|SG|GS|PL|RA|DZ|GR|UP|FG|BR|FU|HZ|IC)*)$/;

/**
 * An airport's report as it was sent, such as "KXYZ 052255Z 27013G25KT 3/4SM -SN OVC005 M04/M05 A2965", in
 * the form api.weather.gov gives its own reading of it. That reading often has holes where the report has none.
 */
export function readReport(raw: string): Record<string, unknown> {
  const [body, remarks = ''] = raw.split(/\sRMK\b/);
  const found: Record<string, unknown> = {};
  const clouds: Array<{ amount: string }> = [];
  const weather: Array<{ weather: string; intensity: string | null; inVicinity: boolean }> = [];
  const knots = (v: string) => ({ unitCode: 'wmoUnit:km_h-1', value: Number(v) * 1.852 });
  const celsius = (v: string) => Number(v.replace('M', '-'));
  // The station's name and the time come first.
  const words = body.trim().split(/\s+/).slice(2);
  for (const [i, word] of words.entries()) {
    let m: RegExpExecArray | null;
    if ((m = /^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT$/.exec(word))) {
      found.windSpeed = knots(m[2]);
      found.windGust = m[3] ? knots(m[3]) : null;
      found.windDirection = m[1] === 'VRB' ? null : { value: Number(m[1]) };
    } else if ((m = /^M?(?:(\d+)\/)?(\d+)SM$/.exec(word))) {
      // "1 1/2SM" comes as two words.
      const whole = m[1] && /^\d$/.test(words[i - 1] ?? '') ? Number(words[i - 1]) : 0;
      found.visibility = { value: (whole + (m[1] ? Number(m[1]) / Number(m[2]) : Number(m[2]))) * 1609 };
    } else if ((m = /^(CLR|SKC|FEW|SCT|BKN|OVC|VV)(\d{3})?/.exec(word))) clouds.push({ amount: m[1] });
    else if ((m = /^(M?\d{2})\/(M?\d{2})?$/.exec(word))) found.temperature = { unitCode: 'wmoUnit:degC', value: celsius(m[1]) };
    else if ((m = WEATHER.exec(word)) && (m[2] || m[3])) {
      const mark = { intensity: m[1] === '-' ? 'light' : m[1] === '+' ? 'heavy' : null, inVicinity: m[1] === 'VC' };
      if (m[2] === 'TS') weather.push({ weather: 'thunderstorms', ...mark });
      // Snow the wind picks up isn't falling, and patches of fog aren't a foggy day.
      if (!['MI', 'BC', 'PR', 'DR', 'BL'].includes(m[2])) for (const code of m[3].match(/../g) ?? []) if (CODES[code]) weather.push({ weather: CODES[code], ...mark });
    }
  }
  // Some stations add the temperature to a tenth of a degree.
  const exact = /\sT([01])(\d{3})[01]\d{3}\b/.exec(remarks);
  if (exact) found.temperature = { unitCode: 'wmoUnit:degC', value: (exact[1] === '1' ? -1 : 1) * (Number(exact[2]) / 10) };
  if (clouds.length) found.cloudLayers = clouds;
  if (weather.length || clouds.length) found.presentWeather = weather;
  return found;
}

/** One reading from api.weather.gov, or null when it's too old or says too little to draw. */
export function readStation(data: unknown, station: string, now: Date): WeatherNow | null {
  const given = (data as { properties?: Record<string, unknown> } | null)?.properties;
  const at = Date.parse(String(given?.timestamp ?? ''));
  if (!given || !(now.getTime() - at < TOO_OLD)) return null;
  const p = { ...given, ...(typeof given.rawMessage === 'string' ? readReport(given.rawMessage) : {}) } as Record<string, unknown>;
  const heat = measured(p.temperature as Measure);
  const layers = Array.isArray(p.cloudLayers) ? (p.cloudLayers as Array<{ amount?: unknown } | null>).map((l) => String(l?.amount)) : [];
  const seen = Array.isArray(p.presentWeather) ? (p.presentWeather as Array<{ weather?: unknown; intensity?: unknown; inVicinity?: unknown } | null>).filter((w) => w && !w.inVicinity) : [];
  // Without the clouds or the weather there is nothing to draw, even with a temperature.
  if (!heat || (!layers.length && !seen.length)) return null;
  const tempF = Math.round(heat.unit.endsWith('degF') ? heat.value : heat.value * 1.8 + 32);
  const is = (...words: string[]) => seen.find((w) => words.includes(String(w!.weather)));
  const snow = is('snow', 'snow_grains', 'snow_pellets', 'ice_pellets');
  const rain = is('rain', 'drizzle', 'hail');
  // A simple gauge can tell that something falls and not what.
  const unknown = is('unknown');
  const fall = snow ?? rain ?? unknown;
  const windMph = mph(p.windSpeed as Measure);
  const gustMph = mph(p.windGust as Measure);
  const turn = measured(p.windDirection as Measure);
  const sees = measured(p.visibility as Measure)?.value ?? Infinity;
  const sky: Sky = {
    cover: layers.some((l) => l === 'OVC' || l === 'BKN' || l === 'VV') ? 'cloudy' : layers.includes('SCT') ? 'partly' : 'clear',
  };
  if (fall) {
    sky.falling = snow || (fall === unknown && tempF <= 34) ? 'snow' : 'rain';
    sky.amount = fall.intensity === 'heavy' ? 3 : fall.intensity === 'light' ? 1 : 2;
    if (sky.cover === 'clear') sky.cover = 'cloudy';
  }
  if (is('thunderstorms')) sky.thunder = true;
  if (is('smoke') || (is('haze') && sees < 8000)) sky.haze = 'smoke';
  else if (!fall && (is('fog') || (is('fog_mist') && sees < 2000))) sky.haze = 'fog';
  if ((windMph ?? 0) >= WINDY || (gustMph ?? 0) >= GUSTY) sky.windy = true;
  if (tempF >= HOT) sky.hot = true;
  return {
    at: new Date(at).toISOString(),
    station,
    tempF,
    sky,
    ...(windMph !== undefined ? { windMph } : {}),
    ...(gustMph !== undefined && gustMph > (windMph ?? 0) ? { gustMph } : {}),
    ...(turn && windMph ? { windFrom: FROM[Math.round((((turn.value % 360) + 360) % 360) / 45) % 8] } : {}),
  };
}

/** The newest good reading in a station's last few, as api.weather.gov lists them, newest first. */
export function newestReading(data: unknown, station: string, now: Date): WeatherNow | null {
  const features = (data as { features?: unknown } | null)?.features;
  for (const f of Array.isArray(features) ? features : []) {
    const reading = readStation(f, station, now);
    if (reading) return reading;
  }
  return null;
}

/**
 * The reading of the first station in the pack's list that has a good one from the last hour, or else the
 * newest there is. Null when no station has one, or the pack lists none.
 */
export async function weatherNow(pack: Pack, asking: Omit<Asking, 'event'>): Promise<WeatherNow | null> {
  const stations = pack.weather?.now ?? [];
  // Not "/observations/latest": that one is kept as it was when it came in, before its holes were filled.
  const answers = await Promise.all(stations.map(async (s) => newestReading(await askWeatherService(`/stations/${s.id}/observations?limit=${LAST_FEW}`, { ...asking, event: 'weather-now' }), s.name, asking.now)));
  const good = answers.filter((r) => r !== null);
  return good.find((r) => asking.now.getTime() - Date.parse(r.at) < FRESH) ?? good.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

const FALLS = { rain: ['Light rain', 'Rain', 'Heavy rain'], snow: ['Light snow', 'Snow', 'Heavy snow'] } as const;

/** The sky in a few words: "Light snow", "Sunny and windy", "Thunderstorm". `low` is when the sun is low or down. */
export function skyWords(sky: Sky, low: boolean): string {
  const main = sky.thunder ? 'Thunderstorm'
    : sky.falling ? FALLS[sky.falling][(sky.amount ?? 2) - 1]
    : sky.haze ? (sky.haze === 'fog' ? 'Fog' : 'Smoke')
    : sky.cover === 'cloudy' ? 'Cloudy'
    : sky.cover === 'partly' ? 'Partly cloudy'
    : low ? 'Clear' : 'Sunny';
  return sky.windy ? `${main} and windy` : main;
}

// ---- the sun and the moon

const RAD = Math.PI / 180;
const sin = (deg: number) => Math.sin(deg * RAD);
const cos = (deg: number) => Math.cos(deg * RAD);
const turned = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** How high something at this ecliptic longitude and latitude stands, and how far west of due south, in degrees. */
function placed(days: number, lambda: number, beta: number, [lat, lon]: [number, number]): { height: number; west: number } {
  const tilt = 23.439 - 0.00000036 * days;
  const x = cos(beta) * cos(lambda);
  const y = cos(tilt) * cos(beta) * sin(lambda) - sin(tilt) * sin(beta);
  const z = sin(tilt) * cos(beta) * sin(lambda) + cos(tilt) * sin(beta);
  const west = turned((18.697374558 + 24.06570982441908 * days) * 15 + lon - Math.atan2(y, x) / RAD);
  return { height: Math.asin(sin(lat) * z + cos(lat) * Math.sqrt(1 - z * z) * cos(west)) / RAD, west };
}

export interface Heavens {
  /** Degrees above the horizon. */
  sun: number;
  /** From midnight to the middle of the day. */
  rising: boolean;
  moon: {
    height: number;
    /** How much of its face is lit, 0 to 1, and whether it's growing. */
    lit: number;
    growing: boolean;
  };
}

/**
 * Where the sun and the moon are, to about a degree: the short formulas of the Astronomical Almanac,
 * good for this century.
 */
export function heavens(at: [number, number], now: Date): Heavens {
  const days = now.getTime() / 86_400_000 - 10957.5; // from noon on January 1, 2000
  const g = 357.529 + 0.98560028 * days;
  const sunAt = 280.459 + 0.98564736 * days + 1.915 * sin(g) + 0.02 * sin(2 * g);
  const sun = placed(days, sunAt, 0, at);
  const T = days / 36525;
  const moonAt = 218.32 + 481267.881 * T + 6.29 * sin(135 + 477198.87 * T) - 1.27 * sin(259.3 - 413335.36 * T) + 0.66 * sin(235.7 + 890534.22 * T) + 0.21 * sin(269.9 + 954397.74 * T) - 0.19 * sin(357.5 + 35999.05 * T) - 0.11 * sin(186.5 + 966404.03 * T);
  const above = 5.13 * sin(93.3 + 483202.02 * T) + 0.28 * sin(228.2 + 960400.89 * T) - 0.28 * sin(318.3 + 6003.15 * T) - 0.17 * sin(217.6 - 407332.21 * T);
  return {
    sun: sun.height,
    rising: sun.west < 0,
    moon: { height: placed(days, moonAt, above, at).height, lit: (1 - cos(above) * cos(moonAt - sunAt)) / 2, growing: turned(moonAt - sunAt) > 0 },
  };
}

// ---- what the banner is drawn from

export type Hour = 'dawn' | 'day' | 'dusk' | 'night';

export interface Scene {
  hour: Hour;
  /** The sun is down, so the lights are on. */
  dark: boolean;
  /** How high the sun and the moon stand in the picture, 0 to 1. The moon is null when it's down or new. */
  sun: number;
  moon: { height: number; lit: number; growing: boolean } | null;
  sky: Sky;
  /** The day in the community, as YYYY-MM-DD. */
  day: string;
}

/** Below this the sky is dark; above the other it has its daytime color. */
const NIGHT = -7;
const DAY = 7;

export function sceneAt(at: [number, number], sky: Sky, day: string, now: Date): Scene {
  const h = heavens(at, now);
  return {
    hour: h.sun >= DAY ? 'day' : h.sun < NIGHT ? 'night' : h.rising ? 'dawn' : 'dusk',
    dark: h.sun < 0,
    sun: Math.max(0, Math.min(1, h.sun / 65)),
    moon: h.moon.height > 0 && h.moon.lit > 0.03 ? { ...h.moon, height: Math.min(1, h.moon.height / 65) } : null,
    sky,
    day,
  };
}

/** The words a pack's extra pictures can wait for (docs/banner.md). */
export function wordsOf({ dark, sky }: Pick<Scene, 'dark' | 'sky'>): Set<SkyWord> {
  const words: SkyWord[] = [dark ? 'night' : 'day'];
  if (sky.falling) words.push(sky.falling);
  else if (sky.haze) words.push(sky.haze);
  else words.push(sky.cover);
  if (sky.thunder) words.push('thunder');
  if (sky.windy) words.push('wind');
  if (sky.hot) words.push('hot');
  return new Set(words);
}

/** Whether a day is in the pack's list: "07-04", "10-25/10-31", a run over New Year such as "12-01/01-01", or "thanksgiving-week". */
export function onDay(days: string[], day: string): boolean {
  const date = day.slice(5);
  return days.some((d) => {
    if (d === 'thanksgiving-week') {
      // Monday to Sunday around the fourth Thursday of November.
      const first = new Date(`${day.slice(0, 4)}-11-01T00:00:00Z`).getUTCDay();
      const monday = 1 + ((11 - first) % 7) + 21 - 3;
      const n = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${day.slice(0, 4)}-11-01T00:00:00Z`)) / 86_400_000) + 1;
      return n >= monday && n < monday + 7;
    }
    const [from, to = from] = d.split('/');
    return from <= to ? date >= from && date <= to : date >= from || date <= to;
  });
}

const PREVIEW_SKIES: Record<string, Sky> = {
  clear: { cover: 'clear' },
  partly: { cover: 'partly' },
  cloudy: { cover: 'cloudy' },
  rain: { cover: 'cloudy', falling: 'rain', amount: 2 },
  snow: { cover: 'cloudy', falling: 'snow', amount: 2 },
  storm: { cover: 'cloudy', falling: 'rain', amount: 3, thunder: true },
  fog: { cover: 'cloudy', haze: 'fog' },
  smoke: { cover: 'clear', haze: 'smoke' },
  hot: { cover: 'clear', hot: true },
  wind: { cover: 'partly', windy: true },
};
export const PREVIEWS = Object.keys(PREVIEW_SKIES);
export const HOURS: Hour[] = ['dawn', 'day', 'dusk', 'night'];

/** A made-up scene from the address, such as /?weather=snow&time=night&day=12-24. Null when it doesn't ask for one. */
export function previewScene(params: URLSearchParams, year: string): Scene | null {
  const weather = params.get('weather');
  const time = params.get('time') as Hour | null;
  const day = params.get('day');
  const sky = weather === null ? PREVIEW_SKIES.clear : Object.hasOwn(PREVIEW_SKIES, weather) ? PREVIEW_SKIES[weather] : null;
  const hour = time ?? 'day';
  if ((weather === null && time === null && day === null) || !sky || !HOURS.includes(hour) || (day !== null && !DAY_OF_YEAR.test(day))) return null;
  const dark = hour === 'night';
  return { hour, dark, sun: hour === 'day' ? 0.6 : 0.02, moon: dark ? { height: 0.6, lit: 0.62, growing: true } : null, sky, day: `${year}-${day ?? '06-15'}` };
}
export const DAY_OF_YEAR = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
