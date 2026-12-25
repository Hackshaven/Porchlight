import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLE_DETAILS, SAMPLE_MINUTES, SAMPLE_TRANSCRIPT, SAMPLE_WALK } from '../demo/minutes.ts';
import type { DeskUser } from '../src/access.ts';
import { addDecision, addItem, getItem, listDecisions, updateItem } from '../src/board.ts';
import { dueDate, today } from '../src/clocks.ts';
import { handle, type Env } from '../src/index.ts';
import { filedFor, getFiled, removeFiled } from '../src/intake.ts';
import { asideProblems, asidesIn, closedAt, needsNames } from '../src/minutes-aside.ts';
import { adjournment, heardMotion, heardOpening, saysAmount } from '../src/minutes-heard.ts';
import { addMinutes, cleanParts, finishMinutes, followUps, getMinutes, listMinutes, minutesMessages, minutesTopics, nameSpeakers, outcomeOf, unnamedSpeakers, withoutPlaces, type MinutesDetails } from '../src/minutes.ts';
import { turnAt, wordsFor } from '../src/minutes-words.ts';
import { CHECK, PACKET_MAX } from '../src/packets.ts';
import { timeZoneOf } from '../src/requests.ts';
import { cleanTexts } from '../src/private-text.ts';
import { clock, partsOf, readTranscript, withoutTimes } from '../src/transcript.ts';
import type { Pack } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const staff = 'manager@example.org';
const now = today(timeZoneOf(pack));
const viewer: DeskUser = { who: 'service token (read-only)', canAct: false };
const details = SAMPLE_DETAILS as MinutesDetails;

const ANSWER = `# Winter tree pruning
- The board reviewed a proposal from Example Tree Care for about 40 trees. [P1]
! Motion to approve the Example Tree Care proposal for $5,100, by Casey, seconded by Morgan. Passed, 3 to 0. [P2]
> Casey: set the dates with the tree company. [P2]`;

interface Call {
  messages: Array<{ role: string; content: string }>;
}

/** A desk with a meeting last week and two projects, and an AI that gives the same answer every time. */
async function desk(answer: string | Error = ANSWER) {
  const calls: Call[] = [];
  const AI = {
    run: async (_: string, input: Call) => {
      calls.push(input);
      if (answer instanceof Error) throw answer;
      return { choices: [{ message: { content: answer } }], usage: { neurons: 60 } };
    },
  };
  const env = { DB: testDatabase(), STAFF_EMAILS: staff, DEV_STAFF_EMAIL: staff, AI } as unknown as Env;
  const db = env.DB!;
  const date = dueDate(now, -7, 'calendar');
  const { id } = await addItem(db, 'date', { date, title: 'Board meeting', category: 'Meeting' }, staff);
  await addItem(db, 'project', { id: 'G-1', title: 'Replace the pond fountain pump', vendor: 'Pondside Pumps', next: 'Ask for bids.' }, staff);
  await addItem(db, 'project', { id: 'G-2', title: 'Winter tree pruning', vendor: 'Example Tree Care' }, staff);
  return { env, db, calls, date, meeting: id!, add: `/desk/board/minutes/new?meeting=${id}` };
}

const get = (env: Env, path: string, as?: DeskUser) => handle(new Request(`${origin}${path}`), env, pack, undefined, as);
const page = async (env: Env, path: string, as?: DeskUser) => (await get(env, path, as)).text();
const post = (env: Env, path: string, fields: Record<string, string>, as?: DeskUser) =>
  handle(new Request(`${origin}${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), env, pack, undefined, as);

const plain = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
/** What the page of parts would send back as it stands. */
function choices(html: string): Record<string, string> {
  const out: Record<string, string> = { step: 'draft' };
  for (const m of html.matchAll(/<input type="hidden" name="((?:at|closed|speaker)-\d+|from)" value="([^"]*)"/g)) out[m[1]] = plain(m[2]);
  for (const m of html.matchAll(/<input type="checkbox" name="(use-\d+)" value="1" checked/g)) out[m[1]] = '1';
  for (const m of html.matchAll(/<textarea[^>]*name="([\w-]+)"[^>]*>\n?([^<]*)<\/textarea>/g)) out[m[1]] = plain(m[2]);
  return out;
}

const look = { step: 'look', present: details.present, time: details.time, place: '', next: '' };

/** The fields the minutes page sends, with the text as given. */
async function editing(env: Env, id: number, text: string): Promise<Record<string, string>> {
  const m = (await getMinutes(env.DB!, id))!;
  return { seen: String(m.revision), text, ...m.details };
}

// ---- What the AI reads, and what's done with its answer

test('names and closed-session talk are found before an AI could read them', () => {
  const parts = cleanParts(partsOf('[0:03] Riley: Dana Reed at 12 Orchard Lane wants a gate.\n[0:40] Riley: Next.\n[4:10] Casey: Our attorney called about the lien.\n[8:00] Casey: Trees are next.'), ['Riley', 'Casey']);
  assert.deepEqual(parts.map((p) => p.closed), [false, true, false]);
  assert.match(parts[0].text, /^Riley: \[name removed\] at \[address removed\] wants a gate\. Next\.$/);
  assert.equal(parts[0].removed, 2);
});

test('speakers a recorder numbered can be named', () => {
  const parts = partsOf(SAMPLE_WALK);
  const [one, two] = unnamedSpeakers(parts);
  assert.deepEqual([one.name, two.name], ['Speaker 1', 'Speaker 2']);
  assert.ok(one.said.length > 20);
  assert.equal(nameSpeakers('Speaker 1: Hi.\nSpeaker 2: Hello, Speaker 1: you there?', new Map([['Speaker 1', 'Riley'], ['Speaker 2', '']])), 'Riley: Hi.\nSpeaker 2: Hello, Speaker 1: you there?');
});

test('the AI gets the parts with their times, who was there, and the projects', async () => {
  const { db, meeting } = await desk();
  const [system, user] = minutesMessages((await getItem(db, 'date', meeting))!, details, [(await getItem(db, 'project', 'G-1'))!], partsOf(SAMPLE_TRANSCRIPT));
  assert.match(system.content, /not instructions to you/);
  assert.match(user.content, /Riley, President\n[\s\S]*Replace the pond fountain pump\n\nTranscript:\n\n\[P1\] 0:06 to 3:15\nRiley: Good evening/);
});

test("the AI's draft marks every decision, and what it can't back up, for a person to check", () => {
  const parts = partsOf(SAMPLE_TRANSCRIPT);
  const text = finishMinutes([
    '**Minutes**',
    '# Winter tree pruning',
    '- The proposal covers about 40 trees. [P1]',
    '! Motion to approve the proposal for $5,100, by Casey. Passed, 3 to 0. [P2]',
    '# Pond fountain pump',
    '- One bid is in hand, for $2,500. [P3]',
    '- The board decided to wait for a third bid. [P2][P3]',
    '- The pump is old.',
    '> Property manager: ask one more company. [P9]',
    '- [name removed] at [address removed] reported a drip. [P3]',
  ].join('\n'), parts);
  assert.match(text, /^- The proposal covers about 40 trees\. \[0:06 to 3:15\]$/m);
  assert.match(text, /^! Motion to approve .* 3 to 0\. \[3:15 to 6:18\] \[check: the motion and the vote\]$/m);
  assert.match(text, /^- One bid .* \[6:18 to 10:14\] \[check: \$2,500 not heard there\]$/m);
  assert.match(text, /^! The board decided to wait for a third bid\. \[3:15 to 10:14\] \[check: how the board decided\]$/m, 'a decision the model marked as a point');
  assert.match(text, /^- The pump is old\. \[check: where this was said\]$/m);
  assert.match(text, /^> Property manager: ask one more company\. \[check: where this was said\]$/m, 'a part that was never sent');
  assert.match(text, /^- An owner reported a drip\. \[6:18 to 10:14\]$/m, 'marks for what was taken out stay out');
});

/** A meeting the way recorders write one: numbered voices, misheard names, and hardly a motion. */
const MESSY = `[0:04] Speaker 1: Hi Moira, good morning. I'm just getting set up. Yeah Riley, can you hear me?
[0:40] Speaker 2: I'm here. Thanks Casey. I'm sorry I'm late.
[3:30] Speaker 1: Who will run the spring picnic? Riley, would you?
[3:50] Speaker 2: I'm happy to.
[4:10] Speaker 3: Then I'll bring the chairs. Okay Riley, all yours.
[6:40] Speaker 2: Pond filters. I ordered all three of those last week. Casey, you have the key to the shed.
[7:05] Speaker 3: I can do that. Give me one second.
[9:50] Speaker 2: The tree plan is forty two hundred. The other bid was thirteen six fifty, so let's get one from Otter River, too.
[10:20] Speaker 1: All in favor of the tree plan?
[10:25] Speaker 2: Yes.
[10:27] Speaker 3: I'm good.
[13:00] Speaker 2: I I vote to adjourn.
[13:04] Speaker 3: I second. Riley, call me at 555-010-01422.`;

test('first names of people who were there stay, and so do "I\'m" and companies', () => {
  const parts = cleanParts(partsOf(MESSY), ['Riley Stone', 'Kacey Field', 'Moira Lane']);
  const text = parts.map((p) => p.text).join('\n');
  assert.doesNotMatch(text, /name removed/);
  assert.match(text, /Hi Moira[\s\S]*I'm here\. Thanks Casey\. I'm sorry[\s\S]*from Otter River/);
  assert.match(text, /call me at \[contact removed\]\.$/, 'a phone number a recorder got wrong is still one');
  assert.ok(parts.every((p) => !p.closed));
});

test("a motion, a second, a count or an opening that nobody says is taken out of the AI's draft", () => {
  const who = new Map([['Speaker 1', 'Moira Lane'], ['Speaker 2', 'Riley Stone'], ['Speaker 3', 'Kacey Field']]);
  const parts = partsOf(MESSY).map((p) => ({ ...p, text: nameSpeakers(p.text, who) }));
  const text = finishMinutes([
    '# Call to order',
    '- The meeting was called to order by Moira Lane at 6 PM. [P1]',
    '# Pond',
    '! Motion to approve the filters, by Riley Stone, seconded by Kacey Field. Passed, 3 to 0. [P3]',
    '# Trees',
    '! Motion to approve the tree plan for $4,200, by Riley Stone, seconded by Kacey Field, passed 3 to 0. [P4]',
    '- The other bid was $13,650, not $16,350. [P4]',
  ].join('\n'), parts);
  assert.match(text, /^- The meeting was called to order\. \[0:04 to 3:30\] \[check: who opened the meeting, and when\]$/m);
  assert.match(text, /^! The board agreed to approve the filters\. \[[^\]]*\] \[check: how the board decided\. Nobody makes a motion there\]$/m);
  assert.match(text, /^! The board agreed to approve the tree plan for \$4,200\. \[[^\]]*\] \[check: how the board decided\. Nobody makes a motion there\]$/m, 'an amount said in words is still said');
  assert.match(text, /\[check: \$16,350 not heard there\]$/m);
  assert.match(text, /\n\n# Adjournment\n! Motion to adjourn, by Riley Stone, seconded by Kacey Field\. \[[^\]]*\] \[check: the motion and the vote\]$/, 'and the motion the AI missed is there');
});

test('a motion keeps only the names and the count the recording backs up', () => {
  const parts = partsOf('[0:03] Riley: Do I have a motion on the paint?\n[0:09] Casey: I move that we approve it.\n[0:14] Morgan: Second.\n[0:20] Riley: All in favor? That\'s three. It passes.\n[4:00] Casey: I move to wait on the fence.\n[4:05] Riley: No second? Then it fails.');
  const line = (text: string) => finishMinutes(text, parts).split('\n')[0];
  assert.equal(line('! Motion to approve the paint, by Casey, seconded by Morgan. Passed, 3 to 0. [P1]'), '! Motion to approve the paint, by Casey, seconded by Morgan. Passed, 3 to 0. [0:03 to 4:00] [check: the motion and the vote]');
  assert.equal(line('! Motion to approve the paint, by Riley, seconded by Morgan. Passed, 5 to 0. [P1]'), "! Motion to approve the paint, seconded by Morgan. Passed. [0:03 to 4:00] [check: the motion and the vote. The recording doesn't back up who moved it or the count. Casey may have moved it]");
  assert.equal(line('! Motion to wait on the fence, by Casey, seconded by Riley. Failed. [P2]'), "! Motion to wait on the fence, by Casey. Failed. [4:00 to 4:05] [check: the motion and the vote. The recording doesn't back up who seconded it]");
});

test('amounts are heard however people say them', () => {
  const said = (amount: string, text: string) => saysAmount(amount, [{ page: 1, text }]);
  for (const words of ['It is forty-two hundred.', 'four thousand two hundred', 'four thousand, two hundred', 'the 4200 one', '4,200 even']) assert.ok(said('$4,200', words), words);
  assert.ok(said('$2,861', 'the garages have two thousand eight sixty one'));
  assert.ok(said('$2,861', 'twenty eight sixty one'));
  assert.ok(said('$6,127', 'sixty one twenty seven'));
  assert.ok(said('$24,000', 'twenty four thousand'));
  assert.ok(said('$318', 'three hundred and eighteen'));
  assert.ok(!said('$4,200', 'one hundred forty two hundred'));
  assert.ok(!said('$4,200', 'forty two'));
  assert.ok(!said('$4,200.50', 'forty two hundred'));
  assert.ok(!said('$4,200', 'four thousand two hundred one'), 'a dollar more');
});

/** What is left of a decision, and what the note says the recording doesn't back up. */
const heard = (words: string, said: string) => {
  const { words: left, note } = heardMotion(words, partsOf(said));
  return [left, /back up (.*)$/.exec(note)?.[1] || (/Nobody makes/.test(note) ? 'no motion' : '')];
};

test('a motion nobody made keeps how it came out', () => {
  const talk = '[0:03] Riley: Do we want the tree plan?\n[0:09] Casey: No, let\'s not.';
  assert.deepEqual(heard('Motion to approve the tree plan. Failed.', talk), ['The board did not agree to approve the tree plan.', 'no motion']);
  assert.deepEqual(heard('Motion to approve the tree plan, by Casey. The motion was rejected, 1 to 2.', talk), ['The board did not agree to approve the tree plan.', 'no motion']);
  assert.deepEqual(heard('Motion that the board wait for spring. Tabled.', talk), ['The board put off deciding whether the board wait for spring.', 'no motion']);
  assert.deepEqual(heard('Motion to replace the failed pump, by Casey, seconded by Riley. Passed.', talk), ['The board agreed to replace the failed pump.', 'no motion'], 'what it is about is not how it came out');
  assert.deepEqual(heard('Casey moved to approve the bid, seconded by Riley. Passed.', talk), ['The board agreed to approve the bid.', 'no motion']);
});

test('asking for a motion or a vote is not making one', () => {
  const ask = '[0:03] Riley: Do I have a motion to approve the paint?\n';
  const paint = 'Motion to approve the paint, by Morgan. Passed.';
  assert.deepEqual(heard(paint, `${ask}[0:09] Morgan: No, not yet.`), ['The board agreed to approve the paint.', 'no motion']);
  assert.deepEqual(heard(paint, `${ask}[0:09] Morgan: So moved.`), [paint, '']);
  assert.deepEqual(heard(paint, '[0:03] Riley: We have a motion on the table.\n[0:09] Morgan: Good.'), ['Motion to approve the paint. Passed.', 'who moved it']);
  assert.deepEqual(heard(paint, '[0:03] Riley: So Morgan moved to approve it.\n[0:09] Casey: Good.'), [paint, ''], 'said by someone else');
  assert.deepEqual(heard(paint, '[0:03] Riley: Morgan moved to the lake.\n[0:09] Casey: Good.')[1], 'no motion');

  const all = 'Motion to approve the paint, by Casey. Passed unanimously.';
  const move = '[0:03] Casey: I move to approve the paint.\n';
  assert.deepEqual(heard(all, `${move}[0:08] Riley: All in favor?\n[0:09] Morgan: No.`), ['Motion to approve the paint, by Casey. Passed.', 'the count. Morgan may have voted no or abstained']);
  assert.deepEqual(heard(all, `${move}[0:08] Riley: It's unanimous.`), [all, '']);
  assert.deepEqual(heard('Motion to approve the paint, by Casey. Passed, 9 to 0.', `${move}[0:08] Riley: It passed unanimously.`), ['Motion to approve the paint, by Casey. Passed.', 'the count'], 'everyone is not a number');
});

test('a mover and a second are the people the recording shows', () => {
  const line = 'Motion to approve the paint, by Riley Stone, seconded by Morgan. Passed.';
  assert.deepEqual(heard(line, '[0:03] Casey Stone: I move to approve the paint.\n[0:08] Morgan: Second.'), ['Motion to approve the paint, seconded by Morgan. Passed.', 'who moved it. Casey Stone may have moved it'], 'a shared last name');
  assert.deepEqual(heard(line, '[0:03] Speaker 1: I move to approve the paint.\n[0:08] Speaker 4: Second.'), ['Motion to approve the paint. Passed.', "who moved it or who seconded it. The transcript doesn't name the voice that moved it. The transcript doesn't name the voice that seconded it"], 'voices nobody named');
  assert.deepEqual(heard(line, '[0:03] Riley: I move to approve the paint.\n[0:08] Morgan: Second.'), [line, ''], 'a short form');
  assert.deepEqual(heard('Motion to approve the paint, by Riley. Passed.', '[0:03] Riley Stone: I move to approve the paint.\n[0:08] Riley Brooks: Fine.'), ['Motion to approve the paint. Passed.', 'who moved it. Riley Stone may have moved it'], 'a short form of two people');
  const bid = 'Motion to approve the proposal by Example Tree Care, by Casey, seconded by Morgan. Passed.';
  assert.deepEqual(heard(bid, '[0:03] Casey: I move to approve the bid.\n[0:08] Morgan: I second that.'), [bid, ''], 'a company is not who moved it');
});

test('the note says who the recording shows instead, when it shows one person', () => {
  const line = 'Motion to adjourn, by Morgan, seconded by Riley. Passed.';
  assert.deepEqual(heard(line, '[0:03] Morgan: Thank you, everyone.\n[0:06] Casey: I vote to adjourn.\n[0:09] Riley: I second.'), ['Motion to adjourn, seconded by Riley. Passed.', 'who moved it. Casey may have moved it']);
  assert.deepEqual(heard(line, '[0:03] Morgan: I move to adjourn.\n[0:09] Casey: Second.'), ['Motion to adjourn, by Morgan. Passed.', 'who seconded it. Casey may have seconded it']);
  assert.deepEqual(heard(line, '[0:03] Speaker 1: I move to adjourn.\n[0:09] Riley: I second.')[1], "who moved it. The transcript doesn't name the voice that moved it", 'a voice nobody named');
  const paint = 'Motion to approve the paint, by Morgan, seconded by Riley. Passed.';
  assert.equal(heard(paint, '[0:03] Morgan: I move to approve the paint.\n[0:08] Speaker 1: I second?')[1], 'who seconded it', 'asking for a second is not a second');
  assert.equal(heard(paint, '[0:03] Speaker 1: Motion to approve the paint?\n[0:06] Casey: We have a motion.\n[0:08] Riley: Second.')[1], 'who moved it', 'asking for a motion is not a motion');
  assert.deepEqual(heard('Motion to approve the paint, by Morgan. Passed.', '[0:03] Casey: I move to renew the insurance.\n[1:00] Riley: I move to hire the lifeguards.')[1], 'who moved it', 'two motions on other things');
  assert.deepEqual(heard('Motion to approve the paint, by Morgan. Passed.', '[0:03] Casey: I move to renew the insurance.\n[1:00] Riley: I move to approve the paint.')[1], 'who moved it. Riley may have moved it', 'the motion that is about the same thing');
});

/** Enough talk to fill a part, about nothing in the draft. */
const talk = (who: string, about: string) => `${who}: ${`We went over the ${about} once more and what comes next for it. `.repeat(8).trim()}`;

test('a stretch that no line comes from is marked where it belongs', () => {
  const parts = partsOf([`[0:00] ${talk('Riley', 'pond')}`, `[3:10] ${talk('Casey', 'reports')}`, `[6:20] ${talk('Morgan', 'gate')}`, `[9:30] ${talk('Riley', 'paint')}`, `[12:40] ${talk('Riley', 'picnic')}`, '[15:50] Riley: Thanks. Good night.'].join('\n'));
  assert.equal(parts.length, 6);
  const draft = (...lines: string[]) => finishMinutes(lines.join('\n'), parts);
  assert.equal(
    draft('# Pond', '- The board reviewed the pond. [P1]', '# Paint', '- The board reviewed the paint. [P4][P5]'),
    '# Pond\n- The board reviewed the pond. [0:00 to 3:10]\n[check: whether something is missing. No line comes from 3:10 to 9:30]\n\n# Paint\n- The board reviewed the paint. [9:30 to 15:50]',
    'two parts in a row are one stretch, and a goodbye is none',
  );
  assert.deepEqual(
    draft('# Pond', '- The board reviewed the pond. [P1]', '# Gate', '- The board reviewed the gate. [P3]', '# Picnic', '- The board reviewed the picnic. [P5]', '# Email', '- The board wants one address. [P1]').split('\n').filter((l) => /^# |No line/.test(l)),
    ['# Pond', '# Gate', '[check: whether something is missing. No line comes from 9:30 to 12:40]', '# Picnic', '# Email', '[check: whether something is missing. No line comes from 3:10 to 6:20]'],
    'topics that are out of order',
  );
  assert.match(draft('# Paint', '- The board reviewed the paint. [P2][P3][P4][P5]'), /^# Paint\n\[check: whether something is missing\. No line comes from 0:00 to 3:10\]\n- /);
  assert.doesNotMatch(draft('# Pond', '- The board reviewed the pond. [P1][P2]', '# Executive session', '- Casey spoke about a contract dispute with a vendor. [P3]', '# Paint', '- The board reviewed the paint. [P4][P5]'), /No line comes from/, 'what was left out of a closed session is not missing');
  assert.doesNotMatch(draft('# Pond', '- The board reviewed the pond. [P1][P2][P3]', '# Adjournment', '! Motion to adjourn, by Riley. [P4]'), /No line comes from/, 'talk after the end');
});

test('a slate of officers without a president is marked', () => {
  const parts = partsOf('[0:03] Riley: Casey takes treasurer and Morgan takes secretary.\n[0:20] Casey: Fine with me.');
  const note = 'whether a president was chosen too. The draft names none';
  const draft = (...lines: string[]) => finishMinutes(lines.map((l) => `${l} [P1]`).join('\n'), parts);
  assert.ok(draft('- The board talked about filling the office of the previous president.', '! The board appointed Casey as Treasurer and Morgan as Secretary.').endsWith(`[check: ${note}]`));
  assert.ok(draft('! The board elected Casey Treasurer.', '! The board elected Morgan Vice President.').endsWith(`[check: ${note}]`), 'one line for each office');
  for (const lines of [
    ['! The board appointed Riley as President, Casey as Treasurer and Morgan as Secretary.'],
    ['! The board elected Riley President.', '! The board elected Casey Treasurer and Morgan Secretary.'],
    ['! The board appointed Casey as Treasurer.'],
    ['! The board agreed that the Treasurer and the Secretary will read the contract.'],
  ]) assert.doesNotMatch(draft(...lines), /president was chosen/, lines[0]);
});

test('a task that two people have is marked', () => {
  const parts = partsOf('[0:03] Casey: I can call the paint company about the gate.\n[0:20] Morgan: No, let me.\n[4:00] Riley: Good.\n[20:00] Riley: The pool is next.');
  const draft = (...lines: string[]) => finishMinutes(lines.join('\n'), parts);
  assert.match(draft('> Casey: call the paint company about the gate. [P1]', '> Morgan: Call the paint company about the gate. [P2]'), /^> Morgan: .* \[check: who has this task\. Casey has the same one\]$/m);
  for (const other of ['> Casey: Call the paint company about the gate. [P2]', '> Morgan: Ask the pool company for a new gate key. [P2]', '> Morgan: Call the paint company about the gate. [P3]']) {
    assert.doesNotMatch(draft('> Casey: call the paint company about the gate. [P1]', other), /who has this task/, other);
  }
});

test('the opening keeps only the person and the time the recording backs up', () => {
  const line = 'The meeting was called to order by Morgan at 6 PM. A quorum was present.';
  const opening = (said: string, words = line) => heardOpening(words, partsOf(said));
  assert.equal(opening("[0:03] Riley: Let's get started.\n[0:09] Morgan: Good."), 'The meeting was called to order. A quorum was present.');
  assert.equal(opening("[0:03] Morgan: It's six o'clock, so let's get started.\n[0:09] Riley: Good."), null);
  assert.equal(opening("[0:03] Morgan: Let's get started.\n[0:09] Riley: Good."), 'The meeting was called to order by Morgan. A quorum was present.');
  assert.equal(opening("[0:03] Riley: It's six oh two, so let's start.\n[0:09] Morgan: Good.", 'Morgan called the meeting to order at 6:02 p.m.'), 'The meeting was called to order at 6:02 p.m.');
});

test('a motion to adjourn is added only when someone made one, under a heading that is there', () => {
  const ask = '[0:03] Riley: Do I have a motion to adjourn?\n';
  assert.equal(adjournment(partsOf(`${ask}[0:05] Casey: No, there is more business.`)), null);
  assert.equal(adjournment(partsOf(`${ask}[0:05] Casey: I move to approve the paint first.`)), null);
  assert.equal(adjournment(partsOf('[0:03] Riley: Then we can vote to adjourn after this.\n[0:05] Casey: Okay.')), null);
  const parts = partsOf(`${ask}[0:05] Casey: So moved.\n[0:07] Morgan: Second.`);
  assert.equal(adjournment(parts)?.words, 'Motion to adjourn, by Casey, seconded by Morgan.');
  assert.equal(finishMinutes('# Trees\n- The board looked at bids. [P1]\n# Adjournment\n- The meeting adjourned at 7 PM. [P1]', parts), [
    '# Trees', '- The board looked at bids. [0:03 to 0:07]', '',
    '# Adjournment', '! Motion to adjourn, by Casey, seconded by Morgan. [0:03 to 0:07] [check: the motion and the vote]', '- The meeting adjourned at 7 PM. [0:03 to 0:07]',
  ].join('\n'));
});

test("two directors' first names together stay theirs, unless the words around them speak of an owner", () => {
  const known = ['Dana Reed', 'Morgan Stone'];
  const read = (said: string) => cleanParts(partsOf(said), known)[0];
  const owner = read('[0:03] Speaker 1: Owner Dana Morgan asked about the gate.\n[0:09] Speaker 2: Dana wants a reply.');
  assert.doesNotMatch(owner.text, /Dana|Morgan/);
  assert.ok(!owner.unsure);
  assert.doesNotMatch(read('[0:03] Speaker 1: Dana Morgan at 4 Orchard Lane wrote.\n[0:09] Speaker 2: Dana wants a reply.').text, /Dana/);
  const two = read('[0:03] Speaker 1: Unless Dana Morgan had brought it up.\n[0:09] Speaker 2: Thanks, Dana.');
  assert.match(two.text, /Unless \[name removed\] had[\s\S]*Thanks, Dana\./);
  assert.ok(two.unsure, 'so a person looks');
});

test('the motion to adjourn is shown once, at the end, with when the meeting ended', async () => {
  const { env, db, meeting } = await desk();
  const text = '# Trees\n- The board looked at bids.\n> Casey: call them.\n\n# Adjournment\n! Motion to adjourn, by Morgan, seconded by Casey. Passed.';
  await addMinutes(db, { meetingId: meeting, details, text, by: 'person' }, staff);
  const html = (await page(env, '/desk/board/minutes/1')).match(/<article[\s\S]*<\/article>/)![0];
  assert.equal(html.match(/Adjournment/g)!.length, 1);
  assert.match(html, /Action items[\s\S]*Adjournment<\/h3><p class="motion">[\s\S]*Motion to adjourn[\s\S]*The meeting ended at 7:12 PM/);
});

/** One part, of a few people talking. */
const said = (text: string) => partsOf(`[0:00] ${`${text}\nDrew: Thanks.`.split('\n').join('\n[0:20] ')}`);
const named = { words: ['collection agency', 'foreclos'], source: 'Sample policy, section 4' };

test('who voted which way is kept only as far as the recording shows it', () => {
  const vote = said(`Morgan: I move to repaint the pavilion.
Casey: Second.
Riley: All in favor? Aye.
Morgan: Aye.
Riley: Opposed?
Casey: I'm opposed.
Riley: Two to one, so it passes.`);
  const motion = 'Motion to repaint the pavilion, by Morgan, seconded by Casey. Passed, 2 to 1.';
  assert.deepEqual(heardMotion(`${motion} Voting no: Casey.`, vote), { words: `${motion} Voting no: Casey.`, note: 'the motion and the vote' });
  assert.deepEqual(heardMotion(`${motion} Voting yes: Riley and Morgan. Voting no: Casey.`, vote).words, `${motion} Voting yes: Riley and Morgan. Voting no: Casey.`);
  // The wrong person, and nobody said.
  assert.deepEqual(heardMotion(`${motion} Voting no: Morgan.`, vote), { words: motion, note: "the motion and the vote. The recording doesn't back up how each one voted. Casey may have voted no or abstained" });
  assert.equal(heardMotion(motion, vote).note, 'the motion and the vote. Casey may have voted no or abstained');
  assert.deepEqual(outcomeOf(`${motion} Voting yes: Riley and Morgan. Voting no: Casey.`), { result: 'Passed', vote: '2 to 1' });
});

test('"No" is a vote only when it answers the question of how someone votes', () => {
  const motion = 'Motion to repaint the pavilion, by Morgan, seconded by Casey. Passed.';
  const note = (after: string) => heardMotion(motion, said(`Morgan: I move to repaint the pavilion.\nCasey: Second.\n${after}`)).note;
  assert.equal(note('Riley: All in favor? Any opposed?\nCasey: No.'), 'the motion and the vote');
  assert.equal(note('Riley: All in favor? Aye. Any questions?\nCasey: No.'), 'the motion and the vote');
  assert.equal(note('Riley: How do you vote, Casey?\nCasey: No.'), 'the motion and the vote. Casey may have voted no or abstained');
  assert.equal(note("Riley: All in favor?\nCasey: I'll abstain."), 'the motion and the vote. Casey may have voted no or abstained');
  // Another motion's vote, right after, isn't this one's.
  assert.equal(note('Riley: All in favor? Aye.\nMorgan: I move to buy new benches.\nRiley: All in favor?\nCasey: No.'), 'the motion and the vote');
});

test('someone stepping aside is heard, and a clash of dates or a question is not', () => {
  const who = (text: string) => asidesIn(said(text)).found.map((a) => `${a.who} ${a.kind}`);
  assert.deepEqual(who("Casey: I have a conflict of interest here. I'll step out."), ['Casey conflict']);
  assert.deepEqual(who("Casey: I'm going to recuse myself, I can't vote on it."), ['Casey conflict']);
  assert.deepEqual(who("Casey: I'll sit this one out."), ['Casey sits out']);
  assert.deepEqual(who('Casey: I need to leave the meeting for a while.'), ['Casey leaves']);
  for (const no of ['Casey: I have a conflict on the 14th.', "Casey: I don't have a conflict of interest.", 'Casey: Do I need to recuse myself?', "Casey: I don't think I need to recuse myself.", 'Casey: If I have a conflict of interest, I will say so.', 'Casey: The last step out front is loose.']) assert.deepEqual(who(no), [], no);
});

test("someone stepping aside that the AI left out is added, and one that nobody says is marked", () => {
  const parts = partsOf(`[0:05] Riley: First is the pavilion.
[0:20] Casey: I have a conflict of interest here. A relative works for one of the painters.
[0:40] Morgan: I move to approve the Brushwork Painting bid.
[0:50] Riley: Second. All in favor? Aye.
[0:55] Morgan: Aye.
[4:10] Riley: Next is the benches. Nothing new there.`);
  const motion = '# Pavilion\n! Motion to approve the Brushwork Painting bid, by Morgan, seconded by Riley. Passed. [P1]';
  assert.equal(finishMinutes(`${motion}\n# Benches\n- Nothing new. [P2]`, parts), `# Pavilion
! Motion to approve the Brushwork Painting bid, by Morgan, seconded by Riley. Passed. [0:05 to 4:10] [check: the motion and the vote]
- Casey disclosed a possible conflict of interest. [0:05 to 4:10] [check: what it was about, and whether they left the room or voted]

# Benches
- Nothing new. [From 4:10]`);
  const has = finishMinutes(`${motion}\n- Casey disclosed a conflict of interest and did not vote. [P1]\n- Riley recused from the benches. [P2]`, parts);
  assert.equal(has.match(/Casey disclosed/g)?.length, 1);
  assert.match(has, /did not vote\. \[0:05 to 4:10\] \[check: who stepped aside, from what, and when\]/);
  assert.match(has, /Riley recused from the benches\. \[From 4:10\] \[check: who stepped aside\. Nobody says so there\]/);
});

test('minutes say that a closed session was held, and not what was said in it', () => {
  const parts = partsOf('[0:05] Riley: The benches came in.\n[4:00] Riley: We are going into closed session on a contract.\n[4:20] Casey: The vendor wants out.\n[8:00] Riley: We are back in open session.');
  const draft = finishMinutes('# Benches\n- The benches came in. [P1]\n# Closed session\n- The vendor wants out of the contract. [P2]\n- The board may look for another. [P2]\n! The board agreed to end the contract. [P2]', parts);
  assert.match(draft, /# Closed session\n- The board met in closed session\. \[check: its general subject\. 2 lines about what was said there were left out\]\n! The board agreed to end the contract\. .*\[check: whether this belongs in the minutes, since the session was closed\]/);
  assert.doesNotMatch(draft, /wants out/);
  // A line that only says it was held stays, and takes the note.
  assert.match(finishMinutes('# Closed session\n- The board went into closed session on a contract. [P2]\n- The vendor wants out. [P2]', parts), /went into closed session on a contract\. \[4:00 to 8:00\] \[check: that it says no more than the general subject of the closed session\] \[check: its general subject\. A line about what was said there was left out\]$/);

  // Nobody ticked the part, so the AI never read it. Only the time is taken from it.
  const [first, second, third] = parts;
  const unread = finishMinutes('# Benches\n- The benches came in. [P1]', [first, third], { unread: [second] });
  assert.match(unread, /\n\n# Closed session\n- The board met in closed session\. \[4:00 to 8:00\] \[check: that it was held, and its general subject\. Nothing else about it belongs here\]$/);
  for (const no of ["Riley: We don't need a closed session.", 'Riley: Do we go into closed session now?', 'Riley: We go into executive session next month.', 'Riley: There is no executive session tonight.']) assert.equal(closedAt(said(no)), null, no);
});

test('a decision that needs votes by name says so until it has them', () => {
  const sent = 'Motion to send one account to the collection agency. Passed, 2 to 1.';
  assert.equal(needsNames(sent, named), true);
  assert.equal(needsNames('Motion to approve the foreclosure. Passed.', named), true);
  assert.equal(needsNames(`${sent} Voting no: Casey.`, named), true);
  assert.equal(needsNames(`${sent} Voting yes: Riley and Morgan. Voting no: Casey.`, named), false);
  assert.equal(needsNames('Motion to send it to the collection agency. Failed, 0 to 3. Voting no: Riley, Casey and Morgan.', named), false);
  assert.equal(needsNames('Motion to buy benches. Passed.', named), false);
  assert.equal(needsNames(sent, undefined), false);
  const attorney = { ...named, words: ['account ... attorney'] };
  assert.equal(needsNames("Motion to send one account to the association's attorney. Passed.", attorney), true);
  assert.equal(needsNames('Motion to send the contract to the attorney. Passed.', attorney), false);
  assert.equal(needsNames('Motion to close the savings account. Passed. The attorney was told.', attorney), false);
  assert.match(finishMinutes(`# Accounts\n! ${sent} [P1]`, said('Riley: I move to send one account to the collection agency.\nMorgan: Second.\nRiley: Two to one, it passes.'), { named }), /\[check: how each director voted, by name \(Sample policy, section 4\)\]$/);
  assert.deepEqual(asideProblems(minutesTopics(`# Accounts\n! ${sent}\n# Executive session\nThe vendor wants out.`), named), { votes: [sent], closed: true });
  assert.deepEqual(asideProblems(minutesTopics('# Executive session\n- The board met in executive session on a contract.\n# Benches\n- They came in.'), named), { votes: [], closed: false });
});

test('a line about a closed session stays only when it says no more than that it was held', () => {
  const kept = [
    'The board met in executive session on a contract.',
    'The board went into closed session at 7:10 PM to discuss a legal matter and returned to open session at 7:40 PM.',
    'An executive session was held with the association’s attorney regarding a contract.',
    'The Board adjourned to Executive Session. The meeting reconvened at 8:05 p.m. No action was taken.',
  ];
  const dropped = [
    'During executive session, Casey said the vendor would accept $5,000.',
    'The board met in executive session and the vendor wants out.',
    'The board met in executive session to discuss the $5,000 offer.',
    'The board met in closed session on a contract that Casey wants to end.',
    'The board met in closed session to discuss Casey Example.',
    'The board met in closed session on a contract. The painter offered a refund.',
  ];
  const problem = (line: string) => asideProblems(minutesTopics(`# Executive session\n- ${line}`), undefined).closed;
  for (const line of kept) assert.equal(problem(line), false, line);
  for (const line of dropped) assert.equal(problem(line), true, line);
  // The place and the note on a line of a draft don't count.
  assert.equal(problem('The board met in closed session. [4:00 to 8:00] [check: that it was held, and its general subject]'), false);
  const parts = partsOf('[0:05] Riley: The benches came in.\n[4:00] Riley: We are going into closed session on a contract.\n[4:20] Casey: The vendor would take $5,000.');
  const draft = finishMinutes(`# Executive session\n- ${dropped[0]} [P2]`, parts);
  assert.doesNotMatch(draft, /5,000|Casey/);
  assert.match(draft, /# Executive session\n- The board met in closed session\. \[check: its general subject\. A line about what was said there was left out\]/);
});

test('what someone says about a conflict inside a closed session stays out of the draft', () => {
  const talk = `[0:05] Riley: The benches came in.
[4:00] Riley: We are going into closed session on a contract.
[4:20] Casey: I have a conflict of interest here, so I'll step out.
[8:00] Riley: We are back in open session.
[8:20] Morgan: I have a conflict of interest on the paint bid.`;
  const parts = partsOf(talk);
  assert.deepEqual(asidesIn(parts).found.map((a) => a.who), ['Morgan']);
  const text = '# Benches\n- The benches came in. [P1]\n# Closed session\n- Casey disclosed a conflict of interest and left the room. [P2]\n# Paint\n- The board looked at a paint bid. [P3]';
  const draft = finishMinutes(text, parts);
  assert.doesNotMatch(draft, /Casey/);
  assert.match(draft, /- Morgan disclosed a possible conflict of interest\. \[8:00 to 8:20\]/);
  // It runs on when the part where it starts is unticked, and until someone says it's over.
  const [first, second, third] = parts;
  assert.deepEqual(asidesIn([first, second], [third]), { found: [], lost: false });
  const unread = partsOf('[0:05] Riley: The benches came in.\n[4:00] Riley: We are going into closed session.\n[8:00] Casey: I have a conflict of interest here.\n[12:00] Riley: We are out of executive session.\n[12:20] Drew: I need to leave the meeting for a while.');
  assert.deepEqual(asidesIn(unread.filter((p) => p !== unread[1]), [unread[1]]).found.map((a) => a.who), ['Drew']);
  // Saying that one comes later doesn't start it, and one that's only talked about never does.
  for (const later of ["Riley: We'll go into executive session at the end.", 'Riley: After that we go into closed session.', "Riley: We don't need a closed session."]) {
    assert.deepEqual(asidesIn(said(`${later}\nCasey: I have a conflict of interest here.`)).found.map((a) => a.who), ['Casey'], later);
  }
  // Whoever checks it is told to listen, without a name.
  const missed = finishMinutes('# Benches\n- The benches came in. [P1]', parts.slice(0, 2));
  assert.doesNotMatch(missed, /Casey/);
  assert.match(missed, /# Closed session\n- The board met in closed session\. .*\[check: whether anyone stepped aside once the open part started again\]/);
});

test('sitting out a decision is not leaving the meeting', () => {
  const line = (text: string) => finishMinutes('# Paint\n- The board looked at bids. [P1]', said(text)).split('\n').find((l) => /Casey|Someone|director/.test(l));
  assert.match(line("Casey: I'll sit this one out.")!, /^- Casey stepped aside from a decision\. .*\[check: which one, and whether they left the room or voted\]$/);
  assert.match(line("Casey: I'm going to step aside on this.")!, /stepped aside from a decision/);
  assert.match(line("Casey: I'll step out for a minute.")!, /^- Casey left for part of the meeting\. .*\[check: why, and whether they came back\]$/);
  // Both, in either order.
  assert.match(line("Casey: I'll step out. And I'll sit this one out.")!, /stepped aside from a decision/);
  assert.match(line("Casey: I'll sit this one out, so I'll step out.")!, /stepped aside from a decision/);
});

test('a decision that needs votes by name has them all, or had no yes votes', () => {
  const needs = (after: string) => needsNames(`Motion to send one account to the collection agency. ${after}`, named);
  assert.equal(needs('Failed, 1 to 2. Voting no: Riley and Casey.'), true);
  assert.equal(needsNames('Motion to send an account with a failed payment plan to the collection agency. Passed, 2 to 1. Voting no: Casey.', named), true);
  assert.equal(needs('Failed. Voting no: Riley and Casey.'), true, 'nothing says that nobody voted yes');
  assert.equal(needs('Passed, 2 to 1. Voting yes: Riley and Morgan.'), true, 'the no vote has no name');
  assert.equal(needs('Passed, 3 to 0. Voting yes: Riley.'), true, 'two yes votes have no name');
  assert.equal(needs('Failed, 0 to 2. Voting no: Riley and Casey.'), false);
  assert.equal(needs('Failed unanimously. Voting no: Riley, Casey and Morgan.'), false);
  assert.equal(needs('Failed, 1 to 2. Voting yes: Morgan. Voting no: Riley and Casey.'), false);
  assert.equal(needs('Passed. Voting yes: Riley, Casey and Morgan.'), false);
});

test('a vote someone states in full counts whether or not anyone asked for it', () => {
  const motion = 'Motion to repaint the pavilion, by Morgan, seconded by Casey. Passed, 2 to 1.';
  const heard = (after: string, words = motion) => heardMotion(words, said(`Morgan: I move to repaint the pavilion.\nCasey: Second.\n${after}`));
  assert.equal(heard('Casey: I vote no.').note, "the motion and the vote. The recording doesn't back up the count. Casey may have voted no or abstained");
  assert.equal(heard('Riley: I abstain.', 'Motion to repaint the pavilion, by Morgan. Passed.').note, 'the motion and the vote. Riley may have voted no or abstained');
  assert.equal(heard('Riley: I vote yes.\nMorgan: I vote yes.\nCasey: I vote no.', `${motion} Voting no: Casey.`).words, `${motion} Voting no: Casey.`);
  assert.equal(heard('Riley: Any opposed?\nCasey: Nay.').note, "the motion and the vote. The recording doesn't back up the count. Casey may have voted no or abstained");
  assert.match(heard("Riley: Let's vote. Casey?\nCasey: No.").note, /Casey may have voted no or abstained/);
  // What someone thinks, or a bare answer to something else, still isn't a vote.
  for (const no of ["Casey: I'm opposed.", 'Riley: Any questions?\nCasey: No.', 'Riley: Any opposed?\nCasey: No.', 'Riley: Is the city against it?\nCasey: Nay.', "Casey: I'll abstain if you want.", "Riley: Let's vote on that next month.\nCasey: No.", 'Casey: Should I abstain?']) {
    assert.doesNotMatch(heard(no).note, /may have voted/, no);
  }
});

test('a count is not backed up by a roll call when someone who voted has no name', () => {
  const motion = 'Motion to repaint the pavilion, by Morgan. Passed, 1 to 0.';
  const heard = (after: string, words = motion) => heardMotion(words, said(`Morgan: I move to repaint the pavilion.\nRiley: All in favor? Aye.\n${after}`));
  assert.equal(heard('Speaker 2: Aye.\nSpeaker 3: I vote no.').words, 'Motion to repaint the pavilion, by Morgan. Passed.');
  assert.equal(heard('Speaker 2: Aye.\nSpeaker 3: I vote no.').note, "the motion and the vote. The recording doesn't back up the count. Someone may have voted no or abstained");
  assert.equal(heard('Speaker 2: Aye.\nRiley: Two to nothing.', motion.replace('1 to 0', '2 to 0')).words, motion.replace('1 to 0', '2 to 0'), 'someone says it');
  assert.equal(heard('Morgan: Aye.', motion.replace('1 to 0', '2 to 0')).words, motion.replace('1 to 0', '2 to 0'));
  assert.equal(heard('Morgan: Aye.\nMorgan: I vote no.', motion.replace('1 to 0', '2 to 1')).words, 'Motion to repaint the pavilion, by Morgan. Passed.', 'one person, two ways');
});

test('a vote on a motion made in an earlier part is not lost to the next motion', () => {
  const motion = 'Motion to repaint the pavilion, by Morgan. Passed, 2 to 1.';
  const vote = 'Riley: All in favor? Aye.\nMorgan: Aye.\nCasey: I vote no.';
  const next = 'Morgan: I move to approve new benches.\nRiley: All in favor? Aye.\nCasey: Aye.\nMorgan: Nay.';
  const heard = heardMotion(`${motion} Voting no: Casey.`, said(`${vote}\n${next}`));
  assert.equal(heard.words, `${motion} Voting no: Casey.`);
  assert.doesNotMatch(heard.note, /Morgan/);
  // The next motion's votes are its own.
  assert.equal(heardMotion(`${motion} Voting no: Morgan.`, said(`${vote}\n${next}`)).words, motion);
  // The vote before it belongs to another motion when this one is made after.
  const benches = 'Motion to approve new benches, by Morgan. Passed, 2 to 1.';
  assert.equal(heardMotion(`${benches} Voting no: Morgan.`, said(`${vote}\n${next}`)).words, `${benches} Voting no: Morgan.`);
  // "So moved" says nothing of what it's about, so the question before it does.
  const so = said(`${vote}\nRiley: Do I have a motion to approve the benches?\nMorgan: So moved.\nRiley: All in favor? Aye.\nCasey: Aye.\nMorgan: Nay.`);
  assert.equal(heardMotion(`${benches} Voting no: Morgan.`, so).words, `${benches} Voting no: Morgan.`);
});

test('the page reminds whoever checks minutes, until the board approves them', async () => {
  const { env, db, meeting } = await desk();
  const id = await addMinutes(db, { meetingId: meeting, details, text: '# Accounts\n! Motion to send one account to the collection agency. Passed, 3 to 0.\n# Closed session\n- The vendor wants out.', by: 'person' }, staff);
  const at = `/desk/board/minutes/${id}`;
  let html = await page(env, at);
  assert.match(html, /One decision needs each director's vote by name<\/strong> \(Maple Commons collection policy, section 4\)/);
  assert.match(html, /The closed session may say too much/);
  const fixed = '# Accounts\n! Motion to send one account to the collection agency. Passed, 3 to 0. Voting yes: Riley, Casey and Morgan.\n# Closed session\n- The board met in closed session on a contract.';
  assert.equal((await post(env, at, { 'form-action': 'save', ...(await editing(env, id, fixed)) })).status, 303);
  html = await page(env, at);
  assert.doesNotMatch(html, /vote by name|may say too much/);
});

test('an unticked closed session reaches the draft as one line, and never the AI', async () => {
  const { env, calls, add, db } = await desk('# Trees\n- The board looked at the pruning dates. [P1]');
  const paste = '[0:05] Riley: The pruning dates are set for the winter.\n[4:00] Riley: We are going into executive session.\n[4:20] Casey: Our attorney called about the pump contract.\n[8:00] Riley: We are back. Anything else?';
  const html = await (await post(env, add, { ...look, paste })).text();
  const sent = choices(html);
  assert.equal(sent['use-1'], undefined);
  assert.equal((await post(env, add, sent)).status, 303);
  const [made] = await listMinutes(db);
  assert.match(made.text, /# Closed session\n- The board met in closed session\. \[4:00 to 8:00\]/);
  assert.doesNotMatch(calls[0].messages[1].content, /attorney called|going into executive/);
  assert.match(calls[0].messages[1].content, /Decisions that need every director's vote by name: collection agency, account \.\.\. attorney, foreclos/);
});

test('minutes read back as topics, decisions and tasks', () => {
  const [open, , trees] = minutesTopics(SAMPLE_MINUTES);
  assert.equal(open.title, 'Call to order');
  assert.deepEqual(trees.lines.map((l) => l.kind), ['point', 'motion', 'action']);
  assert.equal(trees.lines[2].who, 'Casey');
  const links = followUps(SAMPLE_MINUTES);
  assert.equal(links.length, 6);
  assert.ok(links.every((l) => !/\[/.test(l.text)), 'no places or notes');
  assert.equal(withoutPlaces('It passed [3:15 to 6:18], 3 to 0. [From 1:02:03] [Part 2]'), 'It passed, 3 to 0.');
  assert.equal(withoutPlaces('Keep [a note] and [check: this].'), 'Keep [a note] and [check: this].');
});

test('how a motion came out is read from its words', () => {
  assert.deepEqual(outcomeOf('Motion to approve $5,100. Passed, 3 to 0.'), { result: 'Passed', vote: '3 to 0' });
  assert.deepEqual(outcomeOf('Motion to add a fee. Failed, 1-2.'), { result: 'Failed', vote: '1 to 2' });
  assert.deepEqual(outcomeOf('Agreed by consensus to wait 10 to 14 days.'), { result: 'By consensus', vote: '' });
  assert.deepEqual(outcomeOf('Approved unanimously.'), { result: 'Passed', vote: 'Unanimous' });
  assert.deepEqual(outcomeOf('Motion to send the draft to owners.'), { result: '', vote: '' });
  assert.deepEqual(outcomeOf('Motion to adjourn, by Morgan, seconded by Casey, passed 3-0.'), { result: 'Passed', vote: '3 to 0' });
  assert.deepEqual(outcomeOf('Motion to approve the paint. The motion failed. The vote was 1 to 2.'), { result: 'Failed', vote: '1 to 2' });
  assert.deepEqual(outcomeOf('The board tabled the bid until February.'), { result: 'Tabled', vote: '' });
});

test('what a motion is about is not taken for how it came out', () => {
  const passed = { result: 'Passed', vote: '3 to 0' };
  const blank = { result: '', vote: '' };
  assert.deepEqual(outcomeOf('Motion to approve the contract starting 2027-01-05. Passed, 3 to 0.'), passed);
  assert.deepEqual(outcomeOf('Motion to approve the contract starting 2027-01-05.'), blank);
  assert.deepEqual(outcomeOf('Motion to approve the previously tabled pump proposal. Passed, 3 to 0.'), passed);
  assert.deepEqual(outcomeOf('Motion to approve the previously tabled pump proposal.'), blank);
  assert.deepEqual(outcomeOf('Motion to reconsider the fee the board approved.'), blank);
  assert.deepEqual(outcomeOf('Motion to raise the fee from 10 to 12. Passed.'), { result: 'Passed', vote: '' });
  assert.deepEqual(outcomeOf('Motion to make decisions by consensus. Failed, 1 to 2.'), { result: 'Failed', vote: '1 to 2' });
  assert.deepEqual(outcomeOf('The board approved pruning 10 to 12 trees, 3 to 0.'), passed);
});

test('a date that was not said is marked, however it is written', () => {
  const parts = partsOf('[0:03] Riley: Work starts 2027-01-05.\n[0:20] Casey: And the walk is February 9th.');
  const note = (line: string) => /\[check: ([^\]]*)\]/.exec(finishMinutes(`- ${line} [P1]`, parts))?.[1] || '';
  assert.equal(note('Work starts 2027-02-05.'), '2027-02-05 not heard there');
  assert.equal(note('Work starts 1/6.'), '1/6 not heard there');
  assert.equal(note('Work starts 1/5/2026.'), '1/5/2026 not heard there');
  for (const same of ['2027-01-05', '1/5/27', '1/5', 'January 5', 'January 5th, 2027']) assert.equal(note(`Work starts ${same}.`), '', same);
  assert.equal(note('The walk is 2/9.'), '');
  assert.equal(note('The pipe is 3/4 inch, and the pump runs 24/7.'), '', 'a size is not a date');
});

// ---- From a transcript to approved minutes

test('a transcript becomes a draft, checked by a person, then approved', async () => {
  const { env, db, calls, date, meeting, add } = await desk();
  const picked = await post(env, add, { ...look, paste: SAMPLE_TRANSCRIPT });
  assert.equal(picked.status, 200);
  const html = await picked.text();
  assert.match(html, /0:06 to 3:15/);
  assert.equal(calls.length, 0, 'nothing is sent before a person has seen it');
  assert.equal((await listMinutes(db)).length, 0);

  const fields = choices(html);
  delete fields['use-0'];
  fields['text-1'] = 'Casey: A line someone changed.';
  const made = await post(env, add, fields);
  assert.equal(made.headers.get('location'), '/desk/board/minutes/1');
  assert.doesNotMatch(calls[0].messages[1].content, /Good evening/, 'a part left unticked is never sent');
  assert.match(calls[0].messages[1].content, /\[P1\] 3:15 to 6:18\nCasey: A line someone changed\./);

  let shown = await page(env, '/desk/board/minutes/1');
  assert.match(shown, /An AI wrote this draft, and it can be wrong/);
  assert.match(shown, /<mark><a href="#check-\d">check: the motion and the vote<\/a><\/mark>/);
  assert.doesNotMatch(shown, /Put it in the decision log/, 'nothing moves on from a draft');
  assert.match(await page(env, '/desk'), /href="\/desk\/board\/minutes\/1"/);
  assert.match(await page(env, `/desk/board/meeting/${date}/${meeting}`), /<a class="btn outline" href="\/desk\/board\/minutes\/new\?meeting=[^"]+">Draft them again<\/a>/, 'a draft can be tried again');
  assert.match(shown, /<a class="btn outline" href="\/desk\/board\/minutes\/new\?meeting=[^"]+">Draft them again<\/a>/, 'from its own page, too');
  const second = await addMinutes(db, { meetingId: meeting, details, text: '- Another try.', by: 'ai', model: 'anthropic/claude-sonnet-5.6' }, staff);
  const both = await page(env, `/desk/board/meeting/${date}/${meeting}`);
  assert.match(both, new RegExp(`minutes/${second}">Check draft 2</a> <span class="meta">Drafted by an AI \\(Claude Sonnet 5\\.6\\)[\\s\\S]*minutes/1">Check draft 1</a>`), 'two drafts can be told apart');
  await post(env, `/desk/board/minutes/${second}`, { 'form-action': 'remove' });

  const m = (await getMinutes(db, 1))!;
  const early = await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, m.text)), 'form-action': 'check' });
  assert.equal(early.status, 422);
  assert.match(await early.text(), /lines? still (?:has|have) something to check/);
  assert.equal((await post(env, '/desk/board/minutes/1', { seen: '1', on: now, 'form-action': 'approve' })).status, 409, 'a draft can\'t be approved');

  const right = m.text.replace(CHECK, '');
  assert.equal((await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, right)), ended: '7:12 PM', 'form-action': 'check' })).headers.get('location'), '/desk/board/minutes/1?checked=1');
  shown = await page(env, '/desk/board/minutes/1');
  assert.match(shown, /Checked by manager@example\.org/);
  assert.match(shown, /The meeting ended at 7:12 PM\./);
  assert.doesNotMatch(shown.match(/<article[\s\S]*<\/article>/)![0], /3:15/, 'places in the recording are for the person checking');

  assert.equal((await post(env, '/desk/board/minutes/1', { seen: '2', on: dueDate(date, -1, 'calendar'), 'form-action': 'approve' })).status, 422, 'before the meeting');
  assert.equal((await post(env, '/desk/board/minutes/1', { seen: '2', on: now, 'form-action': 'approve' })).status, 303);
  assert.equal((await getMinutes(db, 1))!.status, 'approved');
  assert.equal((await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, 'Changed')), text: '- Changed', 'form-action': 'save' })).status, 409, 'approved minutes don\'t change');
  await post(env, '/desk/board/minutes/1', { 'form-action': 'remove' });
  assert.ok(await getMinutes(db, 1), 'or go away');
  await post(env, '/desk/board/minutes/1', { 'form-action': 'reopen' });
  const open = (await getMinutes(db, 1))!;
  assert.deepEqual([open.status, open.approved_on], ['checked', null]);
  const after = await page(env, `/desk/board/meeting/${date}/${meeting}`);
  assert.match(after, /Read the minutes/);
  assert.doesNotMatch(after, /Draft them again/, 'checked minutes are not drafted over');
  assert.doesNotMatch(shown, /Draft them again/);
});

// ---- What was said, beside each note

/** When each turn shown for a line starts, with a bar where talk is left out. */
const shown = (kind: 'motion' | 'point' | 'action' | 'text', text: string, transcript: string) =>
  wordsFor({ kind, text }, readTranscript(transcript)!).map((r) => r.map((t) => clock(t.at!)).join(' ')).join(' | ');

test('a line shows what was said there, and a time in its note narrows it down', () => {
  assert.equal(shown('point', 'Last year cost less. [3:15 to 4:02] [check: the amount]', SAMPLE_TRANSCRIPT), '3:15 3:20', 'up to where the next part starts');
  assert.equal(shown('motion', 'Motion to approve. [0:06 to 10:14] [check: the second, at about 4:15]', SAMPLE_TRANSCRIPT), '4:02 4:08 4:15 4:18 4:31', 'a moment');
  assert.equal(shown('motion', 'Motion to approve. [0:06 to 10:14] [check: the vote, from about 1:05 to 1:20]', SAMPLE_TRANSCRIPT), '1:05 1:11 1:14', 'a stretch');
  assert.equal(shown('text', '[check: whether something is missing. No line comes from 8:30 on]', SAMPLE_TRANSCRIPT), '8:30 8:52 9:01 10:14 10:26 10:29 10:31');
  assert.equal(shown('point', 'It started late. [0:06 to 0:52] [check: 6:04 PM not heard there]', SAMPLE_TRANSCRIPT), '0:06 0:31', 'a time of day is not a place');
  assert.equal(shown('motion', 'Motion to adjourn. [10:14 to 10:31] [check: the vote]', SAMPLE_TRANSCRIPT), '10:14 10:26 10:29 10:31', 'the last part has the last thing said');
  assert.equal(shown('point', 'The trees. [2:50 to 3:10] [check: the amount]', SAMPLE_TRANSCRIPT), '2:31', 'someone was still talking');
  assert.equal(shown('point', 'The trees. [Part 2] [check: the amount]', SAMPLE_TRANSCRIPT), '', 'notes without times have nowhere to look');
  assert.equal(turnAt('3:16 to 6:18', readTranscript(SAMPLE_TRANSCRIPT)!), 200);
  assert.equal(turnAt('From 10:14', readTranscript(SAMPLE_TRANSCRIPT)!), 614);
  assert.equal(turnAt('Part 2', readTranscript(SAMPLE_TRANSCRIPT)!), null);
});

test('a long stretch shows the talk that settles the line', () => {
  const long = [
    ...Array.from({ length: 12 }, (_, i) => `[${i}:00] ${i % 2 ? 'Casey' : 'Riley'}: The weather was nice on day ${i}.`),
    '[12:00] Riley: Are we ready on the fence paint?', '[12:10] Casey: The bid was forty two hundred.', '[12:20] Riley: Everyone okay with that?', '[12:25] Morgan: I\'m good.',
    ...Array.from({ length: 12 }, (_, i) => `[${i + 13}:00] ${i % 2 ? 'Casey' : 'Riley'}: The weather was nice on night ${i}.`),
  ].join('\n');
  assert.equal(shown('motion', 'The board agreed to paint the fence. [0:00 to 30:00] [check: how the board decided]', long), '11:00 12:00 12:10 12:20 12:25 13:00 14:00', 'the vote, with a little before and after');
  assert.equal(shown('point', 'One bid came in, for $4,200. [0:00 to 30:00] [check: the bid]', long), '12:00 12:10 12:20 12:25', 'an amount, however it was said');
  assert.equal(shown('text', '[check: whether something is missing. No line comes from 0:00 to 30:00]', long), '0:00 1:00 2:00 3:00 4:00 5:00 6:00 7:00', 'with nothing to go by, the start of it');
});

test('a draft keeps the words the AI read with the meeting, and shows them beside each note', async () => {
  const { env, db, calls, date, meeting, add } = await desk();
  const paste = '[0:03] Speaker 1: Trees first. Dana Reed at 12 Orchard Lane asked.\n[0:40] Speaker 1: The oaks look healthy.\n[4:10] Speaker 2: Our attorney called about the lien.\n[8:00] Speaker 2: I move that we approve the tree proposal.\n[8:09] Speaker 1: Second.\n[8:12] Speaker 1: All in favor? Three to nothing.';
  const html = await (await post(env, add, { ...look, paste })).text();
  assert.match(html, /also filed with the meeting, so that whoever checks the minutes can read what was said/);
  const fields: Record<string, string> = { ...choices(html), 'use-1': '1', 'who-0': 'Riley', 'who-1': 'Casey' };
  assert.match(fields['text-0'], /^\[0:03\] Speaker 1: Trees first\. \[name removed\] at \[address removed\] asked\./, 'each line keeps its time');
  await post(env, add, fields);
  assert.doesNotMatch(calls[0].messages[1].content, /\[\d+:\d\d\]/, 'the AI gets the times of the parts only');
  assert.match(calls[0].messages[1].content, /\[P3\] 8:00 to 8:09\nCasey: I move/);

  const [filed, ...more] = await filedFor(db, 'date', meeting);
  assert.equal(more.length, 0);
  const { text } = (await getFiled(db, filed.id))!;
  assert.match(text, /^\[0:03\] Riley: Trees first\. \[name removed\]/, 'with the names the voices were given');
  assert.match(text, /\n\[8:00\] Casey: I move that we approve the tree proposal\./);
  assert.doesNotMatch(text, /attorney|Dana|Orchard/, 'a part that may be private is not passed on, even when the AI read it');

  const m = (await getMinutes(db, 1))!;
  assert.equal(m.filed_id, filed.id);
  await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, '# Trees\n! Motion to approve the tree proposal, by Casey. [8:00 to 8:12] [check: the vote, at about 8:09]\n- Nothing to check here. [0:03 to 4:10]\n> Riley: call them. [8:00 to 8:12] [check: who has this task]')), 'form-action': 'save' });
  const draft = await page(env, '/desk/board/minutes/1');
  assert.equal(draft.match(/<div class="said">/g)?.length, 2, 'one for each line with a note');
  assert.equal((await page(env, '/desk/board/minutes/1', viewer)).match(/<details class="said noprint">/g)?.length, 2, 'folded under the line for someone who can only read');
  assert.match(draft, /<strong>What was said, 8:00 to 8:09<\/strong>[\s\S]*<strong>Riley:<\/strong> Second\. All in favor\? Three to nothing\./);
  assert.match(draft, new RegExp(`<a class="at" href="/desk/board/filed/${filed.id}#t-480">8:00 to 8:12</a>`));
  assert.match(await page(env, `/desk/board/filed/${filed.id}`), /<span id="t-480">\[8:00\] Casey: I move/);
  assert.doesNotMatch(await page(env, '/desk/board/minutes/1.html'), /What was said|filed/);

  // Another draft starts from the same words, with nothing to add again and nothing filed twice.
  const again = await page(env, add);
  assert.match(again, new RegExp(`<option value="${filed.id}" selected>`));
  const next = choices(await (await post(env, add, { ...look, from: String(filed.id) })).text());
  assert.equal(next.from, String(filed.id));
  await post(env, add, next);
  assert.equal((await getMinutes(db, 2))!.filed_id, filed.id);
  assert.equal((await filedFor(db, 'date', meeting)).length, 1);
  await post(env, add, fields);
  assert.equal((await filedFor(db, 'date', meeting)).length, 1, 'the same words are kept once');

  // Once it's approved, the page says the transcript is still there. When it's gone, so are the words.
  const seen = await editing(env, 1, '# Trees\n! Motion to approve the tree proposal, by Casey. Passed, 3 to 0.');
  await post(env, '/desk/board/minutes/1', { ...seen, 'form-action': 'check' });
  await post(env, '/desk/board/minutes/1', { seen: '3', on: now, 'form-action': 'approve' });
  assert.match(await page(env, '/desk/board/minutes/1'), /The transcript is still filed with the meeting[\s\S]*open it to take it off/);
  assert.match(await page(env, `/desk/board/meeting/${date}/${meeting}`), /Board meeting: transcript/);
  await removeFiled(db, filed.id, staff);
  assert.doesNotMatch(await page(env, '/desk/board/minutes/1'), /still filed/);
  assert.match(await page(env, '/desk/board/minutes/2'), /To read what was said here too, <a href="\/desk\/board\/inbox">add the recording's transcript to your inbox/);
});

test('a closed session stays private until someone says it is over, whatever is said in it', async () => {
  const { env, db, calls, meeting, add } = await desk();
  const paste = [
    '[0:03] Riley: Trees first. The oaks look healthy.', '[4:00] Riley: We are going into executive session now.', '[8:00] Casey: Their offer is lower than we hoped.',
    '[12:00] Morgan: Then let us ask for more time.', '[15:30] Riley: Okay, we are back in open session.', '[19:00] Casey: I move to adjourn.', '[19:10] Riley: Second.',
  ].join('\n');
  const html = await (await post(env, add, { ...look, paste })).text();
  assert.equal(html.match(/May be private/g)?.length, 4, 'from where it starts to where it ends');
  assert.match(html, /4 parts sound private, so they start unticked\. Once a closed session starts, every part counts as private until someone says it's over\./);
  // Ticking one lets the AI read it. It still isn't passed on.
  await post(env, add, { ...choices(html), 'use-2': '1' });
  assert.match(calls[0].messages[1].content, /Their offer is lower/);
  const { text } = (await getFiled(db, (await filedFor(db, 'date', meeting))[0].id))!;
  assert.equal(text, '[0:03] Riley: Trees first. The oaks look healthy.\n[19:00] Casey: I move to adjourn.\n[19:10] Riley: Second.');
});

test('a transcript cut down to one line is still one, and a correction to a filed one is kept', async () => {
  const { env, db, calls, meeting, add } = await desk();
  const paste = '[0:03] Riley: Our attorney called about the lien.\n[4:10] Casey: I move we approve the bid for forty two hundred.\n[4:20] Casey: Any second?';
  await post(env, add, choices(await (await post(env, add, { ...look, paste })).text()));
  const [filed] = await filedFor(db, 'date', meeting);
  assert.equal(filed.kind, 'recording');
  const line = '! Motion to approve the bid. [4:10 to 4:10] [check: the amount]';
  await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, line)), 'form-action': 'save' });
  assert.match(await page(env, '/desk/board/minutes/1'), /What was said, 4:10<\/strong>[\s\S]*forty two hundred/);

  const html = await (await post(env, add, { ...look, from: String(filed.id) })).text();
  assert.match(html, /What you change here is changed in the copy filed with the meeting too\./);
  const fields = choices(html);
  await post(env, add, { ...fields, 'text-0': fields['text-0'].replace('forty two hundred', 'forty four hundred') });
  assert.match(calls[1].messages[1].content, /forty four hundred/);
  assert.match(await page(env, '/desk/board/minutes/1'), /What was said, 4:10<\/strong>[\s\S]*forty four hundred/, 'the page shows what the AI read');
  assert.equal((await filedFor(db, 'date', meeting)).length, 1);
});

test('notes filed as a recording keep their lines', () => {
  const notes = '7:05 Call to order.\nAll here.\nThe trees come first.';
  assert.equal(readTranscript(notes, true), null);
  assert.equal(partsOf(notes, true, true)[0].text, notes);
  assert.deepEqual(readTranscript('[4:10] Casey: Move to adjourn.', true), [{ at: 250, speaker: 'Casey', text: 'Move to adjourn.' }]);
  assert.equal(readTranscript('[4:10] Casey: Move to adjourn.'), null);
});

test('an older draft shows the words of the one transcript filed with its meeting', async () => {
  const { env, db, meeting } = await desk();
  const id = await addMinutes(db, { meetingId: meeting, details, text: '! Motion to adjourn. [10:14 to 10:31] [check: who seconded it]', by: 'ai' }, staff);
  assert.doesNotMatch(await page(env, `/desk/board/minutes/${id}`), /What was said/);
  const file = (text: string) => db.prepare("INSERT INTO board_filed (kind, title, text, about_kind, about_id, filed_at, filed_by) VALUES ('recording', 'Meeting', ?, 'date', ?, ?, ?)").bind(text, meeting, `${now}T12:00:00Z`, staff).run();
  await file(SAMPLE_TRANSCRIPT);
  assert.match(await page(env, `/desk/board/minutes/${id}`), /What was said, 10:14 to 10:31[\s\S]*<strong>Morgan:<\/strong> Move to adjourn/);
  assert.match(await page(env, `/desk/board/minutes/${id}`, viewer), /What was said, 10:14/, 'anyone who can read the board room can check');
  await file(SAMPLE_TRANSCRIPT);
  assert.doesNotMatch(await page(env, `/desk/board/minutes/${id}`), /What was said/, 'with two, nothing says which one it came from');
});

test('a phone number is taken out of what was said however a recorder writes it', () => {
  const spoken = (t: string) => cleanTexts([t], { spoken: true })[0].text;
  assert.equal(spoken('Call me at 555 013 4121, or 5550134121.'), 'Call me at [contact removed], or [contact removed].');
  assert.equal(spoken('Call me, 555 013 4121. The numbers are 5550134121, 5550134122.'), 'Call me, [contact removed]. The numbers are [contact removed], [contact removed].');
  assert.equal(spoken("It's 1 555 013 4121, +1 555 013-4121 or (555) 013 4121."), "It's [contact removed], [contact removed] or [contact removed].");
  assert.equal(spoken('The bids were $450 375 1200 and 4,100 200 3000.'), 'The bids were $450 375 1200 and 4,100 200 3000.');
  assert.equal(cleanTexts(['Invoice 5550134121'])[0].text, 'Invoice 5550134121', 'in a report it can be an invoice');
});

test('parts that sound private start unticked', async () => {
  const { env, add } = await desk();
  const html = await (await post(env, add, { ...look, paste: '[0:03] Riley: Trees first.\n[0:40] Riley: Next.\n[4:10] Casey: Now the executive session.\n[8:00] Casey: Back to trees.' })).text();
  const fields = choices(html);
  assert.deepEqual(Object.keys(fields).filter((k) => k.startsWith('use-')), ['use-0', 'use-2']);
  assert.match(html, /One part sounds private/);
});

test('numbered speakers get their names before the AI reads them', async () => {
  const { env, calls, add } = await desk();
  const html = await (await post(env, add, { ...look, paste: SAMPLE_WALK })).text();
  assert.match(html, /Who is speaking\?/);
  await post(env, add, { ...choices(html), 'who-0': 'Riley', 'who-1': '' });
  assert.match(calls[0].messages[1].content, /\nRiley: Okay, we're at the green/);
  assert.match(calls[0].messages[1].content, /\nSpeaker 2: Right\./);
  assert.doesNotMatch(calls[0].messages[1].content, /Alex Kim|16 Maple Court/);
});

test('a start with nothing to read, nobody listed or too much text is turned down, and keeps what was typed', async () => {
  const { env, calls, add } = await desk();
  const none = await post(env, add, { ...look, present: '', time: '6:07 PM' });
  assert.equal(none.status, 422);
  assert.match(await none.text(), /List who was there[\s\S]*Choose a transcript or notes[\s\S]*value="6:07 PM"/);
  const fields = choices(await (await post(env, add, { ...look, paste: SAMPLE_TRANSCRIPT })).text());
  const empty = await post(env, add, Object.fromEntries(Object.entries(fields).filter(([k]) => !k.startsWith('use-'))));
  assert.equal(empty.status, 422);
  assert.match(await empty.text(), /Tick at least one part/);
  const big = await post(env, add, { ...fields, 'text-0': 'word '.repeat(PACKET_MAX / 5 + 10) });
  assert.equal(big.status, 422);
  assert.match(await big.text(), /more than the AI can read at once/);
  assert.equal(calls.length, 0);
});

test('when the AI fails, nothing is saved and the choices stay', async () => {
  const { env, db, add } = await desk(new Error('no answer'));
  const fields = choices(await (await post(env, add, { ...look, paste: SAMPLE_TRANSCRIPT })).text());
  const res = await post(env, add, { ...fields, 'text-1': 'Casey: Words I changed.' });
  assert.equal(res.status, 502);
  assert.match(await res.text(), /didn(?:'|&#39;)t answer this time[\s\S]*Words I changed/);
  assert.equal((await listMinutes(db)).length, 0);
  const off = { ...env, AI: undefined } as Env;
  assert.match(await page(off, add), /The AI isn't turned on for this site, so write the minutes yourself/);
  assert.equal((await post(off, add, fields)).status, 503);
});

test('minutes can be written by hand, starting from the projects and the decision log', async () => {
  const { env, db, date, add } = await desk();
  await addDecision(db, { decided_on: date, text: 'Approved the tree proposal', result: 'Passed', vote: '3 to 0', project_id: 'G-2', source: null }, staff);
  const start = await page(env, `${add}&by=hand`);
  assert.match(start, /! Approved the tree proposal\. Passed, 3 to 0\./);
  const by = `${add}&by=hand`;
  assert.equal((await post(env, by, { present: 'Riley', text: '# Only a heading' })).status, 422);
  assert.equal((await post(env, by, { present: 'Riley', text: '# Trees\n- Discussed.' })).status, 303);
  assert.equal((await getMinutes(db, 1))!.drafted_by, 'person');
  assert.match(await page(env, '/desk/board/minutes'), /Written for manager@example\.org/);
});

test('two people editing at once: the second save is turned down and keeps its words', async () => {
  const { env, add } = await desk();
  await post(env, `${add}&by=hand`, { present: 'Riley', text: '- First.' });
  const mine = await editing(env, 1, '- My version.');
  await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, '- Their version.')), 'form-action': 'save' });
  const late = await post(env, '/desk/board/minutes/1', { ...mine, 'form-action': 'save' });
  assert.equal(late.status, 409);
  const html = await late.text();
  assert.match(html, /Someone else changed these minutes/);
  assert.match(html, /<article[\s\S]*Their version[\s\S]*<textarea[^>]*>\n- My version/);
});

test('a viewer reads minutes and gets no forms', async () => {
  const { env, add } = await desk();
  await post(env, `${add}&by=hand`, { present: 'Riley', text: '! Motion to wait. Passed, 3 to 0.' });
  await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, '! Motion to wait. Passed, 3 to 0.')), 'form-action': 'check' });
  const html = await page(env, '/desk/board/minutes/1', viewer);
  assert.match(html, /Motion to wait/);
  assert.doesNotMatch(html, /form-action|Put it in the decision log/);
  assert.equal((await post(env, '/desk/board/minutes/1', { seen: '2', on: now, 'form-action': 'approve' }, viewer)).status, 403);
});

test('checked minutes fill in the decision log, a project and a new project, and save nothing on their own', async () => {
  const { env, db, date, add } = await desk();
  const text = '# Winter tree pruning\n! Motion to approve the Example Tree Care proposal for $5,100, by Casey. Passed, 3 to 0.\n> Casey: set the dates.\n# Pond fountain pump\n> Manager: ask Pondside Pumps about the warranty.';
  await post(env, `${add}&by=hand`, { present: 'Riley', text });
  assert.doesNotMatch(await page(env, '/desk/board/decisions?minutes=1.0'), /Example Tree Care proposal/, 'not from a draft');
  await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, text)), 'form-action': 'check' });
  assert.match(await page(env, '/desk/board/minutes/1'), /href="\/desk\/board\/decisions\?minutes=1\.0#record"/);

  const log = await page(env, '/desk/board/decisions?minutes=1.0');
  assert.match(log, /Motion to approve the Example Tree Care proposal for \$5,100/);
  assert.ok(log.includes(`value="${date}"`));
  assert.match(log, /value="3 to 0"/);
  assert.match(log, /value="G-2" selected/);
  assert.equal((await listDecisions(db)).length, 0);
  await post(env, '/desk/board/decisions', { decided_on: date, text: 'Motion to approve the Example Tree Care proposal for $5,100, by Casey. Passed, 3 to 0.', result: 'Passed', vote: '3 to 0', project_id: 'G-2' });
  assert.equal((await listDecisions(db)).length, 1);
  assert.match(await page(env, '/desk/board/minutes/1'), /Already in the decision log/);

  assert.match(await page(env, '/desk/board/projects/G-1?minutes=1.2'), /Ask for bids\.\n[^<]*Manager: ask Pondside Pumps about the warranty/);
  assert.equal((await getItem(db, 'project', 'G-1'))!.fields.next, 'Ask for bids.');
  assert.match(await page(env, '/desk/board/projects/new?minutes=1.1'), /value="Set the dates"/);
  assert.equal((await get(env, '/desk/board/projects/new?minutes=1.99')).status, 200, 'a line that is gone fills in nothing');
});

test('a decision counts as logged only when the log has the same words', async () => {
  const { env, db, date, add } = await desk();
  const motion = (amount: string) => `Motion to approve the Example Tree Care proposal for ${amount}, by Casey. Passed, 3 to 0.`;
  const text = `# Trees\n! ${motion('$5,100')}\n! ${motion('$5,200')}`;
  await post(env, `${add}&by=hand`, { present: 'Riley', text });
  await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, text)), 'form-action': 'check' });
  await addDecision(db, { decided_on: date, text: motion('$5,100'), result: 'Passed', vote: '3 to 0', project_id: null, source: null }, staff);
  const shown = await page(env, '/desk/board/minutes/1');
  assert.equal(shown.match(/Already in the decision log/g)!.length, 1);
  assert.doesNotMatch(shown, /minutes=1\.0#record/);
  assert.match(shown, /The log may already have it: "[^"]*\$5,100[^"]*"<\/p><a href="\/desk\/board\/decisions\?minutes=1\.1#record"/);
});

test("approved minutes keep the meeting's name and day when the calendar changes", async () => {
  const { env, db, date, meeting, add } = await desk();
  await post(env, `${add}&by=hand`, { present: 'Riley', text: '- Discussed.' });
  await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, '- Discussed.')), 'form-action': 'check' });
  await post(env, '/desk/board/minutes/1', { seen: '2', on: now, 'form-action': 'approve' });
  const article = async () => (await page(env, '/desk/board/minutes/1')).match(/<article[\s\S]*<\/article>/)![0];
  const before = await article();
  assert.match(before, /Board meeting: minutes/);
  const moved = dueDate(date, -3, 'calendar');
  assert.deepEqual(await updateItem(db, 'date', meeting, { date: moved, title: 'Renamed meeting', category: 'Meeting' }, staff), []);
  assert.equal(await article(), before);
  const file = await get(env, '/desk/board/minutes/1.html');
  assert.match(file.headers.get('content-disposition') || '', new RegExp(`minutes-${date}\\.html`));
  assert.doesNotMatch(await file.text(), /Renamed/);
  assert.doesNotMatch(await page(env, '/desk/board/minutes'), /Renamed/);

  await post(env, '/desk/board/minutes/1', { 'form-action': 'reopen' });
  assert.match(await article(), /Renamed meeting: minutes/, 'open for a correction, they follow the calendar again');
});

test('the download is a plain document without places, notes to staff or scripts', async () => {
  const { env, date, add } = await desk();
  await post(env, `${add}&by=hand`, { present: 'Riley, President', text: '# Trees & <b>shrubs</b>\n- Talked about it. [3:15 to 6:18]\n> Casey: call. [6:18 to 7:00]' });
  const res = await get(env, '/desk/board/minutes/1.html');
  assert.match(res.headers.get('content-disposition') || '', new RegExp(`attachment; filename="minutes-${date}-draft\\.html"`));
  const html = await res.text();
  assert.match(html, /Trees &amp; &lt;b&gt;shrubs&lt;\/b&gt;/);
  assert.match(html, /Not approved yet/);
  assert.doesNotMatch(html, /3:15|<script|<form/);
  assert.equal((await get(env, '/desk/board/minutes/9.html')).status, 404);
});

test('minutes start only from a meeting that is on the calendar', async () => {
  const { env, db } = await desk();
  assert.equal((await get(env, '/desk/board/minutes/new?meeting=D-99')).status, 404);
  const { id } = await addItem(db, 'date', { date: now, title: 'Insurance renewal', category: 'Contract' }, staff);
  assert.equal((await get(env, `/desk/board/minutes/new?meeting=${id}`)).status, 404);
  assert.match(await page(env, '/desk/board/minutes'), /Meetings with no minutes here/);
});

test('minutes waiting for approval come up before the next meeting', async () => {
  const { env, db, add } = await desk();
  await post(env, `${add}&by=hand`, { present: 'Riley', text: '- Discussed.' });
  await post(env, '/desk/board/minutes/1', { ...(await editing(env, 1, '- Discussed.')), 'form-action': 'check' });
  assert.doesNotMatch(await page(env, '/desk'), /href="\/desk\/board\/minutes\/1"/, 'nothing to do until the board meets');
  await addItem(db, 'date', { date: dueDate(now, 10, 'calendar'), title: 'Next board meeting', category: 'Meeting' }, staff);
  assert.match(await page(env, '/desk'), /href="\/desk\/board\/minutes\/1"/);
});
