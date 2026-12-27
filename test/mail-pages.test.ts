import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, handleEmail, type Env } from '../src/index.ts';
import type { InboundMessage } from '../src/intake-email.ts';
import { getThread, holdersOf, messagesIn } from '../src/mail.ts';
import type { OutgoingEmail } from '../src/signin.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';
import { memoryStore } from './helpers/files.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const robin = 'robin@example.org'; // named in the settings
const priya = 'priya@example.org'; // on the board
const lee = 'lee@example.org'; // helps with the news, and nothing else

/** A whole site: people send it email, and staff open its pages. */
async function site(more: Partial<Env> = {}, p = pack) {
  const db = testDatabase();
  const sent: OutgoingEmail[] = [];
  const files = memoryStore();
  const env: Env = {
    DB: db, FILES: files, STAFF_EMAILS: robin, EMAIL_FROM: 'app@example.org', SITE_URL: 'https://hoa.example.org/',
    EMAIL: { send: async (m: OutgoingEmail) => ({ messageId: `<out${sent.push(m)}@example.org>` }) }, ...more,
  };
  db.exec(`INSERT INTO staff_roles (id, name, access) VALUES ('news', 'News', '{"news":"change"}');
    INSERT INTO staff_accounts (email, name, role, added_at, added_by) VALUES ('${priya}', 'Priya Shah', 'board', '2026-12-01', '${robin}'), ('${lee}', '', 'news', '2026-12-01', '${robin}')`);
  const as = (who: string) => {
    const get = (path: string) => handle(new Request(origin + path), { ...env, DEV_STAFF_EMAIL: who }, p);
    const post = (path: string, fields: Record<string, string> | string[][]) =>
      handle(new Request(origin + path, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), { ...env, DEV_STAFF_EMAIL: who }, p);
    return { get, post, text: async (path: string) => (await get(path)).text() };
  };
  let n = 0;
  const email = async (to: string, headers: string[] = [], body = 'Can the board look at the gate?', from = 'Jane Smith <jane@example.org>') => {
    const raw = [
      'Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=example.org', `From: ${from}`, `To: ${to}`, ...(headers.some((h) => h.startsWith('Subject')) ? [] : ['Subject: The side gate']), `Message-ID: <in${++n}@example.org>`, ...headers, '', body,
    ].join('\r\n');
    const out = { rejected: '' };
    await handleEmail({ from: 'someone@example.org', to, raw: new Response(raw).body!, rawSize: raw.length, setReject: (r) => void (out.rejected = r) } as InboundMessage, env, p);
    return out.rejected;
  };
  const give = (office: string, who: string, name = '') => as(robin).post(`/desk/accounts/mail/${office}`, { action: 'give', email: who, name });
  return { db, env, sent, files, as, email, give };
}
const main = (html: string) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const keyOn = (html: string) => /name="key" value="([a-z2-7]{20})"/.exec(html)![1];
const did = (res: Response) => [res.status, new URL(res.headers.get('location')!, origin).searchParams.get('did')];

test('an administrator gives an address to someone and takes it back, and it all stays written down', async () => {
  const s = await site();
  const admin = s.as(robin);
  assert.match(main(await admin.text('/desk/accounts')), /secretary@example\.org<\/a><small>Nobody has it\. Its email waits under Mail\./);
  assert.match(await admin.text('/desk'), /Nobody has the board(&#39;|')s addresses/);

  assert.deepEqual(did(await s.give('secretary', priya)), [303, 'mail-given'], "her account's name is used");
  assert.equal((await s.give('secretary', priya)).status, 303, 'twice changes nothing');
  assert.deepEqual((await holdersOf(s.db)).map((h) => [h.office, h.email, h.name, h.started_by]), [['secretary', priya, 'Priya Shah', robin]]);
  const noName = await s.give('secretary', lee);
  assert.equal(noName.status, 422, 'no name to put on what they send');
  assert.match(main(await noName.text()), /Type their name\. Accounts and roles has none for them/);
  assert.equal((await s.give('secretary', lee, 'lee@example.org')).status, 422, "a name isn't an address");
  assert.equal((await s.give('secretary', 'stranger@example.org', 'A Stranger')).status, 422, 'only for people who can open the desk');
  assert.equal((await s.give('constructor', priya)).status, 404);

  const page = main(await admin.text('/desk/accounts/mail/secretary'));
  assert.match(page, /<strong>Priya Shah<\/strong><small>priya@example\.org · since/);
  assert.match(page, /You now have secretary@example\.org\./);
  assert.match(await admin.text('/desk/accounts/1'), /Has <a href="\/desk\/accounts\/mail\/secretary">secretary@example\.org<\/a>\./);
  assert.match(await admin.text('/desk/accounts/1'), /secretary@example\.org is taken back too\./);

  const [h] = await holdersOf(s.db);
  assert.deepEqual(did(await admin.post('/desk/accounts/mail/secretary', { action: 'take', holder: String(h.id) })), [303, 'mail-taken']);
  assert.deepEqual(await holdersOf(s.db), []);
  assert.match(main(await admin.text('/desk/accounts/mail/secretary')), /Had it before \(1\)/);
  assert.match(main(await admin.text('/desk/accounts')), /Gave an address to priya@example\.org: secretary@[\s\S]*|Took an address back from priya@example\.org: secretary@/);
  for (const path of ['/desk/accounts/mail/secretary', '/desk/accounts']) assert.equal((await s.as(priya).get(path)).status, 403, 'administrators only');
  assert.equal((await s.as(priya).post('/desk/accounts/mail/secretary', { action: 'give', email: priya, name: 'Me' })).status, 403);
});

test("taking someone's access away takes the board's addresses back too", async () => {
  const s = await site();
  await s.give('secretary', priya);
  await s.give('treasurer', priya);
  await s.give('treasurer', robin, 'Robin Vale');
  assert.equal((await s.as(robin).post('/desk/accounts/1', { action: 'end' })).status, 303);
  assert.deepEqual((await holdersOf(s.db)).map((h) => [h.office, h.email]), [['treasurer', robin]]);
  const log = (await s.db.prepare("SELECT target FROM audit_log WHERE action = 'access:mail-take' ORDER BY id").all<{ target: string }>()).results;
  assert.deepEqual(log.map((r) => r.target), [`${priya}: secretary@`, `${priya}: treasurer@`]);
  await s.email('secretary@example.org');
  assert.ok(!s.sent.some((m) => m.to === priya));
});

test('someone who holds an address answers on the page, and the person outside sees only the address', async () => {
  const s = await site();
  await s.give('secretary', lee, 'Lee Park');
  await s.email('secretary@example.org', ['Cc: sam@example.org']);
  assert.deepEqual(s.sent.map((m) => m.to), [lee]);
  const me = s.as(lee);
  assert.match(main(await me.text('/desk/mail')), /<a href="\/desk\/mail\/1">The side gate<\/a>[\s\S]*Can the board look at the gate\?[\s\S]*Jane Smith · Secretary/);
  assert.match(await me.text('/desk/news'), /Mail <span class="count" aria-label="1 waiting">/);
  const page = await me.text('/desk/mail/1');
  assert.match(main(page), /To <strong>jane@example\.org<\/strong>, from secretary@example\.org/);
  const key = keyOn(page);
  assert.match(main(await (await me.post('/desk/mail/1', { action: 'answer', answers: '1', key, text: '  ' })).text()), /Write something first/);
  const answer = [['action', 'answer'], ['answers', '1'], ['key', key], ['text', 'We will look on Friday.'], ['others', 'sam@example.org'], ['others', 'stranger@example.org']];
  assert.deepEqual(did(await me.post('/desk/mail/1', answer)), [303, 'sent']);
  assert.deepEqual(did(await me.post('/desk/mail/1', answer)), [303, 'sent'], 'a second press says the same');
  assert.equal(s.sent.length, 2, 'and sends nothing');
  const out = s.sent[1];
  assert.deepEqual([out.to, out.cc], [['jane@example.org'], ['sam@example.org']], 'only people who were on the email');
  assert.deepEqual(out.from, { email: 'secretary@example.org', name: 'Lee Park, Maple Commons Secretary' });
  assert.ok(!JSON.stringify(out).includes(lee));
  assert.equal((await getThread(s.db, 1))!.waits, 0);
  assert.match(main(await me.text('/desk/mail?show=all')), /You wrote: We will look on Friday\./);
  assert.match(main(await me.text('/desk/mail')), /No email is waiting for an answer\./);
});

test('someone who reads the mail without holding the address can answer nothing, and it is written down', async () => {
  const s = await site();
  await s.give('secretary', lee, 'Lee Park');
  await s.email('secretary@example.org');
  const reader = s.as(priya);
  const page = main(await reader.text('/desk/mail/1'));
  assert.match(page, /Only someone who holds secretary@example\.org can answer\./);
  assert.doesNotMatch(page, /<form/, 'the board looks at it, and changes nothing');
  await reader.get('/desk/mail/1');
  assert.match(main(await s.as(lee).text('/desk/mail/1')), /priya@example\.org opened it/);
  assert.equal((await s.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'mail:open'").first<{ n: number }>())!.n, 1, 'once a day');
  for (const action of ['answer', 'done', 'spam', 'keep', 'file']) assert.equal((await reader.post('/desk/mail/1', { action, answers: '1', key: 'a'.repeat(20), text: 'Hello' })).status, 403, action);
  assert.equal(s.sent.length, 1, 'the copy, and nothing else');
  // An administrator can work on it and still not write as the secretary.
  assert.equal((await s.as(robin).post('/desk/mail/1', { action: 'answer', answers: '1', key: 'a'.repeat(20), text: 'Hello' })).status, 403);
  assert.deepEqual(did(await s.as(robin).post('/desk/mail/1', { action: 'done' })), [303, 'done']);
});

test("someone with an address sees that address's mail, and no other", async () => {
  const s = await site();
  await s.give('treasurer', lee, 'Lee Park');
  await s.email('secretary@example.org');
  await s.email('treasurer@example.org', ['Subject: A bill']);
  const me = s.as(lee);
  const list = main(await me.text('/desk/mail?show=all'));
  assert.match(list, /A bill/);
  assert.doesNotMatch(list, /The side gate/);
  assert.match(main(await me.text('/desk/mail?show=all&office=secretary&q=side+gate')), /No email matches that/);
  for (const path of ['/desk/mail/1', '/desk/mail/1/m/1/original', '/desk/mail/2/m/1/original', '/desk/mail/99']) assert.equal((await me.get(path)).status, 404, path);
  assert.equal((await me.get('/desk/mail/2')).status, 200);
  assert.equal((await me.post('/desk/mail/1', { action: 'done' })).status, 404);
  assert.equal((await me.post('/desk/mail/new', { office: 'secretary', to: 'jane@example.org', subject: 'Hi', text: 'Hi', key: 'a'.repeat(20) })).status, 403, "not from an address that isn't theirs");
  // Nothing at all for someone who has neither.
  const other = await site();
  assert.equal((await other.as(lee).get('/desk/mail')).status, 403);
});

test('what an administrator keeps to administrators opens for nobody else', async () => {
  const s = await site();
  await s.give('secretary', lee, 'Lee Park');
  await s.email('secretary@example.org');
  assert.equal((await s.as(lee).post('/desk/mail/1', { action: 'keep', kept: 'board' })).status, 403, 'they would shut themself out');
  assert.deepEqual(did(await s.as(robin).post('/desk/mail/1', { action: 'keep', kept: 'admins' })), [303, 'kept']);
  for (const who of [lee, priya]) {
    assert.equal((await s.as(who).get('/desk/mail/1')).status, 404);
    assert.doesNotMatch(await s.as(who).text('/desk/mail?show=all'), /The side gate/);
  }
  assert.match(main(await s.as(robin).text('/desk/mail/1')), /Only administrators can open this\./);
  assert.deepEqual(did(await s.as(robin).post('/desk/mail/1', { action: 'keep', kept: '' })), [303, 'kept']);
  assert.equal((await s.as(lee).get('/desk/mail/1')).status, 200);
});

test('a new email from the page goes to the people named, and says what is missing first', async () => {
  const s = await site();
  await s.give('secretary', priya);
  const me = s.as(priya);
  const key = keyOn(await me.text('/desk/mail/new'));
  const wrong = await me.post('/desk/mail/new', { office: 'secretary', to: 'jane', subject: '', text: 'Hello <b>there</b>', key });
  assert.equal(wrong.status, 422);
  const page = main(await wrong.text());
  for (const says of [/This isn(&#39;|')t a whole email address: jane\./, /Give it a subject\./, /Hello &lt;b&gt;there/]) assert.match(page, says);
  const good = { office: 'secretary', to: 'Jane Smith <jane@example.org>, bo@example.org', cc: 'sam@example.org', subject: 'The gate', text: 'It is fixed.', key };
  assert.deepEqual(did(await me.post('/desk/mail/new', good)), [303, 'sent']);
  assert.deepEqual(did(await me.post('/desk/mail/new', good)), [303, 'sent']);
  assert.deepEqual(s.sent.map((m) => [m.to, m.cc, m.subject]), [[['jane@example.org', 'bo@example.org'], ['sam@example.org'], 'The gate']]);
  assert.equal((await me.post('/desk/mail/new', { ...good, key: 'nope' })).status, 400);
  // The people she wrote to answer the address, and it lands in the same conversation.
  await s.email('secretary@example.org', ['Subject: Re: The gate', 'In-Reply-To: <out1@example.org>'], 'Thank you.');
  assert.equal((await messagesIn(s.db, 1)).length, 2);
});

test("an email that didn't go out says why and can be sent again", async () => {
  let down = true;
  const s = await site();
  const { send } = s.env.EMAIL!;
  s.env.EMAIL = { send: async (m) => { if (down) throw Object.assign(new Error('no'), { code: 'E_RECIPIENT_PLAN_RESTRICTED' }); return send(m); } };
  await s.give('secretary', priya);
  const me = s.as(priya);
  const res = await me.post('/desk/mail/new', { office: 'secretary', to: 'jane@example.org', subject: 'The gate', text: 'It is fixed.', key: 'b'.repeat(20) });
  assert.deepEqual(did(res), [303, 'not-sent']);
  assert.match(main(await me.text('/desk/mail/1')), /This was not sent\.<\/strong> The site(&#39;|')s email plan sends only to addresses it has confirmed[\s\S]*Send it again<\/button>/);
  assert.match(main(await me.text('/desk/mail?show=all')), /Not sent/);
  down = false;
  assert.deepEqual(did(await me.post('/desk/mail/1', { action: 'again', message: '1' })), [303, 'sent']);
  assert.equal(s.sent.length, 1);
  assert.equal((await me.post('/desk/mail/1', { action: 'again', message: '99' })).status, 404);
});

test('a copy that failed goes out later, when someone opens the mail', async () => {
  let down = true;
  const s = await site();
  const { send } = s.env.EMAIL!;
  s.env.EMAIL = { send: async (m) => { if (down && m.to === lee) throw Object.assign(new Error('no'), { code: 'E_INTERNAL_SERVER_ERROR' }); return send(m); } };
  await s.give('secretary', priya);
  await s.give('secretary', lee, 'Lee Park');
  const me = s.as(priya);
  assert.deepEqual(did(await me.post('/desk/mail/new', { office: 'secretary', to: 'jane@example.org', subject: 'The gate', text: 'It is fixed.', key: 'b'.repeat(20) })), [303, 'sent']);
  assert.match(main(await me.text('/desk/mail/1')), /lee@example\.org \(it didn(&#39;|')t go out/);
  down = false;
  await me.get('/desk/mail');
  assert.equal(s.sent.length, 1, 'not right away');
  s.db.exec("UPDATE mail_copies SET tried_at = '2026-12-01T00:00:00Z'");
  await me.get('/desk/mail');
  assert.deepEqual(s.sent.map((m) => m.to), [['jane@example.org'], lee]);
  s.db.exec("UPDATE mail_messages SET sent_at = NULL, tried_at = '2026-12-01T00:00:00Z'");
  assert.match(main(await me.text('/desk/mail/1')), /This may not have been sent\.<\/strong> The site stopped/);
});

test("the form to give an address says when the site has no name for someone, and asks for it when it has none at all", async () => {
  const s = await site();
  const form = async () => main(await s.as(robin).text('/desk/accounts/mail/secretary'));
  const input = (html: string) => /<input id="name"[^>]*>/.exec(html)![0];
  // Priya's account has a name. Lee's has none, and Robin is only in the settings.
  assert.match(await form(), /Leave it empty to use their name from Accounts and roles\. If the list above shows only an email address, type their name here\./);
  assert.doesNotMatch(input(await form()), /required/);
  await s.give('secretary', priya);
  assert.doesNotMatch(await form(), /Leave it empty/);
  assert.match(input(await form()), / required/);
  await s.as(robin).post('/desk/accounts/mail/secretary', { action: 'take', holder: '1' });
  s.db.exec(`UPDATE staff_accounts SET name = 'Lee Park' WHERE email = '${lee}'`);
  await s.give('secretary', robin, 'Robin Vale');
  assert.match(await form(), /Leave it empty to use their name from Accounts and roles\.<\/span>/);
});

test("a name on an ended account isn't offered to someone the settings still let in", async () => {
  const s = await site();
  await s.give('secretary', priya);
  s.db.exec(`INSERT INTO staff_accounts (email, name, role, added_at, added_by, ended_at, ended_by)
    SELECT '${robin}', 'Robin Vale', role, added_at, added_by, added_at, added_by FROM staff_accounts WHERE email = '${lee}'`);
  const html = main(await s.as(robin).text('/desk/accounts/mail/secretary'));
  assert.match(html, new RegExp(`<option value="${robin}">${robin}</option>`));
  assert.doesNotMatch(html, /Leave it empty/);
  assert.match(html, /<input id="name"[^>]* required/);
  assert.equal((await s.give('secretary', robin)).status, 422, 'the form asked for what the site needs');
});

test('files and originals are saved to a device, and never open in the page', async () => {
  const s = await site();
  await s.give('secretary', lee, 'Lee Park');
  const parts = [
    '--b1', 'Content-Type: text/plain', '', 'See the page.', '--b1', 'Content-Type: text/html; name="página \\"x\\".html"', 'Content-Disposition: attachment; filename="gate <x>.html"', 'Content-Transfer-Encoding: base64', '', btoa('<script>alert(1)</script>'), '--b1--', ''].join('\r\n');
  await s.email('secretary@example.org', ['MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b1"'], parts);
  const me = s.as(lee);
  assert.match(main(await me.text('/desk/mail/1')), /<a href="\/desk\/mail\/1\/m\/1\/f\/0">gate &lt;x&gt;\.html<\/a>/);
  const file = await me.get('/desk/mail/1/m/1/f/0');
  assert.equal(await file.text(), '<script>alert(1)</script>');
  assert.equal(file.headers.get('content-type'), 'application/octet-stream');
  assert.match(file.headers.get('content-disposition')!, /^attachment; filename="gate x\.html"; filename\*=UTF-8''gate%20%3Cx%3E\.html$/);
  assert.match(file.headers.get('content-security-policy')!, /default-src 'none'.*sandbox/);
  const whole = await me.get('/desk/mail/1/m/1/original');
  assert.equal(whole.headers.get('content-type'), 'message/rfc822');
  assert.match(whole.headers.get('content-disposition')!, /^attachment; filename="The side gate\.eml"/);
  assert.match(await whole.text(), /^Authentication-Results/);
  assert.equal((await me.get('/desk/mail/1/m/1/f/7')).status, 404);
});

test('what a stranger writes is never more than words on the page', async () => {
  const s = await site();
  await s.give('secretary', lee, 'Lee Park');
  await s.email('secretary@example.org', ['Subject: <img src=x onerror=alert(1)>'], '<script>alert(2)</script>', '"<b>Eve</b>" <eve@example.org>');
  for (const path of ['/desk/mail', '/desk/mail/1']) assert.doesNotMatch(main(await s.as(lee).text(path)), /<script|<img|<b>Eve/, path);
});

test('an email shows with its formatting, and its links open only when it is from who it says', async () => {
  const s = await site();
  await s.give('secretary', lee, 'Lee Park');
  const me = s.as(lee);
  const html = '<h1 onclick="x()">Your bid</h1><p>See <a href="https://bids.example.net/1">bank.example.org</a><img src="https://example.net/look.gif"></p><table><tr><td>Pump</td><td>$2,400</td></tr></table>';
  await s.email('secretary@example.org', ['MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8'], html);
  assert.match(main(await me.text('/desk/mail/1')), /<div class="message rich"><h3>Your bid<\/h3>\n<p>See <a href="https:\/\/bids\.example\.net\/1" rel="nofollow noopener noreferrer">bank\.example\.org<\/a> \(bids\.example\.net\)<\/p>\n<div class="table-wrap"[^>]*><table><tr><td>Pump<\/td>/);
  assert.doesNotMatch(main(await me.text('/desk/mail/1')), /onclick|<img|look\.gif/);
  s.db.exec('UPDATE mail_messages SET trusted = 0');
  assert.match(main(await me.text('/desk/mail/1')), /See bank\.example\.org \(bids\.example\.net\)<\/p>/);
  // Even what's in the database is read again, and never put on the page as it is.
  s.db.exec(`UPDATE mail_messages SET html = '<b>ok</b><script>alert(1)</script><img src=x onerror=alert(2)>'`);
  const page = main(await me.text('/desk/mail/1'));
  assert.match(page, /<b>ok<\/b>/);
  assert.doesNotMatch(page, /alert|<img/);
  s.db.exec("UPDATE mail_messages SET html = ''");
  assert.match(main(await me.text('/desk/mail/1')), /formatting isn't shown here/);
});

test('a conversation filed with a project shows on its page, to someone who may read it', async () => {
  const s = await site();
  await s.give('secretary', robin, 'Robin Vale');
  await s.email('secretary@example.org');
  s.db.exec("INSERT INTO board_items (kind, id, title, fields, sort, created_at, updated_at, updated_by) VALUES ('project', 'T-1', 'Fix the gate', '{}', 1, '2026-12-01T18:00:00Z', '2026-12-01T18:00:00Z', 'x')");
  const me = s.as(robin);
  assert.equal((await me.post('/desk/mail/1', { action: 'file', about: 'project:nope' })).status, 422);
  assert.deepEqual(did(await me.post('/desk/mail/1', { action: 'file', about: 'project:T-1' })), [303, 'filed']);
  assert.match(main(await me.text('/desk/mail/1')), /Filed with <a href="\/desk\/board\/projects\/T-1">Fix the gate<\/a>/);
  assert.match(main(await s.as(priya).text('/desk/board/projects/T-1')), /Board mail<\/h2>[\s\S]*\/desk\/mail\/1">The side gate/);
  await me.post('/desk/mail/1', { action: 'keep', kept: 'admins' });
  assert.doesNotMatch(main(await s.as(priya).text('/desk/board/projects/T-1')), /The side gate/);
  assert.deepEqual(did(await me.post('/desk/mail/1', { action: 'unfile' })), [303, 'unfiled']);
});

test('spam leaves the lists and is still there', async () => {
  const s = await site();
  await s.give('secretary', lee, 'Lee Park');
  await s.email('secretary@example.org');
  const me = s.as(lee);
  assert.deepEqual(did(await me.post('/desk/mail/1', { action: 'spam' })), [303, 'spam']);
  for (const show of ['waiting', 'all']) assert.doesNotMatch(main(await me.text(`/desk/mail?show=${show}`)), /The side gate/);
  assert.match(main(await me.text('/desk/mail?show=spam')), /The side gate/);
  assert.deepEqual(did(await me.post('/desk/mail/1', { action: 'not-spam' })), [303, 'not-spam']);
  assert.match(main(await me.text('/desk/mail')), /The side gate/);
});

test("a site without shared addresses has no trace of them, and one without storage doesn't take their mail", async () => {
  const none = await site({}, { ...pack, community: { ...pack.community, mail: undefined } });
  assert.equal((await none.as(robin).get('/desk/mail')).status, 404);
  assert.equal((await none.as(robin).get('/desk/accounts/mail/secretary')).status, 404);
  assert.doesNotMatch(await none.as(robin).text('/desk/accounts'), /Shared addresses|Board mail/);
  assert.doesNotMatch(await none.as(robin).text('/desk/accounts/roles/board'), /Board mail/);
  assert.doesNotMatch(await none.as(robin).text('/desk'), /\/desk\/mail/);
  assert.doesNotMatch(await none.as(robin).text('/desk/help'), /\/desk\/mail|shared address/);
  assert.match(await none.email('secretary@example.org'), /./, 'the old inbox turns away an address it doesn\'t know');

  const bare = await site({ FILES: undefined });
  assert.equal(await bare.email('secretary@example.org'), "This address doesn't take mail yet.");
  assert.equal((await bare.db.prepare('SELECT COUNT(*) AS n FROM mail_messages').first<{ n: number }>())!.n, 0);
  assert.doesNotMatch(await bare.as(robin).text('/privacy'), /When you email the board/);
  const on = await site();
  assert.match(await on.as(robin).text('/privacy'), /When you email the board[\s\S]*secretary@example\.org/);
});
