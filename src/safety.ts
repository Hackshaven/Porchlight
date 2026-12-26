// The posts of the office that handles emergencies here, such as the county's, for the home page
// (docs/safety.md). The pack's safety.json names its feed. The site passes on the headline, the time and
// the link, and leaves the rest to the office's own page.

import type { Pack } from './types.ts';
import { askOutside, type Asking, type Fetcher } from './alerts.ts';
import { htmlText } from './intake-email.ts';

export interface OfficialPost {
  title: string;
  /** The post itself, or the office's page when the feed gives no address that is safe to open. */
  href: string;
  /** When it was posted, as an ISO time. */
  at: string;
}

/** How long a post shows when the pack doesn't say. */
export const OFFICIAL_HOURS = 24;
/** The most posts shown at once, newest first. */
const MOST = 3;
/** The most of a feed that is read: its newest posts are at the start. */
const FEED_MAX = 600_000;
const ITEMS_MAX = 20;
const TITLE_MAX = 200;

/** The words in one part of a post, or ''. A feed can hold them as they are or in a CDATA block. */
function partOf(item: string, name: string): string {
  const from = item.indexOf(`<${name}>`);
  const to = from < 0 ? -1 : item.indexOf(`</${name}>`, from);
  if (to < 0) return '';
  const inner = item.slice(from + name.length + 2, to).trim();
  return htmlText(inner.startsWith('<![CDATA[') && inner.endsWith(']]>') ? inner.slice(9, -3) : inner).replace(/\s+/g, ' ').trim();
}

/** The posts in an RSS feed. One without a title or a time is left out. */
export function readFeed(xml: string, page: string): OfficialPost[] {
  return xml.slice(0, FEED_MAX).split(/<item[\s>]/).slice(1, ITEMS_MAX + 1).flatMap((piece) => {
    const item = piece.split('</item>', 1)[0];
    const title = partOf(item, 'title').slice(0, TITLE_MAX);
    const at = Date.parse(partOf(item, 'pubDate'));
    const link = partOf(item, 'link');
    return title && !Number.isNaN(at) ? [{ title, href: link.startsWith('https://') && URL.canParse(link) ? link : page, at: new Date(at).toISOString() }] : [];
  });
}

/** The office's posts that show now, newest first. None when the pack names no office, or its feed doesn't answer. */
export async function officialPosts(pack: Pack, now: Date, fetcher: Fetcher | undefined, log: Asking['log']): Promise<OfficialPost[]> {
  const office = pack.safety?.official;
  if (!office) return [];
  const posts = (await askOutside(office.feed, 'application/rss+xml, application/xml;q=0.9', async (answer) => readFeed(await answer.text(), office.page), { now, fetcher, log, event: 'official-posts' })) as OfficialPost[] | null;
  // A feed keeps its old posts, for a year when little happens, so the time is checked here.
  const since = new Date(now.getTime() - (office.hours ?? OFFICIAL_HOURS) * 3_600_000).toISOString();
  return (posts || []).filter((p) => p.at > since).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, MOST);
}
