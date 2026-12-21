import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staffEmail } from '../src/access.ts';

const team = 'https://demo.cloudflareaccess.com';
const aud = 'demo-audience-tag';

const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

async function setup() {
  const pair = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  const sign = async (claims: Record<string, unknown>, kid = 'k1') => {
    const head = enc({ alg: 'RS256', kid });
    const body = enc(claims);
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${Buffer.from(sig).toString('base64url')}`;
  };
  const fetcher = async () => ({ keys: [{ kid: 'k1', kty: 'RSA', n: jwk.n!, e: jwk.e! }] });
  return { sign, fetcher };
}

const settings = { teamDomain: team, audience: aud, staffEmails: 'manager@example.org, Board@example.org' };
const req = (token?: string, host = 'demo.example') => new Request(`https://${host}/desk`, { headers: token ? { 'cf-access-jwt-assertion': token } : {} });
const good = { aud: [aud], iss: team, email: 'board@example.org', exp: Math.floor(Date.now() / 1000) + 600 };

test('a valid Access token for someone on the staff list signs them in', async () => {
  const { sign, fetcher } = await setup();
  assert.equal(await staffEmail(req(await sign(good)), settings, fetcher), 'board@example.org');
});

test('tokens that fail any check are refused', async () => {
  const { sign, fetcher } = await setup();
  const cases: Array<[string, Record<string, unknown>]> = [
    ['wrong audience', { ...good, aud: ['other'] }],
    ['wrong issuer', { ...good, iss: 'https://evil.cloudflareaccess.com' }],
    ['expired', { ...good, exp: Math.floor(Date.now() / 1000) - 5 }],
    ['not on the staff list', { ...good, email: 'neighbor@example.org' }],
  ];
  for (const [name, claims] of cases) assert.equal(await staffEmail(req(await sign(claims)), settings, fetcher), null, name);
  const token = await sign(good);
  const tampered = token.split('.');
  tampered[1] = enc({ ...good, email: 'manager@example.org' });
  assert.equal(await staffEmail(req(tampered.join('.')), settings, fetcher), null, 'tampered');
  assert.equal(await staffEmail(req(await sign(good, 'unknown-key')), settings, fetcher), null, 'unknown key');
  assert.equal(await staffEmail(req(), settings, fetcher), null, 'no token');
  assert.equal(await staffEmail(req(token), { ...settings, audience: undefined }, fetcher), null, 'not configured');
});

test('the local development shortcut works only on localhost', async () => {
  const dev = { staffEmails: 'manager@example.org', devStaffEmail: 'manager@example.org' };
  assert.equal(await staffEmail(req(undefined, 'localhost:8787'), dev), 'manager@example.org');
  assert.equal(await staffEmail(req(undefined, 'demo.example'), dev), null);
});
