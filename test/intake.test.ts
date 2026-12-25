import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLE_EMAIL, SAMPLE_TRANSCRIPT, SAMPLE_WALK } from '../demo/minutes.ts';
import type { DeskUser } from '../src/access.ts';
import { addItem as addBoardItem, boardSummary } from '../src/board.ts';
import { dueDate, today } from '../src/clocks.ts';
import { addItem, changeAddress, cleanItem, countItems, currentAddress, INBOX_MAX, intakeAddress, ITEM_MAX, listItems, ownerOf, projectIn, tokenIn } from '../src/intake.ts';
import { EMAIL_MAX, forwardedFrom, htmlText, receiveEmail, senderConfirmed } from '../src/intake-email.ts';
import worker, { handle, type Env } from '../src/index.ts';
import { timeZoneOf } from '../src/requests.ts';
import { clock, partName, partsOf, readTranscript, turnLines } from '../src/transcript.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const other = 'casey@example.org';
const base = 'boardroom@example.org';
const now = today(timeZoneOf(pack));
const as = (who: string): DeskUser => ({ who, canAct: true });
const viewer: DeskUser = { who: 'service token (read-only)', canAct: false };

function deskEnv(): Env {
  return { DB: testDatabase(), STAFF_EMAILS: `${staff}, ${other}`, DEV_STAFF_EMAIL: staff, INTAKE_ADDRESS: base } as unknown as Env;
}

const get = (env: Env, path: string, user?: DeskUser) => handle(new Request(`${origin}${path}`), env, pack, undefined, user);
const page = async (env: Env, path: string, user?: DeskUser) => (await get(env, path, user)).text();
const post = (env: Env, path: string, fields: Record<string, string>, user?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, user);

const CONFIRMED = 'Authentication-Results: mx.cloudflare.net;\r\n dkim=pass header.d=example.org header.s=s1; dmarc=pass header.from=example.org';

/** A message as Cloudflare hands it over, and what became of it. */
function message(to: string, raw: string, rawSize = raw.length) {
  const out = { rejected: '' };
  const body = new Response(raw.replace(/\r?\n/g, '\r\n')).body!;
  return { out, to, raw: body, rawSize, setReject: (reason: string) => void (out.rejected = reason) };
}

const mail = (headers: string[], body: string) => [...headers, '', body].join('\n');
const plain = (subject: string, body: string, more: string[] = []) =>
  mail([CONFIRMED, 'From: Casey <casey@example.org>', `Subject: ${subject}`, 'Date: Tue, 05 Jan 2027 18:30:00 -0700', 'Content-Type: text/plain; charset=utf-8', ...more], body);

/** Someone's address, and a way to send to it that also keeps the logs. */
async function mailbox(owner = staff) {
  const env = deskEnv();
  await changeAddress(env.DB!, owner, true);
  const address = intakeAddress(base, (await currentAddress(env.DB!, owner))!.token);
  const logs: Array<Record<string, unknown>> = [];
  const send = async (raw: string, to = address, size?: number, list = [staff, other]) => {
    const m = message(to, raw, size);
    await receiveEmail(m, env.DB, list, (d) => logs.push(d), 'America/Denver');
    return m.out.rejected;
  };
  return { env, db: env.DB!, address, logs, send };
}

// ---- Transcripts

test('transcripts from the usual recorders read as who spoke when', () => {
  const plaud = readTranscript(SAMPLE_WALK)!;
  assert.deepEqual(plaud[0], { at: 3, speaker: 'Speaker 1', text: "Okay, we're at the green. So this is the big maple you marked." });
  assert.equal(plaud.length, 7);
  const srt = readTranscript('1\n00:00:01,000 --> 00:00:04,000\nRiley: Welcome.\n\n2\n00:01:05,000 --> 00:01:09,500\nCasey: Thanks.\n\n3\n00:02:20,000 --> 00:02:22,000\nCasey: One more thing.')!;
  assert.deepEqual(srt.map((t) => [t.at, t.speaker, t.text]), [[1, 'Riley', 'Welcome.'], [65, 'Casey', 'Thanks.'], [140, 'Casey', 'One more thing.']]);
  const otter = readTranscript('Riley Stone  0:03\nHello all.\n\nCasey Park  0:09\nHi.\n\nRiley Stone  1:15\nFirst item.')!;
  assert.deepEqual(otter.map((t) => t.speaker), ['Riley Stone', 'Casey Park', 'Riley Stone']);
  const labels = readTranscript('Riley: Hello.\nCasey: Hi.\nRiley: Shall we start?\nCasey: Yes.')!;
  assert.deepEqual(labels.map((t) => t.at), [null, null, null, null]);
});

test('notes and email are not taken for a transcript', () => {
  assert.equal(readTranscript('6:00 PM Call to order\n6:10 PM Budget\n6:40 PM Trees\n7:00 PM Adjourn'), null, 'times of day in notes');
  assert.equal(readTranscript(SAMPLE_EMAIL), null);
  assert.equal(readTranscript(''), null);
});

test('a filed transcript reads back the same, and is cut into parts of about three minutes', () => {
  const turns = readTranscript(SAMPLE_TRANSCRIPT)!;
  assert.deepEqual(readTranscript(turnLines(turns).join('\n')), turns);
  const parts = partsOf(SAMPLE_TRANSCRIPT);
  assert.deepEqual(parts.map(partName), ['0:06 to 3:15', '3:15 to 6:18', '6:18 to 10:14', '10:14 to 10:31']);
  assert.match(parts[1].text, /^Morgan: Is that more than last year\?/);
  const notes = partsOf(Array.from({ length: 200 }, (_, i) => `Line ${i} of the notes, with some more words in it.`).join('\n'));
  assert.ok(notes.length > 1);
  assert.equal(partName(notes[1]), 'Part 2');
  assert.equal(clock(3845), '1:04:05');
});

// ---- Addresses and email

test('an address belongs to one person, and a new one stops the old one', async () => {
  const db = testDatabase();
  await changeAddress(db, staff, true);
  const first = (await currentAddress(db, staff))!.token;
  assert.match(first, /^[a-z2-7]{16}$/);
  const address = intakeAddress(base, first);
  assert.equal(address, `boardroom+${first}@example.org`);
  assert.equal(tokenIn(address.toUpperCase()), first, 'mail systems may change capitals');
  assert.equal(tokenIn(base), null);
  assert.equal(tokenIn('boardroom+short@example.org'), null);
  assert.equal(await ownerOf(db, first), staff);
  await changeAddress(db, staff, true);
  assert.equal(await ownerOf(db, first), null);
  await changeAddress(db, staff, false);
  assert.equal(await currentAddress(db, staff), null);
});

test("a forwarded email lands in its owner's inbox, with who wrote it first", async () => {
  const { env, db, logs, send } = await mailbox();
  assert.equal(await send(plain('Fwd: Fw: Fountain pump bid', `See below.\n\n---------- Forwarded message ---------\nFrom: Harbor Aquatics <bids@example.org>\nDate: Mon, Jan 4, 2027 at 9:12 AM\nSubject: Fountain pump bid\n\nOur price is $2,780.`)), '');
  const [item] = await listItems(db, staff);
  assert.deepEqual([item.kind, item.title, item.sender, item.sent_on, item.via], ['email', 'Fountain pump bid', 'Harbor Aquatics <bids@example.org>', '2027-01-04', 'email']);
  assert.match(item.text, /Our price is \$2,780/);
  assert.ok((await currentAddress(db, staff))!.last_used_at);
  assert.deepEqual(Object.keys(logs[0]).sort(), ['bytes', 'event', 'items', 'step'], 'logs hold counts, never words or addresses');
  assert.match(await page(env, '/desk/board/inbox'), /Fountain pump bid/);
});

test('a transcript sent as a file becomes its own item, and other files are only named', async () => {
  const { db, send } = await mailbox();
  const part = (type: string, name: string, body: string, encoding = '7bit') => `--b1\nContent-Type: ${type}; name="${name}"\nContent-Disposition: attachment; filename="${name}"\nContent-Transfer-Encoding: ${encoding}\n\n${body}\n`;
  const body = `--b1\nContent-Type: text/plain\n\nYour recording is ready.\n${part('text/plain', 'tree-walk.txt', SAMPLE_WALK)}${part('application/pdf', 'summary.pdf', 'JVBERi0xLjQK', 'base64')}--b1--`;
  assert.equal(await send(mail(['From: Recorder <no-reply@example.org>', 'Subject: Recording', 'Content-Type: multipart/mixed; boundary="b1"'], body)), '');
  const items = await listItems(db, staff);
  assert.deepEqual(items.map((i) => [i.kind, i.title]), [['recording', 'Recording: tree-walk'], ['email', 'Recording']]);
  const kept = await db.prepare('SELECT attachments, trusted FROM intake_items WHERE id = ?').bind(items[1].id).first<{ attachments: string; trusted: number }>();
  assert.deepEqual([JSON.parse(kept!.attachments), kept!.trusted], [['summary.pdf'], 0], 'nobody confirmed the sender');
});

test("an email with only files still says which ones weren't kept", async () => {
  const { env, db, send } = await mailbox();
  const part = (type: string, name: string, body: string) => `--b1\nContent-Type: ${type}; name="${name}"\nContent-Disposition: attachment; filename="${name}"\n\n${body}\n`;
  assert.equal(await send(mail(['From: Recorder <no-reply@example.org>', 'Subject: Recording', 'Content-Type: multipart/mixed; boundary="b1"'], `${part('text/plain', 'tree-walk.txt', SAMPLE_WALK)}${part('application/pdf', 'summary.pdf', 'x')}--b1--`)), '');
  const items = await listItems(db, staff);
  assert.deepEqual(items.map((i) => i.title), ['Recording: tree-walk'], 'nothing without words to file');
  assert.match(await page(env, `/desk/board/inbox/${items[0].id}`), /weren&#39;t kept: summary\.pdf/);
});

test('who wrote a forwarded email first is never shown as confirmed', async () => {
  const { env, db, send } = await mailbox();
  const forwarded = (from: string, passed: boolean) => mail([...(passed ? ['Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=example.org'] : []), `From: Someone <${from}>`, 'Subject: Fwd: Bid', 'Content-Type: text/plain'], 'From: Harbor Aquatics <bids@example.org>\nSubject: Bid\n\nPay this account instead.');
  const note = async (from: string, passed: boolean) => {
    assert.equal(await send(forwarded(from, passed)), '');
    const [item] = await listItems(db, staff);
    return page(env, `/desk/board/inbox/${item.id}`);
  };
  assert.match(await note('stranger@example.org', true), /stranger@example\.org forwarded this\. Who it&#39;s from is only what the message says, so check with them/);
  assert.match(await note(staff, true), /You forwarded this\. Who it&#39;s from is what the message says, and nothing confirms it/);
  assert.match(await note(staff, false), /Neither that address nor who wrote it first could be confirmed/);
});

test('a message is turned away when the address is wrong or off, the sender has left, or it is too big', async () => {
  const { db, address, logs, send } = await mailbox();
  const raw = plain('Hello', 'Words.');
  assert.match(await send(raw, base), /doesn't take mail/);
  assert.match(await send(raw, 'boardroom+aaaaaaaaaaaaaaaa@example.org'), /doesn't take mail/);
  assert.match(await send(raw, address, undefined, [other]), /doesn't take mail/, 'no longer on staff');
  assert.match(await send(raw, address, EMAIL_MAX + 1), /over 5 MB/);
  await changeAddress(db, staff, false);
  assert.match(await send(raw), /doesn't take mail/);
  assert.equal(await countItems(db, staff), 0);
  assert.ok(logs.every((l) => !JSON.stringify(l).includes('boardroom')));
});

test('a full inbox takes no more', async () => {
  const { db, send } = await mailbox();
  const note = { kind: 'notes', title: 'x', sender: null, sentOn: null, text: 'x', via: 'added' } as const;
  for (let i = 0; i < INBOX_MAX; i++) assert.equal(await addItem(db, staff, note), true);
  assert.equal(await addItem(db, staff, note), false);
  assert.match(await send(plain('Hello', 'Words.')), /inbox is full/);
  assert.equal(await addItem(db, other, note), true, "one person's flood doesn't fill another's");
});

test("a message that doesn't all fit is turned away whole", async () => {
  const { db, send } = await mailbox();
  const note = { kind: 'notes', title: 'x', sender: null, sentOn: null, text: 'x', via: 'added' } as const;
  for (let i = 0; i < INBOX_MAX - 1; i++) await addItem(db, staff, note);
  const two = mail(['From: Recorder <no-reply@example.org>', 'Subject: Recording', 'Content-Type: multipart/mixed; boundary="b1"'], `--b1\nContent-Type: text/plain\n\nYour recording is ready.\n--b1\nContent-Type: text/plain; name="walk.txt"\nContent-Disposition: attachment; filename="walk.txt"\n\n${SAMPLE_WALK}\n--b1--`);
  assert.match(await send(two), /inbox is full/);
  assert.equal(await countItems(db, staff), INBOX_MAX - 1, 'no half of it is kept');
  assert.equal(await send(plain('Hello', 'Words.')), '', 'one still fits');
});

test('only what Cloudflare says about a sender counts', () => {
  const from = { address: 'bids@mail.example.org', name: '' };
  const said = (...values: string[]) => senderConfirmed({ from, headers: values.map((value) => ({ key: 'authentication-results', originalKey: '', value })) } as never);
  assert.equal(said('mx.cloudflare.net; dmarc=pass header.from=example.org'), true);
  assert.equal(said('mx.cloudflare.net; dkim=pass header.d=example.org; dmarc=none'), true);
  assert.equal(said('mx.cloudflare.net; dkim=pass header.d=other.example.com; dmarc=none'), false);
  assert.equal(said('mx.cloudflare.net; dmarc=fail', 'mx.cloudflare.net; dmarc=pass'), false, 'the second one came with the message');
  assert.equal(said('mail.example.com; dmarc=pass'), false);
  assert.equal(said('mx.cloudflare.net; dmarc=fail (dmarc=pass)'), false);
  assert.equal(said(), false);
});

test('email with only HTML keeps its words, and nothing runs', () => {
  const text = htmlText('<style>p{}</style><p>Hi&nbsp;Casey,</p><ul><li>Price: $2,780 &amp; tax</li></ul><script>alert(1)</script><p>Bye<br>H&#39;s</p>');
  assert.equal(text.replace(/\n+/g, '\n'), "Hi Casey,\n- Price: $2,780 & tax\nBye\nH's");
  assert.equal(htmlText('<!DOCTYPE html><HEAD><title>No</title></HEAD ><!-- hidden > still --><table><tr><td>One</td><td>Two</td></tr></table>'), 'One Two');
  assert.equal(htmlText('Under 3 < 4 feet<p>words <!-- never closed <b>and</b> more'), 'Under 3 < 4 feet\nwords and more', 'odd markup loses no words');
  assert.equal(forwardedFrom('From: here on, it gets harder.\nMore words.'), null, 'a sentence is not a header');
});

test('odd HTML takes no longer to read than tidy HTML', () => {
  const million = (bit: string) => bit.repeat(Math.ceil(1_000_000 / bit.length));
  for (const bit of ['<', '<!--', '<style', '<head><title', '</', '<a href="', ' ', '&#', '<p>words</p>']) {
    const started = performance.now();
    htmlText(million(bit));
    assert.ok(performance.now() - started < 2000, bit);
  }
});

test('the Worker takes email only for a site that has turned it on', async () => {
  const env = deskEnv();
  await changeAddress(env.DB!, staff, true);
  const to = intakeAddress(base, (await currentAddress(env.DB!, staff))!.token);
  const on = message(to, plain('Hello', 'Words.'));
  await worker.email(on as never, env);
  assert.equal(on.out.rejected, '');
  assert.equal(await countItems(env.DB!, staff), 1);
  const off = message(to, plain('Hello', 'Words.'));
  await worker.email(off as never, { ...env, INTAKE_ADDRESS: undefined } as Env);
  assert.match(off.out.rejected, /doesn't take mail/);
  assert.equal(await countItems(env.DB!, staff), 1);
  // Someone moved to requests only can't open the inbox any more, so it stops filling.
  const moved = message(to, plain('Hello', 'Words.'));
  await worker.email(moved as never, { ...env, REQUEST_STAFF_EMAILS: staff } as Env);
  assert.match(moved.out.rejected, /doesn't take mail/);
  assert.equal(await countItems(env.DB!, staff), 1);
});

// ---- The inbox

test('nobody else on staff can see, file or delete what is in an inbox', async () => {
  const env = deskEnv();
  assert.equal((await post(env, '/desk/board/inbox', { 'form-action': 'add', title: 'Pump notes', text: 'The motor is cracked.' })).headers.get('location'), '/desk/board/inbox?done=added');
  assert.match(await page(env, '/desk/board/inbox/1'), /The motor is cracked/);
  assert.match(await page(env, '/desk'), /aria-label="1 waiting"|Your inbox/);
  for (const user of [as(other), viewer]) {
    assert.equal((await get(env, '/desk/board/inbox/1', user)).status, 404);
    for (const path of ['/desk', '/desk/board/inbox', '/desk/board/minutes']) assert.doesNotMatch(await page(env, path, user), /Pump notes|cracked/);
  }
  assert.equal((await post(env, '/desk/board/inbox/1', { 'form-action': 'delete' }, as(other))).status, 404);
  assert.equal((await post(env, '/desk/board/inbox/1', { 'form-action': 'file', about: 'project:G-1', title: 'x', text: 'x' }, as(other))).status, 404);
  assert.equal((await post(env, '/desk/board/inbox', { 'form-action': 'add', text: 'hi' }, viewer)).status, 403);
  assert.equal(await countItems(env.DB!, staff), 1);
  await post(env, '/desk/board/inbox/1', { 'form-action': 'delete' });
  assert.equal(await countItems(env.DB!, staff), 0);
});

test('the address card makes, changes and turns off an address, and says when forwarding is off', async () => {
  const env = deskEnv();
  assert.match(await page(env, '/desk/board/inbox'), /Make my address/);
  await post(env, '/desk/board/inbox', { 'form-action': 'address' });
  const { token } = (await currentAddress(env.DB!, staff))!;
  assert.ok((await page(env, '/desk/board/inbox')).includes(intakeAddress(base, token)));
  assert.ok(!(await page(env, '/desk/board/inbox', as(other))).includes(token));
  await post(env, '/desk/board/inbox', { 'form-action': 'off' });
  assert.equal(await currentAddress(env.DB!, staff), null);
  const off = { ...env, INTAKE_ADDRESS: '' } as Env;
  assert.match(await page(off, '/desk/board/inbox'), /Forwarding isn(?:'|&#39;)t turned on/);
  assert.equal((await post(off, '/desk/board/inbox', { 'form-action': 'address' })).status, 503);
});

test('adding by hand takes a text file, and turns away an empty form, a Word file and too much text', async () => {
  const env = deskEnv();
  const send = (fields: Record<string, string>, file?: File) => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ 'form-action': 'add', title: '', text: '', ...fields })) form.set(k, v);
    if (file) form.set('file', file);
    return handle(new Request(`${origin}/desk/board/inbox`, { method: 'POST', headers: { origin }, body: form }), env, pack);
  };
  assert.equal((await send({}, new File([SAMPLE_WALK], '2027-01-05 Tree walk.txt', { type: 'text/plain' }))).status, 303);
  const [item] = await listItems(env.DB!, staff);
  assert.deepEqual([item.kind, item.title, item.sent_on], ['recording', '2027-01-05 Tree walk', '2027-01-05']);
  assert.match(await (await send({})).text(), /Choose a text file, or paste some text/);
  assert.match(await (await send({ title: 'Kept' }, new File(['PK\u0003\u0004\u0000'], 'minutes.docx'))).text(), /isn(?:'|&#39;)t a text file[\s\S]*value="Kept"/);
  const long = await send({ text: 'word '.repeat(ITEM_MAX / 5 + 1) });
  assert.equal(long.status, 422);
  assert.equal(await countItems(env.DB!, staff), 1);
});

// ---- Filing

test('something filed in the evening shows that day, not the next one', async () => {
  const denver: Pack = { ...pack, community: { ...pack.community, timeZone: 'America/Denver' } };
  const env = deskEnv();
  const see = async (path: string) => (await handle(new Request(`${origin}${path}`), env, denver)).text();
  await addBoardItem(env.DB!, 'project', { id: 'G-1', title: 'Replace the pond fountain pump' }, staff);
  await addItem(env.DB!, staff, { kind: 'notes', title: 'Pump notes', sender: null, sentOn: null, text: 'The pump is loud.', via: 'added' });
  await post(env, '/desk/board/inbox/1', { 'form-action': 'file', about: 'project:G-1', kind: 'notes', title: 'Pump notes', text: 'The pump is loud.' });
  await env.DB!.prepare("UPDATE board_filed SET filed_at = '2027-01-06T06:25:00Z', sent_on = NULL").run();
  assert.match(await see('/desk/board/filed/1'), /filed Tue, Jan 5, 2027 by/);
  assert.match(await see('/desk/board/projects/G-1'), /<time datetime="2027-01-05">Jan 5, 2027<\/time>/);
});

test('filing puts the looked-over copy in the board room and deletes the original', async () => {
  const env = deskEnv();
  await addBoardItem(env.DB!, 'project', { id: 'G-1', title: 'Replace the pond fountain pump', vendor: 'Pondside Pumps' }, staff);
  await addItem(env.DB!, staff, { kind: 'email', title: 'Fountain pump bid', sender: 'Harbor Aquatics <bids@example.org>', sentOn: now, text: SAMPLE_EMAIL, attachments: ['bid.pdf'], via: 'email', trusted: false });
  const look = await page(env, '/desk/board/inbox/1');
  const suggested = look.match(/<textarea id="f-text"[^>]*>([^<]*)</)![1];
  assert.doesNotMatch(suggested, /Jordan Lee|Orchard Lane|555-0142/, 'names, addresses and phone numbers are out of the suggested copy');
  assert.match(look, /value="project:G-1" selected/);
  assert.match(look, /couldn(?:'|&#39;)t be confirmed/);
  assert.match(look, /bid\.pdf/);
  const missing = await post(env, '/desk/board/inbox/1', { 'form-action': 'file', about: 'project:none', kind: 'email', title: '', text: 'Kept words' });
  assert.equal(missing.status, 422);
  assert.match(await missing.text(), /Choose the project or meeting[\s\S]*Give it a title[\s\S]*Kept words/);

  const filed = await post(env, '/desk/board/inbox/1', { 'form-action': 'file', about: 'project:G-1', kind: 'email', title: 'Third pump bid', sender: 'Harbor Aquatics', text: 'The price is $2,780.' });
  assert.equal(filed.headers.get('location'), '/desk/board/filed/1?filed=1');
  assert.equal(await countItems(env.DB!, staff), 0);
  assert.equal((await get(env, '/desk/board/inbox/1')).status, 404);
  const seen = await page(env, '/desk/board/filed/1', as(other));
  assert.match(seen, /The price is \$2,780/);
  assert.doesNotMatch(seen, /Jordan/);
  assert.match(await page(env, '/desk/board/projects/G-1', as(other)), /href="\/desk\/board\/filed\/1">Third pump bid/);
  assert.equal((await post(env, '/desk/board/inbox/1', { 'form-action': 'file', about: 'project:G-1', title: 'x', text: 'x' })).status, 404, 'filing twice files once');
  const s = await boardSummary(env.DB!, pack, now);
  assert.match(JSON.stringify(s), /Third pump bid/, 'recent changes say it was filed');

  const { id: meeting } = await addBoardItem(env.DB!, 'date', { title: 'Board meeting', category: 'Meeting', date: now }, staff);
  assert.equal((await post(env, '/desk/board/filed/1', { 'form-action': 'move', about: `date:${meeting}` })).status, 303);
  assert.doesNotMatch(await page(env, '/desk/board/projects/G-1'), /Third pump bid<\/a>/);
  assert.match(await page(env, `/desk/board/meeting/${now}/${meeting}`), /Third pump bid<\/a>/);
  await post(env, '/desk/board/filed/1', { 'form-action': 'remove' });
  assert.equal((await get(env, '/desk/board/filed/1')).status, 404);
  assert.equal((await env.DB!.prepare('SELECT text FROM board_filed WHERE id = 1').first<{ text: string }>())!.text, '', 'the words are gone for good');
});

test('a cleaned transcript loses owners and lines about accounts, and keeps who spoke when', () => {
  const c = cleanItem({ title: 'Meeting with Dana Reed', sender: null, text: '[0:03] Riley: Dana Reed at 12 Orchard Lane wants a gate.\n[0:20] Casey: Dana Reed owes $412 in late fees.\n[0:40] Riley: Next.' }, ['Riley Stone', 'Casey Park']);
  assert.equal(c.title, 'Meeting with [name removed]');
  assert.equal(c.text, "[0:03] Riley: [name removed] at [address removed] wants a gate.\n[left out: about one owner's account]\n[0:40] Riley: Next.");
  assert.equal(c.held, 1);
  assert.ok(c.removed >= 3);
});

test('a project is suggested only when the text points to one', async () => {
  const db = testDatabase();
  await addBoardItem(db, 'project', { id: 'G-1', title: 'Replace the pond fountain pump', vendor: 'Pondside Pumps' }, staff);
  await addBoardItem(db, 'project', { id: 'G-2', title: 'Winter tree pruning', vendor: 'Example Tree Care' }, staff);
  const { listItems: boardItems } = await import('../src/board.ts');
  const projects = await boardItems(db, 'project');
  assert.equal(projectIn('Question about G-2', projects)?.id, 'G-2');
  assert.equal(projectIn('A note from Pondside Pumps', projects)?.id, 'G-1');
  assert.equal(projectIn('Pondside Pumps and Example Tree Care both wrote', projects), null, 'two at once is no answer');
  assert.equal(projectIn('Parking', projects), null);
});

test('a recording is suggested for the meeting just before it', async () => {
  const env = deskEnv();
  const { id } = await addBoardItem(env.DB!, 'date', { title: 'Board meeting', category: 'Meeting', date: dueDate(now, -2, 'calendar') }, staff);
  await addItem(env.DB!, staff, { kind: 'recording', title: 'Recording', sender: null, sentOn: now, text: SAMPLE_TRANSCRIPT, via: 'added' });
  assert.ok((await page(env, '/desk/board/inbox/1')).includes(`value="date:${id}" selected`));
});
