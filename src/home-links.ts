// The suggested questions under the box on the home page. Each opens an answer or a page, with no AI.
// The pack's quickLinks are where a community starts. Once staff change one on the desk, the records
// database holds the list (docs/answers.md).

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { publishedIds } from './answers.ts';
import { hasFixes } from './render.ts';

export interface LinkText {
  /** What the button says. */
  label: string;
  href: string;
  /** The first and last month it shows, 1 to 12, every year. Both empty means all year. */
  from_month: number | null;
  to_month: number | null;
}

export interface HomeLink extends LinkText {
  id: number;
  /** Empty for one that still comes from the pack. */
  changed_at: string;
  changed_by: string;
}

/** The most the home page shows at once, the most the list holds, and the longest label. */
export const LINKS_SHOWN = 6;
export const LINKS_MAX = 20;
export const LABEL_MAX = 60;

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const fromPack = (pack: Pack): HomeLink[] =>
  (pack.community.porch?.quickLinks || []).map(({ label, href }, i) => ({ id: i + 1, label, href, from_month: null, to_month: null, changed_at: '', changed_by: '' }));

/** The whole list, in order: the pack's own until staff change it. */
export async function homeLinks(db: Database, pack: Pack): Promise<HomeLink[]> {
  const { results } = await db.prepare('SELECT id, label, href, from_month, to_month, removed, changed_at, changed_by FROM home_links ORDER BY sort, id').all<HomeLink & { removed: number }>();
  return results.length ? results.filter((r) => !r.removed).map(({ removed: _, ...link }) => link) : fromPack(pack);
}

/** Whether a link shows in this month, 1 to 12. November to March goes over the new year. */
export function inSeason({ from_month: from, to_month: to }: Pick<LinkText, 'from_month' | 'to_month'>, month: number): boolean {
  if (!from || !to) return true;
  return from <= to ? month >= from && month <= to : month >= from || month <= to;
}

/** What a link opens: the page, what its address asks for, and the answer or the part of a home it names. A pack's own can end in #answer. */
export function opens(href: string): { path: string; asks: URLSearchParams; answer?: string; part?: string } {
  const [, path, query] = /^([^?#]*)(?:\?([^#]*))?/.exec(href)!;
  const asks = new URLSearchParams(query);
  return { path, asks, answer: /^\/faq\/([a-z0-9-]+)$/.exec(path)?.[1], part: (path === '/explorer' && asks.get('part')) || undefined };
}

/** The site's own pages a suggested question can open. What a pack doesn't have isn't here. */
function sitePages(pack: Pack): Array<[href: string, name: string]> {
  const c = pack.community;
  const pages: Array<[on: unknown, href: string, name: string]> = [
    [true, '/request', 'Send a request'],
    ...(pack.forms || []).filter((f) => f.who !== 'staff' && !f.template).map((f): [boolean, string, string] => [true, `/forms/${f.id}`, f.title]),
    [pack.paint, '/paint', 'Paint colors'],
    [c.calendar, '/calendar', 'Calendar'],
    [pack.map && pack.map.manifest.audience !== 'board', '/map', 'Map'],
    [pack.library, '/library', 'Documents'],
    [pack.safety, '/emergency', 'Emergencies'],
    ...(c.pages || []).map((p): [boolean, string, string] => [true, `/p/${p.slug}`, p.title]),
  ];
  return pages.filter(([on]) => on).map(([, href, name]) => [href, name]);
}

/** The addresses above, whether or not this pack has them. */
const SITE_PAGE = /^\/(?:request|paint|calendar|map|library|emergency|(?:forms|p)\/[a-z0-9-]+)$/;

/** Where a link stands: on the home page, or why it isn't. */
export type LinkState = 'shown' | 'season' | 'gone' | 'full';

/** Each link with where it stands in this month. One whose answer or page is off the site drops off by itself, and comes back with it. */
export async function linkStates(db: Database, pack: Pack, links: HomeLink[], month: number): Promise<Array<{ link: HomeLink; state: LinkState }>> {
  const live = links.some((l) => opens(l.href).answer) ? await publishedIds(db, pack) : new Set<string>();
  const pages = new Set(sitePages(pack).map(([href]) => href));
  let shown = 0;
  return links.map((link) => {
    const { path, answer, part } = opens(link.href);
    if ((answer && !live.has(answer)) || (part && !pack.maintenance?.parts.some((p) => p.id === part)) || (SITE_PAGE.test(path) && !pages.has(path))) return { link, state: 'gone' };
    if (!inSeason(link, month)) return { link, state: 'season' };
    if (shown >= LINKS_SHOWN) return { link, state: 'full' };
    shown += 1;
    return { link, state: 'shown' };
  });
}

/** What the home page suggests this month. */
export async function linksNow(db: Database, pack: Pack, month: number): Promise<HomeLink[]> {
  return (await linkStates(db, pack, await homeLinks(db, pack), month)).filter((l) => l.state === 'shown').map((l) => l.link);
}

export interface LinkChoice {
  group: string;
  href: string;
  name: string;
}

/** Everything a suggested question can open: a published answer, a part of a home, or a page of the site. */
export function linkChoices(pack: Pack, answers: Array<{ id: string; question: string }>): LinkChoice[] {
  return [
    ...answers.map((a) => ({ group: 'Questions and answers', href: `/faq/${a.id}`, name: a.question })),
    ...(hasFixes(pack) ? pack.maintenance!.parts.map((p) => ({ group: 'Who fixes this?', href: `/explorer?part=${p.id}`, name: p.label })) : []),
    ...sitePages(pack).map(([href, name]) => ({ group: 'Pages', href, name })),
  ];
}

/** What's wrong with a link before it's saved. `open` are the addresses it may have. Empty when it can be saved. */
export function linkProblems(t: LinkText, open: string[]): string[] {
  const out: string[] = [];
  if (t.label.length < 3) out.push('Write what the button says.');
  else if (t.label.length > LABEL_MAX) out.push(`Keep the button under ${LABEL_MAX} characters, so it fits on a phone.`);
  if (!open.includes(t.href)) out.push('Choose what it opens.');
  if (Boolean(t.from_month) !== Boolean(t.to_month)) out.push('Choose both the first and the last month, or show it all year.');
  return out;
}

interface By {
  actor: string;
  at: string;
}

/** Copies the pack's links in before the first change. Doing it twice changes nothing. */
async function start(db: Database, pack: Pack, by: By): Promise<void> {
  if (await db.prepare('SELECT id FROM home_links LIMIT 1').first()) return;
  const links = fromPack(pack);
  if (links.length) await db.batch(links.map((l) => db.prepare('INSERT OR IGNORE INTO home_links (id, label, href, sort, changed_at, changed_by) VALUES (?, ?, ?, ?, ?, ?)').bind(l.id, l.label, l.href, l.id, by.at, by.actor)));
}

/** Adds a link at the end. Two people can press the button at once, so the insert itself checks the list. Returns whether it happened. */
export async function addLink(db: Database, pack: Pack, t: LinkText, by: By): Promise<boolean> {
  await start(db, pack, by);
  const added = await db
    .prepare(`INSERT INTO home_links (label, href, from_month, to_month, sort, changed_at, changed_by) SELECT ?, ?, ?, ?, (SELECT coalesce(max(sort), 0) + 1 FROM home_links), ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM home_links WHERE href = ? AND removed = 0) AND (SELECT count(*) FROM home_links WHERE removed = 0) < ? RETURNING id`)
    .bind(t.label, t.href, t.from_month, t.to_month, by.at, by.actor, t.href, LINKS_MAX)
    .first();
  return Boolean(added);
}

/** Changes a link that's still on the list, unless another one opens the same thing by now. Returns whether it happened. */
export async function saveLink(db: Database, pack: Pack, id: number, t: LinkText, by: By): Promise<boolean> {
  await start(db, pack, by);
  const saved = await db
    .prepare(`UPDATE home_links SET label = ?, href = ?, from_month = ?, to_month = ?, changed_at = ?, changed_by = ?
      WHERE id = ? AND removed = 0 AND (href = ? OR NOT EXISTS (SELECT 1 FROM home_links o WHERE o.href = ? AND o.removed = 0)) RETURNING id`)
    .bind(t.label, t.href, t.from_month, t.to_month, by.at, by.actor, id, t.href, t.href)
    .first();
  return Boolean(saved);
}

export async function removeLink(db: Database, pack: Pack, id: number, by: By): Promise<void> {
  await start(db, pack, by);
  await db.prepare('UPDATE home_links SET removed = 1, changed_at = ?, changed_by = ? WHERE id = ?').bind(by.at, by.actor, id).run();
}

/** Moves a link one place up or down the list. */
export async function moveLink(db: Database, pack: Pack, id: number, by: -1 | 1, who: By): Promise<void> {
  await start(db, pack, who);
  const ids = (await homeLinks(db, pack)).map((l) => l.id);
  const at = ids.indexOf(id);
  if (at < 0 || !ids[at + by]) return;
  [ids[at], ids[at + by]] = [ids[at + by], ids[at]];
  await db.batch(ids.map((one, i) => db.prepare('UPDATE home_links SET sort = ? WHERE id = ?').bind(i + 1, one)));
}
