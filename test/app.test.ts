import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle } from '../src/index.ts';
import { layout } from '../src/render.ts';
import type { Pack } from '../src/types.ts';

const built = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const get = (path: string, pack: Pack = built) => handle(new Request(`https://demo.example${path}`), {}, pack);

/** A pack with the simplest artwork: hero.svg and no banner pictures. */
const plain = structuredClone(built);
plain.assets = { ...plain.assets, hero: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 260"><path d="M0 0h1600v260H0z"/></svg>' };
delete plain.theme.art;


test('home page names the community and links the tasks', async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /Maple Commons/);
  assert.match(body, /href="\/explorer"/);
  assert.match(body, /Call 911 first/);
});

test('home page shows the pack artwork and quick questions', async () => {
  const body = await (await get('/')).text();
  assert.match(body, /<img src="\/logo.svg"/);
  assert.doesNotMatch(body, /class="hero-art"/, 'the wide banner takes the place of hero.svg');
  assert.match(await (await get('/', plain)).text(), /<img class="hero-art" src="\/hero.svg"/);
  assert.match(body, /href="\/faq\?q=bins">When can bins go out\?/);
});

test('artwork is served as SVG with the security headers', async () => {
  for (const path of ['/logo.svg', '/hero.svg']) {
    const res = await get(path, plain);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type') || '', /image\/svg\+xml/);
    assert.match(res.headers.get('content-security-policy') || '', /script-src 'none'/);
    assert.match(await res.text(), /^<svg/);
  }
});

test('the house drawing links each tied part and marks the chosen one', async () => {
  // A home type gets the drawing until the pack has a picture of it.
  const pack = structuredClone(built);
  pack.maintenance!.views = pack.maintenance!.views!.filter((v) => v.homeType !== 'house');
  const body = await (await get('/explorer?type=house&part=front-door', pack)).text();
  assert.match(body, /<svg class="house"/);
  assert.match(body, /<a href="\/explorer\?type=house&amp;part=roof" tabindex="-1"><title>Roof<\/title>/);
  assert.match(body, /<a href="\/explorer\?type=house&amp;part=front-door" tabindex="-1" class="on">/);
  assert.match(body, /part=common-landscaping" tabindex="-1"/);
  assert.match(body, /<circle class="pin"/);
  assert.match(body, /class="explore picked"/);
});

test('every page sends the security headers', async () => {
  for (const path of ['/', '/explorer', '/faq', '/paint', '/p/our-story', '/missing', '/request', '/desk']) {
    const res = await get(path);
    assert.match(res.headers.get('content-security-policy') || '', /script-src 'none'/, path);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', path);
  }
});

test('house explorer shows the rule for the chosen part and home type', async () => {
  const body = await (await get('/explorer?type=house&part=roof')).text();
  assert.match(body, /Owners of detached houses look after the whole roof/);
  assert.match(body, /aria-current="true"[^>]*>Detached house|Detached house/);
});

test('house explorer falls back to the first part for an unknown id', async () => {
  const res = await get('/explorer?type=nope&part=nope');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Roof/);
});

test('the questions work without a database, from the pack', async () => {
  const body = await (await get('/faq?q=%3Cscript%3Ebins')).text();
  assert.doesNotMatch(body, /<script>bins/);
  const hits = await (await get('/faq?q=bins')).text();
  assert.match(hits, /1 answer matches “bins”/);
  assert.match(hits, /After 6 PM/);
  assert.doesNotMatch(hits, /How long does approval take/);
});

test('paint table shows each color code and group notes', async () => {
  const body = await (await get('/paint')).text();
  assert.match(body, /River Stone<br><small>DEMO-101<\/small>/);
  assert.match(body, /<th scope="col">Notes<\/th>/);
  assert.match(body, /Porch rails: Rust/);
});

test('custom pages drop in pack blocks', async () => {
  const body = await (await get('/p/our-story')).text();
  assert.match(body, /<b>1888<\/b>/, 'the timeline is on the page');
  assert.doesNotMatch(body, /\{\{timeline\}\}/);
});

test('custom pages use the heading band and place their own pictures', async () => {
  const pack = structuredClone(built);
  pack.community.pages = [{ slug: 'mill', title: 'The mill', file: 'pages/mill.md', intro: 'Pressed <here> since 1904.' }];
  pack.pages = { mill: '# The mill\n\nFirst words.\n\n![The mill in snow](art/mill.png "The mill, 1952.")\n\nLast words, with ![no picture](art/mill.png) inside a sentence.\n\n![The long view](art/wide.png)\n' };
  pack.art = { ...pack.art, 'art/mill.png': { src: '/art/mill-1.png', width: 800, height: 500 }, 'art/wide.png': { src: '/art/wide-1.png', width: 2000, height: 400 } };
  const body = await (await get('/p/mill', pack)).text();
  assert.equal(body.match(/<h1/g)?.length, 1, 'the title is not said twice');
  assert.match(body, /Pressed &lt;here&gt; since 1904\./);
  assert.match(body, /First words\.<\/p>\s*<figure><img src="\/art\/mill-1.png" alt="The mill in snow" width="800" height="500" loading="lazy"><figcaption>The mill, 1952\.<\/figcaption><\/figure>/);
  assert.equal(body.match(/<img src="\/art\/mill-1.png"/g)?.length, 1, 'only a picture on a line of its own is drawn');
  assert.match(body, /<figure class="view"><div class="scroll" tabindex="0" role="region" aria-label="The long view"><img src="\/art\/wide-1.png"/, 'a very wide picture scrolls on a phone');
  assert.match(await (await get('/', pack)).text(), /Pressed &lt;here&gt; since 1904\./, 'the tile says the same');
  assert.match(body, /<h1 id="the-mill">The mill<\/h1>/, 'a link to the heading still lands');
  // A formatted title is the same title.
  pack.pages.mill = '# **The** mill\n\nWords.';
  assert.equal((await (await get('/p/mill', pack)).text()).match(/<h1/g)?.length, 1);
  // A first heading that isn't the title stays.
  pack.pages.mill = '# Before the mill\n\nWords.';
  assert.match(await (await get('/p/mill', pack)).text(), /Before the mill/);
});

test('unknown pages and methods are refused', async () => {
  assert.equal((await get('/nope')).status, 404);
  assert.equal((await handle(new Request('https://demo.example/', { method: 'DELETE' }))).status, 405);
  const post = (headers: Record<string, string>) => handle(new Request('https://demo.example/', { method: 'POST', headers }));
  assert.equal((await post({ origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await post({ origin: 'https://demo.example' })).status, 405);
});

test('a form sent with "Origin: null" counts only when the browser says same-origin', async () => {
  const post = (headers: Record<string, string>) => handle(new Request('https://demo.example/', { method: 'POST', headers }));
  assert.equal((await post({ origin: 'null', 'sec-fetch-site': 'same-origin' })).status, 405, 'passes the check, then 405 for this path');
  assert.equal((await post({ origin: 'null', 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post({ origin: 'null' })).status, 403);
  assert.equal((await post({ 'sec-fetch-site': 'same-site' })).status, 403);
});

test('the public pack API leaves out contacts', async () => {
  const data = await (await get('/api/pack')).json();
  assert.equal(data.community.name, 'Maple Commons Owners Association');
  assert.equal(JSON.stringify(data).includes('manager@example.org'), false);
});

test('a missing page offers a search and the pages this community has', async () => {
  const res = await get('/no-such-page');
  assert.equal(res.status, 404);
  const body = await res.text();
  assert.match(body, /<h1>We can.{1,5}t find that page<\/h1>/);
  const main = (html: string) => /<main[\s\S]*<\/main>/.exec(html)![0];
  assert.match(main(body), /<form class="ask" action="\/faq" method="get" role="search"/);
  for (const href of ['/request', '/explorer', '/faq', '/library', '/calendar', '/']) assert.ok(main(body).includes(`href="${href}"`), href);
  const small = structuredClone(built);
  delete small.library;
  delete small.maintenance;
  delete small.community.calendar;
  delete small.theme.art;
  const less = main(await (await get('/no-such-page', small)).text());
  for (const href of ['/explorer', '/library', '/calendar']) assert.ok(!less.includes(`href="${href}"`), href);
  assert.match(less, /href="\/request"/);
});

test('a pack with nothing on who fixes what has no page, menu item or tile for it', async () => {
  const bare = structuredClone(built);
  delete bare.maintenance;
  assert.equal((await get('/explorer', bare)).status, 404);
  const home = await (await get('/', bare)).text();
  assert.doesNotMatch(home, /Who fixes this/);
  assert.match(home, /href="\/faq"/);
  // An empty list is as good as no file.
  const empty = { ...built, maintenance: { ...built.maintenance!, parts: [] } };
  assert.equal((await get('/explorer', empty)).status, 404);
  assert.doesNotMatch(await (await get('/ask', empty)).text(), /href="\/explorer/);
  assert.match(await (await get('/ask')).text(), /href="\/explorer/);
  assert.equal((await get('/explorer')).status, 200);
});

test('a table that scrolls can be reached from the keyboard, and says what it is', () => {
  const page = (body: string) => layout(built, 'Test', '/', body);
  const table = '<div class="table-wrap"><table><tr><td>1</td></tr></table></div>';
  assert.match(page(`<h2>Dues &amp; <em>fees</em></h2>${table}`), /<div class="table-wrap" tabindex="0" role="group" aria-label="Dues &amp; fees"><table>/);
  assert.match(page(`<h2>Dues</h2>${table.replace('<tr>', '<caption>By month</caption><tr>')}`), /aria-label="By month"/);
  assert.match(page(table.replace('1', '<a href="/faq">1</a>')), /<div class="table-wrap"><table>/, 'a link inside is already a place to land');
});

test('the foot of a page names Porchlight, and no version', () => {
  const known = { ...built, commit: { id: 'c0ffee1'.padEnd(40, '0'), at: '2027-01-15T18:00:00.000Z' } };
  for (const path of ['/', '/desk']) {
    const html = layout(known, 'Test', path, '');
    assert.match(html, /Runs on <a href="[^"]+">Porchlight<\/a>, open-source software/);
    assert.doesNotMatch(html, /c0ffee1/);
  }
});

test('browsers are told to use https only', async () => {
  assert.match((await get('/')).headers.get('strict-transport-security') || '', /max-age=\d+/);
  const files = readFileSync(new URL('../src/generated/public/_headers', import.meta.url), 'utf8');
  assert.match(files, /^\/\*\n  Strict-Transport-Security: max-age=\d+\n/, 'the files Cloudflare sends itself');
  assert.equal(files.match(/Strict-Transport-Security/g)?.length, 1, 'two rules for one file would be joined into one header');
});

/** What the app writes to the log while it answers. */
async function logged(run: () => Promise<unknown>): Promise<Array<Record<string, unknown>>> {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => void lines.push(args.join(' '));
  try {
    await run();
  } finally {
    console.log = original;
  }
  return lines.map((line) => JSON.parse(line));
}

test('a visit over plain http is sent to the same page over https, and a form is not', async () => {
  const lines = await logged(async () => {
    for (const path of ['/faq?q=dues&x=http://demo.example/', '/desk/requests', '/']) {
      const res = await handle(new Request(`http://demo.example${path}`), {}, built);
      assert.equal(res.status, 301, path);
      assert.equal(res.headers.get('location'), `https://demo.example${path}`);
    }
    const form = await handle(new Request('http://demo.example/request', { method: 'POST', headers: { origin: 'http://demo.example' }, body: new URLSearchParams({ email: 'owner@example.org' }) }), {}, built);
    assert.equal(form.status, 403);
    assert.match(await form.text(), /secure connection, so nothing was sent/);
  });
  assert.deepEqual(lines.map((l) => l.step), ['forwarded', 'forwarded', 'forwarded', 'refused']);
  for (const host of ['localhost:8787', '127.0.0.1:8787', '[::1]:8787']) assert.equal((await handle(new Request(`http://${host}/`), {}, built)).status, 200, `${host} is somebody's own computer`);
  for (const host of ['localhost.example.org', '127.example.org', '1.2.3.4.example.org']) assert.equal((await handle(new Request(`http://${host}/`), {}, built)).status, 301, host);
});

test('the log says when someone is turned away, and never who', async () => {
  const post = (path: string, origin: string) => new Request(`https://demo.example${path}`, { method: 'POST', headers: { origin }, body: new URLSearchParams({ email: 'owner@example.org', name: 'Robin Vale' }) });
  const visit = (path: string) => new Request(`https://demo.example${path}`);
  const manager = { who: 'manager@example.org', canAct: true, requestsOnly: true };
  const viewer = { who: 'viewer@example.org', canAct: false };
  const lines = await logged(async () => {
    assert.equal((await handle(visit('/desk/board/minutes/3?who=owner@example.org'), {}, built)).status, 403);
    for (const path of ['/desk', '/desk/robin', '/desk/constructor']) assert.equal((await handle(visit(path), {}, built)).status, 403);
    assert.equal((await handle(visit('/desk/r/R-1004'), {}, built)).status, 403);
    assert.equal((await handle(visit('/desk/accounts'), {}, built, undefined, manager)).status, 403);
    assert.equal((await handle(post('/desk/news', 'https://demo.example'), {}, built, undefined, viewer)).status, 403);
    assert.equal((await handle(post('/request', 'https://other.example'), {}, built)).status, 403);
  });
  assert.deepEqual(lines, [
    { event: 'desk', step: 'refused', reason: 'not-staff', part: 'board' },
    ...Array(3).fill({ event: 'desk', step: 'refused', reason: 'not-staff', part: 'desk' }),
    { event: 'desk', step: 'refused', reason: 'not-staff', part: 'requests' },
    { event: 'desk', step: 'refused', reason: 'role', part: 'accounts' },
    { event: 'desk', step: 'refused', reason: 'read-only', part: 'news' },
    { event: 'form', step: 'refused', reason: 'other-site' },
  ]);
});
