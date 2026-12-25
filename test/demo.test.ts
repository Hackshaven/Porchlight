import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { COPY_HEADER, GONE_HEADER, DemoSandbox, type DemoBuild, type DemoEnv, type SandboxStorage } from '../demo/sandbox.ts';
import { demo, type WorkerEnv } from '../demo/worker.ts';
import { NEIGHBORS, POSTS, TALKS } from '../demo/neighbors.ts';
import { PEOPLE, REQUESTS } from '../demo/samples.ts';
import { PACKAGE } from '../demo/pages.ts';
import { SAMPLE_PACKET } from '../demo/reports.ts';
import { stops } from '../src/neighbor-words.ts';
import { BLANK, cardProblems } from '../src/neighbors.ts';

const build = JSON.parse(readFileSync(new URL('../src/generated/demo.json', import.meta.url), 'utf8')) as DemoBuild;
const origin = 'https://demo.example.org';

/** A stand-in for a Durable Object's storage, on Node's own SQLite. */
function storage(): SandboxStorage & { alarm: number | null } {
  let db = new DatabaseSync(':memory:');
  return {
    alarm: null,
    sql: {
      exec(query, ...values) {
        if (!values.length && !/^\s*SELECT/i.test(query)) {
          db.exec(query);
          return { toArray: () => [] };
        }
        const rows = db.prepare(query).all(...(values as never[])) as Record<string, unknown>[];
        return { toArray: () => rows };
      },
    },
    transactionSync(work) {
      db.exec('BEGIN');
      try {
        const out = work();
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    async setAlarm(at) {
      this.alarm = at;
    },
    async deleteAll() {
      db = new DatabaseSync(':memory:');
    },
  };
}

function setup(extra: DemoEnv = {}) {
  const copies = new Map<string, DemoSandbox>();
  const env: WorkerEnv = {
    ...extra,
    SANDBOX: {
      idFromName: (name) => name,
      get: (id) => {
        const name = String(id);
        if (!copies.has(name)) copies.set(name, new DemoSandbox({ storage: storage() }, env, build));
        return copies.get(name)!;
      },
    },
  };
  return { env, copies };
}

/** A browser: keeps cookies and follows nothing. */
function visitor(env: WorkerEnv) {
  const jar = new Map<string, string>();
  const go = async (path: string, fields?: Record<string, string>, from = origin) => {
    const headers: Record<string, string> = { origin: from, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    const request = fields ? new Request(origin + path, { method: 'POST', headers, body: new URLSearchParams(fields) }) : new Request(origin + path, { headers });
    const res = await demo(request, env);
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return { status: res.status, location: res.headers.get('location') || '', headers: res.headers, body: await res.text() };
  };
  return { go, jar };
}

test('no migration ends in a comment, which a Durable Object refuses to run', () => {
  build.migrations.forEach((sql, i) => assert.match(sql, /;\s*$/, `migration ${i + 1}`));
});

test('every page carries the demo bar, and looking around starts no private copy', async () => {
  const { env, copies } = setup();
  const v = visitor(env);
  for (const path of ['/', '/explorer', '/faq', '/paint', '/library', '/ask', '/request', '/desk', '/desk/people', '/signin', '/demo', '/demo/inbox', '/p/our-story']) {
    const res = await v.go(path);
    assert.match(res.body, /class="demobar"/, path);
    // The request form lets people mark a spot on a photo, with the site's own script.
    assert.match(res.headers.get('content-security-policy') || '', path === '/request' ? /script-src 'self';/ : /script-src 'none'/, path);
  }
  assert.equal(v.jar.size, 0);
  assert.deepEqual([...copies.keys()].map((k) => k.split('/')[1]), ['shared']);
});

test('the desk starts with the made-up requests, with deadlines ahead', async () => {
  const { env } = setup();
  const { body } = await visitor(env).go('/desk/requests');
  for (const r of REQUESTS) assert.equal(body.includes(r.title), r.status !== 'closed', r.id);
  assert.match(body, /\d+ days left/);
  assert.doesNotMatch(body, /days? late/);
});

test("a visitor's changes show on both sides and stay out of everyone else's demo", async () => {
  const { env } = setup();
  const v = visitor(env);
  // Two drawings are marked missing, so the clock can't start until they're in.
  const missing = { 'c-roof-layout': 'yes', 'was-roof-layout': 'no|', 'c-attachment': 'yes', 'was-attachment': 'no|' };
  const first = await v.go('/desk/reviews/A-0002', { action: 'checks', list: 'complete', ...missing });
  assert.equal(first.status, 303, first.body);
  const started = await v.go('/desk/r/A-0002', { action: 'start-clock' });
  assert.equal(started.status, 303, started.body);
  assert.ok(v.jar.has('__Host-demo'));
  await v.go('/desk/r/A-0002', { action: 'reply', text: 'The drawings are in.' });
  const desk = await v.go('/desk/r/A-0002');
  assert.match(desk.body, /Application marked complete/);
  const link = /href="(\/r\/[^"]+)">See what the resident sees/.exec(desk.body)![1];
  assert.match((await v.go(link)).body, /The drawings are in/);

  const other = await visitor(env).go('/desk/r/A-0002');
  assert.doesNotMatch(other.body, /The drawings are in|marked complete/);
});

test('a new request goes from the form to the desk, and its emails to the pretend inbox', async () => {
  const { env } = setup();
  const v = visitor(env);
  const sent = await v.go('/request', { kind: 'maintenance', title: 'Loose gutter', body: 'It is loose.', urgency: 'routine', email: 'pat@example.org' });
  assert.match(sent.location, /^\/r\/[\w-]+\?new=1$/);
  const tracking = await v.go(sent.location);
  assert.match(tracking.body, /href="\/desk\/r\/M-0004">Open it on the staff desk/);
  assert.match((await v.go('/desk/r/M-0004')).body, /href="\/r\/[\w-]+">See what the resident sees/);
  const inbox = await v.go('/demo/inbox');
  assert.match(inbox.body, /To pat@example\.org/);
  assert.match(inbox.body, /To manager@example\.org/);
});

test('forms show the box for photos switched off, and a file sent anyway is not kept', async () => {
  const { env } = setup();
  const v = visitor(env);
  const tracking = /href="(\/r\/[^"]+)">See what the resident sees/.exec((await v.go('/desk/r/M-0002')).body)![1];
  for (const path of ['/request', '/forms/repair', '/forms/exterior-change', tracking]) {
    const { body } = await v.go(path);
    assert.match(body, /<input [^>]*type="file"[^>]* disabled /, path);
    assert.match(body, /Switched off in this demo/, path);
    assert.doesNotMatch(body, /multipart\/form-data/, path);
  }

  const form = new FormData();
  for (const [k, value] of Object.entries({ kind: 'maintenance', title: 'Loose gutter', body: 'It is loose.', urgency: 'routine' })) form.append(k, value);
  form.append('files', new File(['%PDF-1.4 made up'], 'plan.pdf', { type: 'application/pdf' }));
  const sent = await demo(new Request(`${origin}/request`, { method: 'POST', headers: { origin }, body: form }), env);
  assert.match(sent.headers.get('location') || '', /^\/r\/[\w-]+\?new=1$/, 'the words arrive');
  const cookie = sent.headers.getSetCookie()[0].split(';')[0];
  const own = await (await demo(new Request(origin + sent.headers.get('location'), { headers: { cookie } }), env)).text();
  assert.match(own, /Loose gutter/);
  assert.doesNotMatch(own, /class="files"/, 'the file does not');
});

test('sign in as the made-up owner, or with a code from the pretend inbox', async () => {
  const { env } = setup();
  const v = visitor(env);
  assert.equal((await v.go('/demo/signin', {})).location, '/me');
  const me = await v.go('/me');
  assert.match(me.body, /4 Orchard Lane/);
  assert.match(me.body, /Exterior change request: Solar panels/);

  const w = visitor(env);
  await w.go('/signin', { email: 'someone@example.org' });
  const code = /<strong>(\d{6})<\/strong>/.exec((await w.go('/signin/code')).body)![1];
  assert.equal((await w.go('/signin/code', { code })).location, '/me');
  assert.match((await w.go('/me')).body, /someone@example\.org/);
});

test('a visitor can see the desk the way a requests-only sign-in does, and go back', async () => {
  const { env, copies } = setup();
  const v = visitor(env);
  assert.match((await v.go('/desk')).body, /href="\/demo\/desk\?as=requests"/);
  assert.equal((await v.go('/demo/desk?as=requests')).location, '/desk');
  assert.equal((await v.go('/desk')).location, '/desk/requests');
  const desk = await v.go('/desk/requests');
  assert.match(desk.body, /Open the whole desk/);
  assert.doesNotMatch(desk.body, /href="\/desk\/board/);
  assert.equal((await v.go('/desk/board/projects')).status, 403);
  assert.match((await v.go('/desk/r/M-0002')).body, /Open it in Google Maps/);
  assert.equal((await v.go('/desk/r/C-0002')).status, 404, 'the one only the board sees');
  assert.equal((await v.go('/demo/desk')).location, '/desk');
  assert.equal((await v.go('/desk/board/projects')).status, 200);
  const boardOnly = (await v.go('/desk/r/C-0002')).body;
  assert.match(boardOnly, /asked for that, so it can't be shared/);
  assert.match(boardOnly, /This is what the board sees\. The manager's sign-in can't open it\./);
  assert.deepEqual([...copies.keys()].map((k) => k.split('/')[1]), ['shared'], 'looking starts no private copy');
});

test('a visitor can change a role and see the desk the way someone with it does', async () => {
  const v = visitor(setup().env);
  assert.match((await v.go('/desk/accounts')).body, /href="\/demo\/desk\?as=review".*href="\/demo\/desk\?as=look"/);
  await v.go('/demo/desk?as=look');
  const look = (await v.go('/desk')).body;
  assert.match(look, /This is the desk for Lee Novak/);
  assert.match(look, /Signed in as <span>lee\.novak@example\.org/);
  assert.equal((await v.go('/desk/news/new', { title: 'x' })).status, 403);
  await v.go('/demo/desk?as=manager');
  assert.match((await v.go('/desk/board/reports')).body, /This is the desk for Jamie Cole/);
  assert.match((await v.go('/desk')).body, /<h1>\d+ things? needs? you<\/h1>/);
  assert.equal((await v.go('/desk/board/projects')).status, 403);
  await v.go('/demo/desk?as=review');
  assert.equal((await v.go('/desk')).location, '/desk/reviews');
  assert.match((await v.go('/desk/forms')).body, /Your sign-in doesn't open this page/);

  await v.go('/demo/desk');
  assert.equal((await v.go('/desk/accounts/roles/review', { action: 'save', seen: '1', name: 'Review committee', 'area-reviews': 'change', 'area-forms': 'look' })).status, 303);
  await v.go('/demo/desk?as=review');
  assert.equal((await v.go('/desk/forms')).status, 200, 'the change counts at once');
  await v.go('/demo/desk?as=anything');
  assert.equal((await v.go('/desk/accounts/3', { action: 'end' })).status, 303);
  await v.go('/demo/desk?as=review');
  assert.equal((await v.go('/desk')).status, 403, 'and so does taking the access away');
});

test("the map shows residents' layers after signing in, and the board's on the desk", async () => {
  const ASSETS = { fetch: async (request: Request) => new Response(new URL(request.url).pathname) };
  const v = visitor(setup({ ASSETS }).env);
  const layers = async (base: string) => (JSON.parse((await v.go(`${base}/map.json`)).body) as { layers: Array<{ id: string }> }).layers.map((l) => l.id);
  assert.ok(!(await layers('/map')).includes('shutoffs'));
  assert.ok((await layers('/desk/map')).includes('tree-bid'));
  assert.equal(v.jar.size, 0, 'looking at the map starts no private copy');
  await v.go('/demo/signin', {});
  const mine = await layers('/map');
  assert.ok(mine.includes('shutoffs'));
  assert.ok(!mine.includes('tree-bid'));
  const page = await v.go('/map');
  assert.match(page.headers.get('content-security-policy')!, /script-src 'self'/);
});

test('a copy erases itself after a day, and the visitor starts over', async () => {
  const { env, copies } = setup();
  const v = visitor(env);
  await v.go('/desk/r/M-0003', { action: 'note', text: 'Checked the valve.' });
  const [name, copy] = [...copies].find(([k]) => k.includes('/visitor/'))!;
  assert.match((await v.go('/desk/r/M-0003')).body, /Checked the valve/);
  await copy.alarm();
  const gone = await copy.fetch(new Request(`${origin}/desk`, { headers: { [COPY_HEADER]: 'visitor' } }));
  assert.ok(gone.headers.has(GONE_HEADER));
  assert.doesNotMatch((await v.go('/desk/r/M-0003')).body, /Checked the valve/);
  await v.go('/desk/r/M-0003', { action: 'note', text: 'Second try.' });
  assert.match((await v.go('/desk/r/M-0003')).body, /Second try/);
  assert.ok(![...copies.keys()].filter((k) => k !== name && k.includes('/visitor/')).includes(name));
});

test('forms from other sites and rushes of new copies are turned away', async () => {
  const { env, copies } = setup();
  assert.equal((await visitor(env).go('/request', { kind: 'question' }, 'https://elsewhere.example')).status, 403);
  const send = (headers: Record<string, string>) => demo(new Request(`${origin}/demo/signin`, { method: 'POST', headers, body: new URLSearchParams() }), env);
  assert.equal((await send({ origin: 'null' })).status, 403);
  assert.equal([...copies.keys()].length, 0);
  assert.equal((await send({ origin: 'null', 'sec-fetch-site': 'same-origin' })).status, 303, 'some browsers hide the origin');
  copies.clear();
  env.COPY_LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await visitor(env).go('/demo/signin', {})).status, 429);
  assert.equal([...copies.keys()].filter((k) => k.includes('/visitor/')).length, 0);
});

test('a link can\'t sign anyone in, and a private copy still has limits', async () => {
  const { env } = setup();
  const v = visitor(env);
  const link = await v.go('/demo/signin');
  assert.equal(link.location, '/signin');
  assert.equal(link.headers.getSetCookie().length, 0);

  await v.go('/desk/r/M-0002', { action: 'note', text: 'Called the roofer.' });
  assert.ok(v.jar.has('__Host-demo'));
  assert.equal((await v.go('/demo/signin', {}, 'https://elsewhere.example')).status, 403);
  env.SEND_LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await v.go('/desk/r/M-0002', { action: 'note', text: 'Called again.' })).status, 429);
  assert.equal((await v.go('/desk')).status, 200, 'looking is never limited');
});

test("a made-up cookie or header can't open or start a copy", async () => {
  const { env, copies } = setup();
  const res = await demo(new Request(`${origin}/desk`, { headers: { cookie: `__Host-demo=${'a'.repeat(32)}`, [COPY_HEADER]: 'new' } }), env);
  assert.equal(res.status, 200);
  const guessed = [...copies].find(([k]) => k.includes('/visitor/'))![1];
  assert.ok((await guessed.fetch(new Request(`${origin}/desk`, { headers: { [COPY_HEADER]: 'visitor' } }))).headers.has(GONE_HEADER));
});

test('AI answers stop at the daily share, and the passages still show', async () => {
  let calls = 0;
  const AI = {
    run: async () => {
      calls += 1;
      return { choices: [{ message: { content: 'Up to five feet [1].' } }], usage: {} };
    },
  };
  const { env } = setup({ AI, ASK_DAILY: '1' });
  const v = visitor(env);
  assert.match((await v.go('/ask', { q: 'How tall can a fence be?' })).body, /Up to five feet/);
  const before = calls;
  const second = await v.go('/ask', { q: 'How tall can a fence be?' });
  assert.match(second.body, /can't write an answer right now/);
  assert.match(second.body, /cedar/);
  assert.equal(calls, before);
});

test("a visitor's edited answer shows on their site and in the AI's reading, and nobody else's", async () => {
  const read: string[] = [];
  const AI = {
    run: async (_model: string, input: Record<string, unknown>) => {
      read.push(JSON.stringify(input.messages));
      return { choices: [{ message: { content: read.length === 1 ? 'snow' : 'Yes [1].' } }], usage: {} };
    },
  };
  const { env } = setup({ AI });
  const [v, other] = [visitor(env), visitor(env)];
  const page = await v.go('/desk/answers/who-shovels-the-snow');
  const field = (name: string) => new RegExp(`name="${name}"[^>]*value="([^"]*)"`).exec(page.body)![1];
  const saved = await v.go('/desk/answers/who-shovels-the-snow', {
    action: 'publish', seen: field('seen'), question: 'Who shovels the snow?', topic: 'Repairs and upkeep', tags: 'repairs', words: 'plow', sources: '', check_on: '', body: 'A team of reindeer.',
  });
  assert.equal(saved.location, '/desk/answers/who-shovels-the-snow?did=published', 'the first save from the shared copy still fits');
  assert.match((await v.go('/faq/who-shovels-the-snow')).body, /reindeer/);
  assert.doesNotMatch((await other.go('/faq/who-shovels-the-snow')).body, /reindeer/);
  assert.match((await v.go('/faq?q=reindeer')).body, /1 answer matches/);
  await v.go('/ask', { q: 'Who shovels the snow?' });
  assert.match(read.at(-1)!, /reindeer/);
  assert.match((await v.go('/ask/helper.txt')).body, /reindeer/, 'and in the helper they download');
  assert.doesNotMatch((await other.go('/ask/helper.txt')).body, /reindeer/);
  assert.match((await v.go('/desk/answers')).body, /A new question/);
});

test('the samples are plainly made up and fit the demo community', () => {
  const text = readFileSync(new URL('../demo/samples.ts', import.meta.url), 'utf8');
  for (const email of text.match(/[\w.+-]+@[\w.-]+/g) || []) assert.match(email, /@example\.org$/);
  for (const phone of text.match(/\b\d{3}-\d{4}\b/g) || []) assert.match(phone, /^555-01\d\d$/);
  const parts = new Set(build.pack.maintenance!.parts.map((p) => p.id));
  const types = new Set(build.pack.community.homeTypes.map((t) => t.id));
  for (const r of REQUESTS) if (r.part) assert.ok(parts.has(r.part), `${r.id}: ${r.part}`);
  for (const r of REQUESTS) {
    const form = r.form?.typed;
    for (const [field, value] of [['f-part', r.part], ['f-soon', r.urgency]] as const) if (form?.[field]) assert.equal(form[field][0], value, `${r.id}: ${field}`);
  }
  for (const p of PEOPLE) if (p.home) assert.ok(types.has(p.home.type), p.id);
});

test('the made-up neighbors are plainly made up, and wrote nothing the app would turn away', () => {
  const types = new Set(build.pack.community.homeTypes.map((t) => t.id));
  const streets = new Set(NEIGHBORS.flatMap((n) => (n.home ? [`street:${n.home.label.replace(/^\d+ /, '')}`] : [])));
  for (const n of NEIGHBORS) {
    if (n.home) assert.ok(types.has(n.home.type), n.name);
    assert.ok(n.place === '' || streets.has(n.place) || n.place === `type:${n.home!.type}`, n.name);
    assert.deepEqual(cardProblems({ ...BLANK, name: n.name, ask: n.ask, likes: n.likes, pets: n.pets ?? '', langs: n.langs ?? '' }, []), {}, n.name);
  }
  for (const p of POSTS) assert.equal(stops(`${p.title} ${p.more}`, []), '', p.title);
  for (const name of [...POSTS.map((p) => p.who), ...TALKS.map((t) => t.with)]) assert.ok(NEIGHBORS.some((n) => n.name === name), name);
});

test('a visitor can look at the neighbor cards, write to someone, and decide about a report', async () => {
  const { env } = setup();
  const v = visitor(env);
  assert.equal((await v.go('/neighbors')).location, '/signin?notice=neighbors');
  assert.equal((await v.go('/neighbors/quilts.svg')).status, 200);
  await v.go('/demo/signin', {});
  const cards = await v.go('/neighbors');
  assert.equal(cards.status, 200);
  assert.match(cards.body, /See what the person checking reports sees/);
  assert.match(cards.body, /Biscuit, a very slow beagle|Cora/);
  // One of the two conversations has something new in it.
  assert.match((await v.go('/neighbors/messages')).body, /I have oil/);
  assert.match((await v.go('/neighbors/messages/1')).body, /Cocoa accepted/);
  const all = await v.go('/neighbors?more=12');
  assert.doesNotMatch(all.body, /terrible piano/, 'a reported line is out of sight');
  assert.doesNotMatch((await v.go('/neighbors/hands')).body, /My cousin cleans houses/);

  const desk = await v.go('/desk/neighbors');
  assert.equal(desk.status, 200);
  assert.match(desk.body, /terrible piano/);
  assert.match(desk.body, /My cousin cleans houses/);
  assert.match(desk.body, /mysteries/);
});

test('the About page explains each kind of file in the package', async () => {
  assert.equal(build.pack.community.id, 'maple-commons');
  const { env } = setup();
  const { body } = await visitor(env).go('/demo');
  for (const f of build.packFiles) assert.ok(body.includes(`>${f}</a>`), f);
  for (const p of PACKAGE) assert.ok(build.packFiles.some((f) => p.match.test(f)), `${p.name} is no longer in packs/demo`);
});

test('the board room starts with made-up projects and a meeting coming up', async () => {
  const { env } = setup();
  const v = visitor(env);
  const home = await v.go('/desk');
  assert.equal(home.status, 200);
  assert.match(home.body, /class="demobar"/);
  assert.match(home.body, /3 projects come to the Quarterly board meeting/);
  assert.match(home.body, /Was due/, 'a late project is first');
  assert.match(home.body, /Trying it out/);
  const meeting = await v.go('/desk/board/meeting/next');
  for (const id of ['G-1', 'E-1', 'R-1']) assert.match(meeting.body, new RegExp(`>${id} ·`), id);
  assert.match((await v.go('/desk/board/projects/G-2')).body, /Approved the winter tree pruning/);
  const sent = await v.go('/desk/board/feedback', { text: 'Useful for the agenda.', page: '/desk/board/meeting/next' });
  assert.equal(sent.location, '/desk/board/meeting/next?thanks=1');
  assert.match((await v.go('/desk/board/feedback')).body, /Useful for the agenda/);
  assert.doesNotMatch((await visitor(env).go('/desk/board/feedback')).body, /Useful for the agenda/);
});

test('the sample reports, questions and packets are there to try', async () => {
  const { env } = setup();
  const { go } = visitor(env);
  const reports = await go('/desk/board/reports');
  assert.equal(reports.status, 200);
  assert.match(reports.body, /financial reports? for .* (?:isn|aren)(?:'|&#39;)t here/, 'one month never came');
  assert.match(reports.body, /has been in process since/);
  assert.match((await go('/desk/board/reports/money')).body, /<svg/);
  const questions = await go('/desk/board/reports/questions');
  assert.match(questions.body, /name="keep-0"/);
  assert.match(questions.body, /The crew is sending photos/);
  const draft = await go('/desk/board/packets/2');
  assert.match(draft.body, /check: \$75 not found on that page/);
  assert.match((await go('/desk/board/packets/1')).body, /Checked by/);
});

test('the sample money pages have something to show', async () => {
  // How far a line is over its budget depends on the month of the latest report.
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-20T18:00:00Z') });
  try {
    const { go } = visitor(setup().env);
    assert.match((await go('/desk/board/money')).body, /Tree Care:<\/strong> [^<]* over/);
    assert.match((await go('/desk/board/money/reserves')).body, /Runs short in \d{4}, by.*Lasts through \d{4}/s, 'one fund lasts and one does not');
    assert.match((await go('/desk/board/money/insurance')).body, /What nobody has found out/);
    assert.match((await go('/desk/board/money/accounts')).body, /Within the \$250,000 limit/);
  } finally {
    mock.timers.reset();
  }
});

test('the sample disclosures and records requests fit the time of year', async () => {
  for (const [now, title, says] of [
    ['2027-01-20T18:00:00Z', '2027 disclosures', /Same as last year[\s\S]*Not yet\. Once they have them/],
    ['2027-07-20T18:00:00Z', '2027 disclosures', /Given to owners<\/span><strong>February 21, 2027/],
  ] as const) {
    mock.timers.enable({ apis: ['Date'], now: new Date(now) });
    try {
      const { go } = visitor(setup().env);
      const page = await go('/desk/board/records');
      assert.match(page.body, new RegExp(`<h1>${title}</h1>`));
      assert.match(page.body, says);
      const requests = await go('/desk/board/records/requests?year=2027');
      assert.match(requests.body, /The contract with the manager[\s\S]*2027 in numbers/);
      assert.match((await go('/desk')).body, /Answer an owner who asked to see records/);
      assert.match((await go('/desk/board/records/requests/2')).body, /Two bids for the second half of the work/);
    } finally {
      mock.timers.reset();
    }
  }
});

test('the sample inbox, recording and minutes are there to try', async () => {
  const { env } = setup();
  const { go } = visitor(env);
  const inbox = await go('/desk/board/inbox');
  assert.match(inbox.body, /Fountain pump bid[\s\S]*Walk with the tree company/);
  assert.match(inbox.body, /Forwarding isn(?:'|&#39;)t turned on/);
  const email = await go('/desk/board/inbox/2');
  assert.match(email.body, /value="project:G-1" selected/);
  assert.doesNotMatch(email.body.match(/<textarea id="f-text"[^>]*>([^<]*)</)![1], /Jordan Lee|Orchard Lane|555-01/);
  assert.match((await go('/desk/board/filed/1')).body, /I move that we approve the Example Tree Care proposal for \$5,100/);
  const draft = await go('/desk/board/minutes/1');
  assert.match(draft.body, /check: \$2,500 not heard there/);
  assert.match((await go('/desk')).body, /href="\/desk\/board\/minutes\/1"/);
  assert.match((await go('/desk/board/filed/2')).body, /Fountain pump: repair or replace/);
  const file = await go('/desk/board/minutes/1.html');
  assert.doesNotMatch(file.body, /class="demobar"/, 'a download has only the minutes in it');
  assert.equal((await go('/desk/board/inbox/2', { 'form-action': 'file', about: 'project:G-1', kind: 'email', title: 'Third bid', text: 'The price is $2,780.' })).location, '/desk/board/filed/3?filed=1');
  assert.match((await visitor(env).go('/desk/board/inbox')).body, /Fountain pump bid/, "another visitor's inbox is their own");
});

test("a visitor's packet draft uses the same daily share of AI as every question", async () => {
  let calls = 0;
  const AI = { run: async () => (calls++, { choices: [{ message: { content: '# Pump\n- Two bids [P2]' } }] }) } as unknown as NonNullable<DemoEnv['AI']>;
  const { env } = setup({ AI, ASK_DAILY: '2' });
  const summarize = async () => {
    const { go } = visitor(env);
    return go('/desk/board/packets/new?meeting=D-2', { step: 'draft', 'page-0': '1', 'text-0': SAMPLE_PACKET, 'use-0': '1' });
  };
  assert.equal((await summarize()).status, 303);
  assert.equal((await summarize()).status, 303, 'a second visitor');
  assert.equal((await summarize()).status, 502, 'the share is used up for everyone');
  assert.equal(calls, 2);
  assert.equal((await visitor(env).go('/demo/ai-share?n=1', {})).status, 405, 'a visitor has no way to use up the share');
});

test("a packet that doesn't fit in what's left of the share takes none of it", async () => {
  let calls = 0;
  const AI = { run: async () => (calls++, { choices: [{ message: { content: '# Pump\n- Two bids [P1]' } }] }) } as unknown as NonNullable<DemoEnv['AI']>;
  const { env } = setup({ AI, ASK_DAILY: '2' });
  const summarize = async (text: string) => (await visitor(env).go('/desk/board/packets/new?meeting=D-2', { step: 'draft', 'page-0': '1', 'text-0': text, 'use-0': '1' })).status;
  assert.equal(await summarize('word '.repeat(20_000)), 502, 'larger than a whole day of answers');
  assert.equal(calls, 0);
  assert.equal(await summarize(SAMPLE_PACKET), 303);
  assert.equal(await summarize('word '.repeat(20_000)), 502);
  assert.equal(await summarize(SAMPLE_PACKET), 303, 'the refused packet left the rest of the share alone');
  assert.equal(await summarize(SAMPLE_PACKET), 502);
});
