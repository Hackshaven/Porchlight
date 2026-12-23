import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLE_PACKET, SAMPLE_SUMMARY, sampleFinancials } from '../demo/reports.ts';
import type { DeskUser } from '../src/access.ts';
import { addItem, boardSummary } from '../src/board.ts';
import { dueDate, today } from '../src/clocks.ts';
import { handle, type Env } from '../src/index.ts';
import { addPacket, CHECK, docsOf, draftPackets, finishSummary, getPacket, PACKET_MAX, packetMessages, packetsFor, pageRanges, paragraphs, readPacket, savePacket, summaryBlocks } from '../src/packets.ts';
import { managementPages, splitPages } from '../src/report-text.ts';
import { timeZoneOf } from '../src/requests.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const now = today(timeZoneOf(pack));

interface Call {
  model: string;
  messages: Array<{ role: string; content: string }>;
}

/** A desk with one meeting coming up, and an AI that gives the same answer every time. */
async function desk(answer: string | Error = '# Decisions for the board\n! Decide: choose a pump bid, $2,400.00 [P2]\n# Parking\n- Fines start at $50 [P4]') {
  const calls: Call[] = [];
  const AI = {
    run: async (model: string, input: { messages: Call['messages'] }) => {
      calls.push({ model, messages: input.messages });
      if (answer instanceof Error) throw answer;
      return { choices: [{ message: { content: answer } }], usage: { neurons: 18 } };
    },
  };
  const env = { DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff, AI } as unknown as Env;
  const date = dueDate(now, 9, 'calendar');
  const { id, problems } = await addItem(env.DB!, 'date', { date, title: 'Board meeting', category: 'Meeting' }, staff);
  assert.deepEqual(problems, []);
  return { env, calls, meeting: id!, date, add: `/desk/board/packets/new?meeting=${id}` };
}

const get = (env: Env, path: string, as?: DeskUser) => handle(new Request(`${origin}${path}`), env, pack, undefined, as);
const post = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

/** What the page of choices would send back, with every page ticked. */
function choices(html: string): Record<string, string> {
  const plain = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const out: Record<string, string> = { step: 'draft' };
  for (const m of html.matchAll(/<input type="(?:hidden|checkbox)" name="((?:doc|page|use)-\d+)" value="([^"]*)"/g)) out[m[1]] = plain(m[2]);
  for (const m of html.matchAll(/<textarea[^>]*name="(text-\d+)"[^>]*>([^<]*)<\/textarea>/g)) out[m[1]] = plain(m[2]);
  return out;
}

test('lines that wrap are joined, and lists and columns are not', () => {
  assert.deepEqual(
    paragraphs('The board asked the manager to get a second price for the pump from Dana\nReed before the next meeting.\nA. First item\nB. Second item\nVendor   Price   Date'),
    ['The board asked the manager to get a second price for the pump from Dana Reed before the next meeting.', 'A. First item', 'B. Second item', 'Vendor   Price   Date'],
  );
});

test('a packet is cleaned before an AI could see it, and its figures and owner pages are set apart', () => {
  const text = `=== Letter, page 1 ===\nDana Reed of 12 Orchard Lane asks for a new gate.\nSent Dana Reed a payment plan.\n\n=== Letter, page 2 ===\nOwner Balances\nDana Reed 412.00\n\n${sampleFinancials('2027-03', 2)}`;
  const { pages, figures, left } = readPacket(splitPages(text));
  assert.equal(pages.length, 1);
  assert.equal(pages[0].text, "[name removed] of [address removed] asks for a new gate.\n[left out: about one owner's account]");
  assert.equal(figures.length, 2);
  assert.deepEqual(left.map((l) => [l.page, l.why]), [[2, 'private']]);
  const sample = readPacket(splitPages(SAMPLE_PACKET));
  assert.equal(sample.pages.reduce((n, p) => n + p.removed, 0), 0, 'companies in the sample packet stay');
});

test("a file named after an owner loses the name, on the page of choices and in what the AI reads", async () => {
  const text = [
    '=== dana_reed-GateRequest, page 1 ===\nAsks for a new gate. Dana can meet on site.',
    '=== Casey Morgan payment plan, page 1 ===\nThe plan runs for six months.',
    '=== Morgan request, page 1 ===\nAsks about parking.',
    '=== Pump bids 2027-03, page 1 ===\nPondside Pumps bids $2,400.00.',
  ].join('\n\n');
  const { pages } = readPacket(splitPages(text));
  assert.deepEqual(pages.map((p) => p.doc), ['[name removed] gate request', 'Document 2', '[name removed] request', 'Pump bids 2027-03']);
  assert.equal(pages[0].text, 'Asks for a new gate. [name removed] can meet on site.');
  const label = (doc: string) => readPacket([{ page: 1, doc, text: 'One.' }], ['Riley Stone']).pages[0].doc;
  assert.equal(label('12-orchard-ln fence'), '[address removed] fence');
  assert.equal(label('DANA REED DECK'), '[name removed] deck');
  assert.equal(label('Riley Stone_report'), 'Riley Stone_report', 'a known name stays');
  assert.equal(label('Harbor Aquatics-bid_2027'), 'Harbor Aquatics-bid_2027', 'and so does a name with nothing to take out');
  assert.equal(label('water_bill_payment'), 'water_bill_payment');
  const twins = readPacket(splitPages('=== Dana Reed letter, page 1 ===\nOne.\n\n=== Casey Morgan letter, page 1 ===\nTwo.')).pages;
  assert.deepEqual(docsOf(twins).map((d) => d.name), ['[name removed] letter', '[name removed] letter (2)'], 'two documents stay two');

  const { env, calls, meeting, add } = await desk('# Gate\n- Someone asks for a gate [P1]');
  const html = await (await post(env, add, { step: 'preview', text })).text();
  assert.match(html, /\[name removed\] gate request, page 1/);
  assert.doesNotMatch(html, /dana|casey|morgan/i);
  assert.equal((await post(env, add, choices(html))).status, 303);
  assert.doesNotMatch(calls[0].messages[1].content, /dana|casey|morgan/i);
  assert.doesNotMatch(JSON.stringify(await packetsFor(env.DB!, meeting)), /dana|casey|morgan/i);
});

test("the manager's monthly report in a packet is left unticked, and other notes are not", async () => {
  const second = 'B. Parking rules\nIV. Contacts and contracts\nType   Company   Expires   Cost\nThank you,';
  const packet = [
    'Board meeting\nAgenda\nI. Call to order\nII. Management report',
    'Management Report\nMeeting date: March 4, 2027\nI. Items completed\nA. Reset the path lights.\nII. Items in process\nA. New signs\nIII. For board discussion\nA. Pump bids',
    'The third company has not sent its bid.',
    second,
    'Board meeting\nMinutes\nI. Call to order',
    "Manager's notes\nHalf of the fences are painted.",
  ].map((t, i) => `=== Packet, page ${i + 1} ===\n${t}`).join('\n\n');
  assert.deepEqual([...managementPages(splitPages(packet))].map((p) => p.page), [2, 3, 4]);
  // Without a sign-off, the report ends where the numbering starts over or another document begins.
  assert.deepEqual([...managementPages(splitPages(packet.replace('\nThank you,', '').replace('\nMinutes', '')))].map((p) => p.page), [2, 3, 4]);
  assert.deepEqual([...managementPages(splitPages("=== A, page 1 ===\nManager’s Report for March\nA. One\n\n=== B, page 1 ===\nB. Two"))].map((p) => p.doc), ['A']);
  assert.equal(managementPages(splitPages('=== page 1 ===\nManagement report and minutes were approved.')).size, 0);
  assert.equal(managementPages(splitPages(SAMPLE_PACKET)).size, 0);

  const { env, calls, add } = await desk('# Fences\n- Half are painted [P3]');
  const html = await (await post(env, add, { step: 'preview', text: packet })).text();
  assert.match(html, /3 pages are the manager&#39;s report|3 pages are the manager's report/);
  assert.deepEqual([...html.matchAll(/name="use-(\d)" value="1"( checked)?/g)].map((m) => Boolean(m[2])), [true, false, false, false, true, true]);
  const fields = choices(html);
  for (const n of [1, 2, 3]) delete fields[`use-${n}`];
  assert.equal((await post(env, add, fields)).status, 303);
  assert.doesNotMatch(calls[0].messages[1].content, /path lights|third company/);
  assert.match(calls[0].messages[1].content, /Half of the fences/);
});

test('pages are named by document, and runs of pages are shortened', () => {
  assert.equal(pageRanges([1, 2, 3, 5, 7, 8]), '1-3, 5, 7-8');
  assert.deepEqual(docsOf(splitPages(SAMPLE_PACKET))[1], { name: 'Pump bids', pages: [1, 2] });
  assert.match(packetMessages(splitPages(SAMPLE_PACKET))[1].content, /^\[P1\] Agenda, page 1\n/);
});

test("the AI's page labels become page numbers, and what isn't on the page gets a note", () => {
  const pages = splitPages(SAMPLE_PACKET);
  const out = finishSummary('```\n## **Fountain pump**\n* Pondside Pumps bids $2,400.00 [P2].\n1. The bids are $2,400.00 and $3,150.00 [P2][P3]\n- The fine is $75 [P4]\n- Nobody said this\n- A page that is not there [P9]\n! Decide: the CD [P1, P5]\n```', pages);
  assert.deepEqual(out.split('\n'), [
    '# Fountain pump',
    '- Pondside Pumps bids $2,400.00. (Pump bids, p. 1)',
    '- The bids are $2,400.00 and $3,150.00 (Pump bids, p. 1-2)',
    '- The fine is $75 (Parking rules draft, p. 1) [check: $75 not found on that page]',
    '- Nobody said this [check: no page given]',
    '- A page that is not there [check: no page given]',
    "! Decide: the CD (Agenda, p. 1; Manager's notes, p. 1)",
  ]);
  const check = (line: string, page: string) => finishSummary(`- ${line} [P1]`, [{ page: 1, text: page }]).includes('[check:');
  for (const [line, page] of [
    ['The fine is $50', 'The fine is $500.00'], ['The fee is $2,400', 'It costs $2,400,000'], ['It pays 3%', 'It pays 13%'], ['It pays 5%', 'It pays .5%'], ['It pays 3%', 'It pays 3.5%'],
    ['Bids close May 3', 'Bids close May 31'], ['Bids close May 3, 2027', 'Bids closed May 3, 2026'], ['It costs $1.2 million', 'It costs $1.2 thousand'], ['It pays 50%', 'It costs $50'],
  ]) assert.ok(check(line, page), `"${line}" isn't what "${page}" says`);
  for (const [line, page] of [
    ['It costs $2,400', 'It costs $2,400.00.'], ['It pays 3%', 'It pays 3 percent'], ['Bids close May 3', 'BIDS CLOSE MAY 3, 2027'], ['Bids close October 3, 2027', 'Bids close Oct. 3'], ['It costs $1,200,000', 'It costs $1.2 million'],
  ]) assert.ok(!check(line, page), `"${line}" is what "${page}" says`);
  assert.match(finishSummary('- One [P1-P3]', splitPages('a\fb\fc')), /^- One \(p\. 1-3\)$/);
  assert.equal(summaryBlocks(SAMPLE_SUMMARY)[0].lines[0].kind, 'decide');
  assert.equal(SAMPLE_SUMMARY.match(CHECK)?.length, 1, 'the demo has one line to look up');
});

test('a packet becomes a draft, and the meeting shows it only once a person has checked it', async () => {
  const { env, calls, meeting, date, add } = await desk();
  const meetingPage = async () => (await get(env, `/desk/board/meeting/${date}/${meeting}`)).text();
  assert.match(await meetingPage(), /Summarize the packet/);
  const pages = await post(env, add, { step: 'preview', text: SAMPLE_PACKET, source: 'https://example.org/files' });
  assert.equal(pages.status, 200);
  const html = await pages.text();
  assert.equal(calls.length, 0, 'nothing goes to the AI before the pages are chosen');
  const fields = choices(html);
  delete fields['use-0'];
  const drafted = await post(env, add, { ...fields, source: 'https://example.org/files' });
  assert.equal(drafted.status, 303);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].messages[1].content.includes('Board meeting agenda'), 'an unticked page is not sent');
  const [packet] = await packetsFor(env.DB!, meeting);
  assert.deepEqual([packet.status, packet.drafted_by, packet.source], ['draft', 'ai', 'https://example.org/files']);
  assert.match(packet.summary, /^# Decisions for the board\n! Decide: choose a pump bid/);
  let page = await meetingPage();
  assert.match(page, /waiting to be checked/);
  assert.ok(!page.includes('choose a pump bid'), 'an unchecked draft is not on the meeting page');
  assert.ok((await boardSummary(env.DB!, pack, now)).needs.some((n) => /summary|packet/i.test(n.title)), 'the front page asks someone to check it');

  const href = `/desk/board/packets/${packet.id}`;
  const refused = await post(env, href, { 'form-action': 'check', seen: String(packet.revision), summary: `${packet.summary}\n- Unsure [check: no page given]` });
  assert.equal(refused.status, 422);
  assert.equal((await getPacket(env.DB!, packet.id))!.status, 'draft');
  const checked = await post(env, href, { 'form-action': 'check', seen: String(packet.revision), summary: '# Pump\n! Decide: Choose a bid. (p. 2)\n- <b>Two</b> bids are in. (p. 2)' });
  assert.equal(checked.status, 303);
  assert.equal(checked.headers.get('location'), `/desk/board/meeting/${date}/${meeting}#h-packet`);
  page = await meetingPage();
  assert.match(page, /Choose a bid\. \(p\. 2\)/);
  assert.match(page, /&lt;b&gt;Two&lt;\/b&gt;/);
  assert.match(page, new RegExp(`Checked by ${staff}`));
  assert.equal((await draftPackets(env.DB!)).length, 0);
});

test('two people checking at once do not overwrite each other', async () => {
  const { env, meeting } = await desk();
  const id = await addPacket(env.DB!, { meetingId: meeting, summary: '- One', docs: [], source: null, by: 'person' }, staff, new Date('2027-01-01T00:00:00Z'));
  const { revision: seen } = (await getPacket(env.DB!, id))!;
  // Both saves fall in the same second, so a time couldn't tell them apart.
  const at = new Date('2027-01-01T00:00:00Z');
  assert.equal(await savePacket(env.DB!, id, '- Two', false, seen, staff, at), true);
  assert.equal(await savePacket(env.DB!, id, '- Four', false, seen, staff, at), false);
  assert.match(await (await get(env, `/desk/board/packets/${id}`)).text(), new RegExp(`name="seen" value="${seen + 1}"`));
  const late = await post(env, `/desk/board/packets/${id}`, { 'form-action': 'check', seen: String(seen), summary: '- Three' });
  assert.equal(late.status, 409);
  assert.match(await late.text(), /- Three/, 'what they typed is still there');
  assert.equal((await getPacket(env.DB!, id))!.summary, '- Two');
  await post(env, `/desk/board/packets/${id}`, { 'form-action': 'remove' });
  assert.equal((await get(env, `/desk/board/packets/${id}`)).status, 404);
});

test('when the AI fails, the chosen pages are still there and nothing is saved', async () => {
  const { env, meeting, add } = await desk(new Error('busy'));
  const fields = choices(await (await post(env, add, { step: 'preview', text: SAMPLE_PACKET })).text());
  const failed = await post(env, add, fields);
  assert.equal(failed.status, 502);
  assert.match(await failed.text(), /Pondside Pumps/);
  assert.equal((await packetsFor(env.DB!, meeting)).length, 0);
  assert.equal((await post(env, add, { step: 'draft', 'page-0': '1', 'text-0': 'x' })).status, 422, 'no page ticked');
});

test('a packet that is too long is turned back before the AI is asked', async () => {
  const { env, calls, add } = await desk();
  const page = 'word '.repeat(PACKET_MAX / 10);
  const res = await post(env, add, { step: 'draft', ...Object.fromEntries([0, 1, 2].flatMap((i) => [[`page-${i}`, String(i + 1)], [`text-${i}`, page], [`use-${i}`, '1']])) });
  assert.equal(res.status, 422);
  assert.match(await res.text(), /more than the AI can read at once/);
  assert.equal(calls.length, 0);
});

test('a summary can be written by hand, with or without an AI', async () => {
  const { env, meeting, add } = await desk();
  delete env.AI;
  assert.match(await (await get(env, add)).text(), /Write a summary of the packet/);
  assert.equal((await post(env, add, { step: 'draft', 'page-0': '1', 'text-0': 'x', 'use-0': '1' })).status, 503);
  const saved = await post(env, `${add}&by=hand`, { step: 'hand', summary: '# Pump\n- Two bids are in. (p. 2)' });
  assert.equal(saved.status, 303);
  assert.equal((await packetsFor(env.DB!, meeting))[0].drafted_by, 'person');
});

test('packets need a real meeting and someone who may change things', async () => {
  const { env, add } = await desk();
  const viewer: DeskUser = { who: 'viewer', canAct: false };
  assert.equal((await post(env, add, { step: 'hand', summary: '- x' }, viewer)).status, 403);
  const other = await addItem(env.DB!, 'date', { date: now, title: 'Pay the insurance', category: 'Insurance' }, staff);
  assert.equal((await get(env, `/desk/board/packets/new?meeting=${other.id}`)).status, 404);
  assert.equal((await get(env, '/desk/board/packets/new?meeting=D-999')).status, 404);
  assert.match((await get(env, add)).headers.get('content-security-policy') || '', /script-src 'self'/);
});
