import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { checkCode, cookie, createSession, endAllSessions, linkEmail, newCode, readCookie, sessionCount, signinEmail, startSignin, useLink, type OutgoingEmail } from '../src/signin.ts';
import { cleanAddress, paintGroupFor, paintStreets, splitAddress } from '../src/homes.ts';
import { validatePack } from '../src/validate.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';

function fakeMailer(error?: unknown) {
  const sent: OutgoingEmail[] = [];
  return {
    sent,
    async send(message: OutgoingEmail) {
      if (error) throw error;
      sent.push(message);
      return { messageId: `m${sent.length}` };
    },
  };
}

function setup(extra: Partial<Env> = {}) {
  const mailer = fakeMailer();
  const db = testDatabase();
  const env: Env = { DB: db, EMAIL: mailer, EMAIL_FROM: 'signin@example.org', STAFF_EMAILS: 'manager@example.org', DEV_STAFF_EMAIL: 'manager@example.org', ...extra };
  return { env, db, mailer };
}

type Jar = Record<string, string>;

function call(env: Env, path: string, options: { fields?: Record<string, string>; jar?: Jar; from?: string; p?: Pack } = {}) {
  const headers: Record<string, string> = { origin: options.from || origin };
  const cookies = Object.entries(options.jar || {}).map(([k, v]) => `${k}=${v}`);
  if (cookies.length) headers.cookie = cookies.join('; ');
  if (options.fields) headers['content-type'] = 'application/x-www-form-urlencoded';
  const init: RequestInit = options.fields ? { method: 'POST', headers, body: new URLSearchParams(options.fields) } : { headers };
  return handle(new Request(`${origin}${path}`, init), env, options.p || pack);
}

/** Apply a response's Set-Cookie headers to a jar, the way a browser would. */
function keep(res: Response, jar: Jar = {}): Jar {
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(';');
    const i = pair.indexOf('=');
    const name = pair.slice(0, i);
    const value = pair.slice(i + 1);
    if (/Max-Age=0\b/.test(line) || !value) delete jar[name];
    else jar[name] = value;
  }
  return jar;
}

function codeIn(mail: OutgoingEmail): string {
  return /is (\d{6})$/m.exec(mail.text)![1];
}

function linkIn(mail: OutgoingEmail): string {
  return /https?:\/\/\S+\/signin\/link\?t=\S+/.exec(mail.text)![0].replace(origin, '');
}

/** Ask for a code and type it in. Returns the browser's cookies, signed in. */
async function signIn(env: Env, mailer: ReturnType<typeof fakeMailer>, email: string): Promise<Jar> {
  const asked = await call(env, '/signin', { fields: { email } });
  assert.equal(asked.status, 303);
  const jar = keep(asked);
  const done = await call(env, '/signin/code', { fields: { code: codeIn(mailer.sent.at(-1)!) }, jar });
  assert.equal(done.headers.get('location'), '/me');
  return keep(done, jar);
}

test('without signIn in the pack there is no sign-in page or header link', async () => {
  const bare = { ...pack, community: { ...pack.community, signIn: undefined } } as Pack;
  const { env } = setup();
  assert.equal((await call(env, '/signin', { p: bare })).status, 404);
  assert.equal((await call(env, '/me', { p: bare })).status, 404);
  assert.doesNotMatch(await (await call(env, '/', { p: bare })).text(), /Your home/);
});

test('sign-in says it is off until the email binding and sender are set', async () => {
  const res = await call({ DB: testDatabase() }, '/signin');
  assert.equal(res.status, 503);
  assert.match(await res.text(), /isn't turned on/);
  const home = await call({}, '/');
  assert.equal(home.headers.get('cache-control'), 'no-store', 'the home page is asked for again each time');
  assert.match(await home.text(), /<a class="pill" href="\/me">Your home<\/a>/);
});

test('the emailed code signs you in, once, and only in the browser that asked', async () => {
  const { env, mailer } = setup();
  const asked = await call(env, '/signin', { fields: { email: '  Owner@Example.org ' } });
  assert.equal(asked.status, 303);
  assert.equal(asked.headers.get('location'), '/signin/code');
  const set = asked.headers.getSetCookie().join('\n');
  assert.match(set, /__Host-signin=[A-Za-z0-9_-]{40,}; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax/);
  const jar = keep(asked);

  const mail = mailer.sent[0];
  assert.equal(mail.to, 'owner@example.org');
  assert.deepEqual(mail.from, { email: 'signin@example.org', name: pack.community.shortName });
  const code = codeIn(mail);
  assert.match(mail.subject, new RegExp(`^${code} is your`));
  assert.match(mail.text, /http:\/\/localhost:8787\/signin\/link\?t=/);
  assert.match(mail.html, new RegExp(code));

  const page = await call(env, '/signin/code', { jar });
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.match(await page.text(), /owner@example\.org/);

  const wrong = await call(env, '/signin/code', { fields: { code: code === '000000' ? '111111' : '000000' }, jar });
  assert.equal(wrong.status, 422);
  assert.match(await wrong.text(), /4 tries left/);

  const elsewhere = await call(env, '/signin/code', { fields: { code } });
  assert.equal(elsewhere.headers.get('location'), '/signin?notice=expired', 'the code needs the cookie of the browser that asked');

  const right = await call(env, '/signin/code', { fields: { code: `${code.slice(0, 3)} ${code.slice(3)}` }, jar });
  assert.equal(right.status, 303);
  assert.equal(right.headers.get('location'), '/me');
  const cookies = right.headers.getSetCookie().join('\n');
  assert.match(cookies, /__Host-session=[A-Za-z0-9_-]{40,}; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax/);
  assert.match(cookies, /__Host-signin=; Path=\/; Max-Age=0/);
  const signedIn = keep(right, { ...jar });

  const me = await call(env, '/me', { jar: signedIn });
  assert.equal(me.status, 200);
  assert.equal(me.headers.get('cache-control'), 'no-store');
  const body = await me.text();
  assert.match(body, /Signed in as owner@example\.org/);
  assert.match(body, /home isn&#39;t linked yet/);

  const again = await call(env, '/signin/code', { fields: { code }, jar });
  assert.equal(again.headers.get('location'), '/signin?notice=expired', 'a code works once');
  assert.equal((await call(env, '/signin', { jar: signedIn })).headers.get('location'), '/me');
});

test('someone on the board or the manager finds the staff desk from their own page, and nobody else does', async () => {
  const { env, db, mailer } = setup();
  assert.match(await (await call(env, '/signin')).text(), /Board and manager: <a href="\/desk">the staff desk has its own sign-in<\/a>/);
  const button = /<a class="btn[^"]*" href="\/desk">Open the staff desk<\/a>/;
  const home = async (email: string) => (await call(env, '/me', { jar: await signIn(env, mailer, email) })).text();
  assert.match(await home('manager@example.org'), button, 'in the settings');
  assert.doesNotMatch(await home('owner@example.org'), button);
  db.exec("INSERT INTO staff_accounts (email, role, added_at, added_by) VALUES ('new@example.org', 'board', '2026-12-01T00:00:00Z', 'manager@example.org'), ('former@example.org', 'board', '2026-12-01T00:00:00Z', 'manager@example.org')");
  db.exec("UPDATE staff_accounts SET ended_at = '2026-12-02T00:00:00Z', ended_by = 'manager@example.org' WHERE email = 'former@example.org'");
  assert.match(await home('new@example.org'), button, 'on the Accounts page');
  assert.doesNotMatch(await home('former@example.org'), button, 'access taken away');
});

test('the emailed link needs a button press and works once', async () => {
  const { env, mailer } = setup();
  await call(env, '/signin', { fields: { email: 'owner@example.org' } });
  const link = linkIn(mailer.sent[0]);
  for (let i = 0; i < 2; i++) {
    const page = await call(env, link);
    assert.equal(page.status, 200, 'opening the link (or a mail scanner fetching it) does not use it up');
    const body = await page.text();
    assert.match(body, /signing in as <strong>owner@example\.org<\/strong>/);
    assert.match(body, /<form method="post" action="\/signin\/link">/);
  }
  const t = new URL(link, origin).searchParams.get('t')!;
  const used = await call(env, '/signin/link', { fields: { t } });
  assert.equal(used.headers.get('location'), '/me');
  assert.ok(keep(used)['__Host-session']);
  assert.equal((await call(env, '/signin/link', { fields: { t } })).headers.get('location'), '/signin?notice=expired');
  assert.equal((await call(env, link)).status, 410);
  assert.equal((await call(env, '/signin/link?t=made-up')).status, 410);
});

test('five wrong codes end the attempt', async () => {
  const { env, mailer } = setup();
  const jar = keep(await call(env, '/signin', { fields: { email: 'owner@example.org' } }));
  const code = codeIn(mailer.sent[0]);
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) assert.equal((await call(env, '/signin/code', { fields: { code: wrong }, jar })).status, 422);
  assert.equal((await call(env, '/signin/code', { fields: { code: wrong }, jar })).headers.get('location'), '/signin?notice=expired');
  assert.equal((await call(env, '/signin/code', { fields: { code }, jar })).headers.get('location'), '/signin?notice=expired');
});

test('one address gets three emails per 10 minutes, and the site has an hourly cap', async () => {
  const { env, db, mailer } = setup({ SIGNIN_HOURLY_LIMIT: '5' });
  db.exec("INSERT INTO people (id, email, created_at) VALUES ('p_owner', 'owner@example.org', '2026-01-01T00:00:00Z'), ('p_two', 'two@example.org', '2026-01-01T00:00:00Z'), ('p_three', 'three@example.org', '2026-01-01T00:00:00Z')");
  for (let i = 0; i < 3; i++) assert.equal((await call(env, '/signin', { fields: { email: 'owner@example.org' } })).status, 303);
  const limited = await call(env, '/signin', { fields: { email: 'owner@example.org' } });
  assert.equal(limited.status, 429);
  assert.match(await limited.text(), /already sent 3 codes/);
  assert.equal((await call(env, '/signin', { fields: { email: 'resident@example.org' } })).status, 303);
  const busy = await call(env, '/signin', { fields: { email: 'other@example.org' } });
  assert.equal(busy.status, 429);
  assert.match(await busy.text(), /busy right now/);
  assert.equal(mailer.sent.length, 4);
  for (const email of ['two@example.org', 'three@example.org']) assert.equal((await call(env, '/signin', { fields: { email } })).status, 429);
  assert.deepEqual(mailer.sent.slice(4).map((m) => m.to), ['two@example.org'], 'the cap holds for people who have signed in before too');
});

test('people who have signed in before still get in when new addresses have used their share', async () => {
  const { env, db, mailer } = setup({ SIGNIN_HOURLY_LIMIT: '16' });
  db.exec("INSERT INTO people (id, email, created_at) VALUES ('p_owner', 'owner@example.org', '2026-01-01T00:00:00Z')");
  const ask = (email: string) => call(env, '/signin', { fields: { email } });
  for (let i = 0; i < 12; i++) assert.equal((await ask(`new${i}@example.org`)).status, 303);

  const stranger = await ask('new12@example.org');
  const owner = await ask('owner@example.org');
  assert.equal(mailer.sent.length, 13);
  assert.equal(mailer.sent.at(-1)!.to, 'owner@example.org', 'only the person who has an account here was emailed');
  // The two answers are the same, so the page can't be used to look up who has an account.
  assert.equal(stranger.status, 429);
  assert.equal(owner.status, 429);
  assert.deepEqual(owner.headers.getSetCookie(), stranger.headers.getSetCookie());
  assert.equal((await owner.text()).replaceAll('owner@example.org', 'X'), (await stranger.text()).replaceAll('new12@example.org', 'X'));

  const t = new URL(linkIn(mailer.sent.at(-1)!), origin).searchParams.get('t')!;
  assert.equal((await call(env, '/signin/link', { fields: { t } })).headers.get('location'), '/me', 'the link in the email signs them in');

  // Three in ten minutes is still the most for one address, and the page goes on saying the same.
  for (let i = 0; i < 4; i++) assert.match(await (await ask('owner@example.org')).text(), /signed in here before/);
  assert.equal(mailer.sent.length, 15);
});

test('what the page says next never shows who has signed in before', async () => {
  const start = Date.parse('2026-05-01T08:00:00Z');
  /** The answers strangers get while someone keeps asking about one address, which has an account here or not. */
  const answers = async (known: boolean, before: number, every: number) => {
    const db = testDatabase();
    db.exec("INSERT INTO people (id, email, created_at) VALUES ('p_a', 'a@example.org', '2026-01-01T00:00:00Z')");
    const seen: string[] = [];
    let sent = 0;
    const ask = async (email: string, minute: number) => {
      const r = await startSignin(db, email, { hourly: 8, now: new Date(start + minute * 60_000) });
      if (r.status === 'ok' || (r.status === 'known-only' && r.attempt)) sent++;
      seen.push(r.status);
    };
    for (let i = 0; i < before; i++) await ask(`x${i}@example.org`, i);
    for (let i = 0; i < 40; i++) {
      await ask(known ? 'a@example.org' : 'b@example.org', before + i * every);
      await ask(`y${i}@example.org`, before + i * every);
    }
    return { seen, sent };
  };
  for (const before of [0, 4, 5, 6, 7, 8, 9]) {
    for (const every of [0, 1, 5, 7, 13]) {
      const known = await answers(true, before, every);
      assert.deepEqual(known.seen, (await answers(false, before, every)).seen, `${before} asked before, then every ${every} minutes`);
      assert.ok(known.seen.includes('known-only') || every === 13);
    }
  }
  assert.ok((await answers(true, 9, 5)).sent > (await answers(false, 9, 5)).sent, 'the person with an account still gets emails');
});

test('someone who asks when only known addresses get an email leaves nothing that signs in', async () => {
  const db = testDatabase();
  for (let i = 0; i < 6; i++) await startSignin(db, `new${i}@example.org`, { hourly: 8 });
  assert.deepEqual(await startSignin(db, 'stranger@example.org', { hourly: 8 }), { status: 'known-only', attempt: undefined });
  const row = await db.prepare("SELECT created_at, expires_at FROM signin_attempts WHERE email = 'stranger@example.org'").first<{ created_at: string; expires_at: string }>();
  assert.equal(row?.expires_at, row?.created_at, 'it had expired from the start');
});

test('one address gets a dozen emails a day, then one an hour', async () => {
  const db = testDatabase();
  const start = Date.parse('2026-05-01T08:00:00Z');
  const at = (minutes: number) => startSignin(db, 'owner@example.org', { now: new Date(start + minutes * 60_000) }).then((r) => r.status);
  for (let i = 0; i < 12; i++) assert.equal(await at(i * 11), 'ok');
  assert.equal(await at(12 * 11), 'many');
  assert.equal(await at(11 * 11 + 61), 'ok', 'an hour after the last one');
  assert.equal(await at(11 * 11 + 75), 'many');
  assert.equal(await at(26 * 60 + 5), 'ok', 'the next day');
});

test('however many emails are asked for, the newest one has a link that works until the next can go out', async () => {
  const { env, db, mailer } = setup();
  const start = Date.parse('2026-05-01T08:00:00Z');
  const at = (minutes: number) => new Date(start + minutes * 60_000);
  let newest: { linkToken: string; browserToken: string; code: string; linkMinutes: number } | null = null;
  // Someone asks for this address every five minutes, all day.
  for (let minute = 0; minute < 24 * 60; minute += 5) {
    const r = await startSignin(db, 'owner@example.org', { now: at(minute) });
    if (r.status === 'ok') newest = r;
    assert.equal(await linkEmail(db, newest!.linkToken, at(minute + 4)), 'owner@example.org', `after ${minute} minutes`);
  }
  assert.equal(newest!.linkMinutes, 60);
  const sent = (await db.prepare('SELECT MAX(created_at) AS at FROM signin_attempts').first<{ at: string }>())!.at;
  assert.equal((await checkCode(db, newest!.browserToken, newest!.code, new Date(Date.parse(sent) + 11 * 60_000))).status, 'expired', 'the code still has ten minutes');

  for (let i = 0; i < 12; i++) {
    db.exec("UPDATE signin_attempts SET created_at = strftime('%Y-%m-%dT%H:%M:%SZ', created_at, '-11 minutes')");
    await call(env, '/signin', { fields: { email: 'neighbor@example.org' } });
  }
  assert.match(mailer.sent[0].text, /The code and the link work once, for 10 minutes\./);
  assert.match(mailer.sent.at(-1)!.text, /The code works for 10 minutes and the link for an hour\. Each works once\./);
});

test('after twenty wrong codes in a day, only the link signs an address in', async () => {
  const { env, db, mailer } = setup();
  let jar: Jar = {};
  const ask = async () => {
    // Move what came before out of the ten minutes, so the next email goes out.
    db.exec("UPDATE signin_attempts SET created_at = strftime('%Y-%m-%dT%H:%M:%SZ', created_at, '-11 minutes')");
    jar = keep(await call(env, '/signin', { fields: { email: 'owner@example.org' } }));
    return codeIn(mailer.sent.at(-1)!);
  };
  const type = (code: string) => call(env, '/signin/code', { fields: { code }, jar });
  const signedIn = await type(await ask());
  assert.equal(signedIn.headers.get('location'), '/me', "a right code isn't counted");
  for (let i = 0; i < 4; i++) {
    const code = await ask();
    for (let n = 0; n < 5; n++) await type(code === '000000' ? '111111' : '000000');
  }
  const right = await type(await ask());
  assert.equal(right.status, 429);
  assert.match(await right.text(), /Open the link in the email instead/);
  const t = new URL(linkIn(mailer.sent.at(-1)!), origin).searchParams.get('t')!;
  assert.equal((await call(env, '/signin/link', { fields: { t } })).headers.get('location'), '/me', "nobody can lock the person out");

  const other = keep(await call(env, '/signin', { fields: { email: 'neighbor@example.org' } }));
  assert.equal((await call(env, '/signin/code', { fields: { code: codeIn(mailer.sent.at(-1)!) }, jar: other })).headers.get('location'), '/me', 'other addresses are not affected');
});

test('when the email cannot be sent the code never works, and the log has no address', async () => {
  const error = Object.assign(new Error('recipient not allowed'), { code: 'E_RECIPIENT_PLAN_RESTRICTED' });
  const { env, db } = setup({ EMAIL: fakeMailer(error) });
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => void lines.push(args.join(' '));
  try {
    const res = await call(env, '/signin', { fields: { email: 'owner@example.org' } });
    assert.equal(res.status, 502);
    assert.match(await res.text(), /couldn&#39;t send the email/);
    assert.equal(res.headers.getSetCookie().length, 0);
  } finally {
    console.log = original;
  }
  assert.match(lines.join('\n'), /E_RECIPIENT_PLAN_RESTRICTED/);
  assert.doesNotMatch(lines.join('\n'), /owner@example/);
  const row = await db.prepare('SELECT used_at FROM signin_attempts').first<{ used_at: string | null }>();
  assert.ok(row?.used_at, 'the attempt is closed');
});

test('bad addresses, bots and other sites are turned away', async () => {
  const { env, mailer } = setup();
  const bad = await call(env, '/signin', { fields: { email: 'not an email' } });
  assert.equal(bad.status, 422);
  assert.match(await bad.text(), /Check the email address/);
  assert.equal((await call(env, '/signin', { fields: { email: 'owner@example.org', website: 'spam' } })).status, 400);
  assert.equal((await call(env, '/signin', { fields: { email: 'owner@example.org' }, from: 'https://evil.example' })).status, 403);
  assert.equal(mailer.sent.length, 0);
});

test('signing out ends the session; expired sessions are refused', async () => {
  const { env, db, mailer } = setup();
  const jar = await signIn(env, mailer, 'owner@example.org');
  const out = await call(env, '/signout', { fields: {}, jar });
  assert.equal(out.headers.get('location'), '/signin?notice=out');
  assert.match(out.headers.getSetCookie().join('\n'), /__Host-session=; Path=\/; Max-Age=0/);
  assert.equal((await call(env, '/me', { jar })).headers.get('location'), '/signin?notice=needed', 'the old cookie no longer works');
  assert.match(await (await call(env, '/signin?notice=out')).text(), /You&#39;re signed out/);

  const again = await signIn(env, mailer, 'owner@example.org');
  await db.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00Z'").run();
  assert.equal((await call(env, '/me', { jar: again })).headers.get('location'), '/signin?notice=needed');
});

test('signing in again ends the session this browser had', async () => {
  const { env, db, mailer } = setup();
  const first = await signIn(env, mailer, 'owner@example.org');
  await call(env, '/signin', { fields: { email: 'owner@example.org' } });
  const t = new URL(linkIn(mailer.sent.at(-1)!), origin).searchParams.get('t')!;
  const second = keep(await call(env, '/signin/link', { fields: { t }, jar: first }));
  assert.equal((await call(env, '/me', { jar: first })).headers.get('location'), '/signin?notice=needed');
  assert.equal((await call(env, '/me', { jar: second })).status, 200);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>())?.n, 1);
});

test('people can sign out everywhere, and staff can do it for them', async () => {
  const { env, db, mailer } = setup();
  const phone = await signIn(env, mailer, 'owner@example.org');
  const laptop = await signIn(env, mailer, 'owner@example.org');
  const neighbor = await signIn(env, mailer, 'neighbor@example.org');
  const signedIn = async (jar: Jar) => (await call(env, '/me', { jar })).status === 200;
  assert.match(await (await call(env, '/me', { jar: phone })).text(), /signed in on 2 browsers/);
  await call(env, '/signin', { fields: { email: 'owner@example.org' } });
  const waiting = new URL(linkIn(mailer.sent.at(-1)!), origin).searchParams.get('t')!;

  const out = await call(env, '/me', { fields: { action: 'signout-everywhere' }, jar: phone });
  assert.equal(out.headers.get('location'), '/signin?notice=everywhere');
  assert.match(out.headers.getSetCookie().join('\n'), /__Host-session=; Path=\/; Max-Age=0/);
  assert.match(await (await call(env, '/signin?notice=everywhere')).text(), /signed out on every phone and computer/);
  assert.deepEqual([await signedIn(phone), await signedIn(laptop), await signedIn(neighbor)], [false, false, true]);
  assert.equal((await call(env, '/signin/link', { fields: { t: waiting } })).headers.get('location'), '/signin?notice=expired', 'a link still waiting stops too');

  const { id } = (await db.prepare("SELECT id FROM people WHERE email = 'neighbor@example.org'").first<{ id: string }>())!;
  assert.match(await (await call(env, `/desk/people/${id}`)).text(), /On 1 browser\.[\s\S]*Sign them out everywhere/);
  const byStaff = await call(env, `/desk/people/${id}`, { fields: { action: 'signout-everywhere' } });
  assert.equal(byStaff.headers.get('location'), `/desk/people/${id}?signedout=1`);
  assert.equal(await signedIn(neighbor), false);
  assert.match(await (await call(env, `/desk/people/${id}?signedout=1`)).text(), /Signed out on every phone and computer\.[\s\S]*Not signed in anywhere/);
  await call(env, '/signin', { fields: { email: 'neighbor@example.org' } });
  const unused = new URL(linkIn(mailer.sent.at(-1)!), origin).searchParams.get('t')!;
  assert.match(await (await call(env, `/desk/people/${id}`)).text(), /Not signed in anywhere\.[\s\S]*sign-in email they haven't used[\s\S]*Sign them out everywhere/);
  await call(env, `/desk/people/${id}`, { fields: { action: 'signout-everywhere' } });
  assert.equal((await call(env, '/signin/link', { fields: { t: unused } })).headers.get('location'), '/signin?notice=expired', 'an email they never used stops too');
  const audit = await db.prepare('SELECT actor, action, target FROM audit_log').first();
  assert.deepEqual({ ...audit }, { actor: 'manager@example.org', action: 'sign-out-everywhere', target: id });
});

test('a sign-in that is going through while the person is signed out everywhere starts no session', async () => {
  const db = testDatabase();
  const now = new Date('2026-05-01T08:00:00Z');
  await createSession(db, 'owner@example.org', now);
  const person = (await db.prepare('SELECT id FROM people').first<{ id: string }>())!;
  const start = async () => {
    const r = await startSignin(db, 'owner@example.org', { now });
    assert.equal(r.status, 'ok');
    return r as Extract<typeof r, { status: 'ok' }>;
  };
  const link = (await useLink(db, (await start()).linkToken, now))!;
  const asked = await start();
  const code = await checkCode(db, asked.browserToken, asked.code, now);
  assert.equal(code.status, 'ok');
  await endAllSessions(db, person.id, undefined, now);
  assert.equal(await createSession(db, link.email, now, link.attempt), null);
  assert.equal(await createSession(db, link.email, now, (code as { attempt: number }).attempt), null);
  assert.equal(await sessionCount(db, person.id, now), 0);
  const next = (await useLink(db, (await start()).linkToken, now))!;
  assert.ok(await createSession(db, next.email, now, next.attempt), 'a new email signs them in again');
});

test('requests sent while signed in are on your home page, and nobody else can open them there', async () => {
  const { env, mailer } = setup();
  const owner = await signIn(env, mailer, 'owner@example.org');
  await call(env, '/me', { fields: { action: 'details', name: 'Pat Example', phone: '555-0142' }, jar: owner });
  const form = await (await call(env, '/request', { jar: owner })).text();
  assert.match(form, /You're signed in as <strong>owner@example\.org<\/strong>/);
  assert.match(form, /name="email" type="email" maxlength="200" value="owner@example\.org"/);
  assert.match(form, /value="Pat Example"/);
  assert.match(form, /value="555-0142"/);

  const sent = await call(env, '/request', { fields: { kind: 'maintenance', title: 'Porch light out', body: 'The porch light is out.', urgency: 'routine', email: 'owner@example.org' }, jar: owner });
  assert.equal(sent.status, 303);
  const me = await (await call(env, '/me', { jar: owner })).text();
  assert.match(me, /M-0001 · Something needs fixing/);
  assert.match(me, /<a href="\/me\/r\/M-0001">Porch light out<\/a>/);
  const one = await call(env, '/me/r/M-0001', { jar: owner });
  assert.equal(one.status, 200);
  assert.match(await one.text(), /action="\/me\/r\/M-0001"/);
  const added = await call(env, '/me/r/M-0001', { fields: { message: 'It flickers first.' }, jar: owner });
  assert.equal(added.headers.get('location'), '/me/r/M-0001?added=1');
  assert.match(await (await call(env, '/me/r/M-0001?added=1', { jar: owner })).text(), /It flickers first\./);

  const neighbor = await signIn(env, mailer, 'neighbor@example.org');
  assert.equal((await call(env, '/me/r/M-0001', { jar: neighbor })).status, 404);
  assert.doesNotMatch(await (await call(env, '/me', { jar: neighbor })).text(), /Porch light out/);
  assert.equal((await call(env, '/me/r/M-0001')).headers.get('location'), '/signin?notice=needed');
});

test('a request sent before signing in can be added from its private link', async () => {
  const { env, mailer } = setup();
  const sent = await call(env, '/request', { fields: { kind: 'question', title: 'Bin day', body: 'Which day is bin day?', urgency: 'routine' } });
  const link = sent.headers.get('location')!.replace('?new=1', '');
  assert.match(await (await call(env, link)).text(), /<a href="\/signin">Sign in<\/a> to keep your requests/);

  const owner = await signIn(env, mailer, 'owner@example.org');
  const page = await (await call(env, link, { jar: owner })).text();
  assert.match(page, /Add to my home page/);
  const claimed = await call(env, link, { fields: { action: 'claim' }, jar: owner });
  assert.equal(claimed.headers.get('location'), `${link}?claimed=1`);
  assert.match(await (await call(env, `${link}?claimed=1`, { jar: owner })).text(), /now on your home page/);
  assert.match(await (await call(env, '/me', { jar: owner })).text(), /Bin day/);

  const neighbor = await signIn(env, mailer, 'neighbor@example.org');
  await call(env, link, { fields: { action: 'claim' }, jar: neighbor });
  assert.doesNotMatch(await (await call(env, link, { jar: neighbor })).text(), /Add to my home page/);
  assert.doesNotMatch(await (await call(env, '/me', { jar: neighbor })).text(), /Bin day/, 'the first claim stands');
});

test('staff link a person to a home, and the home page shows its card', async () => {
  const { env, db, mailer } = setup();
  const owner = await signIn(env, mailer, 'owner@example.org');
  const list = await call(env, '/desk/people');
  assert.equal(list.status, 200);
  assert.match(await list.text(), /owner@example\.org[\s\S]*Not linked/);
  const { id } = (await db.prepare('SELECT id FROM people WHERE email = ?').bind('owner@example.org').first<{ id: string }>())!;

  const missing = await call(env, `/desk/people/${id}`, { fields: { action: 'link', label: '', home_type: 'rowhome', paint_group: 'auto', role: 'owner' } });
  assert.equal(missing.status, 422);
  assert.match(await missing.text(), /Give the home an address/);

  const linked = await call(env, `/desk/people/${id}`, { fields: { action: 'link', label: '4 Orchard Ln', home_type: 'rowhome', paint_group: 'auto', role: 'owner' } });
  assert.equal(linked.headers.get('location'), `/desk/people/${id}?linked=1`);
  const audit = await db.prepare('SELECT actor, action FROM audit_log').first<{ actor: string; action: string }>();
  assert.deepEqual({ ...audit }, { actor: 'manager@example.org', action: 'link-home' });

  const me = await (await call(env, '/me', { jar: owner })).text();
  assert.match(me, /4 Orchard Ln/);
  assert.match(me, /Rowhome/);
  assert.match(me, /Building A/);
  assert.match(me, /River Stone/);
  assert.match(me, /Who looks after each part/);
  assert.doesNotMatch(me, /home isn&#39;t linked yet/);

  await call(env, '/request', { fields: { kind: 'maintenance', title: 'Gutter', body: 'Loose gutter.', urgency: 'routine' }, jar: owner });
  const row = await db.prepare("SELECT home_id, opened_by FROM requests WHERE id = 'M-0001'").first<{ home_id: string; opened_by: string }>();
  assert.equal(row?.opened_by, id);
  assert.match(row?.home_id || '', /^h_/);
  const deskPage = await (await call(env, '/desk/r/M-0001')).text();
  assert.match(deskPage, /Signed in<\/dt><dd><a href="\/desk\/people\/[^"]+">owner@example\.org<\/a><br><small>4 Orchard Ln \(Owner\)/);

  const person = await (await call(env, `/desk/people/${id}`)).text();
  assert.match(person, /<datalist id="home-labels"><option value="4 Orchard Ln">/);
  const { home_id } = (await db.prepare('SELECT home_id FROM memberships').first<{ home_id: string }>())!;
  await call(env, `/desk/people/${id}`, { fields: { action: 'unlink', home: home_id, role: 'owner' } });
  assert.match(await (await call(env, '/me', { jar: owner })).text(), /home isn&#39;t linked yet/);
});

test('the desk cleans addresses, says when no paint group fits, and drops unused homes', async () => {
  const { env, db, mailer } = setup();
  const owner = await signIn(env, mailer, 'owner@example.org');
  const { id } = (await db.prepare('SELECT id FROM people').first<{ id: string }>())!;
  const link = (label: string, home_type = 'rowhome') => call(env, `/desk/people/${id}`, { fields: { action: 'link', label, home_type, paint_group: 'auto', role: 'owner' } });

  const full = await link('6 Orchard Lane, Example City, CO, 80000, United States');
  assert.equal(full.headers.get('location'), `/desk/people/${id}?linked=1`);
  assert.equal((await db.prepare('SELECT label, paint_group FROM homes').first<{ label: string; paint_group: string }>())?.paint_group, 'A');
  assert.match(await (await call(env, `/desk/people/${id}?linked=1`)).text(), /<strong>6 Orchard Lane<\/strong> · Owner · Rowhome · paint Building A/);

  const missing = await link('99 Elm Street');
  assert.equal(missing.headers.get('location'), `/desk/people/${id}?linked=no-paint`);
  const page = await (await call(env, `/desk/people/${id}?linked=no-paint`)).text();
  assert.match(page, /no paint group lists that address/);
  assert.match(page, /address lists cover Orchard Lane, Maple Court/);

  const house = await link('30 Birch Road', 'house');
  assert.equal(house.headers.get('location'), `/desk/people/${id}?linked=1`, 'a kind of home with a paint note needs no warning');
  const me = await (await call(env, '/me', { jar: owner })).text();
  assert.match(me, /Detached houses aren&#39;t on this sheet/);

  const elm = await db.prepare("SELECT id FROM homes WHERE label = '99 Elm Street'").first<{ id: string }>();
  await call(env, `/desk/people/${id}`, { fields: { action: 'unlink', home: elm!.id, role: 'owner' } });
  assert.equal(await db.prepare("SELECT id FROM homes WHERE label = '99 Elm Street'").first(), null, 'a home nobody uses is removed');
  await db.prepare("INSERT INTO homes (id, label, home_type) VALUES ('h_orphan', '1 Unused Way', 'rowhome')").run();
  assert.doesNotMatch(await (await call(env, `/desk/people/${id}`)).text(), /1 Unused Way/, 'unused homes are not suggested');
});

test('addresses lose the city, state, ZIP and country', () => {
  assert.equal(cleanAddress('45 Example Ave, Example City, CO, 80000, United States'), '45 Example Ave');
  assert.equal(cleanAddress('12 Orchard Lane, Example City, CO 80000'), '12 Orchard Lane');
  assert.equal(cleanAddress('12 Orchard Lane, Unit 2, Example City, CO 80000-1234, USA'), '12 Orchard Lane, Unit 2');
  assert.equal(cleanAddress('  12   Orchard Lane, US '), '12 Orchard Lane');
  assert.equal(cleanAddress('Building 5, unit 2'), 'Building 5, unit 2');
  assert.deepEqual(paintStreets(pack), ['Orchard Lane', 'Maple Court']);
});

test('the desk people pages need a staff sign-in', async () => {
  const { env } = setup({ DEV_STAFF_EMAIL: undefined });
  assert.equal((await call(env, '/desk/people')).status, 403);
});

test('paint groups are found from the paint sheet address lists', () => {
  assert.equal(paintGroupFor(pack, '6 Orchard Lane'), 'A');
  assert.equal(paintGroupFor(pack, '3 orchard ln, unit 2'), 'B');
  assert.equal(paintGroupFor(pack, '10 Maple Ct.'), 'B');
  assert.equal(paintGroupFor(pack, '9 Orchard Lane'), null);
  assert.equal(paintGroupFor(pack, 'Orchard Lane'), null);
  assert.deepEqual(splitAddress('12B Orchard Lane #4'), { number: '12', street: 'orchard ln' });
});

test('codes are six random digits; cookies are host-only and checked', () => {
  const codes = new Set(Array.from({ length: 200 }, () => newCode()));
  for (const c of codes) assert.match(c, /^\d{6}$/);
  assert.ok(codes.size > 190);
  assert.equal(cookie('__Host-session', 'abc', 60), '__Host-session=abc; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Lax');
  const token = 'A'.repeat(43);
  const req = (c: string) => new Request(origin, { headers: { cookie: c } });
  assert.equal(readCookie(req(`a=1; __Host-session=${token}`), '__Host-session'), token);
  assert.equal(readCookie(req('__Host-session=<script>'), '__Host-session'), null);
  assert.equal(readCookie(req('x__Host-session=' + token), '__Host-session'), null);
});

test('the sign-in email escapes the community name', () => {
  const odd = { ...pack, community: { ...pack.community, shortName: 'A <b>B</b>' } } as Pack;
  const mail = signinEmail(odd, '123456', 'https://example.org/signin/link?t=x&y=1');
  assert.doesNotMatch(mail.html, /<b>B<\/b>/);
  assert.match(mail.html, /t=x&amp;y=1/);
  assert.match(mail.text, /work once, for 10 minutes/);
});

test('the pack check covers signIn and paint notes', () => {
  const long = { ...pack, community: { ...pack.community, signIn: { intro: 'x'.repeat(401) } } } as Pack;
  assert.ok(validatePack(long).some((p) => p.includes('signIn.intro')));
  const badNote = { ...pack, paint: { ...pack.paint!, typeNotes: { igloo: 'Cold.' } } } as Pack;
  assert.ok(validatePack(badNote).some((p) => p.includes('"igloo" is not a home type id')));
  assert.deepEqual(validatePack(pack), []);
});
