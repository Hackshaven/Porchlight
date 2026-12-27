// The staff accounts the site keeps itself, and the roles they hold (docs/accounts.md). The settings
// STAFF_EMAILS and REQUEST_STAFF_EMAILS stay as they are and come first (src/access.ts): the people
// named there can't be changed here, so nobody can lock the site's owners out from inside it.

import type { Database, Statement } from './db.ts';
import { listedUser, requestsList, staffList, type AccessSettings } from './access.ts';
import { ADMIN, AREAS, LEVELS, opens, readAccess, ROLE_AREAS, settled, sharedOnly, type Access, type DeskUser, type Level } from './roles.ts';
import { takeOffices } from './mail.ts';
import { normalizeEmail, stamp } from './signin.ts';

export interface AccountRow {
  id: number;
  email: string;
  name: string;
  role: string;
  notices: number;
  listed: number;
  added_at: string;
  added_by: string;
  seen_on: string | null;
  ended_at: string | null;
  ended_by: string | null;
  rev: number;
}

export interface Role {
  id: string;
  name: string;
  about: string;
  access: Access;
  rev: number;
  updated_at: string | null;
  updated_by: string | null;
  /** How many people hold it now. */
  people: number;
}

export interface AccountText {
  email: string;
  name: string;
  role: string;
  notices: boolean;
}

export interface RoleText {
  name: string;
  about: string;
  access: Access;
}

/** One line of what changed: who did what, and to whom. */
export interface AccessChange {
  at: string;
  actor: string;
  action: string;
  target: string;
}

export const ACCOUNT_MAX = { email: 200, name: 80, role: 40, about: 200 } as const;
export const STALE_ACCOUNT = 'Someone else changed this while you had it open, so nothing was saved. The page now shows the latest.';

const FIELDS = 'id, email, name, role, notices, listed, added_at, added_by, seen_on, ended_at, ended_by, rev';
const LOG = 'INSERT INTO audit_log (at, actor, action, target)';

// ---- Who is on the desk

/** What this person's role opens, or null when they have no account here. Notes the day they were last in. */
export async function roleOf(db: Database, email: string, day: string): Promise<Access | null> {
  const row = await db
    .prepare('SELECT a.id, a.seen_on, r.id AS role, r.access FROM staff_accounts a JOIN staff_roles r ON r.id = a.role WHERE a.email = ? AND a.ended_at IS NULL')
    .bind(email)
    .first<{ id: number; seen_on: string | null; role: string; access: string }>();
  if (!row) return null;
  if (row.seen_on !== day) await db.prepare('UPDATE staff_accounts SET seen_on = ? WHERE id = ?').bind(day, row.id).run();
  return readAccess(row.role, row.access);
}

interface Holder {
  user: DeskUser;
  notices: boolean;
}

/** Everyone with an account here that the settings don't name. */
async function holders(settings: AccessSettings, db: Database): Promise<Holder[]> {
  const { results } = await db
    .prepare('SELECT a.email, a.notices, r.id AS role, r.access FROM staff_accounts a JOIN staff_roles r ON r.id = a.role WHERE a.ended_at IS NULL ORDER BY a.id')
    .all<{ email: string; notices: number; role: string; access: string }>();
  return results.filter((r) => !listedUser(settings, r.email)).map((r) => ({ user: { who: r.email, canAct: true, access: readAccess(r.role, r.access) }, notices: r.notices === 1 }));
}

/** Everyone who can open the desk: the people the settings name, then the accounts here. */
export async function everyone(settings: AccessSettings, db: Database): Promise<DeskUser[]> {
  const listed = [...staffList(settings), ...requestsList(settings)].map((email) => listedUser(settings, email)!);
  return [...listed, ...(await holders(settings, db)).map((h) => h.user)];
}

/** Whose private inbox takes mail: people who can work in the board room. */
export async function inboxOwners(settings: AccessSettings, db: Database): Promise<string[]> {
  return (await everyone(settings, db)).filter((u) => opens(u, 'board', 'change')).map((u) => u.who);
}

/** Accounts here that get the email about a request, going by what they may read. */
export async function accountsToTell(settings: AccessSettings, db: Database, req: { kind: string; board_only: string | null }): Promise<string[]> {
  return (await holders(settings, db))
    .filter((h) => h.notices && (opens(h.user, 'requests') || (req.kind === 'architectural' && opens(h.user, 'reviews'))) && !(req.board_only && sharedOnly(h.user)))
    .map((h) => h.user.who);
}

/** Accounts here that get the email when a neighbor reports something: whoever can settle it. */
export async function reportCheckers(settings: AccessSettings, db: Database): Promise<string[]> {
  return (await holders(settings, db)).filter((h) => h.notices && opens(h.user, 'neighbors', 'change')).map((h) => h.user.who);
}

// ---- Accounts

export async function listAccounts(db: Database): Promise<AccountRow[]> {
  return (await db.prepare(`SELECT ${FIELDS} FROM staff_accounts ORDER BY ended_at IS NOT NULL, ended_at DESC, name = '', name COLLATE NOCASE, email`).all<AccountRow>()).results;
}

export async function getAccount(db: Database, id: number): Promise<AccountRow | null> {
  return db.prepare(`SELECT ${FIELDS} FROM staff_accounts WHERE id = ?`).bind(id).first<AccountRow>();
}

export const accountFor = (db: Database, email: string): Promise<AccountRow | null> =>
  db.prepare(`SELECT ${FIELDS} FROM staff_accounts WHERE email = ? AND ended_at IS NULL`).bind(email).first<AccountRow>();

const line = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

export function readAccount(form: FormData | URLSearchParams): AccountText {
  return { email: line(form.get('email')).slice(0, 300), name: line(form.get('name')).slice(0, 200), role: String(form.get('role') || '').slice(0, 60), notices: form.get('notices') === '1' };
}

export function accountProblems(t: AccountText, roles: Role[]): string[] {
  const problems: string[] = [];
  if (!normalizeEmail(t.email)) problems.push('Give one email address, such as name@example.org.');
  if (t.name.length > ACCOUNT_MAX.name) problems.push(`Keep the name to ${ACCOUNT_MAX.name} characters.`);
  if (!roles.some((r) => r.id === t.role)) problems.push('Choose a role.');
  return problems;
}

/**
 * The request form promises that a request sent to only the board stays from the manager. So while
 * there are such requests, the manager's own address can't hold a role that opens them.
 */
export async function breaksPromise(db: Database, managerEmail: string | undefined, email: string, access: Access): Promise<string | null> {
  if (!managerEmail || access.private === 'none' || lower(managerEmail) !== email) return null;
  const n = (await db.prepare("SELECT COUNT(*) AS n FROM requests WHERE board_only = 'sender'").first<{ n: number }>())?.n || 0;
  if (!n) return null;
  return `${n === 1 ? 'One request was' : `${n} requests were`} sent to only the board, and the form promised that the manager can't read ${n === 1 ? 'it' : 'them'}. ${email} is the manager's address, so choose a role that leaves "${AREAS.private.name}" closed.`;
}

// The same promise, checked by the database as each change is saved: a request and a role can be saved at the same moment.
const PROMISED = "EXISTS (SELECT 1 FROM requests WHERE board_only = 'sender')";
const OPENS_PRIVATE = `(r.id = '${ADMIN}' OR COALESCE(json_extract(r.access, '$.private'), 'none') <> 'none')`;
/** Giving this role to this address keeps the promise. Takes the manager's address, the person's and the role. */
const KEEPS_PROMISE = `NOT (? = ? AND ${PROMISED} AND EXISTS (SELECT 1 FROM staff_roles r WHERE r.id = ? AND ${OPENS_PRIVATE}))`;
const lower = (email: string | undefined) => (email || '').trim().toLowerCase();
/** The role can be given: it's still as it was read, since what else has to change depends on what it opens, and it keeps the promise. */
const MAY_HOLD = `EXISTS (SELECT 1 FROM staff_roles WHERE id = ? AND rev = ?) AND ${KEEPS_PROMISE}`;
const mayHold = (role: Role, email: string, manager: string | undefined) => [role.id, role.rev, lower(manager), email, role.id];

/** What has to hold as a request for only the board is saved: the manager has no role that opens it. The settings can't change meanwhile. */
export function keptFromManager(settings: AccessSettings, managerEmail: string | undefined): { sql: string; values: unknown[] } {
  const manager = lower(managerEmail);
  if (!manager || listedUser(settings, manager)) return { sql: '1', values: [] };
  return { sql: `NOT EXISTS (SELECT 1 FROM staff_accounts a JOIN staff_roles r ON r.id = a.role WHERE a.email = ? AND a.ended_at IS NULL AND ${OPENS_PRIVATE})`, values: [manager] };
}

/** Gives someone access. Null when they have it already, when the role changed meanwhile, or when it would break the promise to senders. Someone who had it before gets their old line back. */
export async function addAccount(db: Database, t: AccountText, role: Role, actor: string, manager?: string, now = new Date()): Promise<number | null> {
  const at = stamp(now);
  const email = normalizeEmail(t.email)!;
  const may = mayHold(role, email, manager);
  const [, added] = await db.batch<{ id: number }>([
    db.prepare(`${LOG} SELECT ?, ?, 'access:add', ? WHERE NOT EXISTS (SELECT 1 FROM staff_accounts WHERE email = ? AND ended_at IS NULL) AND ${MAY_HOLD}`).bind(at, actor, `${email}: ${role.name}`, email, ...may),
    db
      .prepare(
        `INSERT INTO staff_accounts (email, name, role, notices, added_at, added_by) SELECT ?, ?, ?, ?, ?, ? WHERE ${MAY_HOLD}
         ON CONFLICT(email) DO UPDATE SET name = excluded.name, role = excluded.role, notices = excluded.notices, added_at = excluded.added_at, added_by = excluded.added_by,
           seen_on = NULL, ended_at = NULL, ended_by = NULL, rev = rev + 1 WHERE staff_accounts.ended_at IS NOT NULL
         RETURNING id`,
      )
      .bind(email, t.name, role.id, t.notices ? 1 : 0, at, actor, ...may),
  ]);
  return added.results[0]?.id ?? null;
}

/** Saves a new name, role or choice about emails, unless someone else did first, the role changed meanwhile, or it would break the promise to senders. */
export async function changeAccount(db: Database, a: AccountRow, t: AccountText, role: Role, seen: number, actor: string, manager?: string, now = new Date()): Promise<boolean> {
  const at = stamp(now);
  const same = `WHERE id = ? AND rev = ? AND ended_at IS NULL AND ${MAY_HOLD}`;
  const itself = [a.id, seen, ...mayHold(role, a.email, manager)];
  const said = [role.id !== a.role ? `now ${role.name}` : '', t.name !== a.name ? 'name changed' : '', Number(t.notices) !== a.notices ? `request emails ${t.notices ? 'on' : 'off'}` : ''].filter(Boolean).join(', ');
  if (!said) return true;
  const done = await db.batch<{ id: number }>([
    db.prepare(`${LOG} SELECT ?, ?, 'access:change', ? FROM staff_accounts ${same}`).bind(at, actor, `${a.email}: ${said}`, ...itself),
    ...(opensBoard(role.access) ? [] : closeBoardLinks(db, `SELECT email FROM staff_accounts ${same}`, itself, actor, at)),
    db.prepare(`UPDATE staff_accounts SET name = ?, role = ?, notices = ?, rev = rev + 1 ${same} RETURNING id`).bind(t.name, role.id, t.notices ? 1 : 0, ...itself),
  ]);
  return done[done.length - 1].results.length > 0;
}

/** Takes someone's access away, with what works without signing in: their calendar links, their inbox's address and the board's addresses they hold. */
export async function endAccount(db: Database, a: AccountRow, actor: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  const still = 'WHERE id = ? AND ended_at IS NULL';
  await db.batch([
    db.prepare(`${LOG} SELECT ?, ?, 'access:end', email FROM staff_accounts ${still}`).bind(at, actor, a.id),
    ...closeBoardLinks(db, `SELECT email FROM staff_accounts ${still}`, [a.id], actor, at),
    ...takeOffices(db, `SELECT email FROM staff_accounts ${still}`, [a.id], actor, at),
    db.prepare(`UPDATE staff_accounts SET ended_at = ?, ended_by = ?, rev = rev + 1 ${still}`).bind(at, actor, a.id),
  ]);
}

const opensBoard = (access: Access) => access.board !== 'none';

/** Turns off what lets people in without signing in, for the emails `who` picks out. */
function closeBoardLinks(db: Database, who: string, values: unknown[], actor: string, at: string): Statement[] {
  return [
    db.prepare(`UPDATE calendar_feeds SET turned_off_at = ?, turned_off_by = ? WHERE turned_off_at IS NULL AND created_by IN (${who})`).bind(at, actor, ...values),
    db.prepare(`UPDATE intake_addresses SET turned_off_at = ? WHERE turned_off_at IS NULL AND owner IN (${who})`).bind(at, ...values),
  ];
}

/** How many live calendar links someone made. They stop with their access. */
export async function calendarLinks(db: Database, email: string): Promise<number> {
  return (await db.prepare('SELECT COUNT(*) AS n FROM calendar_feeds WHERE created_by = ? AND turned_off_at IS NULL').bind(email).first<{ n: number }>())?.n || 0;
}

/** How long a change to Cloudflare's list may take before the next person's turn, in seconds. Longer than both of its calls can. */
const TURN = 60;
const WAIT = { tries: 10, ms: 400 };

/**
 * Changes Cloudflare's sign-in list one at a time. Saving it replaces the whole list, so two changes at
 * once would undo each other.
 */
export async function inTurn<T>(db: Database, work: () => Promise<T>): Promise<T | { problem: string }> {
  const holder = crypto.randomUUID();
  const mine = () =>
    db
      .prepare(`INSERT INTO signin_list_turn (id, holder, until) VALUES (1, ?, unixepoch() + ${TURN}) ON CONFLICT(id) DO UPDATE SET holder = excluded.holder, until = excluded.until WHERE until <= unixepoch() RETURNING id`)
      .bind(holder)
      .first<{ id: number }>();
  for (let tries = 1; !(await mine()); tries++) {
    if (tries >= WAIT.tries) return { problem: "Someone else is changing Cloudflare's list right now. Try again in a minute." };
    await new Promise((done) => setTimeout(done, WAIT.ms));
  }
  try {
    return await work();
  } finally {
    await db.prepare('DELETE FROM signin_list_turn WHERE holder = ?').bind(holder).run();
  }
}

/** Remembers that the app put someone on the sign-in list or took them off it. Without `said`, someone else already had. */
export async function noteListed(db: Database, id: number, listed: boolean, said: string, actor: string, now = new Date()): Promise<void> {
  await db.batch([
    db.prepare('UPDATE staff_accounts SET listed = ? WHERE id = ?').bind(listed ? 1 : 0, id),
    ...(said ? [db.prepare(`${LOG} VALUES (?, ?, ?, ?)`).bind(stamp(now), actor, listed ? 'access:list' : 'access:unlist', said)] : []),
  ]);
}

// ---- Roles

const ROLE = `SELECT r.id, r.name, r.about, r.access, r.rev, r.updated_at, r.updated_by,
    (SELECT COUNT(*) FROM staff_accounts a WHERE a.role = r.id AND a.ended_at IS NULL) AS people FROM staff_roles r`;
type RawRole = Omit<Role, 'access'> & { access: string };
const asRole = (r: RawRole): Role => ({ ...r, access: readAccess(r.id, r.access) });

/** Every role: the ones the site came with first, then the board's own. */
export async function listRoles(db: Database): Promise<Role[]> {
  return (await db.prepare(`${ROLE} ORDER BY r.rowid`).all<RawRole>()).results.map(asRole);
}

export async function getRole(db: Database, id: string): Promise<Role | null> {
  const r = await db.prepare(`${ROLE} WHERE r.id = ?`).bind(id).first<RawRole>();
  return r && asRole(r);
}

/** What the form says. A part of the desk it didn't ask about, because this site doesn't use it, stays as it was. */
export function readRole(form: FormData, before?: Access): RoleText {
  const access = Object.fromEntries(Object.keys(AREAS).map((a) => [a, 'none'])) as Access;
  for (const a of ROLE_AREAS) {
    const level = (form.get(`area-${a}`) ?? before?.[a] ?? 'none') as Level;
    if (LEVELS.includes(level)) access[a] = level;
  }
  return { name: line(form.get('name')).slice(0, 200), about: line(form.get('about')).slice(0, 600), access };
}

export function roleProblems(t: RoleText, others: Role[]): string[] {
  const problems: string[] = [];
  if (t.name.length < 2) problems.push('Give the role a name.');
  if (t.name.length > ACCOUNT_MAX.role) problems.push(`Keep the name to ${ACCOUNT_MAX.role} characters.`);
  if (t.about.length > ACCOUNT_MAX.about) problems.push(`Keep the description to ${ACCOUNT_MAX.about} characters.`);
  if (others.some((r) => r.name.toLowerCase() === t.name.toLowerCase())) problems.push('Another role has that name.');
  if (t.access.private !== 'none' && t.access.requests === 'none' && t.access.reviews === 'none') problems.push(`"${AREAS.private.name}" needs "${AREAS.requests.name}" or "${AREAS.reviews.name}" as well.`);
  if (ROLE_AREAS.every((a) => t.access[a] === 'none')) problems.push('Open at least one part of the desk.');
  return problems;
}

/** Only what's open is written down, so a new part of the desk starts closed for every role. */
const kept = (access: Access) => JSON.stringify(Object.fromEntries(ROLE_AREAS.filter((a) => access[a] !== 'none').map((a) => [a, access[a]])));

export async function addRole(db: Database, t: RoleText, actor: string, now = new Date()): Promise<string> {
  const at = stamp(now);
  const id = `r-${[...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  await db.batch([
    db.prepare(`${LOG} VALUES (?, ?, 'access:role-add', ?)`).bind(at, actor, t.name),
    db.prepare('INSERT INTO staff_roles (id, name, about, access, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)').bind(id, t.name, t.about, kept(settled(t.access)), at, actor),
  ]);
  return id;
}

/** What changed between two versions of a role, in words for the list of changes. */
function roleChange(before: Role, t: RoleText): string {
  const words: Record<Level, string> = { none: 'closed', look: 'look', change: 'change' };
  const access = settled(t.access);
  const areas = ROLE_AREAS.filter((a) => access[a] !== before.access[a]).map((a) => `${AREAS[a].name} ${a === 'private' && access[a] !== 'none' ? 'open' : words[access[a]]}`);
  return [t.name !== before.name ? `renamed from ${before.name}` : '', ...areas, !areas.length && t.about !== before.about ? 'description changed' : ''].filter(Boolean).join(', ');
}

/** Saves a role, unless someone else did first or it would break the promise to senders. */
export async function saveRole(db: Database, role: Role, t: RoleText, seen: number, actor: string, manager?: string, now = new Date()): Promise<boolean> {
  const at = stamp(now);
  const said = roleChange(role, t);
  if (!said) return true;
  const promise = settled(t.access).private === 'none' ? '' : ` AND NOT (${PROMISED} AND EXISTS (SELECT 1 FROM staff_accounts a WHERE a.email = ? AND a.role = staff_roles.id AND a.ended_at IS NULL))`;
  const same = `WHERE id = ? AND rev = ?${promise}`;
  const itself = [role.id, seen, ...(promise ? [lower(manager)] : [])];
  const done = await db.batch<{ id: string }>([
    db.prepare(`${LOG} SELECT ?, ?, 'access:role', ? FROM staff_roles ${same}`).bind(at, actor, `${t.name}: ${said}`, ...itself),
    ...(opensBoard(t.access) ? [] : closeBoardLinks(db, `SELECT email FROM staff_accounts WHERE ended_at IS NULL AND role IN (SELECT id FROM staff_roles ${same})`, itself, actor, at)),
    db.prepare(`UPDATE staff_roles SET name = ?, about = ?, access = ?, rev = rev + 1, updated_at = ?, updated_by = ? ${same} RETURNING id`).bind(t.name, t.about, kept(settled(t.access)), at, actor, ...itself),
  ]);
  return done[done.length - 1].results.length > 0;
}

/** Deletes a role nobody holds. False when someone does. */
export async function deleteRole(db: Database, role: Role, actor: string, now = new Date()): Promise<boolean> {
  const free = 'WHERE id = ? AND NOT EXISTS (SELECT 1 FROM staff_accounts a WHERE a.role = staff_roles.id AND a.ended_at IS NULL)';
  const [, gone] = await db.batch<{ id: string }>([
    db.prepare(`${LOG} SELECT ?, ?, 'access:role-remove', name FROM staff_roles ${free}`).bind(stamp(now), actor, role.id),
    db.prepare(`DELETE FROM staff_roles ${free} RETURNING id`).bind(role.id),
  ]);
  return gone.results.length > 0;
}

// ---- What changed

/** The newest changes to who gets in and what they can do. With an email, that person's alone. */
export async function accessChanges(db: Database, email = '', limit = 20): Promise<AccessChange[]> {
  const about = email ? 'AND (target = ? OR substr(target, 1, ?) = ?)' : '';
  const values = email ? [email, email.length + 1, `${email}:`] : [];
  return (await db.prepare(`SELECT at, actor, action, target FROM audit_log WHERE action LIKE 'access:%' ${about} ORDER BY id DESC LIMIT ?`).bind(...values, limit).all<AccessChange>()).results;
}
