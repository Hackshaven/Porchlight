// A site that has moved to another address (docs/running.md, "Moving to another address"). The old
// addresses stay on the Worker and forward to the new one, so links in emails already sent still work.

export interface AddressEnv {
  /** The site's own address, such as https://hoa.example.org. */
  SITE_URL?: string;
  /** Comma-separated hostnames the site had before, the first one it had first, such as app.example.org. They forward to SITE_URL. */
  OLD_HOSTS?: string;
}

/** SITE_URL as an origin, or null unless it's a whole https address. */
export function siteOrigin(env: AddressEnv): string | null {
  try {
    const url = new URL(env.SITE_URL || '');
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

// Calendar apps and people's AI helpers ask for these by themselves, and some don't follow a site to
// another address. So the old address answers for them itself.
const IN_PLACE = /^\/(?:calendar\.ics|faq\.md|feed\/board\/[^/]+)$/;

const oldHosts = (env: AddressEnv) => (env.OLD_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);

/**
 * The name in the ids of calendar events, or undefined while the site has never moved and its own will do.
 * It stays the site's first one for good: with new ids, calendar apps would take every date for another one.
 */
export const eventHost = (env: AddressEnv): string | undefined => oldHosts(env)[0];

export type Move = { to: string; inPlace: boolean };

/** Where a visit to an old address belongs, or null when this isn't one. */
export function moved(env: AddressEnv, url: URL): Move | null {
  const old = oldHosts(env);
  if (!old.includes(url.hostname)) return null;
  const site = siteOrigin(env);
  // Without a new address, or with one that is also on the list, forwarding would go nowhere or in circles.
  if (!site || old.includes(new URL(site).hostname)) return null;
  return { to: site + url.pathname + url.search, inPlace: IN_PLACE.test(url.pathname.replace(/\/+$/, '')) };
}
