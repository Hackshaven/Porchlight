import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DeskUser } from '../src/access.ts';
import type { InboundMessage } from '../src/intake-email.ts';
import {
  answerTo, getMessage, getThread, giveOffice, holdersOf, keepTo, listThreads, mailWaiting, mayRead, messagesIn, officeIn, replyAddress, setSpam, takeOffice, threadKeyIn, threadRef, type MailCopy,
} from '../src/mail.ts';
import { IN_A_DAY, receiveMail } from '../src/mail-in.ts';
import { OUT_A_DAY, retryCopies, sendCopies, sendOn, sendOut, writeOut, type MailSite } from '../src/mail-out.ts';
import { addressed, addressesIn, ownWords, plainSubject, quoted, unwrapped, wordsHtml } from '../src/mail-words.ts';
import { readMail, unpackFile } from '../src/mime.ts';
import { ADMIN, readAccess } from '../src/roles.ts';
import type { OutgoingEmail } from '../src/signin.ts';
import type { Pack } from '../src/types.ts';
import { validatePack } from '../src/validate.ts';
import { testDatabase } from './helpers/d1.ts';
import { memoryStore } from './helpers/files.ts';

const base = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const mail = { domain: 'example.org', offices: [{ id: 'secretary', name: 'Secretary' }, { id: 'treasurer', name: 'Treasurer' }] };
const pack: Pack = { ...base, community: { ...base.community, mail } };
const robin = 'robin@example.org';
const casey = 'casey@example.org';
const lee = 'lee@example.org';
const NOW = new Date('2027-01-06T01:30:00Z');

const CONFIRMED = 'Authentication-Results: mx.cloudflare.net;\r\n dkim=pass header.d=example.org header.s=s1; dmarc=pass header.from=example.org';
const letter = (headers: string[], body: string, confirmed = true) => [...(confirmed ? [CONFIRMED] : []), ...headers, '', body].join('\n').replace(/\r?\n/g, '\r\n');
let made = 0;
/** An email from a resident to an office, in plain text. */
const hello = (more: string[] = [], body = 'Can the board look at the gate?', confirmed = true) =>
  letter(['From: Jane Smith <jane@example.org>', 'To: secretary@example.org', 'Subject: The side gate', 'Date: Tue, 05 Jan 2027 18:30:00 -0700', ...(more.some((h) => /^message-id/i.test(h)) ? [] : [`Message-ID: <m${++made}@example.org>`]), ...more], body, confirmed);
/** The same with a picture of the gate, and a logo in the signature. */
const withFiles = (from: string, extra: string[] = []) =>
  letter([`From: ${from}`, 'Subject: Two files', `Message-ID: <f${++made}@example.org>`, ...extra, 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b1"'], [
    '--b1', 'Content-Type: text/plain; charset=utf-8', '', 'To: jane@example.org', '', 'Here is the drawing.',
    '--b1', 'Content-Type: application/pdf; name="gate.pdf"', 'Content-Disposition: attachment; filename="gate.pdf"', 'Content-Transfer-Encoding: base64', '', btoa('a small drawing'), '--b1--', ''].join('\n'));

function site(options: { fail?: (m: OutgoingEmail) => string | null; staff?: DeskUser[]; mailer?: boolean } = {}) {
  const sent: OutgoingEmail[] = [];
  const logs: Array<Record<string, unknown>> = [];
  const files = memoryStore();
  const people: DeskUser[] = options.staff ?? [
    { who: robin, canAct: true, access: readAccess(ADMIN, '{}') },
    { who: casey, canAct: true, access: readAccess('board', JSON.stringify({ board: 'change', mail: 'look' })) },
    { who: lee, canAct: true, access: readAccess('volunteer', JSON.stringify({ news: 'change' })) },
  ];
  let n = 0;
  const s: MailSite = {
    pack, mail, db: testDatabase(), files, noticeFrom: 'app@example.org', origin: 'https://hoa.example.org', everyone: async () => people, log: (d) => logs.push(d),
    ...(options.mailer === false ? {} : {
      mailer: {
        send: async (m) => {
          const code = options.fail?.(m);
          if (code) throw Object.assign(new Error('no'), { code });
          sent.push(m);
          return { messageId: `<out${++n}@example.org>` };
        },
      },
    }),
  };
  const receive = async (to: string, raw: string, { envelope = 'someone@example.org', at = NOW } = {}) => {
    const out = { rejected: '' };
    const message: InboundMessage = { from: envelope, to, raw: new Response(raw).body!, rawSize: raw.length, setReject: (r) => void (out.rejected = r) };
    const where = officeIn(pack, to);
    assert.ok(where, `${to} is one of the board's addresses`);
    await receiveMail(message, where, s, at);
    return out.rejected;
  };
  const copies = async () => (await s.db.prepare('SELECT * FROM mail_copies ORDER BY id').all<MailCopy & { tries: number }>()).results;
  return { s, db: s.db, sent, logs, files, people, receive, copies };
}

const from = (m: OutgoingEmail) => (typeof m.from === 'string' ? m.from : `${m.from.name} <${m.from.email}>`);

test("a message to one of the board's addresses is told from every other address", () => {
  assert.deepEqual(officeIn(pack, 'Secretary@Example.org'), { office: 'secretary', answer: null });
  assert.deepEqual(officeIn(pack, 'secretary+r-abc@example.org'), { office: 'secretary', answer: 'abc' });
  assert.deepEqual(officeIn(pack, 'secretary+news@example.org'), { office: 'secretary', answer: null });
  for (const other of ['boardroom@example.org', 'secretary@example.com', 'secretary', 'constructor@example.org']) assert.equal(officeIn(pack, other), null);
  assert.equal(officeIn({ ...pack, community: { ...pack.community, mail: undefined } }, 'secretary@example.org'), null);
  const key = 'abcdefghij234567abcd';
  assert.equal(threadKeyIn(mail, threadRef(mail, key)), key);
  assert.equal(threadKeyIn(mail, `<c-${key}@example.com>`), null);
  assert.equal(threadKeyIn(mail, '<something@example.org>'), null);
});

test("a pack's shared addresses are checked before the site is built", () => {
  const problems = (change: object) => validatePack({ ...pack, community: { ...pack.community, mail: { ...mail, ...change } } } as Pack).filter((p) => p.includes('community.mail'));
  assert.deepEqual(problems({}), []);
  assert.deepEqual(problems({ offices: [{ id: 'vice.president', name: 'Vice President' }] }), []);
  for (const id of ['a..b', '.a', 'a-', 'a+b', 'Secretary', '']) assert.equal(problems({ offices: [{ id, name: 'Secretary' }] }).length, 1, id);
  assert.equal(problems({ offices: [mail.offices[0], mail.offices[0]] }).length, 1);
  assert.equal(problems({ domain: 'example' }).length, 1);
});

test('an email is kept whole, then its words go to everyone who holds the address, and to nobody else', async () => {
  const { s, db, sent, files, receive, copies } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await giveOffice(db, 'secretary', casey, 'Casey Lee', robin, NOW);
  await giveOffice(db, 'treasurer', lee, 'Lee Park', robin, NOW);
  const raw = hello(['Cc: sam@example.org']);
  assert.equal(await receive('secretary@example.org', raw), '');

  const [key] = [...files.items.keys()];
  assert.match(key, /^mail\/2027\/01\/[a-z2-7]{20}\.eml$/);
  assert.equal(new TextDecoder().decode(files.items.get(key)!.bytes), raw, 'the message is kept as it came');

  assert.deepEqual(sent.map((m) => m.to), [robin, casey]);
  const [first] = sent;
  assert.equal(from(first), 'Jane Smith via Secretary <secretary@example.org>');
  assert.equal(first.subject, 'The side gate');
  assert.match(first.text, /^Can the board look at the gate\?\n\n--\nBoard mail · secretary@example\.org · from Jane Smith \(jane@example\.org\) · also to sam@example\.org\nWhole conversation: https:\/\/hoa\.example\.org\/desk\/mail\/1$/);
  assert.equal(first.headers!['Auto-Submitted'], 'auto-generated');
  const [a, b] = await copies();
  assert.equal(first.replyTo, replyAddress(mail, 'secretary', a.token!));
  assert.notEqual(a.token, b.token);

  const thread = (await getThread(db, 1))!;
  assert.deepEqual([thread.subject, thread.who, thread.waits, thread.office], ['The side gate', 'Jane Smith', 1, 'secretary']);
  assert.equal(first.headers!.References, threadRef(mail, thread.key));
  const [m] = await messagesIn(db, 1);
  assert.deepEqual([m.text, m.trusted, m.to, m.cc, m.stored], ['Can the board look at the gate?', 1, ['secretary@example.org'], ['sam@example.org'], key]);
  assert.deepEqual(answerTo(s.mail, 'secretary', m), ['jane@example.org']);
});

test('the same email arriving twice is kept once, and finishes only the copies that are missing', async () => {
  let broken = true;
  const { db, sent, files, receive, copies } = site({ fail: (m) => (broken && m.to === casey ? 'E_INTERNAL_SERVER_ERROR' : null) });
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await giveOffice(db, 'secretary', casey, 'Casey Lee', robin, NOW);
  const raw = hello();
  await assert.rejects(receive('secretary@example.org', raw), /still has to go out/, "so the sender's mail system brings it again");
  assert.deepEqual((await copies()).map((c) => [c.email, c.ok, c.error]), [[robin, 1, null], [casey, 0, 'E_INTERNAL_SERVER_ERROR']]);
  broken = false;
  await receive('secretary@example.org', raw);
  assert.deepEqual(sent.map((m) => m.to), [robin, casey]);
  assert.equal(files.items.size, 1);
  assert.equal((await messagesIn(db, 1)).length, 1);
});

test('an email that arrives twice at the same moment is kept once and copied once, with or without a Message-ID', async () => {
  for (const id of ['Message-ID: <twice@example.org>', 'Message-ID:']) {
    const { db, sent, files, receive } = site();
    await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
    const raw = hello([id]);
    // The one that comes second may find a copy on its way, and then its sender tries again.
    await Promise.allSettled([receive('secretary@example.org', raw), receive('secretary@example.org', `Received: from b.example.org by a.example.org\r\n${raw}`)]);
    await receive('secretary@example.org', `Received: from c.example.org by a.example.org\r\n${raw}`);
    assert.equal((await messagesIn(db, 1)).length, 1, id);
    assert.equal((await listThreads(db, { who: robin, canAct: true }, { show: 'all' })).rows.length, 1);
    assert.deepEqual(sent.map((m) => m.to), [robin]);
    assert.equal(files.items.size, 1);
    // A sender can use one Message-ID for two emails, or none.
    await receive('secretary@example.org', hello([id], 'And the lock?'));
    assert.equal(sent.length, 2, 'other words are another email');
  }
});

test('the same words without a date or a Message-ID are one email that day, and another the next', async () => {
  const { db, sent, receive } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  const raw = letter(['From: Jane <jane@example.org>', 'Subject: Trash day'], 'Is it Monday?');
  await receive('secretary@example.org', raw);
  await receive('secretary@example.org', raw);
  assert.equal(sent.length, 1);
  await receive('secretary@example.org', raw, { at: new Date(NOW.getTime() + 86_400_000) });
  assert.equal(sent.length, 2);
});

test('an email that came again sends the files of the one that was kept', async () => {
  let broken = true;
  const { db, sent, receive } = site({ fail: () => (broken ? 'E_INTERNAL_SERVER_ERROR' : null) });
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  const raw = withFiles('Jane <jane@example.org>');
  await assert.rejects(receive('secretary@example.org', raw));
  broken = false;
  await receive('secretary@example.org', `Received: from a-much-longer-name.example.org by mx.example.org; Tue, 5 Jan 2027 18:45:00 -0700\r\n${raw}`);
  assert.deepEqual(sent.map((m) => [m.to, atob(m.attachments![0].content as string)]), [[robin, 'a small drawing']]);
});

/** Runs `work` while the database refuses every statement that starts with `sql`. */
async function without(s: MailSite, sql: string, work: () => Promise<unknown>): Promise<void> {
  const { db } = s;
  s.db = new Proxy(db, { get: (d, name) => (name === 'prepare' ? (q: string) => {
    if (q.startsWith(sql)) throw new Error('The database is away.');
    return d.prepare(q);
  } : Reflect.get(d, name).bind(d)) });
  try {
    await work();
  } finally {
    s.db = db;
  }
}

test('an email the database lost hold of is read the next time, and one that keeps stopping the site is passed on without its words', async () => {
  const { s, db, sent, receive } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  const raw = hello();
  await without(s, 'UPDATE mail_messages SET text', () => assert.rejects(receive('secretary@example.org', raw), /database is away/));
  assert.equal((await getMessage(db, 1))!.read_at, null);
  await receive('secretary@example.org', raw);
  assert.equal((await getMessage(db, 1))!.text, 'Can the board look at the gate?');
  assert.match(sent[0].text, /^Can the board look at the gate\?/);

  const odd = hello([], 'Odd.');
  for (let i = 0; i < 3; i++) await without(s, 'UPDATE mail_messages SET text', () => assert.rejects(receive('secretary@example.org', odd)));
  await receive('secretary@example.org', odd);
  assert.match(sent[1].text, /^\[The words of this email could not be read here\. The original is kept\.\]/);
});

test("a copy that can't go out is tried a few times, then left for later, and one that never can isn't asked for again", async () => {
  let code: string | null = 'E_RATE_LIMIT_EXCEEDED';
  let tries = 0;
  const { s, db, sent, receive, copies } = site({ fail: () => (tries++, code) });
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  const raw = hello();
  for (let i = 0; i < 3; i++) await assert.rejects(receive('secretary@example.org', raw), /still has to go out/);
  await receive('secretary@example.org', raw);
  assert.equal(tries, 4, "and then the sender's mail system hears that it was taken");
  const soon = new Date();
  const later = new Date(soon.getTime() + 2 * 3600_000);
  await db.prepare('UPDATE mail_messages SET at = ?').bind(soon.toISOString()).run();
  await retryCopies(s, soon);
  assert.equal(tries, 4, 'not within the hour');
  code = null;
  await retryCopies(s, later);
  assert.deepEqual(sent.map((m) => m.to), [robin]);
  assert.deepEqual((await copies()).map((c) => [c.ok, c.error, c.tries]), [[1, null, 5]]);
  await retryCopies(s, later);
  assert.equal(sent.length, 1);

  code = 'E_RECIPIENT_PLAN_RESTRICTED';
  assert.equal(await receive('secretary@example.org', hello()), '');
  await db.prepare('UPDATE mail_messages SET at = ?').bind(soon.toISOString()).run();
  await retryCopies(s, later);
  assert.equal(tries, 6);
});

test('an email to two addresses at once reaches someone who holds both only once', async () => {
  const { s, db, sent, receive, copies } = site();
  for (const office of ['secretary', 'treasurer']) await giveOffice(db, office, robin, 'Robin Vale', robin, NOW);
  const raw = hello(['Cc: treasurer@example.org']);
  const { send } = s.mailer!;
  let go = () => {};
  const started = new Promise<void>((begun) => {
    s.mailer = { send: async (m) => { begun(); await new Promise<void>((r) => { go = r; }); return send(m); } };
  });
  const first = receive('secretary@example.org', raw);
  await started;
  await assert.rejects(receive('treasurer@example.org', raw), /still has to go out/, 'while the first is on its way');
  go();
  await first;
  await receive('treasurer@example.org', raw);
  assert.equal(sent.length, 1);
  assert.deepEqual((await copies()).map((c) => [c.ok, c.error]), [[1, null], [1, 'other-address']]);

  // A note that nobody holds an address has none of the words, so it doesn't stand in for the copy.
  const half = site();
  await giveOffice(half.db, 'treasurer', robin, 'Robin Vale', robin, NOW);
  await half.receive('secretary@example.org', raw);
  await half.receive('treasurer@example.org', raw);
  assert.deepEqual(half.sent.filter((m) => m.to === robin).map((m) => Boolean(m.replyTo)), [false, true]);
});

test('copies that were never started go out later, and a note becomes a copy for whoever has the address by then', async () => {
  let code: string | null = null;
  const { s, db, sent, receive, copies } = site({ fail: () => code });
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await giveOffice(db, 'secretary', casey, 'Casey Lee', robin, NOW);
  const now = new Date();
  const later = new Date(now.getTime() + 2 * 3600_000);
  const out = await writeOut(s, { office: 'secretary', thread: null, answers: null, to: ['jane@example.org'], cc: [], subject: 'The gate', text: 'It is fixed.', by: robin, name: 'Robin Vale', key: 'k1' }, now);
  const { everyone } = s;
  s.everyone = async () => { throw new Error('The database is away.'); };
  assert.deepEqual(await sendOn(s, out.id, now), { error: null, done: false });
  s.everyone = everyone;
  await retryCopies(s, now);
  assert.deepEqual([sent.length, (await copies()).length], [1, 0], 'not within the hour');
  await retryCopies(s, later);
  await retryCopies(s, later);
  assert.deepEqual(sent.map((m) => m.to), [['jane@example.org'], casey]);

  code = 'E_INTERNAL_SERVER_ERROR';
  await assert.rejects(receive('treasurer@example.org', hello(), { at: now }));
  await giveOffice(db, 'treasurer', robin, 'Robin Vale', robin, NOW);
  code = null;
  await retryCopies(s, later);
  assert.deepEqual([sent[2].to, sent[2].text.slice(0, 30)], [robin, 'Can the board look at the gate']);
  assert.match(String(sent[2].replyTo), /^treasurer\+r-[a-z2-7]{20,}@example\.org$/);
});

test('two tries at the same copies send each one once', async () => {
  const { s, db, sent, receive } = site();
  await receive('secretary@example.org', hello());
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await db.prepare('DELETE FROM mail_copies').run();
  sent.length = 0;
  const [t, m] = [(await getThread(db, 1))!, (await getMessage(db, 1))!];
  await Promise.all([sendCopies(s, t, m), sendCopies(s, t, m)]);
  assert.deepEqual(sent.map((x) => x.to), [robin]);
  assert.equal(await sendCopies(s, t, m), true);
  assert.equal(sent.length, 1);
});

test("an answer from someone's own mail app goes out from the shared address, with their own address nowhere in it", async () => {
  const { db, sent, receive, copies } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await giveOffice(db, 'secretary', casey, 'Casey Lee', robin, NOW);
  await receive('secretary@example.org', hello(['Message-ID: <gate-1@example.org>']));
  const [a] = await copies();
  sent.length = 0;
  const answer = letter(
    [`From: Robin <${robin}>`, `To: ${replyAddress(mail, 'secretary', a.token!)}`, 'Subject: Re: The side gate', 'Message-ID: <r1@example.org>'],
    'Yes, on Monday.\n\nOn Tue, Jan 5, 2027 at 6:30 PM Jane Smith via Secretary <secretary@example.org>\nwrote:\n\n> Can the board look at the gate?\n>\n> --\n> Board mail · secretary@example.org · from Jane Smith (jane@example.org)\n> Whole conversation: https://hoa.example.org/desk/mail/1',
  );
  assert.equal(await receive(replyAddress(mail, 'secretary', a.token!), answer), '');
  const [out, copy, ...rest] = sent;
  assert.deepEqual(rest, []);
  assert.deepEqual(out.to, ['jane@example.org']);
  assert.equal(from(out), `Robin Vale, ${pack.community.shortName} Secretary <secretary@example.org>`);
  assert.equal(out.text, 'Yes, on Monday.\n\nOn Tue, Jan 5, 2027, Jane Smith wrote:\n> Can the board look at the gate?');
  assert.equal(out.headers!['In-Reply-To'], '<gate-1@example.org>');
  assert.match(out.headers!.References, /^<c-[a-z2-7]{20}@example\.org> <gate-1@example\.org>$/);
  assert.equal(JSON.stringify(out).includes(robin), false);
  assert.equal(out.replyTo, undefined);
  assert.equal(copy.to, casey, 'the other person who holds the address sees what was sent');
  assert.match(copy.text, /^Yes, on Monday\.\n\n--\nBoard mail · secretary@example\.org · sent by Robin Vale · to jane@example\.org\n/);

  const thread = (await getThread(db, 1))!;
  assert.equal(thread.waits, 0);
  const [, m] = await messagesIn(db, 1);
  assert.deepEqual([m.direction, m.text, m.sent_by, m.mime_id, m.error], ['out', 'Yes, on Monday.', robin, `out3@example.org`, null]);

  await receive(replyAddress(mail, 'secretary', a.token!), answer);
  assert.equal(sent.length, 2, 'the same answer arriving twice goes out once');

  // Jane's answer names the conversation, so it goes with the rest and waits again.
  await receive('secretary@example.org', hello([`References: ${out.headers!.References} <out3@example.org>`], 'Thank you.'));
  assert.equal((await messagesIn(db, 1)).length, 3);
  assert.equal((await getThread(db, 1))!.waits, 1);
});

test('only the person a copy went to can answer it, and only while they hold the address', async () => {
  const { db, sent, receive, copies } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await receive('secretary@example.org', hello());
  const to = replyAddress(mail, 'secretary', (await copies())[0].token!);
  sent.length = 0;
  const write = (who: string, more: string[] = [], confirmed = true) => letter([`From: ${who}`, 'Subject: Re: The side gate', `Message-ID: <a${++made}@example.org>`, ...more], 'Yes.', confirmed);
  assert.match(await receive(to, write(casey)), /Only the person who got the email/);
  assert.match(await receive(to, write(robin, [], false)), /Only the person who got the email/, "a sender's domain has to be confirmed");
  assert.match(await receive(to, write(`${robin}, ${casey}`)), /Only the person who got the email/);
  assert.match(await receive('secretary+r-aaaaaaaaaaaaaaaaaaaa@example.org', write(robin)), /doesn't take mail/);
  assert.match(await receive(to.replace('secretary', 'treasurer'), write(robin)), /doesn't take mail/);
  assert.equal(await receive(to, write(robin, ['Auto-Submitted: auto-replied'])), '', 'an out-of-office message goes nowhere');
  assert.equal(await receive(to, write(robin), { envelope: '' }), '');
  await takeOffice(db, 'secretary', (await holdersOf(db))[0].id, robin, NOW);
  assert.match(await receive(to, write(robin)), /You don't hold secretary@example\.org now/);
  assert.deepEqual(sent, []);
  assert.equal((await messagesIn(db, 1)).length, 1);
});

test('someone who holds an address starts an email by saying who it is for on the first line', async () => {
  const { db, sent, receive } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  assert.equal(await receive('secretary@example.org', withFiles(`Robin <${robin}>`)), '');
  assert.equal(sent.length, 1);
  const [out] = sent;
  assert.deepEqual([out.to, out.subject, out.text], [['jane@example.org'], 'Two files', 'Here is the drawing.']);
  assert.deepEqual(out.attachments!.map((f) => [f.filename, f.type, f.disposition, atob(f.content as string)]), [['gate.pdf', 'application/pdf', 'attachment', 'a small drawing']]);
  const thread = (await getThread(db, 1))!;
  assert.deepEqual([thread.who, thread.waits], ['jane@example.org', 0]);

  // Without that line it's an email to the board like any other, and the same words from anyone else are too.
  await receive('secretary@example.org', letter([`From: ${robin}`, 'Subject: A test', 'Message-ID: <t1@example.org>'], 'Does this work?'));
  assert.equal((await messagesIn(db, 2))[0].direction, 'in');
  await receive('secretary@example.org', hello([], 'To: sam@example.org\n\nSend this on.'));
  assert.equal((await messagesIn(db, 3))[0].direction, 'in');
  assert.ok(sent.every((m) => !String(m.to).includes('sam@')));
  await receive('secretary@example.org', letter([`From: ${robin}`, 'Subject: Forged', 'Message-ID: <t2@example.org>'], 'To: sam@example.org\n\nHi.', false));
  assert.ok(sent.every((m) => !String(m.to).includes('sam@')), 'a sender who only claims to be them sends nothing');
});

test("what can't be sent comes back to its writer with the reason and their words", async () => {
  const { db, sent, receive } = site({ fail: (m) => (m.to.includes('jane@example.org') ? 'E_RECIPIENT_PLAN_RESTRICTED' : null) });
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  const write = (body: string) => letter([`From: ${robin}`, 'Subject: Hello', `Message-ID: <w${++made}@example.org>`], body);
  assert.equal(await receive('secretary@example.org', write('To: jane@example.org\n\nThe words I wrote.')), '');
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].to, from(sent[0]), sent[0].subject], [robin, `${pack.community.shortName} <app@example.org>`, 'Not sent: Hello']);
  assert.match(sent[0].text, /sends only to addresses it has confirmed[\s\S]*\/desk\/mail\/1[\s\S]*The words I wrote\./);
  const [m] = await messagesIn(db, 1);
  assert.deepEqual([m.error, m.sent_at, m.text], ['E_RECIPIENT_PLAN_RESTRICTED', null, 'The words I wrote.']);

  await receive('secretary@example.org', write('To: jane@example\n\nHi.'));
  assert.match(sent[1].text, /isn't a whole email address: jane@example\./);
  await receive('secretary@example.org', write('Cc: sam@example.org\n\nHi.'));
  assert.match(sent[2].text, /names nobody to send it to/);
  assert.equal((await listThreads(db, { who: robin, canAct: true }, { show: 'all' })).rows.length, 1, 'nothing is written down for an email with nobody to go to');

  const silent = site({ fail: () => 'E_SENDER_NOT_VERIFIED' });
  await giveOffice(silent.db, 'secretary', robin, 'Robin Vale', robin, NOW);
  assert.match(await silent.receive('secretary@example.org', write('To: jane@example.org\n\nHi.')), /This wasn't sent\. The site isn't set up to send/);
});

test('an answer that went out while a copy failed is never sent twice', async () => {
  let broken = true;
  const { db, sent, receive } = site({ fail: (m) => (broken && m.to === casey ? 'E_INTERNAL_SERVER_ERROR' : null) });
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await giveOffice(db, 'secretary', casey, 'Casey Lee', robin, NOW);
  const raw = withFiles(robin);
  await assert.rejects(receive('secretary@example.org', raw), /still on its way/);
  broken = false;
  assert.equal(await receive('secretary@example.org', `Received: from b.example.org by a.example.org\r\n${raw}`), '');
  await receive('secretary@example.org', raw);
  assert.deepEqual(sent.map((m) => m.to), [['jane@example.org'], casey]);
  assert.equal(sent[1].attachments!.length, 1, 'with its files');
});

test("when the site stopped while an email was going out, its writer is asked to check, and it isn't sent again by itself", async () => {
  const { s, db, sent, receive } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  const raw = withFiles(robin);
  await without(s, 'UPDATE mail_messages SET sent_at', () => assert.rejects(receive('secretary@example.org', raw), /database is away/));
  assert.equal(sent.length, 1);
  await assert.rejects(receive('secretary@example.org', raw), /being sent already/);
  assert.equal(await receive('secretary@example.org', raw, { at: new Date(NOW.getTime() + 10 * 60_000) }), '');
  assert.deepEqual([sent.length, sent[1].to, sent[1].subject], [2, robin, 'May not have been sent: Two files']);
  assert.match(sent[1].text, /may not have been sent\.\n\nThe site stopped while it was sending it, so it may have gone out\. Ask before you send it again\./);
});

test("an answer that doesn't go out still moves its conversation up the list, and it waits", async () => {
  const { s, db, receive } = site({ fail: (m) => (Array.isArray(m.to) ? 'E_DELIVERY_FAILED' : null) });
  await receive('secretary@example.org', hello());
  await receive('secretary@example.org', hello([], 'Something newer.'), { at: new Date(NOW.getTime() + 60_000) });
  const order = async () => (await listThreads(db, { who: robin, canAct: true }, { show: 'waiting' })).rows.map((r) => r.id);
  assert.deepEqual(await order(), [2, 1]);
  const at = new Date(NOW.getTime() + 120_000);
  const [m] = await messagesIn(db, 1);
  const out = await writeOut(s, { office: 'secretary', thread: await getThread(db, 1), answers: m, to: ['jane@example.org'], cc: [], subject: 'Re: The side gate', text: 'Yes.', by: robin, name: 'Robin Vale', key: 'k1' }, at);
  assert.deepEqual(await sendOn(s, out.id, at), { error: 'E_DELIVERY_FAILED', done: false });
  assert.deepEqual(await order(), [1, 2]);
});

test('an email that failed can be sent again, once at a time, and never after it went out', async () => {
  let broken = true;
  const { s, db, sent, receive } = site({ fail: () => (broken ? 'E_DELIVERY_FAILED' : null) });
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await receive('secretary@example.org', withFiles(robin));
  broken = false;
  assert.deepEqual(await Promise.all([sendOut(s, 1, NOW), sendOut(s, 1, NOW)]).then((r) => r.sort()), ['busy', null].sort());
  assert.equal(sent.length, 1);
  assert.equal(sent[0].attachments!.length, 1, 'with its files');
  assert.equal(await sendOut(s, 1, new Date(NOW.getTime() + 3600_000)), 'busy');
  await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${OUT_A_DAY}) INSERT INTO mail_messages (thread_id, direction, sender, sender_email, subject, at, sent_at) SELECT 1, 'out', 'x', 'x', 'x', '2027-01-06T01:30:00Z', '2027-01-06T01:30:00Z' FROM n`).run();
  await receive('secretary@example.org', withFiles(robin));
  assert.match(sent[1].text, /the most it may/);
});

test("mail for an address nobody holds is kept, and the people who read the board's mail get a note without its words", async () => {
  const { db, sent, receive, copies } = site();
  await receive('secretary@example.org', hello());
  assert.deepEqual(sent.map((m) => m.to), [robin, casey], 'and not Lee, whose role opens none of it');
  for (const m of sent) {
    assert.match(m.text, /nobody holds that address right now/);
    assert.doesNotMatch(JSON.stringify(m), /gate|Jane/);
    assert.equal(m.replyTo, undefined);
  }
  assert.deepEqual((await copies()).map((c) => c.token), [null, null]);

  // Someone who held the address and has left the staff gets nothing more.
  const gone = site({ staff: [{ who: robin, canAct: true, access: readAccess(ADMIN, '{}') }] });
  await giveOffice(gone.db, 'secretary', lee, 'Lee Park', robin, NOW);
  await gone.receive('secretary@example.org', hello());
  assert.deepEqual(gone.sent.map((m) => m.to), [robin]);
  assert.equal((await messagesIn(db, 1)).length, 1);
});

test('a conversation kept to fewer people stops going to the others, and so does spam', async () => {
  const { db, sent, receive, people } = site();
  await giveOffice(db, 'secretary', lee, 'Lee Park', robin, NOW);
  await receive('secretary@example.org', hello(['Message-ID: <first@example.org>']));
  assert.deepEqual(sent.map((m) => m.to), [lee]);
  const more = () => hello(['In-Reply-To: <first@example.org>'], 'One more thing.');
  await keepTo(db, 1, 'admins', robin, NOW);
  await receive('secretary@example.org', more());
  assert.deepEqual(sent.slice(1).map((m) => m.to), [robin]);
  assert.match(sent[1].text, /that the people who hold that address can't open/);
  const thread = (await getThread(db, 1))!;
  assert.deepEqual(people.map((u) => mayRead({ ...u, offices: u.who === lee ? ['secretary'] : [] }, thread)), [true, false, false]);
  await setSpam(db, 1, true, robin, NOW);
  await receive('secretary@example.org', more());
  assert.equal(sent.length, 2);
  assert.equal((await messagesIn(db, 1)).length, 3, 'spam is kept too');
});

test('nothing goes out from a conversation marked as spam until the mark is off', async () => {
  const { s, db, sent, receive, copies } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await receive('secretary@example.org', hello());
  await setSpam(db, 1, true, robin, NOW);
  assert.equal(await receive(replyAddress(mail, 'secretary', (await copies())[0].token!), letter([`From: ${robin}`, 'Subject: Re: The side gate', 'Message-ID: <s1@example.org>'], 'Yes.')), '');
  assert.deepEqual(sent.map((m) => [m.to, m.subject]), [[robin, 'The side gate'], [robin, 'Not sent: Re: The side gate']]);
  assert.match(sent[1].text, /marked as spam[\s\S]*Yes\./);
  await setSpam(db, 1, false, robin, NOW);
  assert.equal(await sendOut(s, 2, NOW), null);
  assert.deepEqual(sent[2].to, ['jane@example.org']);
});

test('what each person sees in the lists', async () => {
  const { db, receive, people } = site();
  const [admin, board, volunteer] = people;
  await giveOffice(db, 'secretary', lee, 'Lee Park', robin, NOW);
  await receive('secretary@example.org', hello());
  await receive('treasurer@example.org', hello(['X-Note: other'], 'An invoice for the 100% rebuild.'));
  const holder = { ...volunteer, offices: ['secretary'] };
  const seen = async (user: DeskUser, q?: string) => (await listThreads(db, user, { show: 'all', q })).rows.map((r) => r.office);
  assert.deepEqual(await seen(admin), ['treasurer', 'secretary']);
  assert.deepEqual(await seen(board), ['treasurer', 'secretary']);
  assert.deepEqual(await seen(holder), ['secretary']);
  assert.deepEqual(await seen(volunteer), []);
  assert.deepEqual(await seen(admin, '100% REBUILD'), ['treasurer']);
  assert.deepEqual([await mailWaiting(db, holder), await mailWaiting(db, admin)], [1, 0], 'the count is for the addresses someone holds');
  await keepTo(db, 2, 'admins', robin, NOW);
  assert.deepEqual(await seen(board), ['secretary']);
});

test('copies that a mail app sends back, and too much mail in a day, are stopped', async () => {
  const { db, logs, receive } = site();
  await receive('secretary@example.org', letter(['From: Jane Smith via Secretary <secretary@example.org>', 'Subject: The side gate', 'Auto-Submitted: auto-generated'], 'Hi'));
  assert.deepEqual(logs.map((l) => l.step), ['came-back']);
  await receive('secretary@example.org', hello());
  await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${IN_A_DAY}) INSERT INTO mail_messages (thread_id, direction, sender, sender_email, subject, at) SELECT 1, 'in', 'x', 'x', 'x', '2027-01-06T01:00:00Z' FROM n`).run();
  await assert.rejects(receive('secretary@example.org', hello()), /all the mail it takes in a day/);
});

test('a copy warns about a sender who was not confirmed, and says where answers go', async () => {
  const { db, sent, receive } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await receive('secretary@example.org', hello(['Reply-To: other@example.net'], 'Pay this today.', false));
  assert.match(sent[0].text, /^Careful: this may not really be from jane@example\.org\./);
  assert.match(sent[0].text, /answers go to other@example\.net/);
  assert.match(sent[0].html, /Careful:/);
});

test('an email with its own layout keeps it, and its files go along', async () => {
  const { db, sent, receive } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  const logo = btoa('logo');
  await receive('secretary@example.org', letter(['From: Jane <jane@example.org>', 'Subject: Pictures', 'Message-ID: <p1@example.org>', 'MIME-Version: 1.0', 'Content-Type: multipart/related; boundary="x"'], [
    '--x', 'Content-Type: text/html; charset=utf-8', '', '<html><body style="margin:0"><p>See the <b>gate</b></p><img src="cid:logo1"></body></html>',
    '--x', 'Content-Type: image/png; name="logo.png"', 'Content-ID: <logo1>', 'Content-Disposition: inline; filename="logo.png"', 'Content-Transfer-Encoding: base64', '', logo, '--x--', ''].join('\n')));
  const [m] = sent;
  assert.match(m.html, /<b>gate<\/b>[\s\S]*Board mail · secretary@example\.org[\s\S]*<\/body><\/html>$/);
  assert.match(m.text, /^See the gate/);
  assert.deepEqual(m.attachments, [{ content: logo, filename: 'logo.png', type: 'image/png', disposition: 'inline', contentId: 'logo1' }]);
});

/** An email with a plain version and an HTML one. */
const both = (headers: string[], text: string, html: string) =>
  letter([...headers, 'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="v"'], ['--v', 'Content-Type: text/plain; charset=utf-8', '', text, '--v', 'Content-Type: text/html; charset=utf-8', '', html, '--v--', ''].join('\n'));

test('what someone writes in their mail app goes out with its formatting, and is kept with it', async () => {
  const { db, sent, receive, copies } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await giveOffice(db, 'secretary', casey, 'Casey Lee', robin, NOW);
  const start = both([`From: Robin <${robin}>`, 'Subject: This week', 'Message-ID: <w1@example.org>'], 'To: jane@example.org\n\n*What comes first*\n\n   - The gate <https://example.org/gate>\n', '<div>To: jane@example.org</div><div><br></div><h2 style="color:red">What comes first</h2><ul><li>The <a href="https://example.org/gate">gate</a></li></ul>');
  assert.equal(await receive('secretary@example.org', start), '');
  const [out, copy] = sent;
  assert.deepEqual(out.to, ['jane@example.org']);
  assert.match(out.html, /<body[^>]*>\n<h2 style="[^"]*">What comes first<\/h2>\n<ul><li>The <a href="https:\/\/example\.org\/gate">gate<\/a><\/li><\/ul>\n<\/body>/);
  assert.doesNotMatch(out.html, /red|To:/);
  assert.match(out.text, /^\*What comes first\*/, 'a mail app that shows no HTML has the words');
  assert.equal(copy.to, casey);
  assert.match(copy.html, /<h2 style="[^"]*">What comes first<\/h2>[\s\S]*Board mail · secretary@example\.org · sent by Robin Vale/);
  const [m] = await messagesIn(db, 1);
  assert.equal(m.html, '<h2>What comes first</h2>\n<ul><li>The <a href="https://example.org/gate">gate</a></li></ul>');

  // Jane answers with formatting of her own, and Robin answers that.
  await receive('secretary@example.org', both(['From: Jane Smith <jane@example.org>', 'Subject: Re: This week', 'Message-ID: <w2@example.org>', `References: ${out.headers!.References}`], 'I can do *Monday*.\n\nOn Tue, Jan 5, 2027 Robin wrote:\n> What comes first', '<div>I can do <b>Monday</b>.</div><div>On Tue, Jan 5, 2027 Robin wrote:</div><blockquote><h2>What comes first</h2></blockquote>'));
  assert.equal((await messagesIn(db, 1))[1].html, '<div>I can do <b>Monday</b>.</div>');
  const mine = (await copies()).find((c) => c.message_id === 2 && c.email === robin)!;
  sent.length = 0;
  const to = replyAddress(mail, 'secretary', mine.token!);
  await receive(to, both([`From: Robin <${robin}>`, `To: ${to}`, 'Subject: Re: This week', 'Message-ID: <w3@example.org>'], `*Monday* it is.\n\nOn Wed, Jan 6, 2027 Jane Smith via Secretary <${to}>\nwrote:\n\n> I can do *Monday*.`, `<div><b>Monday</b> it is.</div><div class="gmail_quote"><div>On Wed, Jan 6, 2027 Jane Smith via Secretary &lt;<a href="mailto:${to}">${to}</a>&gt; wrote:</div><blockquote>I can do <b>Monday</b>.</blockquote></div>`));
  assert.match(sent[0].html, /<div><b>Monday<\/b> it is\.<\/div>\n<blockquote style="[^"]*">On Tue, Jan 5, 2027, Jane Smith wrote:<br>/);
  assert.equal(JSON.stringify(sent[0]).includes(mine.token!) || JSON.stringify(sent[0]).includes(robin), false);
});

test("formatting whose words aren't the ones in the plain version stays behind, and the words go out", async () => {
  const { db, sent, receive } = site();
  await giveOffice(db, 'secretary', robin, 'Robin Vale', robin, NOW);
  await receive('secretary@example.org', both([`From: Robin <${robin}>`, 'Subject: This week', 'Message-ID: <x1@example.org>'], 'To: jane@example.org\n\nOn Monday.', '<p>To: jane@example.org</p><p>On <b>Tuesday</b>.</p>'));
  assert.equal(sent[0].text, 'On Monday.');
  assert.match(sent[0].html, /<body[^>]*>\nOn Monday\.\n<\/body>/);
  assert.equal((await messagesIn(db, 1))[0].html, '');
});

test("a message's files are found where they are, however they're packed", async () => {
  const raw = new TextEncoder().encode(letter(['From: jane@example.org', 'Content-Type: multipart/mixed; boundary=b'], [
    'before', '--b', 'Content-Type: multipart/alternative; boundary="b-2"', '', '--b-2', 'Content-Type: text/plain', '', 'Words --b not a mark', '--b-2--',
    '--b', 'Content-Type: text/csv; name=list.csv', 'Content-Disposition: attachment', 'Content-Transfer-Encoding: quoted-printable', '', 'caf=C3=A9,=', '1', '--b', 'Content-Type: message/rfc822', '', 'Subject: inner', '', 'inner words', '--b--'].join('\n')));
  const { mail: m, files } = await readMail(raw);
  assert.match(m.text!, /^Words --b not a mark/);
  assert.deepEqual(files.map((f) => [f.name, f.type, f.inline]), [['list.csv', 'text/csv', false], ['forwarded message.eml', 'message/rfc822', false]]);
  const out = files.map((f) => new TextDecoder().decode(unpackFile(raw.slice(f.at, f.at + f.length), f.encoding)));
  assert.deepEqual(out, ['café,1', 'Subject: inner\r\n\r\ninner words']);
});

test("someone's own words are told from the message under them", () => {
  assert.equal(ownWords('Yes.\n\nOn Tue, Jan 5, 2027 at 6:30 PM Jane <j@example.org> wrote:\n> Can you?'), 'Yes.');
  assert.equal(ownWords('Yes.\n\n________________________________\nFrom: Jane\nSent: Tuesday\nTo: x\nSubject: y\n\nCan you?'), 'Yes.');
  assert.equal(ownWords('Yes.\n\nFrom: Jane <j@example.org>\nDate: Tuesday\nSubject: y\n\nCan you?'), 'Yes.');
  assert.match(ownWords('On Tue, Jan 5, 2027 Jane wrote:\n> Can you?\nYes.\n> And this?\nNo.'), /Yes\.\n> And this\?\nNo\.$/, 'answers between the lines keep them');
  assert.equal(ownWords('I wrote: this on Monday.\nThanks'), 'I wrote: this on Monday.\nThanks');
  assert.deepEqual(addressed('To: Jane <jane@example.org>, sam@example.org\nCC: lee@example.org\n\nHi'), { to: ['jane@example.org', 'sam@example.org'], cc: ['lee@example.org'], bad: [], text: 'Hi' });
  assert.equal(addressed('To: whom it may concern\n\nHi').text, 'To: whom it may concern\n\nHi');
  assert.deepEqual(addressed('To: Jane, bo@example.org\n\nHi').bad, ['Jane'], 'nobody is left out without a word');
  for (const line of ['Smith, Jane <jane@example.org>', '"Smith, Jane" <jane@example.org>; bo@example.org', 'jane@example.org, ']) assert.deepEqual(addressed(`To: ${line}`).bad, [], line);
  assert.deepEqual(addressed("To: O'Connor <o'connor@example.org>, 'jane@example.org', *bo@example.org*, a*b@example.org'\n\nHi").to, ["o'connor@example.org", 'jane@example.org', 'bo@example.org', 'a*b@example.org'], 'an address is never cut down to another one');
  for (const word of ["'connor@example.org", "o@connor'@example.org", 'jane@example.org/bo', 'jane@example..org']) assert.deepEqual(addressesIn(word), { good: [], bad: [word] });
  assert.equal(plainSubject('RE: Fwd: Re[2]: The gate'), 'The gate');
  assert.equal(quoted('a\n\nb', 'Jane', 'Tue, Jan 5, 2027'), 'On Tue, Jan 5, 2027, Jane wrote:\n> a\n>\n> b');
  const long = 'The board met on Monday and agreed to look at the side gate before the end of the month, and to ask for two bids.';
  assert.equal(unwrapped('The board met on Monday and agreed to look at the side gate before the end\nof the month, and to ask for two bids.\n\nRobin\n12 Maple Court'), `${long}\n\nRobin\n12 Maple Court`);
  assert.equal(unwrapped(`${long}\nNext line`), `${long}\nNext line`);
  assert.equal(wordsHtml('See https://example.org/a?b=1&c=2. <b>'), 'See <a href="https://example.org/a?b=1&amp;c=2">https://example.org/a?b=1&amp;c=2</a>. &lt;b&gt;');
});
