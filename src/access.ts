// Staff sign-in through Cloudflare Access. Access sits in front of the staff pages and
// passes a signed token (JWT) in the Cf-Access-Jwt-Assertion header. The app checks that
// token itself, so a mistake in the Access setup can't open the desk on its own.
// Docs: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/

export interface AccessSettings {
  /** Your Access team address, such as https://example.cloudflareaccess.com */
  teamDomain?: string;
  /** The Application Audience (AUD) tag of the Access application. */
  audience?: string;
  /** Comma-separated emails allowed to use the staff desk. */
  staffEmails?: string;
  /** Local development only: act as this staff email when the request comes from localhost. */
  devStaffEmail?: string;
}

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

type KeyFetcher = (url: string) => Promise<{ keys: Jwk[] }>;

const keyCache = new Map<string, { at: number; keys: Jwk[] }>();

const defaultFetcher: KeyFetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load Access keys (${res.status})`);
  return (await res.json()) as { keys: Jwk[] };
};

function b64urlBytes(s: string): Uint8Array {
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

export function staffList(settings: AccessSettings): string[] {
  return (settings.staffEmails || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Returns the signed-in staff member's email, or null. Null means: not signed in through
 * Access, a token that fails any check, or an email that isn't on the staff list.
 */
export async function staffEmail(request: Request, settings: AccessSettings, fetcher: KeyFetcher = defaultFetcher, now = Date.now()): Promise<string | null> {
  const staff = staffList(settings);
  const host = new URL(request.url).hostname;
  if (settings.devStaffEmail && (host === 'localhost' || host === '127.0.0.1')) {
    const dev = settings.devStaffEmail.toLowerCase();
    return staff.includes(dev) ? dev : null;
  }
  if (!settings.teamDomain || !settings.audience) return null;
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = b64urlJson<{ alg: string; kid: string }>(parts[0]);
    const claims = b64urlJson<{ aud: string | string[]; iss: string; exp: number; nbf?: number; email?: string }>(parts[1]);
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
    const email = (claims.email || '').toLowerCase();
    return email && staff.includes(email) ? email : null;
  } catch {
    return null;
  }
}
