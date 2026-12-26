import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle } from '../src/index.ts';
import { lookSwitch, packFor } from '../src/look.ts';
import { layout, picture } from '../src/render.ts';
import { validatePack } from '../src/validate.ts';
import type { Pack } from '../src/types.ts';

const built = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;
const SITE = 'https://hoa.example.org';

const plain = structuredClone(built);
delete plain.theme.dark;

const open = (path: string, cookie = '', pack: Pack = built) => handle(new Request(SITE + path, { headers: cookie ? { cookie } : {} }), {}, pack);

/** Presses the button on a page. */
const press = (look: string, headers: Record<string, string> = {}, pack: Pack = built) =>
  handle(new Request(`${SITE}/look`, { method: 'POST', headers: { origin: SITE, referer: `${SITE}/faq`, 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams({ look }) }), {}, pack);

/** The properties one rule in a page's styles sets, by its selector. */
function rule(html: string, selector: string): Record<string, string> {
  const at = html.indexOf(`${selector}{`);
  assert.notEqual(at, -1, selector);
  const body = html.slice(at + selector.length + 1, html.indexOf('}', at));
  return Object.fromEntries(body.split(';').filter((d) => d.includes(':')).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1)]));
}

test('a page follows the device until someone chooses, and paper is always light', async () => {
  const html = await (await open('/faq')).text();
  assert.match(html, /<html lang="en">/);
  const { colors, dark } = built.theme;
  assert.equal(rule(html, ':root')['--surface'], colors.surface);
  assert.ok(html.includes('@media screen and (prefers-color-scheme:dark){:root:not([data-look=light]){'));
  for (const root of [':root:not([data-look=light])', ':root[data-look=dark]']) {
    const night = rule(html, root);
    assert.equal(night['color-scheme'], 'dark');
    assert.equal(night['--surface'], dark!.colors.surface);
    assert.equal(night['--ink'], dark!.colors.ink);
  }
  assert.ok(html.includes('@media screen{:root[data-look=dark]{'), 'choosing the dark changes the screen, not a printout');
});

test('the header, headings and footer keep the colors their pictures are drawn for', async () => {
  const html = await (await open('/faq')).text();
  const bands = rule(html, '\nheader.site,.hero,.pagehead,footer.site,.tour');
  assert.equal(bands['--header'], built.theme.colors.header);
  assert.equal(bands['--on-brand'], built.theme.colors.onBrand);
  assert.equal(bands['--raised'], built.theme.colors.raised);
});

test('a search box and the hint in it use the page\'s own colors, not the browser\'s', async () => {
  for (const path of ['/', '/faq', '/no-such-page']) {
    const html = await (await open(path)).text();
    assert.match(html, /<form class="ask"[^]*? placeholder="/, path);
    const box = rule(html, '\n.ask input');
    assert.equal(box.background, 'var(--raised)');
    assert.equal(box.color, 'var(--ink)');
    assert.equal(rule(html, '\n::placeholder').color, 'var(--muted)');
  }
});

test('the choice is kept in a cookie and comes back to the same page', async () => {
  for (const look of ['dark', 'light']) {
    const res = await press(look, { referer: `${SITE}/library?q=fence` });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), `${SITE}/library?q=fence`);
    const set = res.headers.get('set-cookie')!;
    assert.match(set, new RegExp(`^__Host-look=${look}; `));
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(set.includes(part), part);
    assert.match(await (await open('/library?q=fence', `other=1; __Host-look=${look}`)).text(), new RegExp(`<html lang="en" data-look="${look}">`));
  }
});

test('going back to what the device is set to forgets the choice', async () => {
  const res = await press('device');
  assert.match(res.headers.get('set-cookie')!, /^__Host-look=; .*Max-Age=0/);
  const html = await (await open('/faq')).text();
  // On a light device: dark, then back to following it. On a dark one, the other way round.
  assert.match(html, /<span class="on-light"><button class="to-dark" type="submit" name="look" value="dark">.*?<button class="to-light" type="submit" name="look" value="device">/s);
  assert.match(html, /<span class="on-dark"><button class="to-dark" type="submit" name="look" value="device">.*?<button class="to-light" type="submit" name="look" value="light">/s);
});

test('nothing but light or dark gets into the page or the cookie', async () => {
  for (const cookie of ['__Host-look=blue', '__Host-look=dark"><script>', '__Host-look=darker', 'x__Host-look=dark']) {
    assert.match(await (await open('/faq', cookie)).text(), /<html lang="en">/, cookie);
  }
  const res = await press('purple');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('set-cookie'), null);
  const get = await open('/look');
  assert.equal(get.headers.get('location'), `${SITE}/`);
  assert.equal(get.headers.get('set-cookie'), null);
});

test('the button only works from this site, and only leads back to it', async () => {
  const cross = await press('dark', { origin: 'https://elsewhere.example', referer: 'https://elsewhere.example/' });
  assert.equal(cross.status, 403);
  assert.equal(cross.headers.get('set-cookie'), null);
  const back = async (referer: string) => (await press('dark', { referer })).headers.get('location');
  assert.equal(await back('https://elsewhere.example/faq'), `${SITE}/`);
  assert.equal(await back('not an address'), `${SITE}/`);
  assert.equal(await back(`${SITE}/look`), `${SITE}/`);
  // As a path alone, this one would be another site's address.
  assert.equal(await back(`${SITE}//elsewhere.example/faq`), `${SITE}//elsewhere.example/faq`);
});

test('a browser keeps no page in the look someone has left', async () => {
  for (const path of ['/', '/faq', '/paint', '/no-such-page']) assert.equal((await open(path)).headers.get('cache-control'), 'no-store', path);
  assert.equal((await open('/faq.md')).headers.get('cache-control'), 'public, no-cache', 'a file is the same for everyone');
});

test('a page with something to type says that switching loads it again', async () => {
  const [reading, typing] = [lookSwitch(built, '<p>Words.</p>'), lookSwitch(built, '<form class="stack"><textarea></textarea></form>')];
  assert.match(reading, /^<div class="lightswitch"><form method="post" action="\/look">/);
  assert.match(typing, /^<details class="lightswitch"><summary>/);
  assert.match(typing, /haven’t sent or saved will be lost/);
  assert.match(layout(built, 'Write to us', '/request', '<form class="stack"></form>'), /<details class="lightswitch">/);
  assert.match(lookSwitch(built, '<input id="who" type="text">'), /^<details/);
  for (const page of ['<input type="search" name="q">', '<input type="hidden" value="1">', '<input type="text" readonly value="https://hoa.example.org">']) assert.match(lookSwitch(built, page), /^<div/, page);
  assert.doesNotMatch(await (await open('/faq')).text(), /<details class="lightswitch">/, 'a search box is quick to fill in again');
});

test('a picture can have a version for the dark', async () => {
  const pack = structuredClone(built);
  pack.art = { 'art/view.png': { src: '/art/view-1.png', width: 900, height: 200 }, 'art/view-dark.png': { src: '/art/view-dark-1.png', width: 900, height: 200 } };
  assert.equal(picture(pack, 'art/view.png', 'The view'), '<img src="/art/view-1.png" alt="The view" width="900" height="200">');
  pack.theme.dark!.art = { 'art/view.png': 'art/view-dark.png' };
  assert.equal(
    picture(pack, 'art/view.png', 'The view', 'class="wide"'),
    '<img src="/art/view-1.png" alt="The view" width="900" height="200" class="by-day wide" loading="lazy"><img src="/art/view-dark-1.png" alt="The view" width="900" height="200" class="by-night wide" loading="lazy">',
  );
  const story = await (await open('/p/our-story')).text();
  assert.match(story, /class="by-day[^>]*>\s*<img src="[^"]*same-hill-dark[^>]*class="by-night/);
  assert.match(story, /\.by-day,\.to-dark\)\{display:none!important\}/);
});

test('a pack without dark colors stays as it was', async () => {
  const res = await open('/faq', '__Host-look=dark', plain);
  const html = await res.text();
  assert.equal(res.headers.get('cache-control'), 'public, no-cache');
  assert.match(html, /<html lang="en">/);
  assert.doesNotMatch(html, /class="lightswitch"|data-look|color-scheme/);
  assert.equal((await press('dark', {}, plain)).status, 405);
});

test('one copy of the pack serves everyone who chose the same', () => {
  const ask = (look: string) => packFor(new Request(SITE, { headers: { cookie: `__Host-look=${look}` } }), built);
  assert.equal(ask('dark'), ask('dark'));
  assert.equal(ask('light').look, 'light');
  assert.equal(built.look, undefined);
});

test('dark colors are checked for contrast, and dark pictures for a light one', () => {
  const problems = (change: (dark: NonNullable<Pack['theme']['dark']>) => void) => {
    const pack = structuredClone(built);
    change(pack.theme.dark!);
    return validatePack(pack).join('\n');
  };
  assert.equal(problems(() => {}), '');
  assert.match(problems((d) => { d.colors.ink = 'white'; }), /theme\.dark\.colors\.ink must be a #rrggbb color/);
  assert.match(problems((d) => { delete (d.colors as Partial<typeof d.colors>).tint; }), /theme\.dark\.colors\.tint must be/);
  assert.match(problems((d) => { (d.colors as Record<string, string>).header = '#000000'; }), /theme\.dark\.colors\.header isn't a color the dark can change/);
  assert.match(problems((d) => { d.colors.accent = '#7a3e32'; }), /theme\.dark\.colors\.accent on surface is [\d.]+ to 1; text needs 4\.5 to 1/);
  assert.match(problems((d) => { d.colors = { ...built.theme.colors }; delete (d.colors as Partial<typeof built.theme.colors>).header; }), /surface must be a dark color/);
  assert.match(problems((d) => { d.art = { 'art/nowhere.png': 'art/same-hill-dark.svg' }; }), /"art\/nowhere\.png" isn't a picture this pack uses/);
  assert.match(problems((d) => { d.art = ['art/a.png'] as never; }), /theme\.dark\.art must be an object/);
  assert.match(problems((d) => { delete (d as Partial<typeof d>).colors; }), /theme\.dark needs colors/);
});
