// The address for how the site is used: /desk/visits. index.ts checks the staff sign-in first, and only
// someone whose role opens the board room gets here.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { listAccounts } from './accounts.ts';
import { publishedAnswers } from './answers.ts';
import { today } from './clocks.ts';
import { listDocuments } from './library.ts';
import { asked, spanStart, VISITS, visitsPage, type CameIn } from './pages-visits.ts';
import { timeZoneOf } from './requests.ts';
import { opens, type DeskUser } from './roles.ts';
import { countedSince, groupOf, staffDays, visitDays, WHO } from './visits.ts';

/** What the pages people opened are called, by the kind of page. */
export const titlesFrom = (pack: Pack, answers: Array<{ id: string; question: string }>, documents: Array<{ id: string; title: string }>): Map<string, string> =>
  new Map([
    ...answers.map((a): [string, string] => [`faq/${a.id}`, a.question]),
    ...documents.map((d): [string, string] => [`library/${d.id}`, d.title]),
    ...(pack.forms || []).map((f): [string, string] => [`forms/${f.id}`, f.title]),
    ...(pack.community.pages || []).map((p): [string, string] => [`p/${p.slug}`, p.title]),
  ]);

/** Everyone who can open the staff desk, those who never came included, and anyone who came while they still could. */
async function cameIn(db: Database, pack: Pack, staff: DeskUser[], from: string): Promise<CameIn[]> {
  const [came, accounts] = await Promise.all([staffDays(db, from), listAccounts(db)]);
  const name = (email: string) => accounts.find((a) => a.email === email)?.name || email;
  const left = came.filter((c) => !staff.some((u) => u.who === c.email));
  return [
    ...staff.map((u) => {
      const { days = 0, last = null, pages = 0, changes = 0 } = came.find((c) => c.email === u.who) ?? {};
      return { name: name(u.who), group: groupOf(u, pack), days, last, pages, changes };
    }),
    ...left.map(({ email, who, days, last, pages, changes }) => ({ name: name(email), group: who, days, last, pages, changes, left: true })),
  ];
}

export async function visitRoutes(url: URL, db: Database, pack: Pack, user: DeskUser, everyone: () => Promise<DeskUser[]>, page: (body: string) => Response, now = new Date()): Promise<Response> {
  const day = today(timeZoneOf(pack), now);
  const { who, span } = asked(url);
  const from = spanStart(span, day);
  const rows = await visitDays(db, from, day);
  const people = opens(user, 'accounts') ? await cameIn(db, pack, await everyone(), from) : null;
  return page(visitsPage(pack, { at: VISITS, who, span, day, since: await countedSince(db), rows, titles: titlesFrom(pack, await publishedAnswers(db, pack), pack.library ? await listDocuments(db) : []), people, groups: WHO }));
}
