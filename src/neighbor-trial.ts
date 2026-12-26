// Trying neighbor cards on a real site before the rest of the community can see them (docs/neighbors.md).
// A trial has a field of its own in the pack, so a page that knows nothing of it can't mention it by mistake:
// `neighbors` stays empty for everyone, and only a tester's pages are drawn with it filled in.

import { everyone } from './accounts.ts';
import { opens } from './roles.ts';
import type { AccessSettings } from './access.ts';
import type { Database } from './db.ts';
import type { Pack } from './types.ts';

const filledIn = new WeakMap<Pack, Pack>();

/** The pack as a tester's pages have it, or null when there is no trial. */
export function trialPack(pack: Pack): Pack | null {
  const { neighborsTrial } = pack.community;
  if (!neighborsTrial) return null;
  let trial = filledIn.get(pack);
  if (!trial) filledIn.set(pack, (trial = { ...pack, community: { ...pack.community, neighbors: neighborsTrial } }));
  return trial;
}

/** The emails of the people trying it out now, or null when there is no trial. */
export async function testers(pack: Pack, settings: AccessSettings, db: Database): Promise<string[] | null> {
  if (!pack.community.neighborsTrial) return null;
  return (await everyone(settings, db)).filter((u) => opens(u, 'neighbors')).map((u) => u.who);
}

/** The pack to draw neighbor cards with for this person, or null when they aren't there for them. */
export async function neighborsFor(pack: Pack, settings: AccessSettings, db: Database, email: string): Promise<Pack | null> {
  if (pack.community.neighbors) return pack;
  return (await testers(pack, settings, db))?.includes(email) ? trialPack(pack) : null;
}
