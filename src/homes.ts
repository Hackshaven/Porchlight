// Homes and the people linked to them. Staff link a signed-in person to a home after
// checking the manager's owner list; until then the person sees only their own requests.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { DeskRow, RequestRow } from './requests.ts';
import { base64url, REQUEST_ROW } from './requests.ts';
import { stamp } from './signin.ts';

export const HOME_ROLES = { owner: 'Owner', resident: 'Resident' } as const;
export type HomeRole = keyof typeof HOME_ROLES;

export interface HomeRow {
  id: string;
  label: string;
  home_type: string;
  paint_group: string | null;
  role: HomeRole;
  verified_at: string | null;
}

export interface PersonRow {
  id: string;
  email: string;
  display_name: string | null;
  phone: string | null;
  created_at: string;
  homes: string | null;
  requests: number;
}

const SUFFIXES: Record<string, string> = {
  avenue: 'ave',
  boulevard: 'blvd',
  circle: 'cir',
  court: 'ct',
  drive: 'dr',
  highway: 'hwy',
  lane: 'ln',
  parkway: 'pkwy',
  place: 'pl',
  road: 'rd',
  square: 'sq',
  street: 'st',
  terrace: 'ter',
  trail: 'trl',
};

/** "12 Orchard Lane, unit 2" and "12 orchard ln" give the same street key. */
function streetKey(street: string): string {
  return street
    .toLowerCase()
    .replace(/[.]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SUFFIXES[w] || w)
    .join(' ');
}

/**
 * An address as staff should store it: without the city, state, ZIP and country that
 * phones and maps add, so "12 Orchard Lane, Example City, CO 80000, United States" and
 * "12 Orchard Lane" are the same home. A unit after the street stays.
 */
export function cleanAddress(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/,\s*[^,]+,\s*[A-Za-z]{2}\.?\s*,?\s*\d{5}(?:-\d{4})?(?:\s*,\s*(?:USA?|United States(?: of America)?))?\s*$/i, '')
    .replace(/,\s*(?:USA?|United States(?: of America)?)\s*$/i, '')
    .trim();
}

/** The streets the paint sheet's address lists cover, for telling staff where a lookup can work. */
export function paintStreets(pack: Pack): string[] {
  const streets = new Set<string>();
  for (const group of pack.paint?.groups || []) {
    for (const line of group.addresses || []) {
      const m = /^\s*[\d\s,&]+?\s+([A-Za-z].*)$/.exec(line);
      if (m) streets.add(m[1].trim());
    }
  }
  return [...streets];
}

/** The house number and street of an address, ignoring anything after a comma or a unit mark. */
export function splitAddress(label: string): { number: string; street: string } | null {
  const m = /^\s*(\d+)[a-z]?\s+([^,#]+)/i.exec(label);
  if (!m) return null;
  const street = streetKey(m[2].replace(/\b(unit|apt|apartment|suite)\b.*$/i, ''));
  return street ? { number: m[1], street } : null;
}

/** An address down to the unit, for telling homes apart: "16 Maple Court Apt 2" and "16 maple ct #2" are one home, and "Apt 1" is another. */
export function homeKey(label: string): string | null {
  const text = cleanAddress(label);
  const address = splitAddress(text);
  if (!address) return null;
  const unit = /(?:#|\b(?:unit|apt|apartment|suite)\b\.?)\s*#?\s*([a-z0-9-]+)/i.exec(text)?.[1] || /^\d+([a-z])\s/i.exec(text)?.[1] || '';
  return `${address.number} ${address.street} ${unit.toLowerCase()}`.trim();
}

/** The paint group whose address list holds this address, from the pack's paint.json. */
export function paintGroupFor(pack: Pack, label: string): string | null {
  const address = splitAddress(label);
  if (!address || !pack.paint) return null;
  for (const group of pack.paint.groups) {
    for (const line of group.addresses || []) {
      // "2, 4, 6 Orchard Lane": the numbers, then the street they share.
      const m = /^\s*([\d\s,&]+?(?:\s*and\s*\d+)?)\s+([A-Za-z].*)$/.exec(line);
      if (!m || streetKey(m[2]) !== address.street) continue;
      if ((m[1].match(/\d+/g) ?? ([] as string[])).includes(address.number)) return group.id;
    }
  }
  return null;
}

/** Homes a person is linked to, after staff checked the link. */
export async function homesFor(db: Database, personId: string): Promise<HomeRow[]> {
  const sql = `SELECT h.id, h.label, h.home_type, h.paint_group, m.role, m.verified_at
    FROM memberships m JOIN homes h ON h.id = m.home_id
    WHERE m.person_id = ? AND m.verified_at IS NOT NULL AND m.role IN ('owner', 'resident')
    ORDER BY h.label, m.role`;
  return (await db.prepare(sql).bind(personId).all<HomeRow>()).results;
}

/** Requests a person sent while signed in, or added to their page, newest first. `sharedOnly` leaves out what only the board sees. */
export async function requestsFor(db: Database, personId: string, sharedOnly = false): Promise<DeskRow[]> {
  const sql = `SELECT r.*, (SELECT MIN(due_on) FROM clocks c WHERE c.request_id = r.id AND c.stopped_on IS NULL) AS next_due
    FROM requests r WHERE r.opened_by = ?${sharedOnly ? ' AND r.board_only IS NULL' : ''} ORDER BY r.created_at DESC, r.id DESC LIMIT 100`;
  return (await db.prepare(sql).bind(personId).all<DeskRow>()).results;
}

/** A request on this person's page: theirs, or none. */
export async function ownRequest(db: Database, personId: string, id: string): Promise<RequestRow | null> {
  return db.prepare(`${REQUEST_ROW} WHERE r.id = ? AND r.opened_by = ?`).bind(id, personId).first<RequestRow>();
}

/** Put a request on the signed-in person's page. Only a request nobody has claimed yet. */
export async function claimRequest(db: Database, requestId: string, personId: string): Promise<void> {
  await db.prepare('UPDATE requests SET opened_by = ? WHERE id = ? AND opened_by IS NULL').bind(personId, requestId).run();
}

export async function updateDetails(db: Database, personId: string, name: string, phone: string): Promise<void> {
  await db.prepare('UPDATE people SET display_name = ?, phone = ? WHERE id = ?').bind(name || null, phone || null, personId).run();
}

/** People for the staff desk, newest first, with their homes and request counts. */
export async function listPeople(db: Database, q = '', sharedOnly = false): Promise<PersonRow[]> {
  const filter = q ? 'WHERE p.email LIKE ? OR p.display_name LIKE ?' : '';
  const sql = `SELECT p.id, p.email, p.display_name, p.phone, p.created_at,
      (SELECT group_concat(h.label, '; ') FROM memberships m JOIN homes h ON h.id = m.home_id WHERE m.person_id = p.id) AS homes,
      (SELECT COUNT(*) FROM requests r WHERE r.opened_by = p.id AND r.spam_at IS NULL${sharedOnly ? ' AND r.board_only IS NULL' : ''}) AS requests
    FROM people p ${filter} ORDER BY p.created_at DESC LIMIT 200`;
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const stmt = db.prepare(sql);
  return (await (q ? stmt.bind(like, like) : stmt).all<PersonRow>()).results;
}

/** How many people have signed in and have no home yet. */
export async function unlinkedPeople(db: Database): Promise<number> {
  return (await db.prepare('SELECT COUNT(*) AS n FROM people p WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.person_id = p.id)').first<{ n: number }>())!.n;
}

export async function getPerson(db: Database, id: string): Promise<PersonRow | null> {
  return db.prepare('SELECT id, email, display_name, phone, created_at, NULL AS homes, 0 AS requests FROM people WHERE id = ?').bind(id).first<PersonRow>();
}

/** Addresses already in use, for the link form's suggestions. */
export async function homeLabels(db: Database): Promise<string[]> {
  const sql = `SELECT label FROM homes h
    WHERE EXISTS (SELECT 1 FROM memberships m WHERE m.home_id = h.id) OR EXISTS (SELECT 1 FROM requests r WHERE r.home_id = h.id)
    ORDER BY label LIMIT 1000`;
  return (await db.prepare(sql).all<{ label: string }>()).results.map((r) => r.label);
}

/** Who sent a request, for the desk: their sign-in address and linked homes. */
export async function requesterSummary(db: Database, personId: string): Promise<{ id: string; email: string; homes: string[] } | null> {
  const person = await db.prepare('SELECT id, email FROM people WHERE id = ?').bind(personId).first<{ id: string; email: string }>();
  if (!person) return null;
  return { ...person, homes: (await homesFor(db, personId)).map((h) => `${h.label} (${HOME_ROLES[h.role]})`) };
}

export interface HomeLink {
  label: string;
  homeType: string;
  paintGroup: string | null;
  role: HomeRole;
}

/**
 * The link form, checked. `noPaintMatch` is set when staff asked for a lookup, no paint
 * group lists the address, and the pack has no note saying that kind of home has none.
 */
export function parseLinkForm(form: FormData, pack: Pack): { link?: HomeLink; problems: string[]; noPaintMatch?: boolean } {
  const get = (k: string) => String(form.get(k) || '').replace(/\s+/g, ' ').trim();
  const problems: string[] = [];
  const label = cleanAddress(get('label'));
  if (!label) problems.push('Give the home an address or label.');
  if (label.length > 120) problems.push('Keep the address under 120 characters.');
  const homeType = get('home_type');
  if (!pack.community.homeTypes.some((t) => t.id === homeType)) problems.push('Choose the kind of home.');
  const role = get('role') as HomeRole;
  if (!(role in HOME_ROLES)) problems.push('Choose owner or resident.');
  let paintGroup: string | null = get('paint_group') || null;
  const lookup = paintGroup === 'auto';
  if (lookup) paintGroup = paintGroupFor(pack, label);
  else if (paintGroup && !pack.paint?.groups.some((g) => g.id === paintGroup)) problems.push('Choose a paint group from the list.');
  if (problems.length) return { problems };
  const noPaintMatch = Boolean(pack.paint && lookup && !paintGroup && !pack.paint.typeNotes?.[homeType]);
  return { link: { label, homeType, paintGroup, role }, problems, noPaintMatch };
}

/** Link a person to a home, adding the home if it's new. Staff did the checking; it's logged. */
export async function linkHome(db: Database, staff: string, personId: string, link: HomeLink, now = new Date()): Promise<string> {
  const found = await db.prepare('SELECT id FROM homes WHERE lower(label) = lower(?)').bind(link.label).first<{ id: string }>();
  const homeId = found?.id ?? `h_${base64url(crypto.getRandomValues(new Uint8Array(9)))}`;
  const at = stamp(now);
  await db.batch([
    found
      ? db.prepare('UPDATE homes SET home_type = ?, paint_group = ? WHERE id = ?').bind(link.homeType, link.paintGroup, homeId)
      : db.prepare('INSERT INTO homes (id, label, home_type, paint_group, created_at) VALUES (?, ?, ?, ?, ?)').bind(homeId, link.label, link.homeType, link.paintGroup, at),
    db.prepare('INSERT INTO memberships (person_id, home_id, role, verified_at) VALUES (?, ?, ?, ?) ON CONFLICT(person_id, role, home_id) DO UPDATE SET verified_at = excluded.verified_at').bind(personId, homeId, link.role, at),
    db.prepare("INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, 'link-home', ?)").bind(at, staff, `${personId} ${homeId} ${link.role}`),
  ]);
  return homeId;
}

export async function unlinkHome(db: Database, staff: string, personId: string, homeId: string, role: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  await db.batch([
    db.prepare('DELETE FROM memberships WHERE person_id = ? AND home_id = ? AND role = ?').bind(personId, homeId, role),
    // A home nobody is linked to and no request or form answer names was most likely a typo: drop it.
    db
      .prepare('DELETE FROM homes WHERE id = ? AND NOT EXISTS (SELECT 1 FROM memberships WHERE home_id = ?) AND NOT EXISTS (SELECT 1 FROM requests WHERE home_id = ?) AND NOT EXISTS (SELECT 1 FROM form_answers WHERE home_id = ?)')
      .bind(homeId, homeId, homeId, homeId),
    db.prepare("INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, 'unlink-home', ?)").bind(at, staff, `${personId} ${homeId} ${role}`),
  ]);
}
