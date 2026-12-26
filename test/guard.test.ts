import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { FORM_LIMIT_PROBLEM, passesTurnstile, turnstileKey } from '../src/guard.ts';
import { createSession, type OutgoingEmail } from '../src/signin.ts';
import type { AiBinding } from '../src/ask.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const SITE_KEY = '1x00000000000000000000AA';

const mailer = { sent: [] as OutgoingEmail[], async send(m: OutgoingEmail) { this.sent.push(m); return {}; } };
const noAi: AiBinding = { async run() { throw new Error('the AI should not be reached'); } };

function limiter(allow: boolean | 'broken') {
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }: { key: string }) {
      keys.push(key);
      if (allow === 'broken') throw new Error('limiter down');
      return { success: allow };
    },
  };
}

const post = (env: Env, path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.9', ...headers }, body: new URLSearchParams(fields) }), env, pack);
const get = (env: Env, path: string, headers: Record<string, string> = {}) => handle(new Request(`${origin}${path}`, { headers }), env, pack);

const gutter = { kind: 'maintenance', title: 'Loose gutter', body: 'The gutter is hanging loose.', urgency: 'soon' };
const count = async (env: Env) => (await env.DB!.prepare('SELECT COUNT(*) AS n FROM requests').first<{ n: number }>())!.n;

/** Swaps in a fake siteverify for one test. */
async function withVerify<T>(answer: (body: FormData) => Response | Promise<Response>, run: (calls: FormData[]) => Promise<T>): Promise<T> {
  const calls: FormData[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(url), 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const body = init!.body as FormData;
    calls.push(body);
    return answer(body);
  }) as typeof fetch;
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

const verified = (hostname = 'localhost') => () => Response.json({ success: true, hostname });

test('the form limit stops a busy visitor on the request form, messages and sign-in', async () => {
  const blocked = limiter(false);
  const env: Env = { DB: testDatabase(), FORM_LIMIT: blocked, EMAIL: mailer, EMAIL_FROM: 'app@example.org' };
  const res = await post(env, '/request', gutter);
  assert.equal(res.status, 429);
  assert.match(await res.text(), /several forms in the last minute/);
  assert.equal(await count(env), 0);
  assert.deepEqual(blocked.keys, ['request:203.0.113.9']);

  const signin = await post(env, '/signin', { email: 'owner@example.org' });
  assert.equal(signin.status, 429);
  assert.equal(mailer.sent.length, 0);

  const open: Env = { ...env, FORM_LIMIT: limiter(true) };
  const link = (await post(open, '/request', gutter)).headers.get('location')!.replace('?new=1', '');
  const message = await post(env, link, { message: 'More detail.' });
  assert.equal(message.headers.get('location'), `${link}?slow=1`);
  assert.match(await (await get(env, `${link}?slow=1`)).text(), /several messages in the last minute/);
  assert.doesNotMatch(await (await get(env, link)).text(), /More detail/);
});

test('a broken limiter lets forms through', async () => {
  const env: Env = { DB: testDatabase(), FORM_LIMIT: limiter('broken') };
  assert.equal((await post(env, '/request', gutter)).status, 303);
  assert.equal(FORM_LIMIT_PROBLEM.length > 0, true);
});

test('without Turnstile keys, pages load no script from anywhere else', async () => {
  const env: Env = { DB: testDatabase(), TURNSTILE_SITE_KEY: SITE_KEY };
  assert.equal(turnstileKey(env), null, 'a site key alone is not enough');
  const res = await get(env, '/request');
  assert.doesNotMatch(await res.text(), /cf-turnstile|<script(?! type="module" src="\/map\/viewer\/spot-)/, 'only the one for marking a spot');
  assert.match(res.headers.get('content-security-policy')!, /script-src 'self';/);
  assert.match((await get(env, '/faq/suggest')).headers.get('content-security-policy')!, /script-src 'none'/);
});

test('with Turnstile, the request form shows the check and only that page allows its script', async () => {
  const env: Env = { DB: testDatabase(), TURNSTILE_SITE_KEY: SITE_KEY, TURNSTILE_SECRET: 'secret-for-tests' };
  const res = await get(env, '/request');
  const body = await res.text();
  assert.match(body, new RegExp(`class="cf-turnstile" data-sitekey="${SITE_KEY}"`));
  assert.match(body, /<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>/);
  assert.match(body, /<noscript>/);
  const csp = res.headers.get('content-security-policy')!;
  assert.match(csp, /script-src 'self' https:\/\/challenges\.cloudflare\.com; frame-src https:\/\/challenges\.cloudflare\.com/);
  assert.doesNotMatch(csp, /'none'.*challenges|unsafe-eval/);
  assert.match((await get(env, '/')).headers.get('content-security-policy')!, /script-src 'none'/, 'other pages stay script-free');
});

test('a request without a passing check is kept on the form', async () => {
  const env: Env = { DB: testDatabase(), TURNSTILE_SITE_KEY: SITE_KEY, TURNSTILE_SECRET: 'secret-for-tests' };
  const missing = await post(env, '/request', gutter);
  assert.equal(missing.status, 422);
  const page = await missing.text();
  assert.match(page, /didn&#39;t finish/);
  assert.match(page, /Loose gutter/, 'answers are kept');
  assert.equal(await count(env), 0);

  await withVerify(() => Response.json({ success: false, 'error-codes': ['invalid-input-response'] }), async () => {
    assert.equal((await post(env, '/request', { ...gutter, 'cf-turnstile-response': 'bad' })).status, 422);
  });
  await withVerify(verified('elsewhere.example'), async () => {
    assert.equal((await post(env, '/request', { ...gutter, 'cf-turnstile-response': 'tok' })).status, 422, 'a token for another site fails');
  });
  await withVerify(() => { throw new Error('network down'); }, async () => {
    assert.equal((await post(env, '/request', { ...gutter, 'cf-turnstile-response': 'tok' })).status, 422, 'fails closed');
  });
  assert.equal(await count(env), 0);

  await withVerify(verified(), async (calls) => {
    assert.equal((await post(env, '/request', { ...gutter, 'cf-turnstile-response': 'good-token' })).status, 303);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].get('secret'), 'secret-for-tests');
    assert.equal(calls[0].get('response'), 'good-token');
    assert.equal(calls[0].get('remoteip'), '203.0.113.9');
  });
  assert.equal(await count(env), 1);
});

test('signed-in senders skip the check', async () => {
  const db = testDatabase();
  const env: Env = { DB: db, EMAIL: mailer, EMAIL_FROM: 'app@example.org', TURNSTILE_SITE_KEY: SITE_KEY, TURNSTILE_SECRET: 'secret-for-tests' };
  const session = await createSession(db, 'resident@example.org');
  const cookie = `__Host-session=${session}`;
  const form = await get(env, '/request', { cookie });
  assert.doesNotMatch(await form.text(), /cf-turnstile/);
  assert.match(form.headers.get('content-security-policy')!, /script-src 'self';/);
  assert.equal((await post(env, '/request', gutter, { cookie })).status, 303);
});

test('sign-in and Ask ask for the check too', async () => {
  const env: Env = { DB: testDatabase(), EMAIL: mailer, EMAIL_FROM: 'app@example.org', AI: noAi, TURNSTILE_SITE_KEY: SITE_KEY, TURNSTILE_SECRET: 'secret-for-tests' };
  assert.match(await (await get(env, '/signin')).text(), /cf-turnstile/);
  const signin = await post(env, '/signin', { email: 'owner@example.org' });
  assert.equal(signin.status, 422);
  assert.match(await signin.text(), /didn&#39;t finish/);
  assert.equal(mailer.sent.length, 0);

  // Only a question needs it. The empty page and a search don't.
  for (const path of ['/ask', '/ask?q=gutters']) {
    const plain = await get(env, path);
    assert.doesNotMatch(await plain.text(), /cf-turnstile/, path);
    assert.doesNotMatch(plain.headers.get('content-security-policy')!, /cloudflare/, path);
  }
  const askForm = await get(env, '/ask?q=How+tall+can+a+fence+be%3F');
  assert.match(await askForm.text(), /<form class="full" method="post" action="\/ask">[^\n]*class="cf-turnstile"[^>]* data-appearance="interaction-only"/);
  assert.match(askForm.headers.get('content-security-policy')!, /script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
  assert.match(askForm.headers.get('content-security-policy')!, /frame-src https:\/\/challenges\.cloudflare\.com/);
  const asked = await post(env, '/ask', { q: 'How tall can a fence be?' });
  assert.equal(asked.status, 422);
  assert.match(await asked.text(), /The check that you're a person didn't finish/);
});

test('passesTurnstile rejects oversized tokens without calling Cloudflare', async () => {
  const env = { TURNSTILE_SITE_KEY: SITE_KEY, TURNSTILE_SECRET: 's' };
  const form = new FormData();
  form.set('cf-turnstile-response', 'x'.repeat(3000));
  let called = false;
  const ok = await passesTurnstile(env, new Request(origin), form, (async () => { called = true; return Response.json({ success: true }); }) as typeof fetch);
  assert.equal(ok, false);
  assert.equal(called, false);
});
