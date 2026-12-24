import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, type Env } from '../src/index.ts';
import { noticesFrom } from '../src/notices.ts';
import type { OutgoingEmail } from '../src/signin.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';

function fakeMailer(fail?: (m: OutgoingEmail) => unknown) {
  const sent: OutgoingEmail[] = [];
  return {
    sent,
    async send(message: OutgoingEmail) {
      const error = fail?.(message);
      if (error) throw error;
      sent.push(message);
      return { messageId: `m${sent.length}` };
    },
  };
}

function setup(extra: Partial<Env> = {}, fail?: (m: OutgoingEmail) => unknown) {
  const mailer = fakeMailer(fail);
  const db = testDatabase();
  const env: Env = {
    DB: db,
    EMAIL: mailer,
    EMAIL_FROM: 'app@example.org',
    NOTICES: 'staff,requester',
    STAFF_EMAILS: 'manager@example.org',
    DEV_STAFF_EMAIL: 'manager@example.org',
    ...extra,
  };
  return { env, db, mailer };
}

const post = (env: Env, path: string, fields: Record<string, string>) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack);
const get = (env: Env, path: string) => handle(new Request(`${origin}${path}`), env, pack);

const gutter = { kind: 'maintenance', title: 'Loose gutter', body: 'The gutter over the garage is hanging loose.', where: '12 Example Lane', urgency: 'soon', email: 'owner@example.org', phone: '555-0142' };

async function send(env: Env, fields: Record<string, string> = gutter) {
  const res = await post(env, '/request', fields);
  assert.equal(res.status, 303);
  return res.headers.get('location')!.replace('?new=1', '');
}

test('request emails are off unless NOTICES turns them on', async () => {
  const { env, mailer, db } = setup({ NOTICES: undefined });
  await send(env);
  assert.equal(mailer.sent.length, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM email_log').first<{ n: number }>())!.n, 0);
  assert.doesNotMatch(await (await get(env, '/request')).text(), /We'll email you/);
  assert.equal(noticesFrom({ NOTICES: 'staff' }, pack, origin), null, 'no mailer, no emails');
});

test('a new request emails staff a desk link and the sender their private link', async () => {
  const { env, mailer } = setup();
  assert.match(await (await get(env, '/request')).text(), /We'll email you the private link/);
  const link = await send(env);
  assert.equal(mailer.sent.length, 2);
  const [staff, receipt] = mailer.sent;

  assert.equal(staff.to, 'manager@example.org');
  assert.equal(staff.subject, 'New request M-0001: Loose gutter');
  assert.deepEqual(staff.from, { email: 'app@example.org', name: pack.community.shortName });
  assert.match(staff.text, /\/desk\/r\/M-0001/);
  assert.match(staff.text, /Where: 12 Example Lane/);
  // The staff email names the request but leaves its text and the contact details on the desk.
  for (const secret of ['hanging loose', 'owner@example.org', '555-0142']) assert.ok(!staff.text.includes(secret) && !staff.html.includes(secret), secret);

  assert.equal(receipt.to, 'owner@example.org');
  assert.equal(receipt.subject, 'We got your request M-0001');
  assert.ok(receipt.text.includes(`${origin}${link}`), 'the receipt carries the private link');
  assert.ok(receipt.html.includes(`${origin}${link}`));
  // A receipt never repeats what the sender typed.
  for (const typed of ['Loose gutter', 'hanging loose', '12 Example Lane']) assert.ok(!receipt.text.includes(typed) && !receipt.html.includes(typed), typed);

  const page = await (await get(env, link + '?new=1')).text();
  assert.match(page, /emailing the link to owner@example\.org/);
});

test('subjects stay on one line and urgent requests say so', async () => {
  const { env, mailer } = setup({ NOTICES: 'staff' });
  await send(env, { ...gutter, urgency: 'urgent', title: 'Water\r\nBcc: someone@example.org' });
  assert.equal(mailer.sent.length, 1, 'staff only');
  assert.equal(mailer.sent[0].subject, 'Urgent request M-0001: Water Bcc: someone@example.org');
});

test('no receipt without an address, and NOTICE_EMAILS picks the staff list', async () => {
  const { env, mailer } = setup({ NOTICE_EMAILS: 'board@example.org, not an email, BOARD@example.org,chair@example.org' });
  await send(env, { ...gutter, email: '' });
  assert.deepEqual(mailer.sent.map((m) => m.to), ['board@example.org', 'chair@example.org']);
});

test('a message from the sender emails staff', async () => {
  const { env, mailer } = setup();
  const link = await send(env);
  mailer.sent.length = 0;
  assert.equal((await post(env, link, { message: 'It came down in the wind last night.' })).status, 303);
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].to, 'manager@example.org');
  assert.equal(mailer.sent[0].subject, 'New message on M-0001: Loose gutter');
  assert.ok(!mailer.sent[0].text.includes('wind'));
});

test('replies, status changes and a started clock email the sender; notes do not', async () => {
  const { env, mailer } = setup({ NOTICES: 'requester' });
  await send(env);
  mailer.sent.length = 0;

  await post(env, '/desk/r/M-0001', { action: 'note', text: 'Called the roofer.' });
  assert.equal(mailer.sent.length, 0, 'notes stay with staff');

  await post(env, '/desk/r/M-0001', { action: 'reply', text: 'Thanks. The roofer comes Tuesday.\nPlease move the car.' });
  assert.equal(mailer.sent.length, 1);
  assert.equal(mailer.sent[0].subject, 'Update on your request M-0001');
  assert.match(mailer.sent[0].text, /> Thanks\. The roofer comes Tuesday\.\n> Please move the car\./);
  assert.match(mailer.sent[0].html, /<p>Thanks\. The roofer comes Tuesday\.<br>Please move the car\.<\/p><\/blockquote>/);
  assert.match(mailer.sent[0].text, /private link from your first email/);

  await post(env, '/desk/r/M-0001', { action: 'reply', text: 'See **rule 5** in [the rules](/library/rules/2):\n\n- <i>white</i> gutters' });
  const formatted = mailer.sent.pop()!;
  assert.ok(formatted.html.includes(`<p>See <strong>rule 5</strong> in <a href="${origin}/library/rules/2">the rules</a>:</p>\n<ul><li>&lt;i&gt;white&lt;/i&gt; gutters</li></ul></blockquote>`), formatted.html);
  assert.ok(formatted.text.includes(`> See rule 5 in the rules (${origin}/library/rules/2):\n> \n> - <i>white</i> gutters`), formatted.text);

  await post(env, '/desk/r/M-0001', { action: 'status', status: 'scheduled' });
  assert.equal(mailer.sent.length, 2);
  assert.match(mailer.sent[1].text, /is now: Work scheduled\./);
  await post(env, '/desk/r/M-0001', { action: 'status', status: 'scheduled' });
  assert.equal(mailer.sent.length, 2, 'no email when nothing changed');
  await post(env, '/desk/r/M-0001', { action: 'status', status: 'closed' });
  assert.equal(mailer.sent[2].subject, 'Your request M-0001 is closed');

  await send(env, { kind: 'architectural', title: 'New front door', body: 'Fiberglass, same color.', urgency: 'routine', email: 'owner@example.org' });
  mailer.sent.length = 0;
  await post(env, '/desk/r/A-0001', { action: 'start-clock' });
  assert.equal(mailer.sent.length, 1);
  assert.match(mailer.sent[0].text, /Your application A-0001 is complete\. The decision is due by /);
});

test('a signed-in sender without a typed address hears at their account address, with a link to their page', async () => {
  const { env, mailer, db } = setup({ NOTICES: 'requester' });
  await send(env, { ...gutter, email: '' });
  assert.equal(mailer.sent.length, 0);
  await db.prepare(`INSERT INTO people (id, email) VALUES ('p_test01', 'resident@example.org')`).run();
  await db.prepare(`UPDATE requests SET opened_by = 'p_test01' WHERE id = 'M-0001'`).run();
  await post(env, '/desk/r/M-0001', { action: 'status', status: 'reviewing' });
  assert.equal(mailer.sent[0].to, 'resident@example.org');
  assert.match(mailer.sent[0].text, /\/me\/r\/M-0001/);
});

test('a signed-in sender hears at their account address, even if they typed another', async () => {
  const { env, mailer, db } = setup({ NOTICES: 'requester' });
  await send(env, { ...gutter, email: 'typo@example.org' });
  await db.prepare(`INSERT INTO people (id, email) VALUES ('p_test01', 'resident@example.org')`).run();
  await db.prepare(`UPDATE requests SET opened_by = 'p_test01' WHERE id = 'M-0001'`).run();
  await post(env, '/desk/r/M-0001', { action: 'reply', text: 'We will look at it Tuesday.' });
  assert.equal(mailer.sent.at(-1)!.to, 'resident@example.org');
});

test('right after sending, the tracking page says where the link is going', async () => {
  const { env, db } = setup();
  const page = await send(env);
  assert.match(await (await get(env, `${page}?new=1`)).text(), /We&#39;re also emailing the link to owner@example\.org\./);
  assert.doesNotMatch(await (await get(env, page)).text(), /owner@example\.org/, 'only right after sending');
  await db.prepare(`UPDATE requests SET created_at = '2026-01-01T00:00:00Z'`).run();
  assert.doesNotMatch(await (await get(env, `${page}?new=1`)).text(), /owner@example\.org/, 'not on an old link');
  const quiet = setup({ NOTICES: 'staff' });
  const other = await send(quiet.env);
  assert.doesNotMatch(await (await get(quiet.env, `${other}?new=1`)).text(), /emailing the link/);
});

test('a failed email never blocks the request, and the desk shows what happened', async () => {
  const restricted = Object.assign(new Error('recipient not allowed'), { code: 'E_RECIPIENT_PLAN_RESTRICTED' });
  const { env, mailer } = setup({}, (m) => (m.to === 'owner@example.org' ? restricted : null));
  const lines: string[] = [];
  const original = console.log;
  console.log = (line: unknown) => void lines.push(String(line));
  try {
    await send(env);
  } finally {
    console.log = original;
  }
  assert.equal(mailer.sent.length, 1, 'staff still got theirs');
  assert.equal(lines.length, 2);
  for (const line of lines) assert.ok(!line.includes('@'), 'logs never carry an address');
  assert.deepEqual(JSON.parse(lines[1]), { event: 'notice', kind: 'receipt', ok: false, error: 'E_RECIPIENT_PLAN_RESTRICTED' });

  const desk = await (await get(env, '/desk/r/M-0001')).text();
  assert.match(desk, /New-request email to staff\. Sent\./);
  assert.match(desk, /Receipt with the private link, to the requester\. <strong>Not sent<\/strong>: the address isn&#39;t on the account&#39;s allowed list\./);
});

test('the hourly limit stops request emails, and failed emails to senders never use up the staff share', async () => {
  const restricted = Object.assign(new Error('recipient not allowed'), { code: 'E_RECIPIENT_PLAN_RESTRICTED' });
  const { env, mailer, db } = setup({ NOTICE_HOURLY_LIMIT: '2' }, (m) => (m.to === 'owner@example.org' ? restricted : null));
  await send(env);
  await send(env);
  await send(env);
  assert.equal(mailer.sent.length, 2, 'staff got two, then the limit');
  const log = await db.prepare(`SELECT kind, error FROM email_log ORDER BY id`).all<{ kind: string; error: string | null }>();
  assert.deepEqual(
    log.results.map((r) => ({ ...r })),
    [
      { kind: 'staff-new', error: null },
      { kind: 'receipt', error: 'E_RECIPIENT_PLAN_RESTRICTED' },
      { kind: 'staff-new', error: null },
      { kind: 'receipt', error: 'E_RECIPIENT_PLAN_RESTRICTED' },
      { kind: 'staff-new', error: 'hourly-limit' },
      { kind: 'receipt', error: 'hourly-limit' },
    ],
  );
});

test('emails can finish after the response', async () => {
  const { env, mailer } = setup();
  const work: Promise<unknown>[] = [];
  const res = await handle(
    new Request(`${origin}/request`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(gutter) }),
    env,
    pack,
    (p) => void work.push(p),
  );
  assert.equal(res.status, 303);
  assert.equal(work.length, 1);
  await Promise.all(work);
  assert.equal(mailer.sent.length, 2);
});
