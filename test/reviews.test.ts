import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DeskUser } from '../src/access.ts';
import { handle, type Env } from '../src/index.ts';
import type { OutgoingEmail } from '../src/signin.ts';
import type { LibraryManifest, Pack } from '../src/types.ts';
import { dueDate, showDate, today } from '../src/clocks.ts';
import type { Answer } from '../src/forms.ts';
import { plainMarks, requestWords, withoutVerdict } from '../src/review-ai.ts';
import { draftLetter, itemsFor, limitsFor, sameHome, searchDecisions, stageOf, type DecisionRow } from '../src/reviews.ts';
import { validatePack } from '../src/validate.ts';
import { librarySql, loadDocument } from '../src/library-text.ts';
import { testDatabase } from './helpers/d1.ts';
import { withoutSwitch } from './helpers/look.ts';

const pack = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const origin = 'http://localhost:8787';
const PRIYA = 'priya.shah@example.org';
const SAM = 'sam.ortiz@example.org';
const OWNER = 'owner@example.org';
const DAY = 86_400_000;
const zone = pack.community.timeZone || 'America/Denver';
const day = (ago = 0) => today(zone, new Date(Date.now() - ago * DAY));

const db = () => testDatabase();
type Db = ReturnType<typeof db>;

/** The same records, opened by two reviewers. */
function setup(extra: Partial<Env> = {}, fail?: () => unknown) {
  const sent: OutgoingEmail[] = [];
  const shared: Env = {
    DB: db(),
    EMAIL: {
      send: async (m) => {
        const error = fail?.();
        if (error) throw error;
        sent.push(m);
        return { messageId: 'm' };
      },
    },
    EMAIL_FROM: 'app@example.org',
    NOTICES: 'requester',
    STAFF_EMAILS: `${PRIYA},${SAM}`,
    ...extra,
  };
  return { db: shared.DB as Db, priya: { ...shared, DEV_STAFF_EMAIL: PRIYA } as Env, sam: { ...shared, DEV_STAFF_EMAIL: SAM } as Env, sent };
}

const viewer: DeskUser = { who: 'service token (read-only)', canAct: false };

type Fields = Record<string, string | string[]>;
async function call(env: Env, path: string, fields?: Fields, o: { p?: Pack; user?: DeskUser } = {}) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields || {})) for (const one of [v].flat()) body.append(k, one);
  const init = fields ? { method: 'POST', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, body } : {};
  const res = await handle(new Request(origin + path, init), env, o.p ?? pack, undefined, o.user);
  return { status: res.status, to: res.headers.get('location') || '', type: res.headers.get('content-type') || '', body: await res.text() };
}

const REQUEST = { kind: 'architectural', title: 'Cedar fence in the back yard', body: 'Five feet tall, cedar.', where: '16 Maple Court', urgency: 'routine', name: 'Pat Moss', email: OWNER };
/** Sends a request, `ago` days before now. Returns the owner's private link. */
async function send(env: Env, fields: Fields = REQUEST, ago = 10): Promise<string> {
  const res = await call(env, '/request', fields);
  assert.equal(res.status, 303, res.body);
  const at = new Date(Date.now() - ago * DAY).toISOString();
  const { id } = (await env.DB!.prepare('SELECT id FROM requests ORDER BY rowid DESC LIMIT 1').first<{ id: string }>())!;
  await env.DB!.prepare('UPDATE requests SET created_at = ? WHERE id = ?').bind(at, id).run();
  await env.DB!.prepare('UPDATE request_events SET at = ? WHERE request_id = ?').bind(at, id).run();
  return res.to.replace('?new=1', '');
}

const HERE = '/desk/reviews/A-0001';
const FENCE: Fields = { action: 'facts', changes: ['Fence or gate'], home_type: 'house' };
const DECISION: Fields = { action: 'decision', seen: '0', outcome: 'approved', about: 'Cedar fence in the back yard', place: '16 Maple Court', decided_on: day(), how: 'at the monthly meeting', vote: '3 to 0' };
const row = (d: Db, id = 'A-0001') => d.prepare('SELECT * FROM review_decisions WHERE request_id = ? AND replaced_at IS NULL').bind(id).first<DecisionRow>();
const count = async (d: Db, sql: string) => (await d.prepare(sql).first<{ n: number }>())!.n;

/** Puts the demo's documents in, for the AI to read. */
function loadLibrary(d: Db): void {
  const demo = new URL('../packs/demo/', import.meta.url);
  const { documents } = JSON.parse(readFileSync(new URL('library.json', demo), 'utf8')) as LibraryManifest;
  d.exec(librarySql(documents.map((x) => loadDocument(x, readFileSync(new URL(x.file, demo), 'utf8'))), 'test'));
}

test('without reviews.json there is no review screen, and the desk keeps its own button', async () => {
  const { priya } = setup();
  await send(priya);
  const p = { ...pack, reviews: undefined };
  for (const path of ['/desk/reviews', HERE, '/desk/reviews/decisions', '/desk/reviews/decisions.csv']) assert.equal((await call(priya, path, undefined, { p })).status, 404, path);
  assert.doesNotMatch((await call(priya, '/desk', undefined, { p })).body, /desk\/reviews/);
  assert.match((await call(priya, '/desk', undefined)).body, /href="\/desk\/reviews"/);
});

test('only the whole desk opens reviews, and a read-only sign-in can change nothing', async () => {
  const { priya, db } = setup({ REQUEST_STAFF_EMAILS: 'manager@example.org' });
  await send(priya);
  const manager = { ...priya, DEV_STAFF_EMAIL: 'manager@example.org' };
  for (const path of ['/desk/reviews', HERE, '/desk/reviews/decisions.csv']) assert.equal((await call(manager, path)).status, 403, path);
  const theirs = await call(manager, '/desk/r/A-0001');
  assert.match(theirs.body, /Application is complete/, 'a requests-only sign-in keeps the button on the request');
  assert.doesNotMatch(theirs.body, /desk\/reviews/);
  assert.equal((await call({ ...priya, DEV_STAFF_EMAIL: undefined }, HERE)).status, 403, 'nobody signed in');

  const look = await call(priya, HERE, undefined, { user: viewer });
  assert.equal(look.status, 200);
  assert.match(look.body, /Read-only view/);
  assert.doesNotMatch(withoutSwitch(look.body), /<form method="post"/);
  assert.doesNotMatch(withoutSwitch((await call(priya, '/desk/reviews/decisions/new', undefined, { user: viewer })).body), /<form method="post"/);
  for (const [path, fields] of [[HERE, FENCE], [HERE, DECISION], ['/desk/reviews/decisions/new', { ...DECISION, outcome: 'denied' }]] as Array<[string, Fields]>) {
    assert.equal((await call(priya, path, fields, { user: viewer })).status, 403, path);
  }
  assert.equal(await count(db, 'SELECT (SELECT COUNT(*) FROM reviews) + (SELECT COUNT(*) FROM review_decisions) AS n'), 0);
});

test('only architectural requests have a review', async () => {
  const { priya } = setup();
  await send(priya, { ...REQUEST, kind: 'maintenance' });
  for (const path of ['/desk/reviews/M-0001', '/desk/reviews/A-0001', '/desk/reviews/nothing', '/desk/reviews/A-0001/letter', '/desk/reviews/decisions/7', '/desk/reviews/decisions/x']) assert.equal((await call(priya, path)).status, 404, path);
  assert.doesNotMatch((await call(priya, '/desk/r/M-0001')).body, /Open the review/);
  assert.match((await call(priya, '/desk/reviews')).body, /Nothing is waiting for a review/);
});

test('a new request is on the list with the earliest day its decision could be due', async () => {
  const { priya } = setup();
  await send(priya);
  const { body } = await call(priya, '/desk/reviews');
  assert.match(body, /href="\/desk\/reviews\/A-0001">A-0001</);
  assert.match(body, /Check that it&#39;s complete/);
  assert.match(body, new RegExp(`If it was complete the day it came in, it's due <span class="due">${showDate(dueDate(day(10), 45, 'calendar'))}`));
});

test('the checks fit the kind of change, and the law\'s limits come with them', async () => {
  const { priya } = setup();
  await send(priya);
  const before = await call(priya, HERE);
  assert.match(before.body, /The kind of change isn't set yet/);
  assert.doesNotMatch(before.body, /name="c-fence-height"/);
  assert.equal((await call(priya, HERE, FENCE)).to, `${HERE}?done=facts#about`);
  const after = await call(priya, HERE);
  assert.match(after.body, /name="c-fence-height"/);
  assert.match(after.body, /name="c-neighbor"/);
  assert.doesNotMatch(after.body, /name="c-roof-layout"/);
  assert.match(after.body, /C\.R\.S\. 38-33\.3-302\(3\)\(b\)/, 'the limits on every decision');
  assert.equal((await call(priya, HERE, { ...FENCE, home_type: 'castle' })).status, 422);

  const solar = itemsFor(pack.reviews!.rules, { changes: ['Solar panels'] }).map((i) => i.id);
  assert.ok(solar.includes('solar-roof'), 'a line for one kind of home stays while the kind is unknown');
  assert.ok(!itemsFor(pack.reviews!.rules, { changes: ['Solar panels'], homeType: 'house' }).some((i) => i.id === 'solar-roof'));
  assert.deepEqual(limitsFor(pack, ['Paint']).map((l) => l.topic), ['any', 'any']);
  assert.equal(limitsFor(pack, ['Solar panels'])[0].topic, 'energy-devices');
});

test('the answers on the form say what the change is and stand beside the checks', async () => {
  const { priya } = setup();
  const sent = await call(priya, '/forms/exterior-change', { 'f-change': ['Fence or gate'], 'f-describe': 'A cedar fence.', 'f-fence-height': 'Four feet, cedar', 'f-fence-shared': 'No', 'f-wait': 'Yes', 'f-permits': 'Yes', place: '16 Maple Court', name: 'Pat Moss', email: OWNER });
  assert.equal(sent.status, 303, sent.body.slice(sent.body.indexOf('class="problems"'), sent.body.indexOf('class="problems"') + 400));
  const { body } = await call(priya, HERE);
  assert.match(body, /<p class="wrote"><strong>How tall is it, and what is it made of\?<\/strong> Four feet, cedar/);
  assert.doesNotMatch(body, /The kind of change isn't set yet/);
});

test('saving one check leaves another reviewer\'s newer answer alone', async () => {
  const { priya, sam, db } = setup();
  await send(priya);
  await call(priya, HERE, FENCE);
  // Both opened the page before either saved.
  const form: Fields = { action: 'checks', list: 'complete', 'was-described': '|', 'was-drawing': '|', 'was-neighbor': '|' };
  assert.equal((await call(sam, HERE, { ...form, 'c-described': 'no', 'n-described': 'No size given' })).status, 303);
  assert.equal((await call(priya, HERE, { ...form, 'c-drawing': 'yes' })).status, 303);
  const { results } = await db.prepare('SELECT item_id, answer, note, actor FROM review_checks ORDER BY item_id').all<Record<string, string>>();
  assert.deepEqual(results.map((r) => ({ ...r })), [
    { item_id: 'described', answer: 'no', note: 'No size given', actor: SAM },
    { item_id: 'drawing', answer: 'yes', note: null, actor: PRIYA },
  ]);
  const noted = await call(priya, HERE, { ...form, 'was-drawing': 'yes|', 'c-drawing': 'yes', 'n-neighbor': 'Ask <them>' });
  assert.equal(noted.status, 422);
  assert.match(noted.body, /Pick an answer for &quot;The neighbor/);
  assert.match(noted.body, /id="n-neighbor"[^>]*value="Ask &lt;them&gt;"/, 'what they typed is still there');
  // A line that doesn't belong to this change is never saved.
  await call(priya, HERE, { action: 'checks', list: 'rules', 'c-old-maple': 'yes', 'was-old-maple': '|' });
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM review_checks WHERE item_id = 'old-maple'"), 0);
});

test('what is missing becomes a message a person sends, and the owner\'s answer brings the request back', async () => {
  const { priya, db, sent } = setup();
  const link = await send(priya);
  sent.length = 0;
  await call(priya, HERE, FENCE);
  await call(priya, HERE, { action: 'checks', list: 'complete', 'c-drawing': 'no', 'n-drawing': 'the gate too', 'was-drawing': '|' });
  const page = await call(priya, HERE);
  assert.match(page.body, /Hello Pat Moss,/);
  assert.match(page.body, /- A drawing or a marked photo that shows where it goes \(the gate too\)/);
  assert.doesNotMatch(page.body, /The application is complete<\/button>/, "it can't be marked complete with a line missing");
  const early = await call(priya, HERE, { action: 'complete', on: day() });
  assert.equal(early.status, 422);
  assert.match(early.body, /One line is marked missing/);
  assert.equal(sent.length, 0, 'nothing goes out by itself');

  assert.equal((await call(priya, HERE, { action: 'ask', text: 'Please send **the drawing**.' })).status, 303);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, OWNER);
  assert.match((await call(priya, link)).body, /Please send <strong>the drawing<\/strong>/);
  assert.equal((await db.prepare('SELECT status FROM requests').first<{ status: string }>())!.status, 'waiting');
  assert.match((await call(priya, '/desk/reviews')).body, /<strong>Waiting for the owner<\/strong>/);
  await db.prepare("INSERT INTO request_events (request_id, at, actor, kind, public, detail) VALUES ('A-0001', '2999-01-01T00:00:00Z', 'requester', 'message', 1, 'Here it is.')").run();
  assert.match((await call(priya, '/desk/reviews')).body, /The owner wrote back/);
});

test('the clock runs from the day the last piece came in', async () => {
  const { priya, db, sent } = setup();
  const link = await send(priya);
  sent.length = 0;
  await db.prepare("UPDATE requests SET status = 'waiting'").run();
  assert.match((await call(priya, HERE)).body, new RegExp(`name="on"[^>]*min="${day(10)}" max="${day()}" value="${day(10)}"`));
  for (const on of [day(11), day(-1), 'soon', '']) assert.equal((await call(priya, HERE, { action: 'complete', on })).status, 422, on);
  assert.equal((await call(priya, HERE, { action: 'complete', on: day(4) })).to, `${HERE}?done=clock#complete`);
  const clock = (await db.prepare('SELECT started_on, due_on FROM clocks').first<{ started_on: string; due_on: string }>())!;
  assert.deepEqual({ ...clock }, { started_on: day(4), due_on: dueDate(day(4), 45, 'calendar') });
  assert.equal((await db.prepare('SELECT status FROM requests').first<{ status: string }>())!.status, 'reviewing');
  assert.match((await call(priya, link)).body, /Application complete as of/);
  assert.match(sent[0].text, /is complete\. The decision is due by/);
  assert.equal((await call(priya, HERE, { action: 'complete', on: day(4) })).status, 422, 'once');
});

test("the clock doesn't start while something is marked missing, even in the same moment", async () => {
  const { priya, sam, db, sent } = setup({ REQUEST_STAFF_EMAILS: 'manager@example.org' });
  const manager = { ...priya, DEV_STAFF_EMAIL: 'manager@example.org' } as Env;
  await send(priya);
  await call(priya, HERE, FENCE);
  const mark = (answer: string, was = '|') => call(sam, HERE, { action: 'checks', list: 'complete', 'c-drawing': answer, 'was-drawing': was });
  /** Priya's page finds nothing missing, and then this happens before the clock is saved. */
  const racing = (who: Env, then: () => Promise<unknown>): Env => {
    let ready = true;
    const batch: Db['batch'] = async (statements) => {
      if (ready) {
        ready = false;
        await then();
        sent.length = 0;
      }
      return db.batch(statements) as never;
    };
    return { ...who, DB: { prepare: (sql: string) => db.prepare(sql), batch } as Env['DB'] };
  };
  const nothingStarted = async () => {
    assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM clocks'), 0);
    assert.equal(await count(db, "SELECT COUNT(*) AS n FROM request_events WHERE kind = 'clock'"), 0);
    assert.equal(await count(db, "SELECT COUNT(*) AS n FROM audit_log WHERE action = 'clock:start'"), 0);
    assert.equal(sent.length, 0);
  };

  let res = await call(racing(priya, () => mark('no')), HERE, { action: 'complete', on: day(3) });
  assert.equal(res.status, 409);
  assert.match(res.body, /someone marked a line missing/);
  await nothingStarted();
  // From the request page, where a requests-only sign-in can't see the checks.
  res = await call(manager, '/desk/r/A-0001', { action: 'start-clock' });
  assert.equal(res.status, 422);
  assert.match(res.body, /A reviewer marked something missing/);
  await nothingStarted();
  await mark('yes', 'no|');
  assert.equal((await call(racing(manager, () => mark('no', 'yes|')), '/desk/r/A-0001', { action: 'start-clock' })).status, 422);
  await nothingStarted();
  await mark('yes', 'no|');
  // Another kind of change asks for other things, so the lines have to be looked at again.
  const solar = { action: 'facts', changes: ['Solar panels'], home_type: 'house' };
  assert.equal((await call(racing(priya, () => call(sam, HERE, solar)), HERE, { action: 'complete', on: day(3) })).status, 409);
  await nothingStarted();
  assert.equal((await call(priya, HERE, { action: 'complete', on: day(3) })).status, 303);
  assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM clocks'), 1);
});

test('views are for the other reviewers and decide nothing', async () => {
  const { priya, sam, db, sent } = setup();
  const link = await send(priya);
  sent.length = 0;
  for (const env of [priya, sam]) assert.equal((await call(env, HERE, { action: 'view', view: 'deny', comment: 'Too <tall>' })).status, 303);
  assert.equal((await call(sam, HERE, { action: 'view', view: 'aside', comment: '' })).status, 303, 'a second one replaces the first');
  assert.equal((await call(sam, HERE, { action: 'view', view: 'maybe', comment: '' })).status, 422);
  const { body } = await call(sam, HERE);
  assert.match(body, /<strong>priya\.shah@example\.org<\/strong>: Don&#39;t approve it/);
  assert.match(body, /Too &lt;tall&gt;/);
  assert.match(body, /I&#39;m stepping aside/);
  assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM review_views'), 2);
  assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM review_decisions'), 0);
  assert.equal((await db.prepare('SELECT status FROM requests').first<{ status: string }>())!.status, 'new');
  assert.doesNotMatch((await call(priya, link)).body, /tall&gt;|priya|stepping aside/, 'the owner\'s page shows none of it');
  assert.equal(sent.length, 0);
});

test('a decision needs what the letter has to say', async () => {
  const { priya, db } = setup();
  await send(priya);
  const bad = async (fields: Fields, problem: RegExp) => {
    const res = await call(priya, HERE, { ...DECISION, ...fields });
    assert.equal(res.status, 422);
    assert.match(res.body, problem);
    assert.match(res.body, /value="3 to 0"/, 'what they typed is still there');
  };
  await bad({ outcome: '' }, /Pick what was decided/);
  await bad({ outcome: 'denied' }, /Give the reasons, with the rule each one comes from/);
  await bad({ outcome: 'part' }, /Say which part isn&#39;t approved/);
  await bad({ outcome: 'conditions' }, /Write the conditions/);
  await bad({ how: '' }, /Say how it was decided/);
  await bad({ decided_on: day(-1) }, /can&#39;t be in the future/);
  await bad({ decided_on: day(11) }, /can&#39;t be before the request came in/);
  await bad({ finish_by: day(3) }, /can&#39;t be before the decision/);
  assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM review_decisions'), 0);
});

test('a recorded decision tells nobody until a person sends the letter, and it goes once', async () => {
  const { priya, sam, db, sent } = setup();
  const link = await send(priya);
  await call(priya, HERE, FENCE);
  await call(priya, HERE, { action: 'complete', on: day(8) });
  sent.length = 0;
  const conditions = '- The gate opens into the yard\n- Cedar only';
  assert.equal((await call(priya, HERE, { ...DECISION, outcome: 'conditions', conditions, finish_by: day(-90) })).to, `${HERE}?done=decision#decision`);
  assert.equal(sent.length, 0);
  assert.doesNotMatch((await call(priya, link)).body, /approved/i);
  assert.equal((await db.prepare('SELECT status FROM requests').first<{ status: string }>())!.status, 'reviewing');
  assert.match((await call(priya, '/desk/reviews')).body, /<strong>Send the letter<\/strong>/);
  assert.equal((await call(sam, HERE, DECISION)).status, 409, 'someone who still saw no decision can\'t record another');

  const page = await call(priya, HERE);
  assert.match(page.body, /\*\*Your request is approved, with the conditions below\.\*\*/);
  assert.match(page.body, /- The gate opens into the yard\n- Cedar only/);
  assert.match(page.body, /Dear Pat Moss,/);
  assert.doesNotMatch(page.body.slice(page.body.indexOf('id="letter-text"')).split('</textarea>')[0], /3 to 0/, 'the vote stays out of the letter');
  assert.deepEqual(JSON.parse((await row(db))!.changes), ['Fence or gate']);

  const unfinished = await call(priya, HERE, { action: 'send', seen: '1', text: 'My words. [fill in: when to start]' });
  assert.equal(unfinished.status, 422);
  assert.match(unfinished.body, /The letter still has \[fill in: when to start\] in it/);
  assert.match(unfinished.body, /My words\. \[fill in: when to start\]<\/textarea>/, 'and keeps what was typed');
  assert.equal((await row(db))!.sent_at, null);
  assert.equal(sent.length, 0);

  assert.equal((await call(sam, HERE, { action: 'send', seen: '1', text: 'Saved **words**', step: 'save' })).status, 303);
  const stale = await call(priya, HERE, { action: 'send', seen: '1', text: 'My own words' });
  assert.equal(stale.status, 409);
  assert.match(stale.body, /Saved \*\*words\*\*/, 'the page shows the newer letter');
  assert.match(stale.body, /My own words/, 'and keeps theirs to copy');
  assert.equal(sent.length, 0);

  assert.equal((await call(priya, HERE, { action: 'send', seen: '2', text: 'Saved **words**' })).to, `${HERE}?done=sent#letter`);
  assert.equal((await call(priya, HERE, { action: 'send', seen: '2', text: 'Saved **words**' })).status, 409, 'a second press sends nothing');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'The decision on your request A-0001');
  assert.match(sent[0].text, /words/);
  assert.match((await call(priya, link)).body, /Saved <strong>words<\/strong>/);
  assert.equal((await db.prepare('SELECT status FROM requests').first<{ status: string }>())!.status, 'decided');
  assert.equal((await db.prepare('SELECT stopped_on FROM clocks').first<{ stopped_on: string }>())!.stopped_on, day());
  assert.equal(await count(db, "SELECT COUNT(*) AS n FROM request_events WHERE kind = 'reply'"), 1);
  const after = await call(priya, HERE);
  assert.match(after.body, /The email went out/);
  assert.doesNotMatch(after.body, /name="action" value="(decision|send|checks|view|facts)"/, 'the record can\'t be changed any more');
  for (const fields of [FENCE, DECISION, { action: 'view', view: 'approve', comment: '' }]) assert.equal((await call(priya, HERE, fields)).status, 409);
  const print = await call(priya, `${HERE}/letter`);
  assert.equal(print.status, 200);
  assert.match(print.body, /Saved <strong>words<\/strong>/);
});

test('the page says so when the letter could not be emailed', async () => {
  const failed = setup({}, () => Object.assign(new Error('no'), { code: 'E_RECIPIENT' }));
  await send(failed.priya);
  await call(failed.priya, HERE, DECISION);
  await call(failed.priya, HERE, { action: 'send', seen: '1', text: 'Approved.' });
  assert.match((await call(failed.priya, HERE)).body, /The email didn't go out/);

  // Another email that went out in the same moment says nothing about the letter.
  await failed.db.prepare("INSERT INTO email_log (at, request_id, kind, ok) SELECT sent_at, request_id, 'update', 1 FROM review_decisions").run();
  await failed.db.prepare("UPDATE email_log SET id = -id WHERE ok = 1").run();
  assert.match((await call(failed.priya, HERE)).body, /The email didn't go out/);

  const none = setup();
  await send(none.priya, { ...REQUEST, email: '', phone: '555-0100' });
  await call(none.priya, HERE, DECISION);
  assert.match((await call(none.priya, HERE)).body, /The owner gave no email address/);
  await call(none.priya, HERE, { action: 'send', seen: '1', text: 'Approved.' });
  assert.match((await call(none.priya, HERE)).body, /It wasn't emailed/);
});

test("a form that comes back to be corrected can't replace a newer decision", async () => {
  const { priya, sam, db, sent } = setup();
  await send(priya);
  await call(priya, HERE, FENCE);
  await call(priya, HERE, DECISION);
  sent.length = 0;
  const seenOn = (body: string) => [...body.matchAll(/name="seen" value="([^"]*)"/g)].map((m) => m[1]);
  // Priya has the approval open. Sam changes it to a denial, and then Priya's forms come back to be corrected.
  assert.equal((await call(sam, HERE, { ...DECISION, seen: '1', outcome: 'denied', reasons: 'Six feet is over the limit.' })).status, 303);
  for (const [bad, good] of [
    [{ action: 'send', seen: '1', text: 'x'.repeat(20_001) }, { action: 'send', text: 'Approved.' }],
    [{ ...DECISION, seen: '1', about: '' }, DECISION],
    [{ action: 'reopen', seen: '1', why: '' }, { action: 'reopen', why: 'A new plan' }],
  ] as Array<[Fields, Fields]>) {
    const back = await call(priya, HERE, bad);
    assert.equal(back.status, 422, String(bad.action));
    assert.deepEqual([...new Set(seenOn(back.body))], ['1'], String(bad.action));
    const again = await call(priya, HERE, { ...good, seen: seenOn(back.body)[0] });
    assert.equal(again.status, 409, String(bad.action));
    assert.match(again.body, /Someone else changed this/);
    assert.deepEqual([...new Set(seenOn(again.body))], ['2'], 'after saying so, the page is about the latest');
  }
  const now = (await row(db))!;
  assert.deepEqual([now.outcome, now.revision, now.sent_at], ['denied', 2, null]);
  assert.equal(sent.length, 0);

  // The same for an earlier decision.
  const old = { ...DECISION, changes: ['Fence or gate'], source: 'Minutes' };
  const at = (await call(priya, '/desk/reviews/decisions/new', old)).to!.replace(/\?.*/, '');
  assert.equal((await call(sam, at, { ...old, seen: '1', about: 'Cedar fence, five feet' })).status, 303);
  const back = await call(priya, at, { ...old, seen: '1', about: '' });
  assert.equal(back.status, 422);
  assert.deepEqual(seenOn(back.body), ['1']);
  assert.equal((await call(priya, at, { ...old, seen: '1' })).status, 409);
});

test('changing a decision before it goes out writes the letter again', async () => {
  const { priya, db } = setup();
  await send(priya);
  await call(priya, HERE, DECISION);
  await call(priya, HERE, { action: 'send', seen: '1', text: 'My own letter: approved.', step: 'save' });
  assert.equal((await call(priya, HERE, { ...DECISION, seen: '2', outcome: 'denied', reasons: 'Front yard fences are not allowed (Declaration 3.3).' })).status, 303);
  const now = (await row(db))!;
  assert.equal(now.letter, null, "the old letter can't go out with the new decision");
  assert.equal(now.outcome, 'denied');
  const { body } = await call(priya, HERE);
  assert.match(body, /\*\*Your request is not approved\.\*\*/);
  assert.match(body, /Front yard fences are not allowed/);
});

test('taking a request up again keeps the old decision on the record', async () => {
  const { priya, db, sent } = setup();
  const link = await send(priya);
  sent.length = 0;
  await call(priya, HERE, DECISION);
  await call(priya, HERE, { action: 'send', seen: '1', text: 'Approved.' });
  sent.length = 0;
  assert.equal((await call(priya, HERE, { action: 'reopen', seen: '2', why: '' })).status, 422);
  assert.equal((await call(priya, HERE, { action: 'reopen', seen: '1', why: 'Late' })).status, 409);
  assert.equal((await call(priya, HERE, { action: 'reopen', seen: '2', why: 'The plan changed' })).status, 303);
  assert.equal(await row(db), null);
  assert.match(sent[0].text, /is now: Being reviewed/);
  assert.match((await call(priya, HERE)).body, /The plan changed/);
  assert.doesNotMatch((await call(priya, link)).body, /The plan changed/, 'the reason is for staff');
  assert.doesNotMatch((await call(priya, '/desk/reviews/decisions')).body, /Cedar fence/, "a replaced decision isn't a past decision to follow");
  assert.equal((await call(priya, HERE, { ...DECISION, seen: '3', outcome: 'denied', reasons: 'Too tall.' })).status, 303);
  assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM review_decisions'), 2);
});

test('approved work stays on the list until someone marks it finished, even after the request closes', async () => {
  const { priya, db } = setup();
  await send(priya);
  await call(priya, HERE, DECISION);
  await call(priya, HERE, { action: 'send', seen: '1', text: 'Approved.' });
  await call(priya, '/desk/r/A-0001', { action: 'status', status: 'closed' });
  assert.match((await call(priya, '/desk/reviews')).body, /Approved, work under way/);
  const closed = await call(priya, HERE);
  assert.match(closed.body, /This request is closed/);
  assert.equal((await call(priya, HERE, { action: 'reopen', seen: '2', why: 'x' })).status, 409);
  assert.equal((await call(priya, HERE, { action: 'finish', seen: '2', day: day(-2) })).status, 422);
  assert.equal((await call(priya, HERE, { action: 'finish', seen: '2', day: day() })).status, 303);
  assert.equal((await call(priya, HERE, { action: 'finish', seen: '2', day: '' })).status, 409, 'a page from before that is out of date');
  assert.equal((await row(db))!.finished_on, day());
  assert.doesNotMatch((await call(priya, '/desk/reviews')).body, /A-0001/);
  await call(priya, HERE, { action: 'finish', seen: '3', day: '' });
  assert.equal((await row(db))!.finished_on, null);
});

test("a form for an old approval can't mark the one that replaced it finished", async () => {
  const { priya, sam, db } = setup();
  await send(priya);
  await call(priya, HERE, DECISION);
  await call(priya, HERE, { action: 'send', seen: '1', text: 'Approved.' });
  await call(priya, HERE, { action: 'reopen', seen: '2', why: 'A new plan' });
  await call(priya, HERE, { ...DECISION, seen: '3' });
  await call(priya, HERE, { action: 'send', seen: '4', text: 'Approved again.' });
  const audits = await count(db, 'SELECT COUNT(*) AS n FROM audit_log');
  assert.equal((await call(sam, HERE, { action: 'finish', seen: '2', day: day() })).status, 409);
  assert.equal((await row(db))!.finished_on, null);
  assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM audit_log'), audits, 'and nothing says it was');
  assert.match((await call(priya, '/desk/reviews')).body, /Approved, work under way/);
});

test("the clock can't start again on the request page after the letter went out", async () => {
  const { priya, db, sent } = setup({ REQUEST_STAFF_EMAILS: 'manager@example.org' });
  const manager = { ...priya, DEV_STAFF_EMAIL: 'manager@example.org' } as Env;
  await send(priya);
  await call(priya, HERE, DECISION);
  assert.match((await call(manager, '/desk/r/A-0001')).body, /Application is complete/);
  await call(priya, HERE, { action: 'send', seen: '1', text: 'Approved.' });
  sent.length = 0;
  assert.doesNotMatch((await call(manager, '/desk/r/A-0001')).body, /Application is complete/);
  const late = await call(manager, '/desk/r/A-0001', { action: 'start-clock' });
  assert.equal(late.status, 422);
  assert.match(late.body, /someone sent the letter/);
  assert.equal(await count(db, 'SELECT COUNT(*) AS n FROM clocks'), 0);
  assert.equal(sent.length, 0);
  await call(priya, HERE, { action: 'reopen', seen: '2', why: 'A new plan' });
  assert.equal((await call(manager, '/desk/r/A-0001', { action: 'start-clock' })).status, 303);
});

test('earlier decisions can be added, found, changed, downloaded and taken off', async () => {
  const { priya, db } = setup();
  await send(priya);
  await call(priya, HERE, FENCE);
  const old: Fields = { outcome: 'denied', changes: ['Fence or gate', 'Made up'], about: 'Picket fence in front', place: '16 Maple Ct', decided_on: '2019-05-01', how: '', vote: '', conditions: '', reasons: '', variance: '', finish_by: '', source: '=Minutes' };
  const added = await call(priya, '/desk/reviews/decisions/new', old);
  assert.equal(added.to, '/desk/reviews/decisions/1?done=saved', 'old papers may not say why');
  assert.deepEqual(JSON.parse((await db.prepare('SELECT changes FROM review_decisions').first<{ changes: string }>())!.changes), ['Fence or gate']);
  assert.match((await call(priya, HERE)).body, /At this home[\s\S]*Picket fence in front/);
  assert.match((await call(priya, '/desk/reviews/decisions?q=pickets')).body, /Picket fence in front/);
  assert.match((await call(priya, '/desk/reviews/decisions?q=solar')).body, /None match/);
  assert.match((await call(priya, '/desk/reviews/decisions?change=Fence+or+gate')).body, /1 of 1/);
  const csv = await call(priya, '/desk/reviews/decisions.csv');
  assert.match(csv.type, /text\/csv/);
  assert.match(csv.body, /2019-05-01,Not approved,Picket fence in front/);
  assert.doesNotMatch(csv.body, /,=Minutes/, "a spreadsheet can't run it");
  assert.equal((await call(priya, '/desk/reviews/decisions/1', { ...old, seen: '0', about: 'Late change' })).status, 409);
  assert.equal((await call(priya, '/desk/reviews/decisions/1', { ...old, seen: '1', about: 'Fence in front' })).status, 303);
  assert.equal((await call(priya, '/desk/reviews/decisions/new', { ...old, about: '' })).status, 422);
  assert.equal((await call(priya, '/desk/reviews/decisions/1', { action: 'remove' })).to, '/desk/reviews/decisions?done=removed');
  assert.equal((await call(priya, '/desk/reviews/decisions/1')).status, 404);
});

test('the AI reads the request without its sender, cites rules, and never says how to decide', async () => {
  const asked: Array<{ messages: Array<{ content: string }> }> = [];
  const AI = {
    run: async (_model: string, input: unknown) => {
      asked.push(input as (typeof asked)[number]);
      return { response: '**Rules that apply**\n- Fences may be up to five feet tall [1].\n- I recommend approving this request.\n- <b>Bold</b> [9]', usage: { neurons: 12 } };
    },
  };
  const { priya, db } = setup({ AI: AI as unknown as Env['AI'] });
  loadLibrary(db);
  const link = await send(priya, { ...REQUEST, body: 'Pat Moss at 16 Maple Court here, 555-0100. A cedar fence, five feet tall.' });
  await call(priya, HERE, FENCE);
  assert.match((await call(priya, HERE)).body, /Get a first read/);
  assert.equal(asked.length, 0, 'only when someone asks');
  assert.equal((await call(priya, HERE, { action: 'read' })).status, 303);
  const words = asked[0].messages[1].content.split('The request:')[1];
  assert.match(words, /cedar fence, five feet tall/);
  assert.doesNotMatch(words, /Pat|Moss|16 Maple|555-0100|owner@/);
  assert.match(asked[0].messages[1].content, /Fences in back yards may be up to five feet tall/);
  const { body } = await call(priya, HERE);
  assert.match(body, /An AI's first read/);
  assert.match(body, /up to five feet tall/);
  assert.doesNotMatch(body, /recommend approving/);
  assert.doesNotMatch(body, /<b>Bold/);
  assert.doesNotMatch((await call(priya, link)).body, /first read/);

  // What the owner adds later is read, too. A note from staff isn't.
  await call(priya, link, { message: 'Pat again, 555 010 0123. It will be four feet tall, not five.' });
  await call(priya, '/desk/r/A-0001', { action: 'note', text: 'Staff only words' });
  await db.prepare("UPDATE request_events SET at = '2999-01-01T00:00:00Z' WHERE kind = 'message'").run();
  assert.match((await call(priya, HERE)).body, /The owner has written since/);
  await call(priya, HERE, { action: 'read' });
  const again = asked[1].messages[1].content;
  assert.match(again, /added later, newest last:\n\[name removed\] again, \[contact removed\]\. It will be four feet tall, not five\./);
  assert.doesNotMatch(again, /Staff only words/);
  assert.match(again, /because of a disability/, 'the limits on every decision');
  assert.match(asked[1].messages[0].content, /Never suggest asking anyone whether they have one/);

  const down = { ...priya, AI: { run: async () => Promise.reject(new Error('down')) } } as unknown as Env;
  const res = await call(down, HERE, { action: 'read' });
  assert.equal(res.status, 503);
  assert.match(res.body, /go on without it/);
  assert.doesNotMatch((await call({ ...priya, AI: undefined }, HERE)).body, /Read it again/);
});

test('the AI never reads an application that only the board sees', async () => {
  const asked: unknown[] = [];
  const { priya, db } = setup({ AI: { run: async (_: string, input: unknown) => (asked.push(input), { response: '- Fences may be five feet tall [1].' }) } as unknown as Env['AI'] });
  loadLibrary(db);
  await send(priya);
  await call(priya, HERE, FENCE);
  const keep = () => db.exec("UPDATE requests SET board_only = 'board' WHERE id = 'A-0001'");
  // The board keeps it to itself after someone pressed the button, while the rules are looked up.
  const late = new Proxy(db, { get: (t, k) => (k === 'prepare' ? (sql: string) => (sql.includes('library') && keep(), t.prepare(sql)) : typeof t[k as keyof typeof t] === 'function' ? (t[k as keyof typeof t] as unknown as () => unknown).bind(t) : t[k as keyof typeof t]) });
  const res = await call({ ...priya, DB: late }, HERE, { action: 'read' });
  assert.equal(res.status, 422);
  assert.match(res.body, /so the AI doesn't read it/);
  const { body } = await call(priya, HERE);
  assert.match(body, /so the AI doesn't read it/);
  assert.doesNotMatch(body, /Get a first read/);
  assert.equal((await call(priya, HERE, { action: 'read' })).status, 422);
  assert.equal(asked.length, 0);
  db.exec("UPDATE requests SET board_only = NULL WHERE id = 'A-0001'");
  assert.equal((await call(priya, HERE, { action: 'read' })).status, 303);
  assert.equal(asked.length, 1);
});

test('sentences about how to decide are dropped, and plain rules are kept', () => {
  const kept = ['- Fences must be approved before they are built [1].', '- The request does not say how tall it is.', 'Front yard fences are not allowed [2].'];
  assert.equal(withoutVerdict(kept.join('\n')), kept.join('\n'));
  for (const s of ['We recommend approval.', 'This request should be denied.', 'You can approve the request.', 'The application looks acceptable.', 'It should not be approved.']) assert.equal(withoutVerdict(s), '', s);
  assert.equal(withoutVerdict('- Panels need a layout [1]. This should be approved.'), '- Panels need a layout [1].');
  // Only a passage's number stays in brackets, where the page turns it into a link.
  assert.equal(plainMarks('* [3.1] Fences need approval [1][2]. The fence is five feet tall [Request].'), '* 3.1 Fences need approval [1][2]. The fence is five feet tall.');
});

test('the AI never gets the name, address or contact details of who is asking, however they are typed', () => {
  const pat = { body: '', form_id: 'exterior-change', contact_name: 'Pat Q. Moss', where_text: '16 Maple Court' };
  const words = requestWords(pack, pat, [
    { id: 'a', label: 'What is it?', type: 'paragraph', value: 'A fence for Pat' },
    { id: 'b', label: "Owner's signature", type: 'text', value: 'P. Q. Moss' },
  ]);
  assert.match(words, /A fence for/);
  assert.doesNotMatch(words, /Pat|Moss/);
  const say = (body: string, who = {}) => requestWords(pack, { ...pat, form_id: null, body, ...who }, []);
  for (const contact of ['5550100123', '555 010 0123', '(555) 010 0123', '555.010.0123', '555-0100', 'pat at example.org or PAT@EXAMPLE.ORG']) assert.doesNotMatch(say(`Call ${contact} about the fence, five feet tall.`), /\d{3}|@/, contact);
  for (const typed of ['pat moss', 'PAT MOSS', 'pat q. moss', 'Pat  Moss', '16 maple ct', '16 MAPLE COURT', '16  maple', '16b Maple Ct.']) assert.doesNotMatch(say(`This is ${typed}. A cedar fence.`), /pat|moss|maple|\b16/i, typed);
  assert.match(say('A fence 16 feet long and 5 feet tall, by the maple.'), /^A fence 16 feet long and 5 feet tall, by the maple\.$/, 'what it says about the change stays');
  assert.equal(say('We will paint the door green.', { contact_name: 'Will Green' }), 'We will paint the door green.', 'a word that is also a name stays in lowercase');
  assert.doesNotMatch(say('will green here. Green asked.', { contact_name: 'Will Green' }), /green/i);
  assert.equal(say('At 16 old mill road.', { where_text: '16 Old Mill Road' }), 'At [address removed].');
});

test('a request on the general form keeps its words when it came with a spot on the map', async () => {
  const spot: Answer = { id: 'spot', label: 'Where is it?', type: 'spot', value: '40.1,-105.1' };
  assert.equal(requestWords(pack, { body: 'A cedar fence.', form_id: '/request', contact_name: null, where_text: null }, [spot]), 'A cedar fence.');
  const { priya, db } = setup();
  await send(priya);
  await db.prepare("INSERT INTO request_answers (request_id, form_id, answers) VALUES ('A-0001', '/request', ?)").bind(JSON.stringify([spot])).run();
  const { body } = await call(priya, HERE);
  assert.match(body, /Five feet tall, cedar\./);
  assert.match(body, /Where is it\?/);
});

test('nothing is added to a review after its letter goes out, even by someone who had it open', async () => {
  const { priya, sam, db, sent } = setup();
  await send(priya);
  await call(priya, HERE, FENCE);
  await call(priya, HERE, { action: 'checks', list: 'complete', 'c-drawing': 'yes', 'was-drawing': '|' });
  await call(priya, HERE, DECISION);
  loadLibrary(db);
  // Sam's page finds no letter, and Priya sends it before Sam's change is saved.
  const now = async () => JSON.stringify(await Promise.all(['requests', 'reviews', 'review_checks', 'review_views', 'review_decisions', 'clocks', 'request_events', 'audit_log'].map(async (t) => (await db.prepare(`SELECT * FROM ${t}`).all()).results)));
  const racing = (then: () => Promise<void>): Env => {
    let ready = true;
    const batch: Db['batch'] = async (statements) => {
      if (ready) {
        ready = false;
        await then();
      }
      return db.batch(statements) as never;
    };
    return { ...sam, AI: { run: async () => ({ response: 'Fences may be five feet tall [1].' }) } as unknown as Env['AI'], DB: { prepare: (sql: string) => db.prepare(sql), batch } as Env['DB'] };
  };
  let before = '';
  const late: Fields[] = [FENCE, { action: 'checks', list: 'complete', 'c-drawing': 'no', 'n-drawing': 'No scale', 'was-drawing': 'yes|' }, { action: 'view', view: 'deny', comment: 'Wait, no' }, { action: 'ask', text: 'One more drawing, please.' }, { action: 'complete', on: day(3) }, { action: 'read' }];
  for (const [i, fields] of late.entries()) {
    const res = await call(racing(async () => {
      if (!i) assert.equal((await call(priya, HERE, { action: 'send', seen: '1', text: 'Approved.' })).status, 303);
      else await db.prepare("UPDATE review_decisions SET sent_at = '2027-01-01T00:00:00Z'").run();
      sent.length = 0;
      before = await now();
    }), HERE, fields);
    assert.equal(res.status, 409, String(fields.action));
    assert.match(res.body, fields.action === 'complete' ? /sent the letter or closed the request, so the clock didn(&#39;|')t start/ : /someone sent the letter or closed the request, so nothing was saved/);
    if (fields.text || fields.comment) assert.ok(res.body.includes(String(fields.text || fields.comment)), 'what they wrote is there to copy');
    assert.equal(await now(), before, String(fields.action));
    assert.equal(sent.length, 0);
    await db.prepare('UPDATE review_decisions SET sent_at = NULL').run();
  }
});

test("a letter for an old decision can't go out for the one that replaced it", async () => {
  const { priya, sam, db, sent } = setup();
  await send(priya);
  await call(priya, HERE, DECISION);
  // Sam has the approval's letter open while Priya takes it back and records a denial.
  await call(priya, HERE, { action: 'reopen', seen: '1', why: 'Read the plan again' });
  const again = Number(/name="seen" value="(\d+)"/.exec((await call(priya, HERE)).body)![1]);
  assert.equal((await call(sam, HERE, DECISION)).status, 409, 'a page from before the first decision is out of date, too');
  assert.equal((await call(priya, HERE, { ...DECISION, seen: String(again), outcome: 'denied', reasons: 'Too tall.' })).status, 303);
  sent.length = 0;
  for (const seen of ['0', '1', String(again)]) {
    for (const fields of [{ action: 'send', text: 'Your request is approved.' }, { action: 'send', text: 'Approved.', step: 'save' }, { action: 'rewrite' }, { action: 'reopen', why: 'x' }, DECISION] as Fields[]) assert.equal((await call(sam, HERE, { ...fields, seen })).status, 409, `${fields.action} ${seen}`);
  }
  assert.equal(sent.length, 0);
  const stands = (await row(db))!;
  assert.deepEqual([stands.outcome, stands.sent_at, stands.letter], ['denied', null, null]);
  assert.equal((await call(sam, HERE, { action: 'send', seen: String(stands.revision), text: 'Not approved.' })).status, 303);
});

test('the parts: stages, homes, letters and search', () => {
  const base = { status: 'reviewing', due_on: null, last_from: null, last_to: null, outcome: null, sent_at: null, finished_on: null } as const;
  assert.equal(stageOf({ ...base, due_on: '2027-01-01' }), 'decide');
  assert.equal(stageOf({ ...base, status: 'decided' }), 'record', 'someone set the status without recording what was decided');
  assert.equal(stageOf({ ...base, outcome: 'approved' }), 'letter');
  assert.equal(stageOf({ ...base, outcome: 'denied', sent_at: 'x' }), 'done');
  assert.ok(sameHome('16 Maple Court', '16 Maple Ct'));
  assert.ok(!sameHome('16 Maple Court', '6 Maple Court'));
  assert.ok(!sameHome('The green', 'The green'));
  assert.ok(sameHome('16 Maple Court Apt 2', '16 maple ct., unit #2, Example City, CO 80000'));
  for (const other of ['16 Maple Court Apt 1', '16 Maple Court', '16 Maple Court #12', '16A Maple Court']) assert.ok(!sameHome('16 Maple Court Apt 2', other), other);
  assert.ok(sameHome('16A Maple Court', '16 Maple Ct Unit A'));
  const letter = draftLetter(pack, { id: 'A-0009', contact_name: null }, { outcome: 'part', about: 'Fence and shed', place: null, decided_on: '2027-01-05', how: null, vote: '2 to 1', conditions: null, reasons: 'The shed is too tall.', variance: null, finish_by: null, source: 'x' }, '2027-01-06');
  assert.match(letter, /^January 6, 2027\n\nRequest A-0009: Fence and shed\n\nHello,\n\nThe Architectural Committee decided on your request on January 5, 2027\./);
  assert.match(letter, /What isn't approved, and why:\n\nThe shed is too tall\./);
  assert.doesNotMatch(letter, /2 to 1/);
  assert.deepEqual(searchDecisions([{ about: 'Solar panels', changes: '[]', outcome: 'approved' } as DecisionRow], 'panel solar').length, 1);
});

test('reviews.json is checked before it is built', () => {
  const problems = (change: (r: NonNullable<Pack['reviews']>) => void) => {
    const p = structuredClone(pack);
    change(p.reviews!);
    return validatePack(p).join('\n');
  };
  assert.equal(problems(() => undefined), '');
  assert.match(problems((r) => (r.reviewer = '')), /reviews\.reviewer/);
  assert.match(problems((r) => (r.rules[0].for = ['Moat'])), /"Moat", which isn't an answer/);
  assert.match(problems((r) => (r.rules[0].id = r.complete[0].id)), /listed twice/);
  assert.match(problems((r) => (r.rules[0].homes = ['castle'])), /homeTypes/);
  assert.match(problems((r) => (r.rules[0].field = 'nothing')), /isn't a question/);
  assert.match(problems((r) => (r.rules[0].source = { label: 'x', href: 'javascript:alert(1)' })), /"source"/);
  assert.match(problems((r) => (r.law = { nothing: ['Paint'] })), /isn't a topic/);
  assert.match(problems((r) => (r.note = '[x](http://example.org)')), /links to/);
  assert.match(problems((r) => (r.complete = [])), /at least one line/);
});
