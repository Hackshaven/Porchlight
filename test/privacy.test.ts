import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { startForm } from '../src/forms.ts';
import { handle, type Env } from '../src/index.ts';
import { aboutThisSite, COOKIES, privacyText, type PrivacyFacts } from '../src/privacy.ts';
import { validatePack } from '../src/validate.ts';
import type { Pack, Privacy } from '../src/types.ts';
import { testDatabase } from './helpers/d1.ts';
import { memoryStore } from './helpers/files.ts';
import { grade, notPlain } from './helpers/plain.ts';

const built = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const get = async (path: string, env: Env = {}, pack = built) => {
  const res = await handle(new Request(`https://hoa.example.org${path}`), env, pack);
  return { status: res.status, body: await res.text() };
};
/** The made-up community with other answers of its own, or with the page off. */
function packWith(privacy: Privacy | undefined, change: (p: Pack) => void = () => {}): Pack {
  const pack = structuredClone(built);
  pack.community.privacy = privacy;
  change(pack);
  return pack;
}

const EVERY = ['requests', 'answers', 'boardOnly', 'emailsStaff', 'emailsSender', 'files', 'signIn', 'ask', 'aiOnRequests', 'cloudflareAi', 'check'] as const;
const ALL: PrivacyFacts = Object.fromEntries(EVERY.map((k) => [k, true]));
/** What the page says with everything on but one thing. */
const without = (...off: Array<(typeof EVERY)[number]>) => aboutThisSite(built, { ...ALL, ...Object.fromEntries(off.map((k) => [k, false])) });

test('the page says only what this site has turned on', () => {
  const all = aboutThisSite(built, ALL);
  const only: Array<[off: (typeof EVERY)[number], gone: RegExp]> = [
    ['requests', /## When you send a request|private storage|Your request goes to/],
    ['answers', /poll or an RSVP/],
    ['boardOnly', /\*Only the board\*|only the board can see/],
    ['emailsStaff', /may also get an email/],
    ['emailsSender', /We use your email|it can also show your email/],
    ['files', /photo|PDF/i],
    ['signIn', /## When you sign in|signed in|neighbor card/],
    ['ask', /Acorn/],
    ['aiOnRequests', /ask an AI to sort|A person decides/],
    ['cloudflareAi', /doesn’t train AI/],
    ['check', /that you’re a person/],
  ];
  assert.deepEqual(only.map(([k]) => k), [...EVERY], 'each one is checked');
  for (const [off, gone] of only) {
    assert.match(all, gone, `${off} on`);
    assert.doesNotMatch(without(off), gone, `${off} off`);
  }
  assert.doesNotMatch(without('ask', 'aiOnRequests'), /What AI gets to read/);

  // What the pack turns on counts too.
  assert.match(aboutThisSite(built, ALL), /if you like light or dark/);
  assert.doesNotMatch(aboutThisSite(packWith({}, (p) => { delete p.theme.dark; }), ALL), /light or dark/);
  assert.doesNotMatch(aboutThisSite(packWith({}, (p) => { delete p.community.neighbors; }), ALL), /neighbor card/);
  assert.match(all, /## How we count visits/);
  assert.doesNotMatch(without('requests'), /count visits/, 'there is nowhere to count them');
  assert.doesNotMatch(aboutThisSite(packWith({}, (p) => { delete p.community.visits; }), ALL), /count/);
  assert.doesNotMatch(all, /Google/);
  const google = packWith({}, (p) => { delete p.fonts; p.theme.fonts.googleFontsCss = 'https://fonts.googleapis.com/css2?family=Lato'; });
  assert.match(aboutThisSite(google, ALL), /So can Google/);
});

test('every way the page can read is plain', () => {
  const lines = new Set<string>();
  // Each mix of what a site can have on, with a manager and with none.
  for (const pack of [built, packWith({}), packWith({}, (p) => { p.community.contacts = { emergency: '911' }; delete p.reviews; delete p.community.neighbors; delete p.community.visits; })]) {
    for (let mix = 0; mix < 2 ** EVERY.length; mix++) {
      const text = aboutThisSite(pack, Object.fromEntries(EVERY.map((k, i) => [k, Boolean(mix & (2 ** i))])));
      assert.doesNotMatch(text, /undefined|false|null|\n\n\n| {2}|^- *$|## [^\n]*\n\n(##|$)/m, text);
      for (const line of text.split('\n')) if (line.trim()) lines.add(line.replace(/^(#+|-) /, ''));
    }
  }
  assert.ok(lines.size > 30, 'the words were found');
  for (const line of lines) assert.deepEqual(notPlain(line), [], line);
  const sentences = [...lines].filter((l) => /[.?!]/.test(l));
  assert.ok(grade(sentences) < 5, `it takes grade ${grade(sentences).toFixed(1)} to read`);
});

test('every cookie the site sets is on the page', () => {
  const dir = new URL('../src/', import.meta.url);
  const set = new Set(readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'privacy.ts').flatMap((f) => readFileSync(new URL(f, dir), 'utf8').match(/__Host-[a-z-]+/g) ?? []));
  // These two are on the staff desk alone: a director put a card away, or an administrator looks as another role. The page is for residents.
  for (const name of ['__Host-agents', '__Host-as']) assert.ok(set.delete(name), name);
  assert.deepEqual([...set].sort(), Object.keys(COOKIES).sort());
});

test('the page follows the settings the site runs with', async () => {
  const bare = (await get('/privacy')).body;
  assert.match(bare, /You can read this site without telling us who you are/);
  assert.doesNotMatch(bare, /When you send a request|What AI gets to read|When you sign in/);

  const env: Env = {
    DB: testDatabase(),
    AI: { run: async () => ({}) } as unknown as Env['AI'],
    FILES: memoryStore(),
    EMAIL: { send: async () => ({}) },
    EMAIL_FROM: 'app@example.org',
    NOTICES: 'staff,requester',
    STAFF_EMAILS: 'board@example.org',
    REQUEST_STAFF_EMAILS: 'manager@example.org',
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    TURNSTILE_SECRET: 'secret',
  };
  const { status, body } = await get('/privacy', env);
  assert.equal(status, 200);
  // The page says the same as the words made with everything on.
  for (const heading of aboutThisSite(built, ALL).match(/(?<=## ).+/g)!) assert.ok(body.includes(`>${heading}</h2>`), heading);
  for (const says of [/pick <strong>Only the board<\/strong>/, /may also get an email/, /We use your email/, /poll or an RSVP/, /Your photos\./, /doesn’t train AI/, /that you’re a person/]) assert.match(body, says);
  // A poll that staff started takes answers after its template has left the pack.
  const noForms = packWith(built.community.privacy, (p) => { delete p.forms; });
  assert.doesNotMatch((await get('/privacy', env, noForms)).body, /poll or an RSVP/);
  const poll = built.forms!.find((f) => f.template && f.becomes === 'answers')!;
  assert.ok('key' in (await startForm(env.DB!, built, poll, 'board@example.org', { title: ['Paint the gazebo?'], details: [''], closes_on: [''] })));
  assert.match((await get('/privacy', env, noForms)).body, /poll or an RSVP/);
  // An AI that isn't Cloudflare's own gets no promise from Cloudflare's page.
  assert.doesNotMatch((await get('/privacy', { ...env, AI_MODEL: 'somebody/else' })).body, /doesn’t train AI/);
  // When the manager can open every request, the form doesn't offer "Only the board", and neither does this.
  assert.doesNotMatch((await get('/privacy', { ...env, STAFF_EMAILS: 'board@example.org, manager@example.org', REQUEST_STAFF_EMAILS: '' })).body, /<strong>Only the board/);
});

test('the association fills in what it decides', async () => {
  const { body } = await get('/privacy', { DB: testDatabase() });
  assert.match(body, /The board adopted this page on November 10, 2026\./);
  assert.match(body, /A volunteer on the board looks after the site, and can open its records/);
  assert.match(body, /We keep a request for seven years/);
  assert.match(body, /Ask Sam Rivera at Example Property Management: <a href="mailto:manager@example\.org">/);

  const plain = (await get('/privacy', { DB: testDatabase() }, packWith({}))).body;
  assert.match(plain, /The board hasn’t adopted it as a policy yet\./);
  assert.match(plain, /Whoever looks after the site can open its records/);
  assert.match(plain, /The board hasn’t set how long to keep it\./);

  const own = aboutThisSite(packWith({ readers: 'the board and our records committee', ask: 'Write to [the secretary](mailto:secretary@example.org).' }), ALL);
  assert.match(own, /Your request goes to the board and our records committee\. /);
  assert.match(own, /\*\*Who sees it\.\*\* The board and our records committee\. /);
  assert.match(own, /Write to \[the secretary\]\(mailto:secretary@example\.org\)\. We can take down/);
  // A name is a name, whatever is in it.
  const odd = (await get('/privacy', { DB: testDatabase() }, packWith({}, (p) => { p.community.contacts.manager = { name: 'Sam *Star* <b>R</b> [x](/y)', email: 'manager@example.org' }; }))).body;
  assert.match(odd, /the board and Sam \*Star\* &lt;b&gt;R&lt;\/b&gt; \[x\]\(\/y\), our manager\./);
});

test("an association's own page replaces the site's words, or goes around them", async () => {
  const file = 'pages/privacy.md';
  const own = packWith({ file }, (p) => { p.privacy = 'Our attorney wrote this.\n\n## Cameras\n\nThere is one at the pool.'; });
  assert.deepEqual(validatePack(own), []);
  const alone = (await get('/privacy', { DB: testDatabase() }, own)).body;
  assert.match(alone, /Our attorney wrote this\./);
  assert.match(alone, />Cameras<\/h2>/);
  assert.doesNotMatch(alone, /The short version|In your browser/);

  const around = packWith({ file, kept: 'Seven years.' }, (p) => { p.privacy = 'First, ours.\n\n{{this-site}}\n\n## Cameras\n\nThere is one at the pool.'; });
  assert.deepEqual(validatePack(around), []);
  const text = privacyText(around, ALL);
  const order = ['First, ours.', '**The short version:**', 'Seven years.', '## Questions', '## Cameras'].map((w) => text.indexOf(w));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order[0] === 0 && !text.includes('{{'));
});

test('links lead to the page, and nothing does when a pack leaves it out', async () => {
  const env: Env = { DB: testDatabase(), EMAIL: { send: async () => ({}) }, EMAIL_FROM: 'app@example.org' };
  const footer = /<p class="doors"><a class="door" href="\/help">Help<\/a><a class="door" href="\/privacy">Your privacy<\/a>/;
  for (const path of ['/', '/faq', '/privacy']) assert.match((await get(path, env)).body, footer, path);
  // On a form it comes before anything to fill in, so nobody loses what they typed.
  for (const path of ['/request', '/forms/repair']) {
    const { body } = await get(path, env);
    const link = body.indexOf('href="/privacy">See who can read it');
    assert.ok(link > 0 && link < body.indexOf('<form class="stack'), path);
  }
  assert.match((await get('/signin', env)).body, /<a href="\/privacy">What we keep when you sign in<\/a>/);

  const off = packWith(undefined);
  assert.equal((await get('/privacy', env, off)).status, 404);
  for (const path of ['/', '/request', '/forms/repair', '/signin', '/help']) assert.doesNotMatch((await get(path, env, off)).body, /\/privacy|Your privacy/, path);
});

test('a page can be linked at the foot of every page and nowhere else', async () => {
  const links = (html: string) => (html.match(/href="\/p\/our-story"/g) ?? []).length;
  const footed = packWith({}, (p) => { p.community.pages![0].footer = true; delete p.community.porch; });
  assert.deepEqual(validatePack(footed), []);
  const { body } = await get('/faq', {}, footed);
  assert.equal(links(body), 1);
  assert.match(body, /<a class="door" href="\/privacy">Your privacy<\/a><a class="door" href="\/p\/our-story">Our story<\/a>/);
  assert.equal((await get('/p/our-story', {}, footed)).status, 200);
  const tile = /<a class="tile" href="\/p\/our-story">/;
  assert.match((await get('/')).body, tile);
  assert.doesNotMatch((await get('/', {}, footed)).body, tile);
});

test('a pack that would read wrong is refused', () => {
  const wrong: Array<[privacy: unknown, says: RegExp, text?: string]> = [
    [true, /must be an object/],
    [[], /must be an object/],
    [{ caretaker: 'A volunteer looks after it.' }, /caretaker must be a few words/],
    [{ readers: '' }, /readers must be a few words/],
    [{ kept: 'seven years' }, /kept must be whole sentences/],
    [{ kept: `${'x'.repeat(400)}.` }, /kept must be whole sentences/],
    [{ ask: 'See [this](http://example.org).' }, /ask links to "http:\/\/example\.org"/],
    [{ adopted: '2026-02-30' }, /adopted must be the day/],
    [{ file: 'pages/privacy.md' }, /there is nothing in pages\/privacy\.md/],
    [{ file: 'pages/privacy.md' }, /leave out the title/, '# Privacy\n\nWords.'],
    [{ file: 'pages/privacy.md' }, /nothing else in \{\{ \}\}/, 'Words {{this-site}} words.'],
    [{ file: 'pages/privacy.md' }, /nothing else in \{\{ \}\}/, '{{this-site}}\n\n{{this-site}}'],
    [{ file: 'pages/privacy.md', kept: 'Seven years.' }, /kept shows only where pages\/privacy\.md has a line that says \{\{this-site\}\}/, 'Our own words.'],
  ];
  for (const [privacy, says, text] of wrong) assert.match(validatePack(packWith(privacy as Privacy, (p) => { p.privacy = text; })).join('\n'), says, JSON.stringify(privacy));
  assert.deepEqual(validatePack(packWith({ kept: 'We follow [our records policy](/library).', ask: 'Call [555-0100](tel:5550100).', adopted: '2027-02-10' })), []);
  assert.match(validatePack(packWith({}, (p) => { p.community.pages![0].footer = 'yes' as unknown as boolean; })).join('\n'), /footer must be true or false/);
});
