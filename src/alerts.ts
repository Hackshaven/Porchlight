// What the site asks the National Weather Service: its watches, warnings and advisories, for the home
// page, and the readings of a weather station (weather-now.ts). United States only, and only when the
// pack's weather.json asks for them (docs/news.md). The county's emergency posts are asked for the same
// way (safety.ts). A page never waits long: without an answer it shows none.

import type { Pack } from './types.ts';

export interface WeatherAlert {
  /** Such as "Winter Storm Warning". */
  event: string;
  /** When it ends, as an ISO time, if it says. */
  ends?: string;
  /** Extreme or severe: nothing playful shows on the home page's banner while it's on. */
  serious?: boolean;
}

/**
 * What the Weather Service also passes on that isn't weather. Its other kinds of alerts are.
 * All of its kinds: https://api.weather.gov/alerts/types
 */
const NOT_WEATHER = new Set([
  '911 Telephone Outage', 'Administrative Message', 'Blue Alert', 'Child Abduction Emergency', 'Civil Danger Warning', 'Civil Emergency Message', 'Earthquake Warning', 'Evacuation Immediate', 'Fire Warning',
  'Hazardous Materials Warning', 'Law Enforcement Warning', 'Local Area Emergency', 'Nuclear Power Plant Warning', 'Radiological Hazard Warning', 'Shelter In Place Warning', 'Volcano Warning',
]);

/** What the home page calls an alert. */
export const alertLabel = (event: string): string => (NOT_WEATHER.has(event) ? 'Public safety alert' : 'Weather alert');

/** Fetches a page. The site uses its own fetch; the demo and tests answer with made-up alerts. */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const RANK = ['Extreme', 'Severe', 'Moderate', 'Minor'];
/** How long an answer is used before asking again, and how soon to try again after none. */
const KEEP = 5 * 60_000;
const RETRY = 60_000;
/** An answer older than this isn't shown, even if no newer one comes: a warning may have ended early. */
const TOO_OLD = 30 * 60_000;
const WAIT = 2000;

/** The point a forecast or an alert is asked for. The Weather Service takes four decimals at most. */
const pointOf = ([lat, lon]: [number, number]) => [lat, lon].map((n) => String(Number(n.toFixed(4))));

/** The Weather Service's own page for the community, with the alerts' full text. */
export function forecastHref(at: [number, number]): string {
  const [lat, lon] = pointOf(at);
  return `https://forecast.weather.gov/MapClick.php?lat=${lat}&lon=${lon}`;
}

/** The alerts in an answer from api.weather.gov that are on at `now`, the most severe first and one of each kind. */
export function readAlerts(data: unknown, now: Date): WeatherAlert[] {
  const features = (data as { features?: unknown })?.features;
  if (!Array.isArray(features)) return [];
  const found = new Map<string, WeatherAlert & { rank: number }>();
  for (const f of features) {
    const p = (f as { properties?: Record<string, unknown> } | null)?.properties;
    if (!p || p.status !== 'Actual' || p.messageType === 'Cancel' || typeof p.event !== 'string' || !p.event) continue;
    // "expires" is when the message runs out, which can be before what it warns about ends.
    const until = Date.parse(String(p.ends || p.expires || ''));
    if (until <= now.getTime()) continue;
    const at = RANK.indexOf(String(p.severity));
    const rank = at < 0 ? RANK.length : at;
    const ends = Number.isNaN(until) ? undefined : new Date(until).toISOString();
    const had = found.get(p.event);
    // The same kind of alert can be out twice, for one stretch of days after another. The later end counts, and the most severe.
    if (!had || (ends && (!had.ends || ends > had.ends))) found.set(p.event, { event: p.event.slice(0, 80), ends, rank: Math.min(rank, had?.rank ?? rank) });
    else had.rank = Math.min(rank, had.rank);
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank).map(({ event, ends, rank }) => ({ event, ends, ...(rank < 2 ? { serious: true } : {}) }));
}

// One running copy of the site keeps the last answer to each question, so most visits don't ask at all.
const kept = new Map<string, { data: unknown; at: number; tried: number }>();

export interface Asking {
  now: Date;
  /** Answers in place of the other site, for the demo and tests. It's asked each time. */
  fetcher?: Fetcher;
  log: (data: Record<string, unknown>) => void;
  /** What the log calls it. */
  event: string;
  /** Finishes work after the page is sent. With it, a page shows a recent answer and the next one comes in behind it. */
  later?: (work: Promise<unknown>) => void;
}

/** What another site says at `url`, as `read` makes it, or null when there is no answer newer than half an hour. */
export async function askOutside(url: string, accept: string, read: (answer: Response) => Promise<unknown>, { now, fetcher, log, event, later }: Asking): Promise<unknown> {
  const time = now.getTime();
  if (fetcher) kept.delete(url);
  const before = kept.get(url);
  if (!before || (time - before.at >= KEEP && time - before.tried >= RETRY)) {
    // Set before asking, so visits that come while this one waits don't all ask too.
    kept.set(url, { data: before?.data ?? null, at: before?.at ?? 0, tried: time });
    const asking = (async () => {
      try {
        const answer = await (fetcher ?? fetch)(url, {
          // The Weather Service wants every program to say what it is.
          headers: { 'user-agent': 'Porchlight (open-source neighborhood association website)', accept },
          signal: AbortSignal.timeout(WAIT),
          cf: { cacheTtl: KEEP / 1000, cacheEverything: true },
        } as RequestInit);
        if (!answer.ok) throw new Error(`answered ${answer.status}`);
        kept.set(url, { data: await read(answer), at: time, tried: time });
      } catch (err) {
        log({ event, step: 'failed', reason: err instanceof Error ? err.message.slice(0, 80) : 'unknown' });
      }
    })();
    if (later && before && time - before.at < TOO_OLD) later(asking);
    else await asking;
  }
  const last = kept.get(url);
  return last && time - last.at < TOO_OLD ? last.data : null;
}

/** The Weather Service's answer to a question, or null when there is none newer than half an hour. */
export const askWeatherService = (path: string, asking: Asking): Promise<unknown> => askOutside(`https://api.weather.gov${path}`, 'application/geo+json', (answer) => answer.json(), asking);

/** The alerts for the community now. None when the pack doesn't ask for them, or nothing current is known. */
export async function weatherAlerts(pack: Pack, now: Date, fetcher: Fetcher | undefined, log: Asking['log']): Promise<WeatherAlert[]> {
  if (!pack.weather?.alerts) return [];
  return readAlerts(await askWeatherService(`/alerts/active?point=${pointOf(pack.weather.at).join(',')}`, { now, fetcher, log, event: 'weather-alerts' }), now);
}
