import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/index.ts';

const get = (path: string) => handle(new Request(`https://demo.example${path}`));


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
  assert.match(body, /<img class="hero-art" src="\/hero.svg"/);
  assert.match(body, /href="\/faq\?q=bins">When can bins go out\?/);
});

test('artwork is served as SVG with the security headers', async () => {
  for (const path of ['/logo.svg', '/hero.svg']) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type') || '', /image\/svg\+xml/);
    assert.match(res.headers.get('content-security-policy') || '', /script-src 'none'/);
    assert.match(await res.text(), /^<svg/);
  }
});

test('the house drawing links each tied part and marks the chosen one', async () => {
  const body = await (await get('/explorer?type=house&part=front-door')).text();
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

test('question search keeps only matching sections and escapes the query', async () => {
  const body = await (await get('/faq?q=%3Cscript%3Ebins')).text();
  assert.doesNotMatch(body, /<script>bins/);
  const hits = await (await get('/faq?q=bins')).text();
  assert.match(hits, /1 section mentions “bins”/);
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
  assert.match(body, /A maple orchard is planted/);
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
