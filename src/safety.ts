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
/** The most of a feed that is read, in bytes: its newest posts are at the start. */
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

/** The start of an answer, up to `max` bytes. The rest is never downloaded. */
async function startOf(answer: Response, max: number): Promise<string> {
  if (!answer.body) return '';
  const reader = answer.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  for (let left = max; left > 0; ) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value.subarray(0, left), { stream: true });
    left -= value.byteLength;
  }
  await reader.cancel();
  return text;
}

/**
 * The posts in an RSS feed. One without a title or a time is left out. Anything that isn't a feed, such as a
 * "back soon" page, is an error, so it doesn't pass for a feed with no posts.
 */
export function readFeed(xml: string, page: string): OfficialPost[] {
  if (!/<rss[\s>]/.test(xml) || !/<channel[\s>]/.test(xml)) throw new Error('not an RSS feed');
  return xml.split(/<item[\s>]/).slice(1, ITEMS_MAX + 1).flatMap((piece) => {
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
  const posts = (await askOutside(office.feed, 'application/rss+xml, application/xml;q=0.9', async (answer) => readFeed(await startOf(answer, FEED_MAX), office.page), { now, fetcher, log, event: 'official-posts' })) as OfficialPost[] | null;
  // A feed keeps its old posts, for a year when little happens, so the time is checked here. A post
  // with a time still to come, most likely a typing mistake, waits for it instead of staying on top until then.
  const since = new Date(now.getTime() - (office.hours ?? OFFICIAL_HOURS) * 3_600_000).toISOString();
  return (posts || []).filter((p) => p.at > since && p.at <= now.toISOString()).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, MOST);
}
