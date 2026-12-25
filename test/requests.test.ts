import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { KINDS } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';

function envWithDb(): Env {
  return { DB: testDatabase(), STAFF_EMAILS: 'manager@example.org', DEV_STAFF_EMAIL: 'manager@example.org' };
}

const post = (env: Env, path: string, fields: Record<string, string>, from = origin) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin: from, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack);
const get = (env: Env, path: string, host = origin) => handle(new Request(`${host}${path}`), env, pack);

const maintenance = { kind: 'maintenance', title: 'Loose gutter', body: 'The gutter over the garage\nis hanging loose.', where: '12 Example Lane', urgency: 'soon', email: 'owner@example.org', part: 'gutters' };

async function send(env: Env, fields: Record<string, string> = maintenance) {
  const res = await post(env, '/request', fields);
  assert.equal(res.status, 303);
  return res.headers.get('location')!.replace('?new=1', '');
}

test('without a database the form says requests are not turned on', async () => {
  const body = await (await get({}, '/request')).text();
  assert.match(body, /aren't turned on/);
});

test('the form keeps answers and lists problems', async () => {
  const env = envWithDb();
  const res = await post(env, '/request', { kind: 'maintenance', title: '', body: 'It leaks <b>a lot</b>', email: 'not-an-email' });
  assert.equal(res.status, 422);
  const body = await res.text();
  assert.match(body, /Give the request a short title/);
  assert.match(body, /Check the email address/);
  assert.match(body, /It leaks &lt;b&gt;a lot&lt;\/b&gt;/);
});

test('a request gets a number, a private link and a history', async () => {
  const env = envWithDb();
  const link = await send(env);
  assert.match(link, /^\/r\/[A-Za-z0-9_-]{30,}$/);
  const page = await get(env, `${link}?new=1`);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(page.headers.get('referrer-policy'), 'same-origin');
  const body = await page.text();
  assert.match(body, /Request M-0001 is in/);
  assert.match(body, /Loose gutter/);
  assert.doesNotMatch(body, /owner@example.org/, 'contact details stay off the tracking page');
  assert.equal(await (await send(env)).length > 0, true);
  const second = await (await get(env, (await send(env)) + '?new=1')).text();
  assert.match(second, /M-0003/);
});

test('a guessed or broken link finds nothing', async () => {
  const env = envWithDb();
  await send(env);
  assert.equal((await get(env, '/r/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).status, 404);
});

test('forms from other sites and filled-in traps are refused', async () => {
  const env = envWithDb();
  assert.equal((await post(env, '/request', maintenance, 'https://elsewhere.example')).status, 403);
  assert.equal((await post(env, '/request', { ...maintenance, website: 'spam' })).status, 400);
});

test('the requester can add details, and sees replies but never internal notes', async () => {
  const env = envWithDb();
  const link = await send(env);
  assert.equal((await post(env, link, { message: 'Photos to follow.' })).status, 303);
  await post(env, '/desk/r/M-0001', { action: 'reply', text: 'A crew is booked for Tuesday.' });
  await post(env, '/desk/r/M-0001', { action: 'note', text: 'Owner called twice.' });
  await post(env, '/desk/r/M-0001', { action: 'status', status: 'scheduled' });
  const body = await (await get(env, link)).text();
  assert.match(body, /Photos to follow/);
  assert.match(body, /A crew is booked for Tuesday/);
  assert.match(body, /Work scheduled/);
  assert.doesNotMatch(body, /Owner called twice/);
  const deskPage = await (await get(env, '/desk/r/M-0001')).text();
  assert.match(deskPage, /Owner called twice/);
  assert.match(deskPage, /owner@example.org/);
});

test('the desk is for staff only', async () => {
  const env = envWithDb();
  assert.equal((await get(env, '/desk', 'https://demo.example')).status, 403);
  assert.equal((await post({ ...env, DEV_STAFF_EMAIL: 'neighbor@example.org' }, '/desk/r/M-0001', { action: 'note', text: 'x' })).status, 403);
  const list = await (await get(env, '/desk')).text();
  assert.match(list, /Signed in as <span>manager@example.org/);
});

test('staff can sign out, and so can someone with the wrong email', async () => {
  const env = { ...envWithDb(), ACCESS_TEAM_DOMAIN: 'https://team.example' };
  for (const path of ['/desk', '/desk/requests', '/desk/forms', '/desk/answers']) assert.match(await (await get(env, path)).text(), /Signed in as <span>manager@example\.org<\/span><\/p><a href="\/desk\/sign-out"/, path);
  const wrong = await get({ ...env, DEV_STAFF_EMAIL: 'neighbor@example.org' }, '/desk');
  assert.equal(wrong.status, 403);
  assert.match(await wrong.text(), /href="\/desk\/sign-out">Sign in with another email/);
  const out = await get({ ...env, DEV_STAFF_EMAIL: 'neighbor@example.org' }, '/desk/sign-out');
  assert.deepEqual([out.status, out.headers.get('location')], [303, '/cdn-cgi/access/logout']);
  assert.equal((await get(envWithDb(), '/desk/sign-out')).headers.get('location'), '/', 'with no Access in front there is nothing to sign out of');
});

test('a records request starts its legal clock on receipt', async () => {
  const env = envWithDb();
  await send(env, { kind: 'records', title: 'Last year\'s minutes', body: 'Please send the 2026 minutes.', urgency: 'routine' });
  const list = await (await get(env, '/desk/requests')).text();
  assert.match(list, /D-0001/);
  assert.match(list, /days left|due today/);
  const one = await (await get(env, '/desk/r/D-0001')).text();
  assert.match(one, /Records request/);
  assert.match(one, /C\.R\.S\. 38-33\.3-317/);
});

test('the architectural clock starts only when staff mark the application complete', async () => {
  const env = envWithDb();
  const link = await send(env, { kind: 'architectural', title: 'New front door', body: 'Fiberglass, same color.', urgency: 'routine' });
  let one = await (await get(env, '/desk/r/A-0001')).text();
  assert.match(one, /No deadlines running/);
  assert.match(one, /href="\/desk\/reviews\/A-0001">Open the review</, 'the review screen asks first what is missing');
  const plain = await (await handle(new Request(`${origin}/desk/r/A-0001`), env, { ...pack, reviews: undefined })).text();
  assert.match(plain, /Application is complete/, 'without the review screen the button is here');
  assert.equal((await post(env, '/desk/r/A-0001', { action: 'start-clock' })).status, 303);
  const again = await post(env, '/desk/r/A-0001', { action: 'start-clock' });
  assert.equal(again.status, 422);
  one = await (await get(env, '/desk/r/A-0001')).text();
  assert.match(one, /Architectural decision/);
  const tracking = await (await get(env, link)).text();
  assert.match(tracking, /Decision due by/);
  const clockId = /name="clock" value="(\d+)"/.exec(one)![1];
  assert.equal((await post(env, '/desk/r/A-0001', { action: 'stop-clock', clock: clockId })).status, 303);
  assert.match(await (await get(env, '/desk/r/A-0001')).text(), /stopped/);
});

test('staff text is escaped everywhere', async () => {
  const env = envWithDb();
  const link = await send(env, { ...maintenance, title: '<script>alert(1)</script>', name: '<a href="x">Sam</a>' });
  await post(env, '/desk/r/M-0001', { action: 'reply', text: '<img src=x onerror=alert(1)>' });
  const tracking = await (await get(env, link)).text();
  const deskPage = await (await get(env, '/desk/r/M-0001')).text();
  for (const page of [tracking, deskPage]) {
    assert.doesNotMatch(page, /<script>alert/);
    assert.doesNotMatch(page, /<img src=x/);
  }
  assert.doesNotMatch(deskPage, /<a href="x">/);
});

test('request letters are distinct and never look like digits', () => {
  const letters = Object.values(KINDS).map((k) => k.prefix);
  assert.equal(new Set(letters).size, letters.length);
  for (const l of letters) assert.match(l, /^[A-HJ-NP-Z]$/, `${l} can be misread`);
});
