import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { artPathProblem, artReferences, imageSize, pagePictures } from '../src/art.ts';
import { handle } from '../src/index.ts';
import { tipSides } from '../src/render.ts';
import { validatePack } from '../src/validate.ts';
import type { Pack } from '../src/types.ts';

const built = JSON.parse(readFileSync(new URL('../src/generated/pack.json', import.meta.url), 'utf8')) as Pack;

function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

function jpeg(width: number, height: number): Uint8Array {
  // SOI, an APP0 segment to skip, then a baseline frame header with the size.
  const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 3, 1, 0x22, 0]);
  const v = new DataView(b.buffer);
  v.setUint16(13, height);
  v.setUint16(15, width);
  return b;
}

test('picture sizes come from the file itself', () => {
  assert.deepEqual(imageSize(png(1920, 480), 'art/banner.png'), { width: 1920, height: 480 });
  assert.deepEqual(imageSize(jpeg(1600, 990), 'art/front.jpg'), { width: 1600, height: 990 });
  assert.deepEqual(imageSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720"></svg>'), 'a.svg'), { width: 1200, height: 720 });
  assert.equal(imageSize(png(10, 10), 'art/not-really.jpg'), null, 'a PNG named .jpg is refused');
  assert.equal(imageSize(new TextEncoder().encode('hello'), 'a.png'), null);
});

test('picture paths stay inside the pack folder and use picture types', () => {
  assert.equal(artPathProblem('art/banner.png'), null);
  assert.match(artPathProblem('../secrets/banner.png') || '', /inside the pack folder/);
  assert.match(artPathProblem('/etc/banner.png') || '', /inside the pack folder/);
  assert.match(artPathProblem('art/page.html') || '', /\.png/);
});

test('every place a pack can name a picture is collected', () => {
  const pack = structuredClone(built);
  pack.theme.art = { logoLarge: { file: 'art/logo.png' }, homeBanner: { file: 'art/b.png' }, pageBanner: { file: 'art/b.png' }, footer: { file: 'art/f.png' } };
  pack.community.assistant = { name: 'Acorn', avatar: 'art/acorn.png' };
  pack.timeline!.picture = { file: 'art/mill.png', alt: 'The mill' };
  pack.timeline!.panorama = { file: 'art/view.png', alt: 'The view' };
  pack.pages['our-story'] = 'Words.\n\n![The press](art/press.png "In 1904.")\n';
  const files = artReferences(pack).map((r) => r.file);
  for (const f of ['art/logo.png', 'art/b.png', 'art/f.png', 'art/acorn.png', 'art/mill.png', 'art/view.png', 'art/press.png', 'art/rowhomes.svg']) assert.ok(files.includes(f), f);
});

test('a page picture is a line of its own, with an optional caption', () => {
  assert.deepEqual(pagePictures('![One](art/one.png)\n\nText ![two](art/two.png)\n\n{{timeline}}\n\n![](art/three.svg "Third.")'), [
    { file: 'art/one.png', alt: 'One' },
    { file: 'art/three.svg', alt: '', caption: 'Third.' },
  ]);
});

test('the demo pack copies its building picture with a hashed name', () => {
  const art = built.art?.['art/rowhomes.svg'];
  assert.ok(art);
  assert.match(art.src, /^\/art\/rowhomes-[0-9a-f]{10}\.svg$/);
  assert.deepEqual([art.width, art.height], [1200, 720]);
});

test('validation checks building views and banner settings', () => {
  const broken = structuredClone(built);
  broken.maintenance!.views = [
    { id: 'Front', label: 'Front', homeType: 'rowhome', file: 'x.png', alt: 'A', pins: { roof: [50, 50] } },
    { id: 'back', label: 'Back', homeType: 'castle', file: 'x.png', alt: '', pins: { chimney: [120, 5], roof: [10] as never } },
  ];
  broken.theme.art = { homeBanner: { file: 'b.png', focus: 'url(evil)', rise: 90 } };
  broken.community.pages![0].intro = 'x'.repeat(301);
  broken.pages['our-story'] += '\n\n![](art/mill.png)\n';
  broken.theme.divider = 'zigzag' as never;
  const errors = validatePack(broken);
  for (const want of ['view "Front" needs an id', 'unknown home type "castle"', 'needs alt text', 'pins unknown part "chimney"', 'pin for "chimney"', 'pin for "roof"', 'focus must look like', 'homeBanner.rise', 'theme.divider', 'intro must be', 'needs alt text for art/mill.png']) {
    assert.ok(errors.some((e) => e.includes(want)), want);
  }
});

const get = (path: string, pack: Pack = built) => handle(new Request(`https://demo.example${path}`), {}, pack);

test('"Who fixes this?" shows the building picture with numbered spots', async () => {
  const body = await (await get('/explorer')).text();
  assert.match(body, /<img src="\/art\/rowhomes-[0-9a-f]{10}\.svg" alt="Drawing of a row of three made-up rowhomes[^"]*" width="1200" height="720">/);
  assert.match(body, /<div class="pins" aria-hidden="true"><a class="pin w-[a-z]+ n-[a-z]+" style="left:50%;top:25.5%" href="\/explorer\?view=rowhome-front&amp;part=roof#answer" tabindex="-1" aria-current="true"><span class="n">1<\/span><span class="tip">Roof<\/span><\/a>/);
  assert.match(body, /<ol class="parts"><li><a class="chip" href="\/explorer\?view=rowhome-front&amp;part=roof#answer" aria-current="true"><span class="n" aria-hidden="true">1<\/span>Roof<\/a><\/li>/);
  assert.match(body, /The answer is the same for every rowhome\./);
  assert.match(body, /<nav class="crumbs" aria-label="Breadcrumb"><a href="\/">Home<\/a>/);
  assert.match(body, /<h1>Who fixes this\?<\/h1>/);
  assert.match(body, /<a href="\/explorer\?view=house-front&amp;part=roof">Detached house<\/a>/);
  // A home type without a picture keeps the drawing, as a tab.
  const pack = structuredClone(built);
  pack.maintenance!.views!.pop();
  assert.match(await (await get('/explorer', pack)).text(), /<a href="\/explorer\?type=house&amp;part=roof">Detached house<\/a>/);
  assert.match(body, /<hr class="row">/);
});

test('the demo has a picture of each kind of home, with every part numbered and the spots apart', async () => {
  const views = built.maintenance!.views!;
  assert.deepEqual(views.map((v) => v.homeType), built.community.homeTypes.map((t) => t.id));
  for (const v of views) {
    const { width, height } = built.art![v.file];
    assert.deepEqual(Object.keys(v.pins).sort(), built.maintenance!.parts.map((p) => p.id).sort(), v.id);
    const spots = Object.entries(v.pins).map(([id, [x, y]]) => ({ id, x: (x / 100) * width, y: (y / 100) * height }));
    // 140 px in a picture 1600 px wide, as docs/pack-format.md asks, so they don't touch on a phone.
    for (const [i, a] of spots.entries()) for (const b of spots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= (140 / 1600) * width, `${v.id}: ${a.id} and ${b.id}`);
  }
  const body = await (await get('/explorer?type=house&part=gutters')).text();
  assert.match(body, /<img src="\/art\/house-[0-9a-f]{10}\.svg" alt="Drawing of a made-up two-story house[^"]*" width="1200" height="720">/);
  assert.match(body, /href="\/explorer\?view=house-front&amp;part=gutters#answer" tabindex="-1" aria-current="true"/);
  assert.match(body, /Owners clean and repair their gutters/);
});

test('sections are divided the way the theme says', async () => {
  const pack = structuredClone(built);
  pack.theme.divider = 'rails';
  assert.match(await (await get('/explorer', pack)).text(), /<hr class="rails">/);
  delete pack.theme.divider;
  assert.match(await (await get('/explorer', pack)).text(), /<hr class="space">/);
});

test('a picked part is marked on the picture and the answer follows', async () => {
  const body = await (await get('/explorer?view=rowhome-front&part=front-door')).text();
  assert.match(body, /class="pin w-[a-z]+ n-[a-z]+" style="left:47%;top:76%" href="[^"]*part=front-door#answer" tabindex="-1" aria-current="true"/);
  assert.match(body, /<section class="panel detail" id="answer" aria-labelledby="h-part">/);
  assert.match(body, /<h2 id="h-part">Front door<\/h2>/);
});

test('old ?type= links still land on the right picture and part', async () => {
  const body = await (await get('/explorer?type=rowhome&part=gutters')).text();
  assert.match(body, /href="\/explorer\?view=rowhome-front&amp;part=gutters#answer" tabindex="-1" aria-current="true"/);
});

test('a pack without the picture file falls back to the drawing', async () => {
  const pack = structuredClone(built);
  delete pack.art;
  const body = await (await get('/explorer', pack)).text();
  assert.match(body, /<svg class="house"/);
  assert.doesNotMatch(body, /class="pins"/);
});

test('home page shows picture cards, the banner art and the story', async () => {
  const pack = structuredClone(built);
  pack.art = {
    ...pack.art,
    'art/logo.png': { src: '/art/logo-1.png', width: 824, height: 187 },
    'art/banner.png': { src: '/art/banner-1.png', width: 1920, height: 480 },
    'art/sky.png': { src: '/art/sky-1.png', width: 2600, height: 184 },
    'art/mill.png': { src: '/art/mill-1.png', width: 680, height: 300 },
    'art/acorn.png': { src: '/art/acorn-1.png', width: 512, height: 512 },
  };
  pack.theme.art = { logoLarge: { file: 'art/logo.png' }, homeBanner: { file: 'art/banner.png', focus: '24% 50%' }, pageBanner: { file: 'art/banner.png', focus: '30% 25%' }, footer: { file: 'art/sky.png' } };
  pack.theme.colors.header = '#2d4337';
  pack.community.assistant!.avatar = 'art/acorn.png';
  pack.timeline!.picture = { file: 'art/mill.png', alt: 'The cider mill', caption: 'The mill in 1952.' };
  const home = await (await get('/', pack)).text();
  assert.match(home, /<img src="\/art\/logo-1.png" alt="Maple Commons Owners Association" width="824" height="187" class="lockup">/);
  assert.match(home, /<img src="\/art\/banner-1.png" alt="" width="1920" height="480" class="hero-banner" style="--focus:24% 50%">/);
  assert.match(home, /<section class="hero brand">/);
  assert.match(home, /<a class="feature photo" href="\/explorer"><div class="media"><img src="\/art\/rowhomes-[0-9a-f]{10}\.svg" alt="" width="1200" height="720" class="photo">/);
  assert.match(home, /<a class="feature" href="\/ask"><div class="media"><img src="\/art\/acorn-1.png" alt="" width="512" height="512" class="avatar">/);
  assert.match(home, /<span class="swatches" aria-hidden="true"><i style="background:#8C8A80"><\/i>/);
  assert.match(home, /<figure><img src="\/art\/mill-1.png" alt="The cider mill"[^>]*><figcaption>The mill in 1952.<\/figcaption><\/figure>/);
  assert.match(home, /<img src="\/art\/sky-1.png" alt="" width="2600" height="184" class="footer-sky" loading="lazy"><footer class="site">/);
  assert.match(home, /--header:#2d4337/);
  pack.theme.art.homeBanner!.rise = 22;
  assert.match(await (await get('/', pack)).text(), /class="hero-banner rise" style="--focus:24% 50%;--rise:22">/);
  pack.theme.art.homeBanner!.rise = 40;
  assert.match(await (await get('/', pack)).text(), /--rise:25">/, 'never by more than its height: this one is 4 to 1');
  const faq = await (await get('/faq', pack)).text();
  assert.match(faq, /<section class="pagehead art">/);
  assert.match(faq, /class="strip" style="--focus:30% 25%">/);
  assert.match(faq, /<h1>Questions and answers<\/h1>/);
});

test('each label goes on a side that keeps it in the picture and off the other spots', () => {
  const spot = (x: number, y: number, label = 'Gutters and downspouts') => ({ x, y, label });
  // Room on the right: the label goes there.
  assert.deepEqual(tipSides([spot(20, 50)], 0.6, 600, 44, 15), ['right']);
  // Near the right edge: it goes left.
  assert.deepEqual(tipSides([spot(90, 50)], 0.6, 600, 44, 15), ['left']);
  // Another spot just to the right: it moves off it.
  const [first] = tipSides([spot(20, 50), spot(40, 50, 'Windows')], 0.6, 600, 44, 15);
  assert.notEqual(first, 'right');
  // Hemmed in left and right on a phone: above or below.
  const [middle] = tipSides([spot(50, 50), spot(20, 50, 'Roof'), spot(80, 50, 'Fence')], 0.6, 360, 34, 14);
  assert.ok(middle === 'above' || middle === 'below');
});
