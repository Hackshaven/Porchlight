import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { SAMPLE_MINUTES } from '../demo/minutes.ts';
import { FORMATS, isNote, KINDS, linkTo, type Format } from '../editor/text.ts';
import { bodyHtml, packAnswers, plainBody, saveVersions } from '../src/answers.ts';
import { addItem } from '../src/board.ts';
import { handle, type Env } from '../src/index.ts';
import { addMinutes, minutesTopics, type MinutesDetails } from '../src/minutes.ts';
import { messageHtml, messageText, renderMarkdown } from '../src/markdown.ts';
import { addPacket, summaryBlocks } from '../src/packets.ts';
import type { Pack } from '../src/types.ts';
import { applyStaffAction, createRequest } from '../src/requests.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';

const ANSWER = `Bins go out **after 6 PM** the day before.
They come in *that night*.


### What goes in

* Paper
* Glass, see [the list](/library/bins)

1) not a list
| Day | Bin |
|---|---|
| Monday | Trash |

Write to office@example.org or see https://example.org/bins.
`;

const REPLY = `Hi Dana,
Please send **two** things:
- the roof layout
- a photo of [the sign](/library/signs)

3. Then we meet.
4. Then we write back.

| not | a table |
# not a heading
Questions? See https://example.org/help or write to [the office](mailto:office@example.org).`;

const { nodes: n, marks: m } = KINDS.article.schema;
const say = (text: string, ...looks: Array<keyof typeof m>) => KINDS.article.schema.text(text, looks.map((k) => m[k].create(k === 'link' ? { href: '/rules' } : null)));
const article = (...blocks: any[]) => KINDS.article.write(n.doc.create(null, blocks));
const p = (...inside: any[]) => n.paragraph.create(null, inside);

// ---- Opening and saving

test('opening a text and saving it changes nothing', () => {
  const texts: Array<[Format, string]> = [
    ['article', ANSWER], ['article', ''], ['article', '\n\n  Odd   spaces \r\n\r\n\r\n- a\n-  b\n'], ['article', 'A lone * and `tick, 5\\*3'],
    ['links', '[Rules 3](/library/rules/3)\n\nBoard policy  \n'],
    ['message', REPLY], ['message', '# 5*3\r\n1. a\n1. b\n\n\n4. c\n  Thanks,\nCasey \n'],
    ['minutes', SAMPLE_MINUTES], ['minutes', '##Trees\n•  A bid came in.\n\n\n!Motion to wait.\nplain words\n'],
    ['summary', '# Trees\n- One bid (p. 3) [check: the price]\n! Pick a bid (p. 3)\n'],
    ...packAnswers(pack).answers.flatMap((a): Array<[Format, string]> => [['article', a.body], ['links', a.sources.join('\n')]]),
  ];
  for (const [format, text] of texts) {
    const { doc, write } = KINDS[format].open(text);
    assert.equal(write(doc), text, format);
  }
});

test('changing one piece leaves the others as they were', () => {
  const { doc, write } = KINDS.article.open(ANSWER);
  const blocks: any[] = [];
  doc.forEach((b) => blocks.push(b));
  blocks[1] = n.heading.create(blocks[1].attrs, say('What goes where'));
  assert.equal(write(n.doc.create(null, blocks)), ANSWER.replace('\n### What goes in', '### What goes where').trimEnd(), 'and what was after it');
  blocks.splice(1, 2);
  assert.equal(write(n.doc.create(null, blocks)), ANSWER.replace(/\n\n\n### [\s\S]*?library\/bins\)/, '').trimEnd());

  const minutes = KINDS.minutes.open('# Trees\n-  Two   bids came in.\n!Motion to wait.\n\n\n# Pond\n- Quiet.');
  const lines: any[] = [];
  minutes.doc.forEach((b) => lines.push(b));
  lines[2] = minutes.doc.type.schema.nodes.task.create(null, minutes.doc.type.schema.text('Casey: ask again'));
  assert.equal(minutes.write(minutes.doc.type.create(null, lines)), '# Trees\n-  Two   bids came in.\n> Casey: ask again\n\n\n# Pond\n- Quiet.');

  // A line that ran straight on from a heading would run into a paragraph.
  const close = KINDS.article.open('# Bins\nOut at six.');
  assert.equal(close.write(n.doc.create(null, [p(say('Bins')), close.doc.child(1)])), 'Bins\n\nOut at six.');
});

test('two pieces that say the same each stay as they were', () => {
  const edit = (text: string, change: (blocks: any[]) => any[]) => {
    const { doc, write } = KINDS.article.open(text);
    const blocks: any[] = [];
    doc.forEach((b) => blocks.push(b));
    return write(doc.type.create(null, change(blocks)));
  };
  const text = '- Same\n\nOne\n\n\n*  Same\n\nTwo\n\n- Same';
  assert.equal(edit(text, (b) => [...b.slice(0, 3), p(say('New')), b[4]]), text.replace('Two', 'New'));
  assert.equal(edit(text, (b) => b.slice(1)), text.slice(8), 'the first of them is gone');
  assert.equal(edit(text, (b) => [...b.slice(0, 2), b[2].copy(b[2].content), ...b.slice(3)]), text, 'one that came back by undo');
  assert.equal(edit('# Bins\n\nOne\n\n## Bins\n\nTwo', (b) => [b[0], p(say('New')), b[2], b[3]]), '# Bins\n\nNew\n\n## Bins\n\nTwo', 'a heading keeps its level');
});

// ---- Answers

test('the editor shows an answer the way its page does', () => {
  // A paragraph's lines run together on the page too, and the page escapes the same characters.
  const tidy = (html: string) => html.replace(/<(h[1-6])[^>]*>/g, '<$1>').replace(/<\/?(?:div|thead|tbody)[^>]*>/g, '').replace(/<(\/?)th[^>]*>/g, '<$1td>').replace(/\n/g, '');
  const odd = ['5*3*2 and 5\\*3', '**a *b* c**', '`x` [y](javascript:alert(1)) [z](/a)', '<b>no</b> & "so"', '- a\n1. b', '| a \\| b | c |\n| --- | --- |\n| 1 | 2 |', '[https://example.org/a](/b)', 'See https://example.org/a_b*c.'];
  for (const text of [ANSWER, ...odd, ...packAnswers(pack).answers.map((a) => a.body)]) {
    assert.equal(KINDS.article.look(KINDS.article.read(text)).replace(/\n/g, ''), tidy(bodyHtml(text)), text);
  }
});

test('what someone writes gets marks only where it needs them', () => {
  assert.equal(article(p(say('Be '), say('kind', 'strong'), say(' and '), say('quiet', 'em'))), 'Be **kind** and *quiet*');
  assert.equal(article(p(say('Be'), say(' kind ', 'strong'), say('now'))), 'Be **kind** now', 'spaces stay outside the marks');
  assert.equal(article(p(say('the ', 'link'), say('rules', 'link', 'strong'))), '[the **rules**](/rules)');
  assert.equal(article(p(say('5 * 3 costs $5'))), '5 * 3 costs $5');
  assert.equal(article(p(say('5*3*2'))), '5\\*3\\*2');
  assert.equal(article(p(say('# 4 and 1. go'))), '\\# 4 and 1. go');
  assert.equal(article(p(say('1. go'))), '1\\. go');
  assert.equal(article(p(say('- 5 degrees'))), '\\- 5 degrees');
  assert.equal(article(p(say('https://example.org/a'))), 'https://example.org/a', 'an address becomes a link by itself');
  assert.equal(article(p(), p(say('one')), p(say('  ')), p(say('two'))), 'one\n\ntwo', 'empty lines go');
  const list = (type: any, ...items: string[]) => type.create(null, items.map((t) => n.list_item.create(null, p(...(t ? [say(t)] : [])))));
  assert.equal(article(list(n.bullet_list, 'a', '', 'b'), list(n.ordered_list, 'c', 'd')), '- a\n- b\n\n1. c\n2. d');
  const row = (...cells: string[]) => n.table_row.create(null, cells.map((t) => n.table_cell.create(null, p(...(t ? [say(t)] : [])))));
  assert.equal(article(n.table.create(null, [row('Day', 'Bin'), row('Mon', 'Paper | glass'), row('', '')])), '| Day | Bin |\n| --- | --- |\n| Mon | Paper \\| glass |');
});

test('a backslash keeps a mark as it is, on the page and in search', () => {
  assert.equal(renderMarkdown('5\\*3\\*2 \\[x\\] a\\b').html, '<p>5*3*2 [x] a\\b</p>');
  assert.equal(plainBody('5\\*3\\*2 is **thirty**'), '5*3*2 is thirty');
  assert.match(renderMarkdown('| a \\| b | c |\n| --- | --- |\n| 1 | 2 |').html, /<th scope="col">a \| b<\/th>\s*<th scope="col">c<\/th>/);
});

test('an address inside a link is part of its words', () => {
  assert.equal(bodyHtml('[https://example.org/a](https://example.org/b)').match(/<a /g)!.length, 1);
  assert.match(bodyHtml('See https://example.org/a.'), /<a href="https:\/\/example\.org\/a">https:\/\/example\.org\/a<\/a>\./);
});

test('a typed address becomes one the pages will link to, or none', () => {
  const good: Record<string, string> = {
    'https://example.org/a b': 'https://example.org/a%20b', 'www.example.org/rules': 'https://www.example.org/rules', ' office@example.org ': 'mailto:office@example.org',
    '(303) 555-0142': 'tel:3035550142', '/library/rules': '/library/rules', '#fees': '#fees', 'https://example.org/a_(b)*': 'https://example.org/a_%28b%29%2A',
  };
  for (const [typed, to] of Object.entries(good)) assert.equal(linkTo(typed), to);
  for (const typed of ['', 'rules', 'http://example.org', 'javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', '//example.org', 'https:///x']) assert.equal(linkTo(typed), null, typed);
});

// ---- Replies and notes on a request

test('a reply keeps its lines and its numbers, and has no headings or tables', () => {
  assert.equal(messageHtml(REPLY), [
    '<p>Hi Dana,<br>Please send <strong>two</strong> things:</p>',
    '<ul><li>the roof layout</li><li>a photo of <a href="/library/signs">the sign</a></li></ul>',
    '<ol start="3"><li>Then we meet.</li><li>Then we write back.</li></ol>',
    '<p>| not | a table |<br># not a heading<br>Questions? See <a href="https://example.org/help">https://example.org/help</a> or write to <a href="mailto:office@example.org">the office</a>.</p>',
  ].join('\n'));
  assert.equal(messageHtml('3. Fences\n7. Paint'), '<ol start="3"><li>Fences</li></ol>\n<ol start="7"><li>Paint</li></ol>', 'numbers stay as typed');
  assert.equal(messageHtml('Hi\n9007199254740992. Page'), '<p>Hi<br>9007199254740992. Page</p>', 'a number too long to count from is text');
  assert.equal(messageHtml('999999999. a\n1000000000. b'), '<ol start="999999999"><li>a</li></ol>\n<p>1000000000. b</p>');
  assert.equal(messageHtml('<b>no</b> [x](javascript:alert(1)) 5\\*3\\*2'), '<p>&lt;b&gt;no&lt;/b&gt; x) 5*3*2</p>');
});

test('the editor shows a reply the way its page does', () => {
  const same = (html: string) => html.replace(/<br>/g, '</p><p>').replace(/\n/g, '');
  for (const text of [REPLY, '1. a\n1. b\n2. c', 'one\n\n\ntwo\n- *x*\n* y\nthree', '0. zero', '2026. A year']) {
    assert.equal(KINDS.message.look(KINDS.message.read(text)).replace(/\n/g, ''), same(messageHtml(text)), text);
  }
  const s = KINDS.message.schema;
  const list = s.nodes.ordered_list.create({ start: 3 }, ['a', 'b'].map((t) => s.nodes.list_item.create(null, s.nodes.paragraph.create(null, s.text(t)))));
  const line = (t: string) => s.nodes.paragraph.create(null, s.text(t));
  assert.equal(KINDS.message.write(s.topNodeType.create(null, [line('# 3 | 4'), list, line('5. five')])), '# 3 | 4\n\n3. a\n4. b\n\n5\\. five');
});

test('an email has the same reply, with whole addresses', () => {
  const site = 'https://hoa.example.org';
  assert.equal(messageText(REPLY, site), `Hi Dana,
Please send two things:

- the roof layout
- a photo of the sign (https://hoa.example.org/library/signs)

3. Then we meet.
4. Then we write back.

| not | a table |
# not a heading
Questions? See https://example.org/help or write to the office (office@example.org).`);
  assert.equal(messageHtml('See [this](/faq/a?b=1&c=2), [that](#h) and [it](https://example.org/)', site), '<p>See <a href="https://hoa.example.org/faq/a?b=1&amp;c=2">this</a>, that and <a href="https://example.org/">it</a></p>');
  assert.equal(messageText('AT&T says "<3" & [a **b**](tel:5550142)', site), 'AT&T says "<3" & a b (5550142)');
});

// ---- Minutes and summaries

test('the minutes and summaries read the same in the editor as on their pages', () => {
  const lines = (format: Format, text: string) => {
    const out: string[] = [];
    KINDS[format].read(text).forEach((l) => out.push(KINDS[format].look(KINDS[format].schema.topNodeType.create(null, l))));
    return out.filter(Boolean);
  };
  const odd = '##  Trees\n#Pond\n- a\n* b\n•c\n!d\n>e: f\n-\n!\n   words\n-5 degrees\n**loud**';
  const kinds: Record<string, string> = { motion: 'decision', action: 'task', point: 'point', text: 'words', decide: 'decision' };
  const onPage = (topics: Array<{ title: string; lines: Array<{ kind: string; text: string; who?: string }> }>) =>
    topics.flatMap((t) => [...(t.title ? [`topic: ${t.title}`] : []), ...t.lines.map((l) => `${kinds[l.kind]}: ${l.who ? `${l.who}: ` : ''}${l.text}`)]);
  for (const text of [SAMPLE_MINUTES, odd]) {
    assert.deepEqual(lines('minutes', text), onPage(minutesTopics(text)));
  }
  const summary = '# Trees\n- One bid (p. 3) [check: the price]\n! Pick a bid (p. 3)\nPlain words.\n* b\n> not a task here';
  assert.deepEqual(lines('summary', summary), onPage(summaryBlocks(summary)));
});

test('a note to check and a place in the recording are each one solid thing', () => {
  const chips = (format: Format, text: string) => {
    const out: string[] = [];
    KINDS[format].read(text).descendants((x) => { if (x.type.name === 'chip') out.push(`${isNote(x) ? 'note' : 'place'} ${x.attrs.raw}`); });
    return out;
  };
  const text = '! Passed, 3 to 0. [3:15 to 6:18] [check: the vote]\n- As heard. [From 1:02:03] [Part 2] [maybe]';
  assert.deepEqual(chips('minutes', text), ['place [3:15 to 6:18]', 'note [check: the vote]', 'place [From 1:02:03]', 'place [Part 2]']);
  assert.deepEqual(chips('summary', text), ['note [check: the vote]'], 'a summary has no recording');
  const { chip, decision } = KINDS.minutes.schema.nodes;
  const { words } = KINDS.minutes.schema.nodes;
  assert.equal(KINDS.minutes.write(KINDS.minutes.schema.topNodeType.create(null, words.create(null, KINDS.minutes.schema.text('-5 degrees held the crew up')))), '- -5 degrees held the crew up', 'a minus stays');
  assert.equal(KINDS.minutes.write(KINDS.minutes.schema.topNodeType.create(null, decision.create(null, [KINDS.minutes.schema.text('Passed. '), chip.create({ raw: '[check: the vote]' })]))), '! Passed. [check: the vote]');
});

// ---- The pages

test('only a staff page with a box for it runs the editor', async () => {
  const js = pack.editor!.js;
  assert.match(js, /^editor-[0-9a-f]{10}\.js$/);
  assert.ok(existsSync(new URL(`../src/generated/public/editor/${js}`, import.meta.url)), 'the script is built');

  const db = testDatabase();
  const env = { DB: db, STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff } as unknown as Env;
  await saveVersions(db, packAnswers(pack).answers.map((a) => ({ ...a, seen: 0 })), { publish: true, how: 'file', actor: staff, at: '2027-01-05T18:00:00Z', today: '2027-01-05' });
  const { id: meeting } = await addItem(db, 'date', { date: '2027-01-04', title: 'Board meeting', category: 'Meeting' }, staff);
  const details = { time: '', place: '', present: 'Riley, President', absent: '', ended: '', next: '' } as MinutesDetails;
  await addMinutes(db, { meetingId: meeting!, details, text: SAMPLE_MINUTES, by: 'person' }, staff);
  await addPacket(db, { meetingId: meeting!, summary: '# Trees\n- One bid (p. 1)', docs: [], source: null, by: 'person' }, staff);
  const { id: request, token } = (await createRequest(db, pack, { kind: 'maintenance', title: 'Loose gutter', body: 'It *rattles*.', urgency: 'routine' } as Parameters<typeof createRequest>[2]))!;
  await applyStaffAction(db, pack, request, staff, { action: 'reply', text: 'Thanks. **Tuesday** it is.' });
  await applyStaffAction(db, pack, request, staff, { action: 'note', text: '- Ask for a ladder' });
  const look = async (path: string) => {
    const res = await handle(new Request(origin + path), env, pack);
    assert.equal(res.status, 200, path);
    const body = await res.text();
    return { body, scripts: [...body.matchAll(/<script[^>]*>/g)].map((x) => x[0]), boxes: [...body.matchAll(/ data-editor="(\w+)"/g)].map((x) => x[1]), csp: res.headers.get('content-security-policy')! };
  };
  const pages: Record<string, string[]> = {
    '/desk/answers/new': ['article', 'links'], [`/desk/board/minutes/new?meeting=${meeting}&by=hand`]: ['minutes'], '/desk/board/minutes/1': ['minutes'],
    [`/desk/board/packets/new?meeting=${meeting}&by=hand`]: ['summary'], '/desk/board/packets/1': ['summary'], [`/desk/r/${request}`]: ['message'],
  };
  for (const [path, boxes] of Object.entries(pages)) {
    const page = await look(path);
    assert.deepEqual(page.boxes, boxes, path);
    assert.ok(boxes.every((b) => FORMATS.includes(b as Format)));
    assert.ok(page.scripts.includes(`<script type="module" src="/editor/${js}">`), path);
    assert.match(page.csp, /script-src 'self'/, path);
  }
  for (const path of ['/desk/answers', '/desk/requests', '/desk/board/minutes', '/faq', '/faq/suggest', '/desk', `/r/${token}`]) {
    const page = await look(path);
    assert.deepEqual([page.boxes, page.scripts], [[], []], path);
    assert.match(page.csp, /script-src 'none'/, path);
  }
  // Staff's words have their look on both pages. What the sender wrote stays as typed, and a note stays with staff.
  const [theirs, desk] = [(await look(`/r/${token}`)).body, (await look(`/desk/r/${request}`)).body];
  for (const page of [theirs, desk]) assert.ok(page.includes('<p>Thanks. <strong>Tuesday</strong> it is.</p>') && page.includes('It *rattles*.'));
  assert.ok(desk.includes('<ul><li>Ask for a ladder</li></ul>') && !theirs.includes('ladder'));
});
