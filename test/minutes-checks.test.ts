// Clearing a draft's notes from its cards: src/minutes-checks.ts and src/pages-minutes-checks.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLE_DETAILS, SAMPLE_TRANSCRIPT } from '../demo/minutes.ts';
import type { DeskUser } from '../src/access.ts';
import { addItem, getItem } from '../src/board.ts';
import { handle, type Env } from '../src/index.ts';
import { fileTranscript } from '../src/intake.ts';
import { addMinutes, getMinutes, MINUTES_MAX, minutesOutline, minutesTopics } from '../src/minutes.ts';
import { clearCheck, openChecks, type CheckStep, type Typed } from '../src/minutes-checks.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const viewer: DeskUser = { who: 'service token (read-only)', canAct: false };

const TEXT = `# Trees
- The bid is for 40 trees. [3:15 to 6:18] [check: 40 not heard there]
! Motion to approve the bid, by Casey. Passed, 3 to 0. [3:15 to 6:18] [check: the motion and the vote]
> Casey: tell the owners the dates. [3:15 to 6:18] [check: who has this task]

# Pond
- One bid is in. [6:18 to 10:14] [check: where this came from]`;

const nothing: Typed = { words: '', who: '', kind: '' };
/** Clears the note on the nth line that has one. */
function clear(text: string, n: number, step: CheckStep, typed: Partial<Typed> = {}): string {
  const c = openChecks(text)[n];
  const next = clearCheck(text, c, true, step, { ...nothing, ...typed });
  return 'text' in next ? next.text : `PROBLEM: ${next.problem}`;
}

test('a line with a note is shown in plain words', () => {
  assert.deepEqual(openChecks(TEXT).map((c) => [c.topic, c.kind, c.who, c.words, c.notes.join('|'), c.only]), [
    ['Trees', 'point', '', 'The bid is for 40 trees.', '40 not heard there', false],
    ['Trees', 'motion', '', 'Motion to approve the bid, by Casey. Passed, 3 to 0.', 'the motion and the vote', false],
    ['Trees', 'action', 'Casey', 'tell the owners the dates.', 'who has this task', false],
    ['Pond', 'point', '', 'One bid is in.', 'where this came from', true],
  ]);
  const [start, topic] = openChecks(minutesOutline([{ id: 'G-1', title: 'Gate' }], []));
  assert.deepEqual([start.blank, start.notes], [true, ['the time', 'the quorum']]);
  assert.doesNotMatch(start.words, /check:|\[/);
  assert.deepEqual([topic.words, topic.only], ['', true], 'a note on its own has no line yet');
});

test('"It\'s right" takes only the note away', () => {
  assert.equal(clear(TEXT, 1, 'right'), TEXT.replace(' [check: the motion and the vote]', ''));
  assert.equal(clear('# Trees\n- Discussed.\n[check: whether something is missing. No line comes from 10:14 on]', 0, 'right'), '# Trees\n- Discussed.');
  assert.match(clear('Called to order at [check: the time].', 0, 'right'), /^PROBLEM: Fill in the blank/);
  assert.equal(clear('! Motion to wait. Passed, 3 to 0 [check: the vote].', 0, 'right'), '! Motion to wait. Passed, 3 to 0.');
});

test('a fix changes the words and keeps what kind of line it is, who has it and where it was said', () => {
  assert.equal(clear(TEXT, 1, 'fix', { words: '  ! Motion to approve the bid,\nby Morgan. Passed, 2 to 1. ' }), TEXT.replace('by Casey. Passed, 3 to 0. [3:15 to 6:18] [check: the motion and the vote]', 'by Morgan. Passed, 2 to 1. [3:15 to 6:18]'));
  assert.equal(clear(TEXT, 2, 'fix', { words: 'tell the owners', who: 'Riley' }), TEXT.replace('> Casey: tell the owners the dates. [3:15 to 6:18] [check: who has this task]', '> Riley: tell the owners [3:15 to 6:18]'));
  assert.match(clear(TEXT, 2, 'fix', { words: 'tell the owners' }), /^PROBLEM: Say who has the task/);
  assert.match(clear(TEXT, 0, 'fix', { words: ' - ' }), /^PROBLEM: Write what the line should say/);
  assert.match(clear('Called to order at [check: the time].', 0, 'fix', { words: 'Called to order at ____.' }), /^PROBLEM: Fill in the blank/);
  assert.equal(clear('Called to order at [check: the time].', 0, 'fix', { words: 'Called to order at 6:04 PM.' }), 'Called to order at 6:04 PM.');
});

test('a minus in front of a number stays', () => {
  const at = (text: string, words: string) => minutesTopics(clear(text, 0, 'fix', { words }))[0].lines.map((l) => [l.kind, l.text]);
  assert.deepEqual(at('# Roof\n- Cold [check: how cold]', '-5 degrees at noon'), [['point', '-5 degrees at noon']]);
  assert.deepEqual(at('# Roof\nCold [check: how cold]', '-5 degrees at noon'), [['point', '-5 degrees at noon']], 'plain words that start with a mark become a point');
  assert.deepEqual(at('# Roof\n- Cold [check: how cold]', '- It was cold'), [['point', 'It was cold']], 'a typed mark still goes');
});

test('a first heading with nothing under it goes without touching the rest', () => {
  const text = '# Roof [check: nothing was said about this]\n\n# Gate\n- The gate works.\n- The last line.';
  assert.equal(clear(text, 0, 'out'), '# Gate\n- The gate works.\n- The last line.');
});

test('taking out the last line under a heading takes the heading too', () => {
  assert.equal(clear(TEXT, 0, 'out'), TEXT.replace(/- The bid.*\n/, ''));
  assert.equal(clear(TEXT, 3, 'out'), TEXT.slice(0, TEXT.indexOf('\n\n# Pond')));
});

test('a line written for something missing says where it was heard', () => {
  const text = '# Trees\n- Discussed.\n[check: whether something is missing. No line comes from 10:14 on]';
  assert.equal(clear(text, 0, 'add', { kind: 'motion', words: 'Motion to adjourn. Passed, 3 to 0.' }), '# Trees\n- Discussed.\n! Motion to adjourn. Passed, 3 to 0. [From 10:14]');
  assert.equal(clear('# Gate\n[check: what the board heard]', 0, 'add', { kind: 'point', words: 'The latch sticks.\n\n- A part is on order.' }), '# Gate\n- The latch sticks.\n- A part is on order.');
  assert.equal(clear('# Gate\n[check: what the board heard]', 0, 'add', { kind: 'action', who: 'Riley', words: 'order the part' }), '# Gate\n> Riley: order the part');
});

test('a line is found by its words and heading, so a change to another line is kept', () => {
  const [, vote] = openChecks(TEXT);
  const moved = `# Call to order\n- All here.\n\n${TEXT}`;
  const next = clearCheck(moved, vote, false, 'right', nothing);
  assert.equal('text' in next && next.text, moved.replace(' [check: the motion and the vote]', ''));
  const again = clearCheck(clear(TEXT, 1, 'right'), vote, false, 'right', nothing);
  assert.equal('text' in again && again.text, clear(TEXT, 1, 'right'), 'pressed twice');
  const gone = clearCheck(clear(TEXT, 1, 'out'), vote, false, 'right', nothing);
  assert.ok('problem' in gone && gone.at === null);
});

test('topics that all start with the same note are never mixed up', () => {
  const start = minutesOutline([{ id: 'G-1', title: 'Gate' }, { id: 'G-2', title: 'Pond pump' }], []);
  const [, gate, pump] = openChecks(start);
  assert.deepEqual([gate.raw === pump.raw, gate.topic, pump.topic, gate.twin], [true, 'Gate', 'Pond pump', false]);
  // The same press twice, and a page left open: neither may land on the other topic's note.
  const task = { words: 'order the part', who: 'Riley', kind: 'action' };
  const filled = clearCheck(start, gate, true, 'add', task);
  assert.ok('text' in filled);
  const twice = clearCheck(filled.text, gate, false, 'add', task);
  assert.equal('text' in twice && twice.text, filled.text);
  const left = clearCheck(start, gate, true, 'right', nothing);
  assert.ok('text' in left && !left.text.includes('# Gate'));
  for (const step of ['right', 'out', 'add'] as const) {
    const next = clearCheck(left.text, gate, false, step, task);
    assert.ok('problem' in next && next.at === null, step);
  }

  // Two headings named the same, with the same note: only the page as it was seen can tell them apart.
  const pair = '# Gate\n[check: what the board heard]\n\n# Gate\n[check: what the board heard]';
  const [one, two] = openChecks(pair);
  assert.ok(one.twin && two.twin);
  const second = clearCheck(pair, two, true, 'add', { ...nothing, words: 'The latch sticks.' });
  assert.equal('text' in second && second.text, '# Gate\n[check: what the board heard]\n\n# Gate\n- The latch sticks.');
  assert.ok('problem' in clearCheck('text' in second ? second.text : '', two, false, 'right', nothing));
});

test('a change that would cut off the end of long minutes is turned down', () => {
  const long = `${TEXT}\n${'- One more line of the minutes.\n'.repeat(1300)}`.slice(0, MINUTES_MAX - 20).trim();
  const c = openChecks(long)[0];
  const next = clearCheck(long, c, true, 'fix', { ...nothing, words: 'The bid is for 40 trees. '.repeat(20) });
  assert.ok('problem' in next && /longer than the 40,000 characters/.test(next.problem) && next.at === c.at);
  assert.ok('text' in clearCheck(long, c, true, 'right', nothing));
});

// ---- The page

const plain = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

async function room(text = TEXT) {
  const db = testDatabase();
  const env: Env = { DB: db, STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff };
  const { id: meeting } = await addItem(db, 'date', { date: '2026-06-16', time: '6 to 7:30 PM', title: 'Board meeting', category: 'Meeting' }, staff);
  const id = await addMinutes(db, { meetingId: meeting, details: SAMPLE_DETAILS, text, by: 'ai' }, staff);
  const path = `/desk/board/minutes/${id}`;
  const send = (fields: Record<string, string>, as?: DeskUser) =>
    handle(new Request(origin + path, { method: 'POST', headers: { origin }, body: new URLSearchParams(fields) }), env, pack, undefined, as);
  const read = async (as?: DeskUser, query = '') => (await handle(new Request(origin + path + query), env, pack, undefined, as)).text();
  const now = async () => (await getMinutes(db, id))!;
  /** Presses a button on the nth card, with the hidden fields that card has. */
  const press = async (n: number, step: CheckStep, typed: Partial<Typed> = {}) => {
    const card = (await read()).match(new RegExp(`<li class="card" id="check-${n}">[\\s\\S]*?</li>`))![0];
    const form = card.split('<form').find((f) => f.includes(`value="${step}"`))!;
    const hidden = Object.fromEntries([...form.matchAll(/<input type="hidden" name="([\w-]+)" value="([^"]*)"/g)].map((m) => [m[1], plain(m[2])]));
    return send({ ...hidden, ...typed });
  };
  return { db, id, meeting, path, send, read, now, press };
}

test('someone clears a draft from its cards, then says it is checked', async () => {
  const { db, meeting, path, send, read, now, press } = await room();
  await fileTranscript(db, (await getItem(db, 'date', meeting))!, 'recording', SAMPLE_TRANSCRIPT, staff);
  const start = await read();
  assert.match(start, /<h2 id="h-checks">4 lines to check<\/h2>/);
  assert.equal(start.match(/<li class="card" id="check-\d"><details open>/g)?.length, 1, 'one card is open at a time');
  assert.match(start, /What was said, [\s\S]*It's right[\s\S]*Fix it[\s\S]*Take it out/);
  assert.match(start, /<a href="#check-2">check: the motion and the vote<\/a>/, 'a note in the draft leads to its card');
  assert.doesNotMatch(start, /value="check"/, "it can't be called checked yet");
  assert.match(start, /4 lines to check<\/a> first/);

  const right = await press(2, 'right');
  assert.equal(right.headers.get('location'), `${path}?done=right#h-checks`);
  assert.match(await read(undefined, '?done=right'), /role="status"[^>]*>Cleared\. 3 left\./);
  await press(1, 'fix', { words: 'The bid is for about 40 trees.' });
  await press(1, 'fix', { words: 'tell the owners the dates', who: 'Riley' });
  await press(1, 'out');
  const done = await now();
  assert.equal(done.text, '# Trees\n- The bid is for about 40 trees. [3:15 to 6:18]\n! Motion to approve the bid, by Casey. Passed, 3 to 0. [3:15 to 6:18]\n> Riley: tell the owners the dates [3:15 to 6:18]');
  assert.deepEqual([done.status, done.details], ['draft', SAMPLE_DETAILS], 'who was there is left alone');
  const last = await read(undefined, '?done=out');
  assert.match(last, /Taken out\. Nothing is left to check\./);
  assert.match(last, /<section class="card noprint" aria-labelledby="h-done">[\s\S]*value="check">I've checked it/);

  const seen = last.match(/name="seen" value="(\d+)"/)![1];
  assert.equal((await send({ 'form-action': 'check', seen })).headers.get('location'), `${path}?checked=1`);
  const checked = await now();
  assert.deepEqual([checked.status, checked.text, checked.details], ['checked', done.text, done.details]);
  assert.equal((await send({ 'form-action': 'out', at: '1', was: TEXT.split('\n')[1] })).status, 409, 'a card left open does nothing now');
  assert.equal((await now()).text, done.text);
});

test("what someone typed stays in its card when it can't be saved", async () => {
  const { now, press, send } = await room();
  const late = await press(3, 'fix', { words: 'tell <everyone> the dates', who: '' });
  assert.equal(late.status, 422);
  const html = await late.text();
  assert.match(html, /Say who has the task/);
  assert.match(html, /id="check-3"><details open>[\s\S]*<details open><summary[^>]*>Fix it<\/summary>[\s\S]*tell &lt;everyone&gt; the dates<\/textarea>/);
  const early = await send({ 'form-action': 'check', seen: '1' });
  assert.equal(early.status, 422);
  assert.match(await early.text(), /4 lines still have something to check/);
  assert.equal((await now()).text, TEXT);
});

test('the last line stays, and a line that changed meanwhile is left alone', async () => {
  const { now, press } = await room('- One bid is in. [check: where this came from]');
  const res = await press(1, 'out');
  assert.equal(res.status, 422);
  assert.match(await res.text(), /would leave the minutes with no lines/);
  assert.match((await now()).text, /One bid/);

  const other = await room();
  const gone = await other.send({ 'form-action': 'fix', seen: '1', at: '1', under: 'Trees', was: '- The bid is for 50 trees. [check: 50 not heard there]', words: 'The bid is for <50> trees.' });
  assert.equal(gone.status, 409);
  const html = await gone.text();
  assert.match(html, /isn&#39;t there any more|isn't there any more/);
  assert.match(html, /What you wrote[\s\S]*The bid is for &lt;50&gt; trees\.<\/p>/, 'their words are there to copy');
  assert.equal((await other.now()).text, TEXT);
});

test("a task that can't be saved comes back under its own topic", async () => {
  const { press, now } = await room(minutesOutline([{ id: 'G-1', title: 'Gate' }, { id: 'G-2', title: 'Pond pump' }], []));
  const html = await (await press(3, 'add', { kind: 'action', words: 'order the part' })).text();
  const card = (n: number) => html.match(new RegExp(`id="check-${n}">[\\s\\S]*?</li>`))![0];
  assert.match(card(3), /^id="check-3"><details open>[\s\S]*Pond pump[\s\S]*order the part<\/textarea>/);
  assert.doesNotMatch(card(2), /order the part/);
  await press(3, 'add', { kind: 'action', who: 'Riley', words: 'order the part' });
  assert.match((await now()).text, /# Pond pump\n> Riley: order the part/);
});

test('someone else saving at the same moment costs nobody their words', async () => {
  const { db, id, now, press } = await room();
  // Their save lands between this one's look at the draft and its own save, as often as `times` says.
  const meanwhile = (times: number) => {
    const { prepare } = db;
    db.prepare = (sql) => {
      if (times <= 0 || !sql.startsWith('UPDATE board_minutes SET details')) return prepare(sql);
      times -= 1;
      const real = prepare(sql);
      return { ...real, bind: (...v) => ({ ...real, first: async <T>() => {
        const m = (await prepare('SELECT revision, text FROM board_minutes WHERE id = ?').bind(id).first<{ revision: number; text: string }>())!;
        await prepare('UPDATE board_minutes SET revision = revision + 1, text = ? WHERE id = ?').bind(`${m.text}\n- Added by someone else.`, id).run();
        return prepare(sql).bind(...v).first<T>();
      } }) };
    };
  };
  meanwhile(1);
  assert.equal((await press(1, 'fix', { words: 'The bid is for about 40 trees.' })).status, 303);
  assert.match((await now()).text, /about 40 trees[\s\S]*Added by someone else/, 'both are kept');

  meanwhile(9);
  const busy = await press(2, 'fix', { words: 'tell the owners soon', who: 'Riley' });
  assert.equal(busy.status, 409);
  assert.match(await busy.text(), /What you wrote[\s\S]*Riley[\s\S]*tell the owners soon/);
});

test('a topic with nothing yet asks for a line first', async () => {
  const { read, press, now } = await room('# Gate\n[check: what the board heard, and who does what next]\n\n# Close\n- Adjourned.');
  assert.match(await read(), /<summary class="btn outline"[^>]*>Add a line<\/summary>[\s\S]*Leave this topic out/);
  await press(1, 'add', { kind: 'action', who: 'Riley', words: 'order the part' });
  assert.match((await now()).text, /^# Gate\n> Riley: order the part\n/);
});

test('a reader gets the words and none of the buttons', async () => {
  const { read, send } = await room();
  const html = await read(viewer);
  assert.doesNotMatch(html, /form-action|id="check-1"|href="#check-|id="h-done"/);
  assert.match(html, /<mark>check: the motion and the vote<\/mark>/);
  assert.equal((await send({ 'form-action': 'right', at: '2', was: TEXT.split('\n')[2] }, viewer)).status, 403);
});
