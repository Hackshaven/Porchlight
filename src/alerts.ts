// Weather watches, warnings and advisories from the National Weather Service, for the home page.
// United States only, and only when the pack's weather.json asks for them (docs/news.md). The page
// never waits long for them: without an answer it shows none.

import type { Pack } from './types.ts';

export interface WeatherAlert {
  /** Such as "Winter Storm Warning". */
  event: string;
  /** When it ends, as an ISO time, if it says. */
  ends?: string;
}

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
    // The same kind of alert can be out twice, for one stretch of days after another. The later end counts.
    if (!had || (ends && (!had.ends || ends > had.ends))) found.set(p.event, { event: p.event.slice(0, 80), ends, rank: Math.min(rank, had?.rank ?? rank) });
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank).map(({ event, ends }) => ({ event, ends }));
}

// One running copy of the site keeps the last answer, so most visits don't ask at all.
let last: { url: string; data: unknown; at: number; tried: number } | null = null;

/** The alerts for the community now. None when the pack doesn't ask for them, or nothing current is known. */
export async function weatherAlerts(pack: Pack, now: Date, fetcher: Fetcher | undefined, log: (data: Record<string, unknown>) => void): Promise<WeatherAlert[]> {
  if (!pack.weather?.alerts) return [];
  const url = `https://api.weather.gov/alerts/active?point=${pointOf(pack.weather.at).join(',')}`;
  const time = now.getTime();
  // A made-up source is asked each time.
  if (last?.url !== url || fetcher) last = null;
  if (!last || (time - last.at >= KEEP && time - last.tried >= RETRY)) {
    const before = last;
    // Set before asking, so visits that come while this one waits don't all ask too.
    last = { url, data: before?.data ?? null, at: before?.at ?? 0, tried: time };
    try {
      const answer = await (fetcher ?? fetch)(url, {
        // The Weather Service wants every program to say what it is.
        headers: { 'user-agent': 'Porchlight (open-source neighborhood association website)', accept: 'application/geo+json' },
        signal: AbortSignal.timeout(WAIT),
        cf: { cacheTtl: KEEP / 1000, cacheEverything: true },
      } as RequestInit);
      if (!answer.ok) throw new Error(`answered ${answer.status}`);
      last = { url, data: await answer.json(), at: time, tried: time };
    } catch (err) {
      log({ event: 'weather-alerts', step: 'failed', reason: err instanceof Error ? err.message.slice(0, 80) : 'unknown' });
    }
  }
  return time - last.at < TOO_OLD ? readAlerts(last.data, now) : [];
}
