import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deskUser, mayOpenDesk, staffEmail, staffList } from '../src/access.ts';
import { handle } from '../src/index.ts';
import { testDatabase } from './helpers/d1.ts';
import { withoutSwitch } from './helpers/look.ts';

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

// Each test below uses its own team address, because Access keys are cached per address.
test('a service token on the viewer list can look at the desk but not act', async () => {
  const { sign, fetcher } = await setup();
  const t = 'https://viewer.cloudflareaccess.com';
  const s = { teamDomain: t, audience: aud, staffEmails: 'manager@example.org', viewerTokens: 'ABC123.access' };
  const tokenClaims = { aud: [aud], iss: t, common_name: 'abc123.access', exp: Math.floor(Date.now() / 1000) + 600 };
  const user = await deskUser(req(await sign(tokenClaims)), s, fetcher);
  assert.equal(user?.canAct, false);
  assert.match(user!.who, /read-only/);
  assert.equal(await staffEmail(req(await sign(tokenClaims)), s, fetcher), null, 'a viewer is not staff');
  assert.equal(await deskUser(req(await sign({ ...tokenClaims, common_name: 'other.access' })), s, fetcher), null, 'not on the viewer list');
  assert.equal(await deskUser(req(await sign(tokenClaims)), { ...s, viewerTokens: undefined }, fetcher), null, 'no viewer list');
  assert.equal(await deskUser(req(await sign({ ...tokenClaims, email: 'neighbor@example.org' })), s, fetcher), null, 'a person not on the staff list');
  assert.deepEqual(await deskUser(req(await sign({ ...tokenClaims, common_name: undefined, email: 'manager@example.org' })), s, fetcher), { who: 'manager@example.org', canAct: true });
});

test('the desk shows a viewer requests without forms and refuses their posts', async () => {
  const { sign, fetcher } = await setup();
  const t = 'https://desk-viewer.cloudflareaccess.com';
  const env = { DB: testDatabase(), ACCESS_TEAM_DOMAIN: t, ACCESS_AUD: aud, STAFF_EMAILS: 'manager@example.org', DESK_VIEWER_TOKENS: 'abc123.access' };
  const claims = { aud: [aud], iss: t, common_name: 'abc123.access', exp: Math.floor(Date.now() / 1000) + 600 };
  await deskUser(req(await sign(claims)), { teamDomain: t, audience: aud }, fetcher); // loads this team's keys into the cache
  const site = 'https://demo.example';
  const sent = await handle(new Request(`${site}/request`, { method: 'POST', headers: { origin: site, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ kind: 'question', title: 'Viewer test', body: 'Hello', email: 'owner@example.org' }) }), env);
  assert.equal(sent.status, 303);
  const headers = { 'cf-access-jwt-assertion': await sign(claims) };
  const list = await (await handle(new Request(`${site}/desk`, { headers }), env)).text();
  assert.match(list, /Viewer test/);
  const page = await (await handle(new Request(`${site}/desk/r/Q-0001`, { headers }), env)).text();
  assert.match(page, /Read-only view/);
  assert.doesNotMatch(withoutSwitch(page), /<form method="post"|<form class="stack" method="post"/);
  const post = await handle(new Request(`${site}/desk/r/Q-0001`, { method: 'POST', headers: { ...headers, origin: site, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'note', text: 'x' }) }), env);
  assert.equal(post.status, 403);
});

test('someone on the requests-only list gets that access, even when also on the staff list', async () => {
  const { sign, fetcher } = await setup();
  const t = 'https://requests-only.cloudflareaccess.com';
  const s = { teamDomain: t, audience: aud, staffEmails: 'board@example.org, both@example.org', requestStaffEmails: ' Manager@example.org,both@example.org' };
  const as = async (email: string) => deskUser(req(await sign({ ...good, iss: t, email })), s, fetcher);
  assert.deepEqual(await as('board@example.org'), { who: 'board@example.org', canAct: true });
  assert.deepEqual(await as('MANAGER@example.org'), { who: 'manager@example.org', canAct: true, requestsOnly: true });
  assert.deepEqual(await as('both@example.org'), { who: 'both@example.org', canAct: true, requestsOnly: true });
  assert.equal(await as('neighbor@example.org'), null);
  assert.deepEqual(staffList(s), ['board@example.org']);
  assert.equal(await staffEmail(req(await sign({ ...good, iss: t, email: 'manager@example.org' })), s, fetcher), null, 'not whole-desk staff');
});

test('a requests-only sign-in opens the requests desk and no other address on it', () => {
  const manager = { who: 'manager@example.org', canAct: true, requestsOnly: true };
  for (const path of ['/desk', '/desk/requests', '/desk/r/M-0001', '/desk/r/M-0001/f/f_abcdefghijklmnop']) assert.equal(mayOpenDesk(manager, path), true, path);
  for (const path of ['/desk/', '/desk/new-page', '/desk/requests/', '/desk/requests/M-0001', '/desk/r', '/desk/r/', '/desk/r/M-0001/', '/desk/r/M-0001/extra', '/desk/r/M-0001/f/a/b', '/desk/r/../board', '/desk/r/M-0001%2F..%2Fboard', '/desk/board']) assert.equal(mayOpenDesk(manager, path), false, path);
  assert.equal(mayOpenDesk({ who: 'board@example.org', canAct: true }, '/desk/board'), true);
});
