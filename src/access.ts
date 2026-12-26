// Staff sign-in through Cloudflare Access. Access sits in front of the staff pages and
// passes a signed token (JWT) in the Cf-Access-Jwt-Assertion header. The app checks that
// token itself, so a mistake in the Access setup can't open the desk on its own.
// Docs: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/

import { sharedOnly, type Access, type DeskUser } from './roles.ts';

export { mayOpenDesk, type DeskUser } from './roles.ts';

export interface AccessSettings {
  /** Your Access team address, such as https://example.cloudflareaccess.com */
  teamDomain?: string;
  /** The Application Audience (AUD) tag of the Access application. */
  audience?: string;
  /** Comma-separated emails allowed to use the staff desk. */
  staffEmails?: string;
  /**
   * Comma-separated emails that open the requests desk and nothing else on the staff desk,
   * such as a community manager's. Someone on both lists gets this smaller access.
   */
  requestStaffEmails?: string;
  /**
   * Comma-separated Access service token client IDs (they end in ".access") that may
   * look at the desk but never change anything. For debugging while a site holds only
   * test requests; leave empty otherwise.
   */
  viewerTokens?: string;
  /** Local development only: act as this staff email when the request comes from localhost. */
  devStaffEmail?: string;
  /**
   * What someone on neither list opens, from the accounts the site keeps itself (src/accounts.ts), or
   * null. The lists come first, so nothing saved on the site can lock out the people named in them.
   */
  roleOf?: (email: string) => Promise<Access | null>;
}

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

type KeyFetcher = (url: string) => Promise<{ keys: Jwk[] }>;

/** Where Cloudflare passes on who signed in. */
export const ACCESS_HEADER = 'cf-access-jwt-assertion';

const keyCache = new Map<string, { at: number; keys: Jwk[] }>();

const defaultFetcher: KeyFetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load Access keys (${res.status})`);
  return (await res.json()) as { keys: Jwk[] };
};

function b64urlBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function b64urlJson<T>(s: string): T {
  return JSON.parse(new TextDecoder().decode(b64urlBytes(s))) as T;
}

async function keysFor(teamDomain: string, fetcher: KeyFetcher): Promise<Jwk[]> {
  const url = `${teamDomain.replace(/\/+$/, '')}/cdn-cgi/access/certs`;
  const cached = keyCache.get(url);
  if (cached && Date.now() - cached.at < 3_600_000) return cached.keys;
  const { keys } = await fetcher(url);
  keyCache.set(url, { at: Date.now(), keys });
  return keys;
}

/** People the settings let into the whole desk. */
export function staffList(settings: AccessSettings): string[] {
  const requestsOnly = requestsList(settings);
  return listOf(settings.staffEmails).filter((email) => !requestsOnly.includes(email));
}

/** People the settings let into requests and nothing else. */
export const requestsList = (settings: AccessSettings): string[] => listOf(settings.requestStaffEmails);

/** Someone the settings name, or null. */
export function listedUser(settings: AccessSettings, email: string): DeskUser | null {
  if (requestsList(settings).includes(email)) return { who: email, canAct: true, requestsOnly: true };
  return staffList(settings).includes(email) ? { who: email, canAct: true } : null;
}

async function staffMember(settings: AccessSettings, email: string): Promise<DeskUser | null> {
  const listed = listedUser(settings, email);
  if (listed) return listed;
  const access = await settings.roleOf?.(email);
  return access ? { who: email, canAct: true, access } : null;
}

/**
 * Whether the request form may offer "only the board". It says the manager won't see the request, so it
 * is offered only when that is true: someone on the desk can read such a request, and the manager can't.
 */
export function canKeepToBoard(staff: DeskUser[], managerEmail?: string): boolean {
  const board = staff.filter((u) => !sharedOnly(u));
  if (!board.length || (!managerEmail && board.length === staff.length)) return false;
  return !managerEmail || !board.some((u) => u.who === managerEmail.trim().toLowerCase());
}

function listOf(value?: string): string[] {
  return (value || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

interface Claims {
  aud: string | string[];
  iss: string;
  exp: number;
  nbf?: number;
  email?: string;
  common_name?: string;
}

/** Checks the Access token's signature, audience, issuer and dates. Null if any check fails. */
async function verifiedClaims(request: Request, settings: AccessSettings, fetcher: KeyFetcher, now: number): Promise<Claims | null> {
  if (!settings.teamDomain || !settings.audience) return null;
  const token = request.headers.get(ACCESS_HEADER);
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = b64urlJson<{ alg: string; kid: string }>(parts[0]);
    const claims = b64urlJson<Claims>(parts[1]);
    if (header.alg !== 'RS256') return null;
    const jwk = (await keysFor(settings.teamDomain, fetcher)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(settings.audience)) return null;
    if (claims.iss !== settings.teamDomain.replace(/\/+$/, '')) return null;
    const secs = Math.floor(now / 1000);
    if (!(claims.exp > secs) || (claims.nbf && claims.nbf > secs + 60)) return null;
    return claims;
  } catch {
    return null;
  }
}

/**
 * Returns who is at the desk, or null. People on a staff list or with a role may act; `mayOpenDesk`
 * says where. A service token on the viewer list may only look. Null means: not signed in through
 * Access, a token that fails any check, or someone with no access here.
 */
export async function deskUser(request: Request, settings: AccessSettings, fetcher: KeyFetcher = defaultFetcher, now = Date.now()): Promise<DeskUser | null> {
  const host = new URL(request.url).hostname;
  if (settings.devStaffEmail && (host === 'localhost' || host === '127.0.0.1')) {
    return staffMember(settings, settings.devStaffEmail.toLowerCase());
  }
  const claims = await verifiedClaims(request, settings, fetcher, now);
  if (!claims) return null;
  const email = (claims.email || '').toLowerCase();
  if (email) return staffMember(settings, email);
  const token = (claims.common_name || '').toLowerCase();
  if (token && listOf(settings.viewerTokens).includes(token)) return { who: `service token ${token.slice(0, 8)}… (read-only)`, canAct: false };
  return null;
}

/** The email of someone the settings let into the whole desk, or null. */
export async function staffEmail(request: Request, settings: AccessSettings, fetcher: KeyFetcher = defaultFetcher, now = Date.now()): Promise<string | null> {
  const user = await deskUser(request, settings, fetcher, now);
  return user?.canAct && !user.requestsOnly && !user.access ? user.who : null;
}
